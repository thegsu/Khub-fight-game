import { audio } from './audio';
import {
  ARENA_GROUND_Y,
  ARENA_LEFT_BOUND,
  ARENA_RIGHT_BOUND,
  CHARACTERS,
  CHARACTER_ORDER,
  DIFFICULTY_PROFILES,
  FIGHT_MOVES,
  MATCH_TIME_LIMIT_SEC,
  METER_GAIN,
  ROUNDS_TO_WIN,
  ROAD_BOTTOM,
  ROAD_TOP,
  SUPER_CONSTANTS,
  VIRTUAL_HEIGHT,
  VIRTUAL_WIDTH,
} from './constants';
import {
  calculateFightScore,
  clamp,
  evaluateMatchAfterRound,
  gainSuperMeter,
  getJumpStage,
  getScaledMoveTiming,
  resolveNinjaDashSlash,
  resolveRoundWinner,
  resolveStrike,
  resolveThrowAttempt,
} from './logic';
import {
  drawActorSpotlight,
  drawDamagePopups,
  drawFighterSprite,
  drawGroundDecals,
  drawMoveSlashEffects,
  drawShadow,
  renderArenaEnvironmentDetails,
  renderSplitVsTitleScreen,
  renderSuperWorldFx,
} from './pixelSprites';
import { spriteAtlas } from './spriteAtlas';
import type {
  ActiveSuperEffect,
  CharacterId,
  DamagePopup,
  DifficultyMode,
  FighterActor,
  FighterMoveId,
  GameState,
  GroundDecal,
  HudSnapshot,
  MoveSlashFx,
  RoundPhase,
} from './types';

interface Particle {
  active: boolean;
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  size: number;
  color: string;
}

const GRAVITY = 1580;

function smoothstep(t: number): number {
  const c = clamp(t, 0, 1);
  return c * c * (3 - 2 * c);
}

export class DetourGameEngine {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private onHudChange: (snapshot: HudSnapshot) => void;

  private rafId: number | null = null;
  private lastTs = 0;
  private elapsedTotal = 0;

  // Input state
  private heldKeys = new Set<string>();
  private justPressed = new Set<string>();
  private lastTapLeftAt = -10;
  private lastTapRightAt = -10;

  // Core state machine
  private gameState: GameState = 'title';
  private roundPhase: RoundPhase = 'round_intro';
  private selectedCharacter: CharacterId = 'J';
  private opponentCharacter: CharacterId = 'N';
  private difficulty: DifficultyMode = 'moderate';
  private roundNumber = 1;
  private playerWins = 0;
  private opponentWins = 0;
  private outcome: 'victory' | 'defeat' | null = null;
  private defeatReason: string | null = null;
  private bestScore = 0;
  private finalScore = 0;

  // Round splash & transitions
  private roundIntroTimer = 0;
  private roundEndTimer = 0;
  private pendingMatchEnd: { outcome: 'victory' | 'defeat'; reason: string | null } | null = null;
  private nextRoundPending: number | null = null;
  private fightSplashTimer = 0;
  private fightSplashDuration = 1.15;
  private fightSplashText: string | null = null;

  // Split-screen VS title display state & independent per-side fade transitions
  private titleLeftChar: CharacterId = 'J';
  private titleRightChar: CharacterId = 'N';
  private titleLeftFadeTimer = 0;
  private titleRightFadeTimer = 0;
  private readonly titleFadeDuration = 0.36;

  // Timing & juice
  private hitstopTimer = 0;
  private shakeTrauma = 0;
  private runElapsedSeconds = 0;
  private matchTimerSec = MATCH_TIME_LIMIT_SEC;
  private scrollX = 0;

  // Arena fighters
  private player!: FighterActor;
  private opponent!: FighterActor;
  private activeSuper: ActiveSuperEffect | null = null;
  private ninjaSlashTrackers = {
    player: { timer: 0, count: 0 },
    opponent: { timer: 0, count: 0 },
  };
  private comboCount = 0;
  private comboResetTimer = 0;
  private maxCombo = 0;
  private totalDamageDealt = 0;
  private lastCallout: string | null = null;
  private calloutTimer = 0;
  private alertBanner: string | null = null;
  private alertTimer = 0;

  // VFX Pools / Lists
  private slashEffects: MoveSlashFx[] = [];
  private damagePopups: DamagePopup[] = [];
  private groundDecals: GroundDecal[] = [];

  // Pooled particles
  private particles: Particle[] = Array.from({ length: 180 }, () => ({
    active: false,
    x: 0,
    y: 0,
    vx: 0,
    vy: 0,
    life: 0,
    maxLife: 0.4,
    size: 2,
    color: '#ffffff',
  }));
  private particleCursor = 0;

  // HUD throttle
  private hudSyncAccumulator = 0;
  private lastHudSignature = '';

  constructor(canvas: HTMLCanvasElement, onHudChange: (snapshot: HudSnapshot) => void) {
    this.canvas = canvas;
    this.canvas.width = VIRTUAL_WIDTH;
    this.canvas.height = VIRTUAL_HEIGHT;
    const context = this.canvas.getContext('2d');
    if (!context) {
      throw new Error('Could not initialize 2D canvas context');
    }
    this.ctx = context;
    this.ctx.imageSmoothingEnabled = false;
    this.onHudChange = onHudChange;
    spriteAtlas.preloadAll();

    try {
      const saved = localStorage.getItem('detour_fight_best');
      if (saved) this.bestScore = Number(saved) || 0;
    } catch {
      // Ignore storage failures
    }

    this.resetFightActors(true);
    this.bindEvents();
    this.syncBodyDataset();
    this.emitHud(true);
  }

  private handleKeyDown = (e: KeyboardEvent) => {
    const code = e.code;
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(code)) {
      e.preventDefault();
    }

    const wasHeld = this.heldKeys.has(code);
    if (!wasHeld) {
      this.justPressed.add(code);
    }
    this.heldKeys.add(code);

    if (code === 'KeyM') {
      this.toggleMute();
      return;
    }

    if (this.gameState === 'title') {
      if (code === 'ArrowUp' || code === 'ArrowLeft') {
        const idx = CHARACTER_ORDER.indexOf(this.selectedCharacter);
        const prev = CHARACTER_ORDER[(idx - 1 + CHARACTER_ORDER.length) % CHARACTER_ORDER.length];
        this.selectCharacter(prev);
        return;
      }
      if (code === 'ArrowDown' || code === 'ArrowRight') {
        const idx = CHARACTER_ORDER.indexOf(this.selectedCharacter);
        const next = CHARACTER_ORDER[(idx + 1) % CHARACTER_ORDER.length];
        this.selectCharacter(next);
        return;
      }
      if (code === 'Enter' || code === 'Space') {
        this.startNewRun();
      }
      return;
    }

    if (code === 'Escape' || code === 'KeyP') {
      if (this.gameState === 'playing') {
        this.pauseGame();
      } else if (this.gameState === 'paused') {
        this.resumeGame();
      }
      return;
    }

    // Double-tap Left / Right detection for Run / Backdash in live fight
    if (this.gameState === 'playing' && this.roundPhase === 'live' && !wasHeld) {
      if (code === 'KeyA' || code === 'ArrowLeft') {
        if (this.elapsedTotal - this.lastTapLeftAt < 0.26) {
          this.triggerDirectionalDash(this.player, -1);
          this.lastTapLeftAt = -10;
        } else {
          this.lastTapLeftAt = this.elapsedTotal;
        }
      } else if (code === 'KeyD' || code === 'ArrowRight') {
        if (this.elapsedTotal - this.lastTapRightAt < 0.26) {
          this.triggerDirectionalDash(this.player, 1);
          this.lastTapRightAt = -10;
        } else {
          this.lastTapRightAt = this.elapsedTotal;
        }
      }
    }
  };

  private handleKeyUp = (e: KeyboardEvent) => {
    this.heldKeys.delete(e.code);
  };

  private handleBlur = () => {
    this.heldKeys.clear();
    this.justPressed.clear();
  };

  private handleVisibility = () => {
    if (document.hidden) {
      this.heldKeys.clear();
      this.justPressed.clear();
    }
  };

  public setVirtualKey(code: string, pressed: boolean): void {
    if (pressed) {
      if (!this.heldKeys.has(code)) {
        this.justPressed.add(code);
      }
      this.heldKeys.add(code);
    } else {
      this.heldKeys.delete(code);
    }
  }

  public releaseVirtualKeys(): void {
    this.heldKeys.clear();
    this.justPressed.clear();
  }

  public triggerDash(): void {
    if (this.gameState !== 'playing' || this.roundPhase !== 'live') return;
    const leftHeld = this.heldKeys.has('KeyA') || this.heldKeys.has('ArrowLeft');
    const rightHeld = this.heldKeys.has('KeyD') || this.heldKeys.has('ArrowRight');
    const dir: 1 | -1 = leftHeld !== rightHeld ? (rightHeld ? 1 : -1) : this.player.facing;
    this.triggerDirectionalDash(this.player, dir);
  }

  private bindEvents(): void {
    window.addEventListener('keydown', this.handleKeyDown);
    window.addEventListener('keyup', this.handleKeyUp);
    window.addEventListener('blur', this.handleBlur);
    document.addEventListener('visibilitychange', this.handleVisibility);
  }

  public destroy(): void {
    audio.stopBattleMusic();
    audio.stopCharacterSelectMusic();
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    window.removeEventListener('keydown', this.handleKeyDown);
    window.removeEventListener('keyup', this.handleKeyUp);
    window.removeEventListener('blur', this.handleBlur);
    document.removeEventListener('visibilitychange', this.handleVisibility);
  }

  public startLoop(): void {
    if (this.rafId !== null) return;
    this.lastTs = performance.now();
    const tick = (now: number) => {
      const rawDt = (now - this.lastTs) / 1000;
      this.lastTs = now;
      const dt = Math.min(Math.max(rawDt, 0), 0.05);
      this.update(dt);
      this.render();
      this.justPressed.clear();
      this.rafId = requestAnimationFrame(tick);
    };
    this.rafId = requestAnimationFrame(tick);
  }

  public selectCharacter(charId: CharacterId, immediate = false): void {
    if (this.gameState === 'title' && !immediate) {
      audio.startCharacterSelectMusic();
    }
    const changed = this.selectedCharacter !== charId;
    this.selectedCharacter = charId;
    if (changed && this.gameState === 'title' && !immediate) {
      this.titleLeftFadeTimer = this.titleFadeDuration;
    } else {
      this.titleLeftChar = charId;
      this.titleLeftFadeTimer = 0;
    }
    this.syncBodyDataset();
    this.emitHud(true);
  }

  public selectOpponent(charId: CharacterId, immediate = false): void {
    if (this.gameState === 'title' && !immediate) {
      audio.startCharacterSelectMusic();
    }
    const changed = this.opponentCharacter !== charId;
    this.opponentCharacter = charId;
    if (changed && this.gameState === 'title' && !immediate) {
      this.titleRightFadeTimer = this.titleFadeDuration;
    } else {
      this.titleRightChar = charId;
      this.titleRightFadeTimer = 0;
    }
    this.syncBodyDataset();
    this.emitHud(true);
  }

  public setDifficulty(mode: DifficultyMode): void {
    this.difficulty = mode;
    this.syncBodyDataset();
    this.emitHud(true);
  }

  private createActor(charId: CharacterId, isPlayer: boolean, preservedMeter: number): FighterActor {
    const prof = CHARACTERS[charId];
    return {
      id: isPlayer ? 'player' : 'opponent',
      name: prof.name,
      isPlayer,
      charId: prof.id,
      x: isPlayer ? 270 : 690,
      airY: 0,
      vx: 0,
      vy: 0,
      facing: isPlayer ? 1 : -1,
      hp: prof.maxHp,
      trailingHp: prof.maxHp,
      maxHp: prof.maxHp,
      guardMeter: 100,
      dizzyMeter: 0,
      superMeter: preservedMeter,
      state: 'intro',
      stateTimer: 0.75,
      stateDuration: 0.75,
      jumpStage: 'landing',
      activeMove: null,
      moveHitConnected: false,
      moveCancelable: false,
      hitFlash: 0,
      animTime: 0,
      walkCycle: 0,
      invulnTimer: 0,
      parryWindowTimer: 0,
      voidStunTimer: 0,
      voidBuffTimer: 0,
      animeTimer: 0,
      aiThinkTimer: isPlayer ? 0 : 0.45,
      aiBurstCooldown: isPlayer ? 0 : 0.4,
      aiJumpCooldown: isPlayer ? 0 : 1.8,
      comboHitsTaken: 0,
      isDead: false,
    };
  }

  private resetFightActors(resetMeters: boolean): void {
    const pMeter = resetMeters ? 0 : this.player?.superMeter ?? 0;
    const oMeter = resetMeters ? 0 : this.opponent?.superMeter ?? 0;
    this.player = this.createActor(this.selectedCharacter, true, pMeter);
    this.opponent = this.createActor(this.opponentCharacter, false, oMeter);
    this.activeSuper = null;
    this.ninjaSlashTrackers = {
      player: { timer: 0, count: 0 },
      opponent: { timer: 0, count: 0 },
    };
  }

  public startNewRun(
    charId?: CharacterId,
    immediateLive = false,
    oppId?: CharacterId,
    diff?: DifficultyMode
  ): void {
    if (charId) this.selectedCharacter = charId;
    if (oppId) this.opponentCharacter = oppId;
    if (diff) this.difficulty = diff;

    audio.stopBattleMusic();
    audio.stopCharacterSelectMusic();
    this.gameState = 'playing';
    this.outcome = null;
    this.defeatReason = null;
    this.finalScore = 0;
    this.runElapsedSeconds = 0;
    this.roundNumber = 1;
    this.playerWins = 0;
    this.opponentWins = 0;
    this.comboCount = 0;
    this.comboResetTimer = 0;
    this.maxCombo = 0;
    this.totalDamageDealt = 0;
    this.lastCallout = null;
    this.calloutTimer = 0;
    this.slashEffects = [];
    this.damagePopups = [];
    this.groundDecals = [];
    this.heldKeys.clear();
    this.justPressed.clear();

    this.resetFightActors(true);
    this.beginRound(1, immediateLive);

    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
  }

  private beginRound(roundNum: number, immediateLive = false): void {
    this.roundNumber = roundNum;
    this.matchTimerSec = MATCH_TIME_LIMIT_SEC;
    this.hitstopTimer = 0;
    this.shakeTrauma = 0;
    this.pendingMatchEnd = null;
    this.nextRoundPending = null;
    this.roundEndTimer = 0;
    this.comboCount = 0;
    this.comboResetTimer = 0;
    this.lastCallout = null;
    this.calloutTimer = 0;
    this.alertBanner = null;
    this.alertTimer = 0;
    this.slashEffects = [];
    this.damagePopups = [];
    this.groundDecals = [];
    this.heldKeys.clear();
    this.justPressed.clear();

    this.resetFightActors(false);

    if (immediateLive) {
      this.roundPhase = 'live';
      this.roundIntroTimer = 0;
      this.player.state = 'idle';
      this.opponent.state = 'idle';
      this.showSplash('FIGHT!', 1.0);
      audio.startBattleMusic();
      audio.playFightVoice();
    } else {
      this.roundPhase = 'round_intro';
      this.roundIntroTimer = 0.95;
      this.player.state = 'intro';
      this.player.stateTimer = 0.95;
      this.player.stateDuration = 0.95;
      this.opponent.state = 'intro';
      this.opponent.stateTimer = 0.95;
      this.opponent.stateDuration = 0.95;
      const label = roundNum >= 3 ? 'FINAL ROUND' : `ROUND ${roundNum}`;
      this.showSplash(label, 0.95);
      audio.startBattleMusic();
      audio.playAlert();
    }

    this.syncBodyDataset();
    this.emitHud(true);
  }

  private showSplash(text: string, duration = 1.1): void {
    this.fightSplashText = text;
    this.fightSplashDuration = duration;
    this.fightSplashTimer = duration;
  }

  public pauseGame(): void {
    if (this.gameState !== 'playing') return;
    this.gameState = 'paused';
    this.heldKeys.clear();
    audio.stopBattleMusic();
    this.syncBodyDataset();
    this.emitHud(true);
  }

  public resumeGame(): void {
    if (this.gameState !== 'paused') return;
    this.gameState = 'playing';
    this.heldKeys.clear();
    audio.startBattleMusic();
    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
    this.syncBodyDataset();
    this.emitHud(true);
  }

  public returnToTitle(): void {
    audio.stopBattleMusic();
    this.gameState = 'title';
    audio.startCharacterSelectMusic();
    this.outcome = null;
    this.defeatReason = null;
    this.activeSuper = null;
    this.fightSplashText = null;
    this.titleLeftChar = this.selectedCharacter;
    this.titleRightChar = this.opponentCharacter;
    this.titleLeftFadeTimer = this.titleFadeDuration * 0.5;
    this.titleRightFadeTimer = this.titleFadeDuration * 0.5;
    this.heldKeys.clear();
    this.syncBodyDataset();
    this.emitHud(true);
  }

  public toggleMute(): void {
    const nextMuted = !audio.isMuted();
    audio.setMuted(nextMuted);
    if (!nextMuted && this.gameState === 'playing') {
      audio.startBattleMusic();
    } else if (!nextMuted && this.gameState === 'title') {
      audio.startCharacterSelectMusic();
    }
    this.emitHud(true);
  }

  private spawnMoveSlash(actor: FighterActor, moveId: FighterMoveId): void {
    const isManuSamurai = actor.charId === 'M' && actor.animeTimer > 0;
    const color = isManuSamurai
      ? '#c084fc'
      : actor.isPlayer
      ? CHARACTERS[actor.charId].accentHex
      : '#f87171';
    let kind: MoveSlashFx['kind'] = 'punch';
    let yOffset = -78;
    let xOffset = 34;
    let scale = 1.0;

    if (moveId === 'hp' || moveId === 'cmp') {
      kind = moveId === 'hp' ? 'heavy_punch' : 'punch';
      yOffset = moveId === 'cmp' ? -48 : -78;
      scale = moveId === 'hp' ? 1.25 : 1.0;
    } else if (moveId === 'lk' || moveId === 'clk') {
      kind = 'kick';
      yOffset = -32;
    } else if (moveId === 'mk' || moveId === 'hk' || moveId === 'j_med') {
      kind = moveId === 'hk' ? 'high_kick' : 'kick';
      yOffset = -66;
      scale = moveId === 'hk' ? 1.22 : 1.05;
    } else if (moveId === 'chp') {
      kind = 'uppercut';
      yOffset = -30;
      xOffset = 22;
    } else if (moveId === 'chk' || moveId === 'cmk') {
      kind = 'sweep';
      yOffset = -8;
      xOffset = 28;
    } else if (moveId === 'overhead' || moveId === 'j_heavy') {
      kind = 'overhead';
      yOffset = -72;
      xOffset = 32;
      scale = 1.15;
    } else if (moveId === 'j_light') {
      kind = 'kick';
      yOffset = -56;
    } else if (moveId === 'clp') {
      kind = 'punch';
      yOffset = -48;
    }

    this.slashEffects.push({
      x: actor.x + actor.facing * xOffset,
      y: ARENA_GROUND_Y - actor.airY + yOffset,
      facing: actor.facing,
      kind,
      color,
      timer: 0.22,
      duration: 0.22,
      scale,
    });
  }

  private spawnDamagePopup(x: number, y: number, text: string, color: string, isCrit = false): void {
    this.damagePopups.push({
      x: x + (Math.random() - 0.5) * 18,
      y,
      vy: isCrit ? -68 : -52,
      text,
      color,
      isCrit,
      timer: isCrit ? 0.95 : 0.72,
      duration: isCrit ? 0.95 : 0.72,
    });
  }

  private spawnGroundDecal(x: number, width: number, kind: GroundDecal['kind'], color: string, duration = 2.6): void {
    this.groundDecals.push({
      x,
      y: ARENA_GROUND_Y + 3,
      width,
      kind,
      color,
      timer: duration,
      duration,
    });
    if (this.groundDecals.length > 14) {
      this.groundDecals.shift();
    }
  }

  public triggerSuper(): void {
    if (this.gameState !== 'playing' || this.roundPhase !== 'live') return;
    this.tryTriggerActorSuper(this.player, this.opponent);
  }

  private tryTriggerActorSuper(actor: FighterActor, target: FighterActor): boolean {
    if (this.roundPhase !== 'live') return false;
    if (actor.superMeter < 100 || this.activeSuper || actor.isDead || target.isDead) return false;
    if (
      actor.voidStunTimer > 0 ||
      actor.state === 'dizzy' ||
      actor.state === 'ko' ||
      actor.state === 'knockdown' ||
      actor.state === 'launch' ||
      actor.state === 'look_up'
    ) {
      return false;
    }

    const charId = actor.charId;
    const prof = CHARACTERS[charId];
    const owner = actor.isPlayer ? 'player' : 'opponent';

    actor.superMeter = 0;
    actor.activeMove = null;
    actor.moveCancelable = false;
    actor.facing = target.x >= actor.x ? 1 : -1;

    if (charId === 'J') {
      this.activeSuper = {
        owner,
        charId: 'J',
        name: prof.superName,
        timer: 1.25,
        duration: 1.25,
        moonY: -100,
        moonImpacted: false,
        smashFistScale: 1,
        smashImpacted: false,
        thunderStrikesDone: 0,
      };
      actor.state = 'super_exec';
      actor.stateTimer = 1.25;
      actor.stateDuration = 1.25;
      actor.invulnTimer = 1.32;
      actor.airY = 0;
      actor.vy = 0;
      audio.playSuperThunder();
      this.setCallout('THUNDER SPEED!');
      this.shakeTrauma = 0.55;
    } else if (charId === 'N') {
      this.activeSuper = {
        owner,
        charId: 'N',
        name: prof.superName,
        timer: SUPER_CONSTANTS.N_VOID_DURATION,
        duration: SUPER_CONSTANTS.N_VOID_DURATION,
        moonY: -100,
        moonImpacted: false,
        smashFistScale: 1,
        smashImpacted: false,
        thunderStrikesDone: 0,
      };
      actor.voidBuffTimer = SUPER_CONSTANTS.N_VOID_DURATION;
      actor.state = 'super_exec';
      actor.stateTimer = 0.28;
      actor.stateDuration = 0.28;
      actor.invulnTimer = 0.45;
      target.voidStunTimer = SUPER_CONSTANTS.N_VOID_STUN_DURATION;
      target.activeMove = null;
      target.state = 'dizzy';
      target.stateTimer = SUPER_CONSTANTS.N_VOID_STUN_DURATION;
      target.stateDuration = SUPER_CONSTANTS.N_VOID_STUN_DURATION;
      audio.playSuperVoid();
      this.setCallout('VOID DOMAIN!');
      this.shakeTrauma = 0.45;
    } else if (charId === 'P') {
      this.activeSuper = {
        owner,
        charId: 'P',
        name: prof.superName,
        timer: 1.75,
        duration: 1.75,
        moonY: -86,
        moonImpacted: false,
        smashFistScale: 1,
        smashImpacted: false,
        thunderStrikesDone: 0,
      };
      actor.state = 'super_exec';
      actor.stateTimer = 1.75;
      actor.stateDuration = 1.75;
      actor.invulnTimer = 1.8;
      target.activeMove = null;
      target.state = 'look_up';
      target.stateTimer = 1.0;
      target.stateDuration = 1.0;
      target.vx = 0;
      audio.playSuperMoon();
      this.setCallout('LOOK AT THE MOON!');
    } else if (charId === 'S') {
      this.activeSuper = {
        owner,
        charId: 'S',
        name: prof.superName,
        timer: 1.38,
        duration: 1.38,
        moonY: -100,
        moonImpacted: false,
        smashFistScale: 1.2,
        smashImpacted: false,
        thunderStrikesDone: 0,
      };
      actor.state = 'super_exec';
      actor.stateTimer = 1.38;
      actor.stateDuration = 1.38;
      actor.invulnTimer = 1.42;
      actor.vy = 520;
      actor.vx = actor.facing * 225;
      actor.airY = 8;
      audio.playSuperSmash();
      this.setCallout('ULTIMATE SMASH!');
    } else if (charId === 'M') {
      this.activeSuper = {
        owner,
        charId: 'M',
        name: prof.superName,
        timer: 0.72,
        duration: 0.72,
        moonY: -100,
        moonImpacted: false,
        smashFistScale: 1,
        smashImpacted: false,
        thunderStrikesDone: 0,
      };
      actor.animeTimer = SUPER_CONSTANTS.M_ANIME_DURATION;
      this.ninjaSlashTrackers[owner] = { timer: 0, count: 0 };
      actor.state = 'super_exec';
      actor.stateTimer = 0.34;
      actor.stateDuration = 0.34;
      actor.invulnTimer = 0.65;
      actor.vx = 0;
      this.hitstopTimer = 0.08;
      this.shakeTrauma = 0.7;
      audio.playSuperAnime();
      this.setCallout('ANIME AWAKENING!');
      this.spawnBurst(actor.x, ARENA_GROUND_Y - 72, '#c084fc', 24);
      this.spawnDamagePopup(actor.x, ARENA_GROUND_Y - 166, 'AWAKENING!', '#e879f9', true);
      this.spawnGroundDecal(actor.x, 125, 'scorch', 'rgba(168, 85, 247, 0.55)', 2.4);
    } else if (charId === 'K') {
      this.activeSuper = {
        owner,
        charId: 'K',
        name: prof.superName,
        timer: SUPER_CONSTANTS.K_CUTSCENE_DURATION,
        duration: SUPER_CONSTANTS.K_CUTSCENE_DURATION,
        moonY: -100,
        moonImpacted: false,
        smashFistScale: 1,
        smashImpacted: false,
        thunderStrikesDone: 0,
        brainScale: 0.78,
        brainPopped: false,
      };
      actor.state = 'super_exec';
      actor.stateTimer = SUPER_CONSTANTS.K_CUTSCENE_DURATION;
      actor.stateDuration = SUPER_CONSTANTS.K_CUTSCENE_DURATION;
      actor.invulnTimer = SUPER_CONSTANTS.K_CUTSCENE_DURATION + 0.1;
      actor.vx = 0;
      actor.vy = 0;
      target.activeMove = null;
      target.vx = 0;
      if (target.airY <= 0) {
        target.state = 'look_up';
        target.stateTimer = SUPER_CONSTANTS.K_CUTSCENE_DURATION * 0.72;
        target.stateDuration = target.stateTimer;
      }
      audio.playSuperBrainCutscene();
      this.setCallout('BRAIN OVERLOAD!');
      this.shakeTrauma = 0.25;
      this.spawnBurst(actor.x, ARENA_GROUND_Y - 110, '#4ade80', 14);
    } else if (charId === 'L') {
      this.activeSuper = {
        owner,
        charId: 'L',
        name: prof.superName,
        timer: SUPER_CONSTANTS.L_CUTSCENE_DURATION,
        duration: SUPER_CONSTANTS.L_CUTSCENE_DURATION,
        moonY: -100,
        moonImpacted: false,
        smashFistScale: 1,
        smashImpacted: false,
        thunderStrikesDone: 0,
        swarmHitsDone: 0,
      };
      actor.state = 'super_exec';
      actor.stateTimer = SUPER_CONSTANTS.L_CUTSCENE_DURATION;
      actor.stateDuration = SUPER_CONSTANTS.L_CUTSCENE_DURATION;
      actor.invulnTimer = SUPER_CONSTANTS.L_CUTSCENE_DURATION + 0.1;
      actor.vx = 0;
      actor.vy = 0;
      target.activeMove = null;
      target.vx = 0;
      if (target.airY <= 0) {
        target.state = 'hit_light_stand';
        target.stateTimer = SUPER_CONSTANTS.L_CUTSCENE_DURATION;
        target.stateDuration = SUPER_CONSTANTS.L_CUTSCENE_DURATION;
      }
      audio.playSuperLadkibaazCall();
      this.setCallout('LADKIBAAZ CALL!');
      this.shakeTrauma = 0.22;
      this.spawnBurst(actor.x, ARENA_GROUND_Y - 115, '#facc15', 10);
    }

    this.emitHud(true);
    return true;
  }

  private setCallout(text: string): void {
    this.lastCallout = text;
    this.calloutTimer = 1.35;
  }

  private syncBodyDataset(): void {
    document.body.dataset.state = this.gameState;
    document.body.dataset.phase = this.roundPhase;
    document.body.dataset.char = this.selectedCharacter;
    document.body.dataset.opp = this.opponentCharacter;
    document.body.dataset.diff = this.difficulty;
    document.body.dataset.round = String(this.roundNumber);
  }

  private spawnBurst(x: number, y: number, color: string, count: number): void {
    for (let i = 0; i < count; i++) {
      const p = this.particles[this.particleCursor];
      this.particleCursor = (this.particleCursor + 1) % this.particles.length;
      const angle = Math.random() * Math.PI * 2;
      const spd = 45 + Math.random() * 155;
      p.active = true;
      p.x = x;
      p.y = y;
      p.vx = Math.cos(angle) * spd;
      p.vy = Math.sin(angle) * spd - 36;
      p.life = 0.25 + Math.random() * 0.25;
      p.maxLife = p.life;
      p.size = Math.random() > 0.45 ? 4 : 3;
      p.color = color;
    }
  }

  private updateParticlesAndVfx(dt: number): void {
    for (let i = 0; i < this.particles.length; i++) {
      const p = this.particles[i];
      if (!p.active) continue;
      p.life -= dt;
      if (p.life <= 0) {
        p.active = false;
        continue;
      }
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vy += 190 * dt;
    }

    for (let i = this.slashEffects.length - 1; i >= 0; i--) {
      this.slashEffects[i].timer -= dt;
      if (this.slashEffects[i].timer <= 0) this.slashEffects.splice(i, 1);
    }

    for (let i = this.damagePopups.length - 1; i >= 0; i--) {
      const pop = this.damagePopups[i];
      pop.timer -= dt;
      pop.y += pop.vy * dt;
      pop.vy *= 0.94;
      if (pop.timer <= 0) this.damagePopups.splice(i, 1);
    }

    for (let i = this.groundDecals.length - 1; i >= 0; i--) {
      this.groundDecals[i].timer -= dt;
      if (this.groundDecals[i].timer <= 0) this.groundDecals.splice(i, 1);
    }
  }

  private finishRun(outcome: 'victory' | 'defeat', reason: string | null): void {
    this.gameState = 'gameover';
    this.outcome = outcome;
    this.defeatReason = reason;
    this.finalScore = calculateFightScore({
      victory: outcome === 'victory',
      playerHp: this.player.hp,
      playerMaxHp: this.player.maxHp,
      playerWins: this.playerWins,
      opponentWins: this.opponentWins,
      elapsedSeconds: this.runElapsedSeconds,
      maxCombo: this.maxCombo,
      totalDamageDealt: this.totalDamageDealt,
    });
    if (this.finalScore > this.bestScore) {
      this.bestScore = this.finalScore;
      try {
        localStorage.setItem('detour_fight_best', String(this.bestScore));
      } catch {
        // Ignore
      }
    }
    if (this.selectedCharacter === 'M') {
      audio.playManuByeBye(outcome === 'victory');
    } else if (this.selectedCharacter === 'K') {
      audio.playPikuVictory(outcome === 'victory');
    } else if (this.selectedCharacter === 'L') {
      audio.playPinkuVictory(outcome === 'victory');
    } else if (outcome === 'victory') {
      audio.playVictory();
    } else {
      audio.playDefeat();
    }
    this.syncBodyDataset();
    this.emitHud(true);
  }

  private update(dt: number): void {
    this.elapsedTotal += dt;
    this.shakeTrauma = Math.max(0, this.shakeTrauma - dt * 2.3);
    this.updateParticlesAndVfx(dt);

    if (this.gameState === 'title') {
      this.scrollX += 92 * dt;
      if (this.titleLeftFadeTimer > 0) {
        this.titleLeftFadeTimer = Math.max(0, this.titleLeftFadeTimer - dt);
        if (this.titleLeftFadeTimer <= this.titleFadeDuration * 0.5 && this.titleLeftChar !== this.selectedCharacter) {
          this.titleLeftChar = this.selectedCharacter;
        }
      }
      if (this.titleRightFadeTimer > 0) {
        this.titleRightFadeTimer = Math.max(0, this.titleRightFadeTimer - dt);
        if (this.titleRightFadeTimer <= this.titleFadeDuration * 0.5 && this.titleRightChar !== this.opponentCharacter) {
          this.titleRightChar = this.opponentCharacter;
        }
      }
      return;
    }

    if (this.gameState !== 'playing') {
      return;
    }

    if (this.fightSplashTimer > 0) {
      this.fightSplashTimer -= dt;
      if (this.fightSplashTimer <= 0) {
        this.fightSplashText = null;
      }
    }

    // Smooth trailing white/amber HP damage indicator
    this.player.trailingHp += (this.player.hp - this.player.trailingHp) * Math.min(1, dt * 5);
    this.opponent.trailingHp += (this.opponent.hp - this.opponent.trailingHp) * Math.min(1, dt * 5);

    if (this.hitstopTimer > 0) {
      this.hitstopTimer = Math.max(0, this.hitstopTimer - dt);
      this.player.hitFlash = Math.max(0, this.player.hitFlash - dt);
      this.opponent.hitFlash = Math.max(0, this.opponent.hitFlash - dt);
      return;
    }

    this.runElapsedSeconds += dt;
    if (this.alertTimer > 0) {
      this.alertTimer -= dt;
      if (this.alertTimer <= 0) this.alertBanner = null;
    }
    if (this.calloutTimer > 0) {
      this.calloutTimer -= dt;
      if (this.calloutTimer <= 0) this.lastCallout = null;
    }
    if (this.comboResetTimer > 0) {
      this.comboResetTimer -= dt;
      if (this.comboResetTimer <= 0) this.comboCount = 0;
    }

    this.updateFight(dt);

    this.hudSyncAccumulator += dt;
    if (this.hudSyncAccumulator >= 0.06) {
      this.hudSyncAccumulator = 0;
      this.emitHud(false);
    }
  }

  // ==================== 1v1 FIGHTING ARENA ENGINE ====================

  private triggerDirectionalDash(actor: FighterActor, dir: 1 | -1): void {
    if (
      actor.isDead ||
      actor.airY > 0 ||
      actor.voidStunTimer > 0 ||
      actor.state === 'dizzy' ||
      actor.state === 'knockdown' ||
      actor.state === 'launch' ||
      actor.state === 'super_exec' ||
      actor.state === 'look_up'
    ) {
      return;
    }
    const isFwd = dir === actor.facing;
    const prof = CHARACTERS[actor.charId];
    const animeBoost = actor.animeTimer > 0;
    const dashSpeed = prof.dashSpeed * (animeBoost ? SUPER_CONSTANTS.M_ANIME_MOVE_SPEED_MULT : 1);
    if (isFwd) {
      actor.state = 'run_dash';
      actor.stateTimer = 0.24;
      actor.stateDuration = 0.24;
      actor.vx = dir * dashSpeed;
      audio.playDash();
    } else {
      actor.state = 'backdash';
      actor.stateTimer = 0.22;
      actor.stateDuration = 0.22;
      actor.invulnTimer = 0.16;
      actor.vx = dir * dashSpeed * 0.85;
      audio.playDash();
    }
    if (animeBoost) {
      const side = actor.isPlayer ? 'player' : 'opponent';
      this.ninjaSlashTrackers[side] = { timer: 0, count: 0 };
      actor.invulnTimer = Math.max(actor.invulnTimer, 0.22);
    }
    this.spawnBurst(actor.x, ARENA_GROUND_Y - 6, animeBoost ? '#c084fc' : '#cbd5e1', animeBoost ? 10 : 6);
    this.spawnGroundDecal(
      actor.x,
      34,
      'skid',
      animeBoost ? 'rgba(168, 85, 247, 0.55)' : 'rgba(148, 163, 184, 0.45)',
      1.2
    );
  }

  private updateFight(dt: number): void {
    if (this.roundPhase === 'round_intro') {
      this.roundIntroTimer -= dt;
      this.player.animTime += dt;
      this.opponent.animTime += dt;
      if (this.roundIntroTimer <= 0) {
        this.roundPhase = 'live';
        this.player.state = 'idle';
        this.opponent.state = 'idle';
        this.justPressed.clear();
        this.showSplash('FIGHT!', 1.05);
        audio.playFightVoice();
        this.syncBodyDataset();
        this.emitHud(true);
      }
      return;
    }

    if (this.roundPhase === 'round_over') {
      this.roundEndTimer -= dt;
      this.stepActorPhysics(this.player, dt);
      this.stepActorPhysics(this.opponent, dt);
      this.player.animTime += dt;
      this.opponent.animTime += dt;
      if (this.roundEndTimer <= 0) {
        if (this.pendingMatchEnd) {
          const res = this.pendingMatchEnd;
          this.pendingMatchEnd = null;
          this.finishRun(res.outcome, res.reason);
        } else if (this.nextRoundPending !== null) {
          const nextRound = this.nextRoundPending;
          this.nextRoundPending = null;
          this.beginRound(nextRound, false);
        }
      }
      return;
    }

    // Live round
    if (this.activeSuper?.charId === 'K' || this.activeSuper?.charId === 'L') {
      // Pause match clock & normal combat while playing Piku or Pinku's Super cutscene
      const isK = this.activeSuper.charId === 'K';
      const target = this.activeSuper.owner === 'player' ? this.opponent : this.player;
      const postImpact = isK
        ? Boolean(this.activeSuper.brainPopped)
        : (this.activeSuper.swarmHitsDone ?? 0) >= SUPER_CONSTANTS.L_SWARM_HITS;
      this.updateActiveSuper(dt);
      this.updateCommonFighterTimers(this.player, dt);
      this.updateCommonFighterTimers(this.opponent, dt);
      if (postImpact || target.airY > 0) {
        this.stepActorPhysics(target, dt);
      }
      if (!this.activeSuper) {
        const someoneKo = this.player.isDead || this.opponent.isDead;
        if (someoneKo) {
          this.concludeRound(false);
        }
      }
      return;
    }

    this.matchTimerSec = Math.max(0, this.matchTimerSec - dt);

    if (this.justPressed.has('Space')) {
      this.triggerSuper();
    }

    if (this.activeSuper) {
      this.updateActiveSuper(dt);
    }

    this.updateAnimeBuffState(this.player, this.opponent, dt);
    this.updateAnimeBuffState(this.opponent, this.player, dt);

    this.updatePlayerFighter(dt);
    this.updateOpponentFighter(dt);
    this.resolvePushboxes();

    const someoneKo = this.player.isDead || this.opponent.isDead;
    const timeUp = this.matchTimerSec <= 0;
    if (someoneKo || timeUp) {
      this.concludeRound(timeUp && !someoneKo);
    }
  }

  private concludeRound(byTimeOver: boolean): void {
    this.roundPhase = 'round_over';
    this.roundEndTimer = 1.65;
    this.activeSuper = null;
    this.player.animeTimer = 0;
    this.opponent.animeTimer = 0;
    this.player.voidBuffTimer = 0;
    this.opponent.voidBuffTimer = 0;
    this.player.voidStunTimer = 0;
    this.opponent.voidStunTimer = 0;

    let roundWinner: 'player' | 'opponent' | 'draw';
    if (this.player.isDead && this.opponent.isDead) {
      roundWinner = 'draw';
    } else if (this.opponent.isDead) {
      roundWinner = 'player';
    } else if (this.player.isDead) {
      roundWinner = 'opponent';
    } else {
      roundWinner = resolveRoundWinner({
        playerHp: this.player.hp,
        playerMaxHp: this.player.maxHp,
        opponentHp: this.opponent.hp,
        opponentMaxHp: this.opponent.maxHp,
      });
    }

    const evalRes = evaluateMatchAfterRound({
      playerWins: this.playerWins,
      opponentWins: this.opponentWins,
      roundWinner,
      roundNumber: this.roundNumber,
    });
    this.playerWins = evalRes.playerWins;
    this.opponentWins = evalRes.opponentWins;

    if (roundWinner === 'player') {
      this.player.state = 'victory';
      this.player.vx = 0;
      this.alertBanner = byTimeOver
        ? `TIME OVER! ${this.player.name.toUpperCase()} WINS ROUND ${this.roundNumber}`
        : `K.O.! ${this.player.name.toUpperCase()} WINS ROUND ${this.roundNumber}`;
      this.showSplash(byTimeOver ? 'TIME OVER!' : 'K.O.!', 1.3);
    } else if (roundWinner === 'opponent') {
      this.opponent.state = 'victory';
      this.opponent.vx = 0;
      this.alertBanner = byTimeOver
        ? `TIME OVER! ${this.opponent.name.toUpperCase()} WINS ROUND ${this.roundNumber}`
        : `K.O.! ${this.opponent.name.toUpperCase()} WINS ROUND ${this.roundNumber}`;
      this.showSplash(byTimeOver ? 'TIME OVER!' : 'K.O.!', 1.3);
    } else {
      this.alertBanner = `DRAW ROUND ${this.roundNumber}`;
      this.showSplash('DRAW!', 1.3);
    }
    this.alertTimer = 1.65;

    if (evalRes.matchOutcome) {
      const reason =
        evalRes.matchOutcome === 'defeat'
          ? `${this.opponent.name} won ${this.opponentWins}-${this.playerWins} on ${DIFFICULTY_PROFILES[this.difficulty].label} difficulty.`
          : null;
      this.pendingMatchEnd = { outcome: evalRes.matchOutcome, reason };
    } else {
      this.nextRoundPending = evalRes.nextRoundNumber;
    }

    this.syncBodyDataset();
    this.emitHud(true);
  }

  private updateAnimeBuffState(actor: FighterActor, target: FighterActor, dt: number): void {
    if (actor.voidBuffTimer > 0) {
      actor.voidBuffTimer = Math.max(0, actor.voidBuffTimer - dt);
    }
    if (actor.animeTimer <= 0) return;

    actor.animeTimer = Math.max(0, actor.animeTimer - dt);
    if (Math.random() < dt * 14) {
      this.spawnBurst(
        actor.x + (Math.random() - 0.5) * 32,
        ARENA_GROUND_Y - 36 - Math.random() * 56,
        '#c084fc',
        1
      );
    }

    if (actor.state === 'run_dash' || actor.state === 'backdash') {
      const side = actor.isPlayer ? 'player' : 'opponent';
      const tracker = this.ninjaSlashTrackers[side];
      tracker.timer -= dt;
      while (tracker.timer <= 0 && tracker.count < 2) {
        tracker.timer += SUPER_CONSTANTS.M_NINJA_DASH_SLASH_INTERVAL;
        tracker.count += 1;
        this.executeNinjaDashSlash(actor, target);
      }
    }

    if (actor.animeTimer <= 0) {
      this.setCallout(`${actor.name.toUpperCase()} NORMAL FORM`);
      this.spawnBurst(actor.x, ARENA_GROUND_Y - 68, '#facc15', 12);
    }
  }

  private updateActiveSuper(dt: number): void {
    const fx = this.activeSuper;
    if (!fx) return;
    fx.timer -= dt;

    const caster = fx.owner === 'player' ? this.player : this.opponent;
    const target = fx.owner === 'player' ? this.opponent : this.player;

    if (fx.charId === 'J') {
      const progress = 1 - fx.timer / fx.duration;
      const expectedStrikes = Math.min(
        SUPER_CONSTANTS.J_THUNDER_STRIKES,
        Math.floor(progress * SUPER_CONSTANTS.J_THUNDER_STRIKES) + 1
      );
      if (expectedStrikes > fx.thunderStrikesDone) {
        fx.thunderStrikesDone = expectedStrikes;
        if (!target.isDead) {
          const side = expectedStrikes % 2 === 0 ? -1 : 1;
          caster.x = clamp(target.x + side * 52, ARENA_LEFT_BOUND, ARENA_RIGHT_BOUND);
          caster.facing = target.x >= caster.x ? 1 : -1;

          const dmg = SUPER_CONSTANTS.J_THUNDER_PER_STRIKE_DMG;
          target.hp = Math.max(0, target.hp - dmg);
          target.hitFlash = 0.14;
          target.state = target.hp <= 0 ? 'ko' : 'hit_heavy';
          target.stateTimer = target.hp <= 0 ? 99 : 0.25;
          target.stateDuration = target.stateTimer;
          target.isDead = target.hp <= 0;
          target.superMeter = gainSuperMeter(target.superMeter, 4);

          if (caster.isPlayer) {
            this.totalDamageDealt += dmg;
            this.comboCount += 1;
            this.comboResetTimer = 1.6;
            this.maxCombo = Math.max(this.maxCombo, this.comboCount);
          }
          this.shakeTrauma = Math.min(1, this.shakeTrauma + 0.32);
          audio.playHit('medium');
          this.spawnBurst(target.x, ARENA_GROUND_Y - 68, '#38bdf8', 14);
          this.slashEffects.push({
            x: target.x,
            y: ARENA_GROUND_Y - 68,
            facing: caster.facing,
            kind: 'thunder',
            color: '#38bdf8',
            timer: 0.28,
            duration: 0.28,
            scale: 1.2,
          });
          this.spawnDamagePopup(target.x, ARENA_GROUND_Y - 158, `-${dmg}`, '#67e8f9', true);
          this.spawnGroundDecal(target.x, 42, 'scorch', 'rgba(56, 189, 248, 0.45)', 2.0);
        }
      }
    } else if (fx.charId === 'P') {
      const progress = 1 - fx.timer / fx.duration;
      if (!fx.moonImpacted) {
        const dropProgress = clamp(progress / 0.62, 0, 1);
        fx.moonY = -86 + dropProgress * dropProgress * (ARENA_GROUND_Y - 58 + 86);
        if (dropProgress >= 1) {
          fx.moonImpacted = true;
          this.shakeTrauma = 1.0;
          this.hitstopTimer = 0.08;
          audio.playHit('heavy');
          const craterX = !target.isDead ? target.x : caster.x + caster.facing * 180;
          this.spawnGroundDecal(craterX, 175, 'crater', '#2dd4bf', 3.4);

          if (!target.isDead) {
            const dmg = SUPER_CONSTANTS.P_MOON_FIXED_DMG;
            target.hp = Math.max(0, target.hp - dmg);
            target.isDead = target.hp <= 0;
            target.state = target.isDead ? 'ko' : 'launch';
            target.stateTimer = target.isDead ? 99 : 0.85;
            target.stateDuration = target.stateTimer;
            target.vy = 360;
            target.airY = 12;
            target.vx = (target.x >= caster.x ? 1 : -1) * 160;
            target.hitFlash = 0.24;
            target.superMeter = gainSuperMeter(target.superMeter, METER_GAIN.DAMAGE_TAKEN * 2);
            if (caster.isPlayer) {
              this.totalDamageDealt += dmg;
              this.comboCount += 1;
              this.comboResetTimer = 1.8;
              this.maxCombo = Math.max(this.maxCombo, this.comboCount);
            }
            this.spawnBurst(target.x, ARENA_GROUND_Y - 52, '#2dd4bf', 22);
            this.spawnDamagePopup(target.x, ARENA_GROUND_Y - 160, `-${dmg}`, '#5eead4', true);
          }
        }
      }
    } else if (fx.charId === 'S') {
      const progress = 1 - fx.timer / fx.duration;
      fx.smashFistScale = 1.25 + Math.sin(Math.min(1, progress * 1.35) * Math.PI * 0.5) * 1.95;
      if (!fx.smashImpacted && progress >= 0.52) {
        fx.smashImpacted = true;
        caster.vy = -540;
        this.shakeTrauma = 1.0;
        this.hitstopTimer = 0.11;
        audio.playHit('heavy');
        const impactX = caster.x + caster.facing * 50;
        this.spawnGroundDecal(impactX, 205, 'crater', '#a3e635', 3.8);
        this.spawnBurst(impactX, ARENA_GROUND_Y - 14, '#fef08a', 20);
        this.spawnBurst(impactX, ARENA_GROUND_Y - 26, '#84cc16', 18);
        this.slashEffects.push({
          x: impactX,
          y: ARENA_GROUND_Y - 38,
          facing: caster.facing,
          kind: 'heavy_punch',
          color: '#a3e635',
          timer: 0.3,
          duration: 0.3,
          scale: 1.75,
        });
        if (!target.isDead && Math.abs(target.x - caster.x) <= 220) {
          const dmg = SUPER_CONSTANTS.S_ULTIMATE_SMASH_DMG;
          target.hp = Math.max(0, target.hp - dmg);
          target.isDead = target.hp <= 0;
          target.state = target.isDead ? 'ko' : 'launch';
          target.stateTimer = target.isDead ? 99 : 0.92;
          target.stateDuration = target.stateTimer;
          target.vy = 430;
          target.airY = 14;
          target.vx = caster.facing * 260;
          target.hitFlash = 0.28;
          target.superMeter = gainSuperMeter(target.superMeter, METER_GAIN.DAMAGE_TAKEN * 2);
          if (caster.isPlayer) {
            this.totalDamageDealt += dmg;
            this.comboCount += 1;
            this.comboResetTimer = 1.9;
            this.maxCombo = Math.max(this.maxCombo, this.comboCount);
          }
          this.spawnBurst(target.x, ARENA_GROUND_Y - 58, '#84cc16', 24);
          this.spawnDamagePopup(target.x, ARENA_GROUND_Y - 166, `-${dmg}`, '#bef264', true);
        }
      }
    } else if (fx.charId === 'K') {
      const progress = clamp(1 - fx.timer / fx.duration, 0, 1);
      if (!fx.brainPopped) {
        const riseT = smoothstep(clamp(progress / 0.28, 0, 1));
        caster.airY = riseT * 124 + Math.sin(progress * 48) * 2.5;
        caster.vy = 0;
        caster.vx = 0;
        const swellNorm = clamp(progress / 0.68, 0, 1);
        fx.brainScale = 0.78 + Math.pow(swellNorm, 1.45) * 2.75;
        this.shakeTrauma = Math.max(this.shakeTrauma, 0.14 + swellNorm * 0.56);

        if (Math.random() < dt * (8 + swellNorm * 16)) {
          this.spawnBurst(
            caster.x + (Math.random() - 0.5) * 26,
            ARENA_GROUND_Y - caster.airY - 138,
            Math.random() < 0.5 ? '#fb7185' : '#4ade80',
            1
          );
        }

        if (progress >= 0.68) {
          fx.brainPopped = true;
          this.shakeTrauma = 1.0;
          this.hitstopTimer = 0.08;
          audio.playHit('heavy');
          this.setCallout('KEEP STUDYING, FOOL!');
          this.spawnBurst(caster.x, ARENA_GROUND_Y - caster.airY - 140, '#4ade80', 24);
          this.spawnBurst(caster.x, ARENA_GROUND_Y - caster.airY - 140, '#fb7185', 10);

          if (!target.isDead && Math.abs(target.x - caster.x) <= SUPER_CONSTANTS.K_SLIME_RANGE) {
            const dmg = SUPER_CONSTANTS.K_BRAIN_SLIME_DMG;
            target.hp = Math.max(0, target.hp - dmg);
            target.isDead = target.hp <= 0;
            target.state = target.isDead ? 'ko' : 'launch';
            target.stateTimer = target.isDead ? 99 : 0.88;
            target.stateDuration = target.stateTimer;
            target.vy = 320;
            target.airY = Math.max(target.airY, 10);
            target.vx = caster.facing * 230;
            target.hitFlash = 0.45;
            target.superMeter = gainSuperMeter(target.superMeter, METER_GAIN.DAMAGE_TAKEN * 2);
            if (caster.isPlayer) {
              this.totalDamageDealt += dmg;
              this.comboCount += 1;
              this.comboResetTimer = 1.9;
              this.maxCombo = Math.max(this.maxCombo, this.comboCount);
            }
            this.spawnBurst(target.x, ARENA_GROUND_Y - target.airY - 68, '#4ade80', 26);
            this.spawnBurst(target.x, ARENA_GROUND_Y - target.airY - 68, '#bef264', 14);
            this.spawnGroundDecal(target.x, 150, 'scorch', 'rgba(74, 222, 128, 0.72)', 3.8);
            this.spawnDamagePopup(target.x, ARENA_GROUND_Y - 166, `-${dmg}`, '#4ade80', true);
          }
        }
      } else {
        const descendT = smoothstep(clamp((progress - 0.8) / 0.2, 0, 1));
        caster.airY = (1 - descendT) * 124;
        caster.vy = 0;
        caster.vx = 0;
        if (Math.random() < dt * 12 && !target.isDead) {
          this.spawnBurst(target.x + (Math.random() - 0.5) * 28, ARENA_GROUND_Y - target.airY - 68, '#4ade80', 1);
        }
      }
    } else if (fx.charId === 'L') {
      const progress = clamp(1 - fx.timer / fx.duration, 0, 1);
      caster.vx = 0;
      caster.vy = 0;

      if (progress >= 0.4 && progress <= 0.92) {
        const swarmNorm = clamp((progress - 0.4) / 0.48, 0, 1);
        const expectedHits = Math.min(
          SUPER_CONSTANTS.L_SWARM_HITS,
          Math.floor(swarmNorm * SUPER_CONSTANTS.L_SWARM_HITS) + 1
        );
        while ((fx.swarmHitsDone ?? 0) < expectedHits) {
          const hitIdx = (fx.swarmHitsDone ?? 0) + 1;
          fx.swarmHitsDone = hitIdx;

          if (!target.isDead && Math.abs(target.x - caster.x) <= SUPER_CONSTANTS.L_SWARM_RANGE) {
            const hitDmg = hitIdx === SUPER_CONSTANTS.L_SWARM_HITS ? 10 : 8;
            target.hp = Math.max(0, target.hp - hitDmg);
            target.isDead = target.hp <= 0;
            target.hitFlash = hitIdx === SUPER_CONSTANTS.L_SWARM_HITS ? 0.34 : 0.14;
            target.superMeter = gainSuperMeter(target.superMeter, 2);

            if (caster.isPlayer) {
              this.totalDamageDealt += hitDmg;
              this.comboCount += 1;
              this.comboResetTimer = 1.8;
              this.maxCombo = Math.max(this.maxCombo, this.comboCount);
            }

            if (hitIdx === 1) {
              this.setCallout('LADKIBAAZ!');
            }

            if (target.isDead) {
              target.state = 'ko';
              target.stateTimer = 99;
              target.stateDuration = 99;
              target.vy = 320;
              target.airY = Math.max(target.airY, 10);
              target.vx = caster.facing * 230;
            } else if (hitIdx === SUPER_CONSTANTS.L_SWARM_HITS) {
              target.state = 'launch';
              target.stateTimer = 0.78;
              target.stateDuration = 0.78;
              target.vy = 310;
              target.airY = Math.max(target.airY, 10);
              target.vx = caster.facing * 195;
            } else {
              target.state = hitIdx % 2 === 0 ? 'hit_heavy' : 'hit_light_stand';
              target.stateTimer = 0.24;
              target.stateDuration = 0.24;
              target.x = clamp(target.x + (hitIdx % 2 === 0 ? 4 : -4), ARENA_LEFT_BOUND, ARENA_RIGHT_BOUND);
            }

            this.shakeTrauma = Math.min(1, this.shakeTrauma + (hitIdx === SUPER_CONSTANTS.L_SWARM_HITS ? 0.55 : 0.24));
            this.spawnBurst(
              target.x + (Math.random() - 0.5) * 32,
              ARENA_GROUND_Y - target.airY - 68,
              hitIdx % 2 === 0 ? '#f43f5e' : '#facc15',
              11
            );
            this.slashEffects.push({
              x: target.x + (Math.random() - 0.5) * 28,
              y: ARENA_GROUND_Y - target.airY - 68 + (Math.random() - 0.5) * 26,
              facing: hitIdx % 2 === 0 ? 1 : -1,
              kind: hitIdx === SUPER_CONSTANTS.L_SWARM_HITS ? 'heavy_punch' : 'punch',
              color: hitIdx % 2 === 0 ? '#fb7185' : '#fef08a',
              timer: 0.22,
              duration: 0.22,
              scale: hitIdx === SUPER_CONSTANTS.L_SWARM_HITS ? 1.45 : 1.0,
            });
            this.spawnDamagePopup(
              target.x + ((hitIdx % 3) - 1) * 20,
              ARENA_GROUND_Y - target.airY - 142 - (hitIdx % 2) * 18,
              hitIdx === SUPER_CONSTANTS.L_SWARM_HITS ? `-${hitDmg} K.O. SMACK!` : `-${hitDmg}`,
              hitIdx % 2 === 0 ? '#fb7185' : '#fef08a',
              hitIdx === SUPER_CONSTANTS.L_SWARM_HITS
            );
          }
        }
      }
    }

    if (fx.timer <= 0) {
      if (fx.charId === 'K' || fx.charId === 'L') {
        caster.airY = 0;
        caster.vy = 0;
        caster.vx = 0;
      }
      this.activeSuper = null;
      if (caster.state === 'super_exec') {
        caster.state = 'idle';
      }
    }
  }

  private executeNinjaDashSlash(attacker: FighterActor, defender: FighterActor): void {
    audio.playNinjaSlash();
    this.slashEffects.push({
      x: attacker.x + attacker.facing * 26,
      y: ARENA_GROUND_Y - attacker.airY - 70,
      facing: attacker.facing,
      kind: 'ninja_slash',
      color: '#c084fc',
      timer: 0.24,
      duration: 0.24,
      scale: 1.25,
    });
    this.spawnBurst(attacker.x + attacker.facing * 28, ARENA_GROUND_Y - attacker.airY - 68, '#e879f9', 7);

    if (defender.isDead) return;
    if (
      Math.abs(defender.x - attacker.x) <= SUPER_CONSTANTS.M_NINJA_DASH_SLASH_RANGE &&
      Math.abs(defender.airY - attacker.airY) <= 105
    ) {
      const res = resolveNinjaDashSlash({
        attackerFacing: attacker.facing,
        defender,
        comboCount: attacker.isPlayer ? this.comboCount : 0,
      });
      if (defender.isPlayer) this.player = res.defender;
      else this.opponent = res.defender;

      if (res.outcome === 'blocked') {
        audio.playBlock();
        this.spawnBurst(defender.x, ARENA_GROUND_Y - 72, '#38bdf8', 7);
        this.spawnDamagePopup(defender.x, ARENA_GROUND_Y - 140, `-${res.damage}`, '#93c5fd', false);
      } else if (res.outcome === 'hit') {
        if (attacker.isPlayer) {
          this.totalDamageDealt += res.damage;
          this.comboCount += 1;
          this.comboResetTimer = 1.6;
          this.maxCombo = Math.max(this.maxCombo, this.comboCount);
        } else {
          this.comboCount = 0;
        }
        const updatedDef = defender.isPlayer ? this.player : this.opponent;
        updatedDef.superMeter = gainSuperMeter(updatedDef.superMeter, 6);
        this.shakeTrauma = Math.min(1, this.shakeTrauma + 0.22);
        this.hitstopTimer = 0.025;
        if (res.callout) this.setCallout(res.callout);
        this.spawnBurst(defender.x, ARENA_GROUND_Y - defender.airY - 68, '#e879f9', 12);
        this.spawnDamagePopup(defender.x, ARENA_GROUND_Y - defender.airY - 152, `-${res.damage}`, '#f0abfc', true);
      }
    }
  }

  private updateCommonFighterTimers(actor: FighterActor, dt: number): void {
    actor.hitFlash = Math.max(0, actor.hitFlash - dt);
    actor.invulnTimer = Math.max(0, actor.invulnTimer - dt);
    actor.parryWindowTimer = Math.max(0, actor.parryWindowTimer - dt);
    actor.voidStunTimer = Math.max(0, actor.voidStunTimer - dt);
    actor.animTime += dt;

    if (actor.state !== 'block_stand' && actor.state !== 'block_crouch') {
      actor.guardMeter = clamp(actor.guardMeter + 9 * dt, 0, 100);
    }
    actor.dizzyMeter = Math.max(0, actor.dizzyMeter - 6 * dt);
  }

  private updatePlayerFighter(dt: number): void {
    const p = this.player;
    const prof = CHARACTERS[p.charId];
    const voidBoost = p.voidBuffTimer > 0;
    const animeBoost = p.animeTimer > 0;
    const moveSpeedMult = animeBoost ? SUPER_CONSTANTS.M_ANIME_MOVE_SPEED_MULT : 1;

    this.updateCommonFighterTimers(p, dt);
    this.stepActorPhysics(p, dt);

    if (p.isDead || p.state === 'ko' || p.state === 'victory') return;

    if (p.voidStunTimer > 0) {
      p.vx = 0;
      return;
    }

    if (p.state === 'super_exec') {
      p.stateTimer -= dt;
      if (p.stateTimer <= 0) p.state = 'idle';
      return;
    }

    const lockedStates = [
      'intro',
      'hit_light_stand',
      'hit_light_crouch',
      'hit_heavy',
      'launch',
      'ground_bounce',
      'knockdown',
      'wakeup',
      'dizzy',
      'parry',
      'dodge_roll',
      'throw_whiff',
      'throw_exec',
      'throw_tech',
      'run_dash',
      'backdash',
      'turnaround',
      'look_up',
    ];
    if (lockedStates.includes(p.state)) {
      p.stateTimer -= dt;
      if (p.state === 'run_dash') {
        if (this.tryStartPlayerAttackOrThrow(voidBoost, animeBoost)) return;
      }
      if (p.stateTimer <= 0) {
        if (p.state === 'ground_bounce') {
          p.state = 'knockdown';
          p.stateTimer = 0.42;
          p.stateDuration = 0.42;
        } else if (p.state === 'knockdown') {
          p.state = 'wakeup';
          p.stateTimer = 0.28;
          p.stateDuration = 0.28;
          p.invulnTimer = 0.34;
        } else {
          p.state = 'idle';
        }
      }
      return;
    }

    if (p.state === 'attack' && p.activeMove) {
      const move = FIGHT_MOVES[p.activeMove];
      const timing = getScaledMoveTiming(move, prof.attackSpeedMult, voidBoost, animeBoost);
      p.stateTimer -= dt;
      const elapsed = timing.totalSec - p.stateTimer;

      if (!p.moveHitConnected && elapsed >= timing.startupSec && elapsed <= timing.startupSec + timing.activeSec) {
        if (p.activeMove === 'throw_start') {
          this.resolveActorThrow(p, this.opponent);
        } else {
          this.resolveActorAttack(p, this.opponent, p.activeMove, voidBoost, animeBoost);
        }
      }

      if (p.moveCancelable && this.tryStartPlayerAttackOrThrow(voidBoost, animeBoost, true)) {
        return;
      }

      if (p.stateTimer <= 0) {
        p.activeMove = null;
        p.moveCancelable = false;
        p.state = p.airY > 0 ? 'jump' : 'idle';
      }
      return;
    }

    const leftHeld = this.heldKeys.has('KeyA') || this.heldKeys.has('ArrowLeft');
    const rightHeld = this.heldKeys.has('KeyD') || this.heldKeys.has('ArrowRight');
    const upHeld = this.heldKeys.has('KeyW') || this.heldKeys.has('ArrowUp');
    const downHeld = this.heldKeys.has('KeyS') || this.heldKeys.has('ArrowDown');
    const blockHeld = this.heldKeys.has('KeyH');

    const moveX = (rightHeld ? 1 : 0) - (leftHeld ? 1 : 0);

    if (p.airY <= 0 && !this.opponent.isDead) {
      const desiredFacing: 1 | -1 = this.opponent.x >= p.x ? 1 : -1;
      if (desiredFacing !== p.facing) {
        p.facing = desiredFacing;
        p.state = 'turnaround';
        p.stateTimer = 0.06;
        p.stateDuration = 0.06;
        return;
      }
    }

    if ((this.justPressed.has('ShiftLeft') || this.justPressed.has('ShiftRight')) && p.airY <= 0) {
      p.state = 'dodge_roll';
      p.stateTimer = 0.3;
      p.stateDuration = 0.3;
      p.invulnTimer = 0.24;
      p.vx = (moveX !== 0 ? moveX : p.facing) * prof.dashSpeed * 0.92 * moveSpeedMult;
      audio.playDash();
      this.spawnBurst(p.x, ARENA_GROUND_Y - 8, animeBoost ? '#c084fc' : '#cbd5e1', 6);
      return;
    }

    if (this.justPressed.has('KeyH') && p.airY <= 0) {
      p.parryWindowTimer = 0.2;
    }

    if (this.justPressed.has('KeyT') && p.airY <= 0) {
      p.state = 'taunt';
      p.stateTimer = 0.52;
      p.stateDuration = 0.52;
      p.vx = 0;
      if (p.charId === 'M') {
        audio.playManuTaunt();
        this.setCallout('COME ON!');
        this.spawnDamagePopup(p.x, ARENA_GROUND_Y - 152, 'COME ON!', animeBoost ? '#e879f9' : prof.accentHex, false);
      } else if (p.charId === 'K') {
        audio.playPikuTaunt();
        this.setCallout('KEEP STUDYING, FOOL!');
        this.spawnDamagePopup(p.x, ARENA_GROUND_Y - 152, 'KEEP STUDYING, FOOL!', prof.accentHex, false);
      } else if (p.charId === 'L') {
        audio.playPinkuTaunt();
        this.setCallout('LADKIBAAZ!');
        this.spawnDamagePopup(p.x, ARENA_GROUND_Y - 152, 'LADKIBAAZ!', prof.accentHex, false);
      } else {
        audio.playTaunt();
        this.setCallout('TAUNT!');
        this.spawnDamagePopup(p.x, ARENA_GROUND_Y - 152, 'BRING IT!', prof.accentHex, false);
      }
      return;
    }

    if (this.tryStartPlayerAttackOrThrow(voidBoost, animeBoost)) {
      return;
    }

    if (p.airY > 0) {
      p.state = 'jump';
      p.jumpStage = getJumpStage(p.airY, p.vy, p.stateTimer, p.stateDuration);
      return;
    }

    if (upHeld) {
      p.state = 'jump';
      p.jumpStage = 'startup';
      p.vy = prof.jumpForce;
      p.vx = moveX * prof.walkSpeed * moveSpeedMult * 1.15;
      p.airY = 2;
      p.stateDuration = 0.55;
      p.stateTimer = 0.55;
      audio.playJump();
      this.spawnBurst(p.x, ARENA_GROUND_Y - 4, animeBoost ? '#c084fc' : '#cbd5e1', 5);
      return;
    }

    const oppThreatening =
      !this.opponent.isDead && this.opponent.state === 'attack' && Math.abs(this.opponent.x - p.x) < 165;
    const holdingBack = moveX === -p.facing;
    if (blockHeld || (holdingBack && oppThreatening)) {
      p.vx = 0;
      p.state = downHeld ? 'block_crouch' : 'block_stand';
      return;
    }

    if (downHeld) {
      p.vx = 0;
      p.state = 'crouch';
      return;
    }

    if (moveX !== 0) {
      const isFwd = moveX === p.facing;
      p.vx = moveX * prof.walkSpeed * moveSpeedMult * (isFwd ? 1 : 0.84);
      p.walkCycle += dt * (isFwd ? 4.2 : 3.6) * moveSpeedMult;
      p.state = isFwd ? 'walk_fwd' : 'walk_back';
      return;
    }

    p.vx = 0;
    p.state = 'idle';
  }

  private tryStartPlayerAttackOrThrow(voidBoost: boolean, animeBoost: boolean, onlyHigherCancel = false): boolean {
    const p = this.player;
    const downHeld = this.heldKeys.has('KeyS') || this.heldKeys.has('ArrowDown');

    let requested: FighterMoveId | null = null;
    if (p.airY > 0) {
      if (this.justPressed.has('KeyU') || this.justPressed.has('KeyJ')) requested = 'j_light';
      else if (this.justPressed.has('KeyI') || this.justPressed.has('KeyK')) requested = 'j_med';
      else if (this.justPressed.has('KeyO') || this.justPressed.has('KeyL')) requested = 'j_heavy';
    } else if (this.justPressed.has('KeyG')) {
      requested = 'throw_start';
    } else if (this.justPressed.has('KeyF')) {
      requested = 'overhead';
    } else if (downHeld) {
      if (this.justPressed.has('KeyU')) requested = 'clp';
      else if (this.justPressed.has('KeyI')) requested = 'cmp';
      else if (this.justPressed.has('KeyO')) requested = 'chp';
      else if (this.justPressed.has('KeyJ')) requested = 'clk';
      else if (this.justPressed.has('KeyK')) requested = 'cmk';
      else if (this.justPressed.has('KeyL')) requested = 'chk';
    } else {
      if (this.justPressed.has('KeyU')) requested = 'lp';
      else if (this.justPressed.has('KeyI')) requested = 'mp';
      else if (this.justPressed.has('KeyO')) requested = 'hp';
      else if (this.justPressed.has('KeyJ')) requested = 'lk';
      else if (this.justPressed.has('KeyK')) requested = 'mk';
      else if (this.justPressed.has('KeyL')) requested = 'hk';
    }

    if (!requested) return false;
    return this.startActorMove(p, requested, voidBoost, animeBoost, onlyHigherCancel);
  }

  private startActorMove(
    actor: FighterActor,
    moveId: FighterMoveId,
    voidBoost: boolean,
    animeBoost: boolean,
    onlyHigherCancel = false
  ): boolean {
    if (onlyHigherCancel && actor.activeMove) {
      const tier = (m: FighterMoveId) =>
        m.includes('l') && !m.includes('heavy') ? 1 : m.includes('m') ? 2 : 3;
      if (tier(moveId) <= tier(actor.activeMove)) return false;
    }

    const prof = CHARACTERS[actor.charId];
    const move = FIGHT_MOVES[moveId];
    const timing = getScaledMoveTiming(move, prof.attackSpeedMult, voidBoost, animeBoost);
    actor.state = 'attack';
    actor.activeMove = moveId;
    actor.moveHitConnected = false;
    actor.moveCancelable = false;
    actor.stateDuration = timing.totalSec;
    actor.stateTimer = timing.totalSec;
    if (actor.airY <= 0) {
      actor.vx = moveId === 'overhead' || move.isHeavy ? actor.facing * 92 : actor.facing * 35;
    }
    this.spawnMoveSlash(actor, moveId);
    if (voidBoost || animeBoost) {
      this.slashEffects.push({
        x: actor.x + actor.facing * 32,
        y: ARENA_GROUND_Y - actor.airY - 72,
        facing: actor.facing,
        kind: 'void',
        color: '#c084fc',
        timer: 0.24,
        duration: 0.24,
        scale: 1.15,
      });
    }
    audio.playStrike(move.isHeavy ? 'heavy' : move.damage >= 22 ? 'medium' : 'light');
    return true;
  }

  private resolveActorAttack(
    attacker: FighterActor,
    defender: FighterActor,
    moveId: FighterMoveId,
    voidBoost: boolean,
    animeBoost: boolean
  ): void {
    if (defender.isDead) return;
    const prof = CHARACTERS[attacker.charId];
    const move = FIGHT_MOVES[moveId];
    const dx = defender.x - attacker.x;
    const inRange = move.crossUp
      ? Math.abs(dx) <= move.rangeX
      : dx * attacker.facing >= -26 && Math.abs(dx) <= move.rangeX;
    const yOk = Math.abs(defender.airY - attacker.airY) <= (moveId === 'chp' ? 145 : 95);
    if (!inRange || !yOk) return;

    const res = resolveStrike({
      attackerDamageMult: prof.damageMult,
      attackerFacing: attacker.facing,
      moveId,
      defender,
      voidBoost,
      animeBoost,
      comboCount: attacker.isPlayer ? this.comboCount : 0,
    });

    if (defender.isPlayer) this.player = res.defender;
    else this.opponent = res.defender;

    if (res.outcome === 'whiff') return;

    attacker.moveHitConnected = true;
    attacker.moveCancelable = res.outcome === 'hit' || res.outcome === 'blocked';
    const updatedDef = defender.isPlayer ? this.player : this.opponent;

    if (attacker.isPlayer) {
      this.totalDamageDealt += res.damage;
    }

    const attackerCharging = !voidBoost && !animeBoost;

    if (res.outcome === 'parried') {
      audio.playParry();
      updatedDef.superMeter = gainSuperMeter(updatedDef.superMeter, METER_GAIN.PARRY_DEFENDER);
      this.hitstopTimer = 0.08;
      this.setCallout('PARRY!');
      this.spawnBurst(updatedDef.x, ARENA_GROUND_Y - 78, '#67e8f9', 14);
      this.slashEffects.push({
        x: updatedDef.x,
        y: ARENA_GROUND_Y - 78,
        facing: -attacker.facing as 1 | -1,
        kind: 'parry',
        color: '#67e8f9',
        timer: 0.26,
        duration: 0.26,
        scale: 1.0,
      });
      this.spawnDamagePopup(updatedDef.x, ARENA_GROUND_Y - 150, 'PARRY!', '#67e8f9', true);
      attacker.state = 'hit_light_stand';
      attacker.stateTimer = 0.34;
      attacker.stateDuration = 0.34;
      attacker.activeMove = null;
      attacker.moveCancelable = false;
    } else if (res.outcome === 'guard_break') {
      audio.playGuardBreak();
      if (attackerCharging) {
        attacker.superMeter = gainSuperMeter(attacker.superMeter, METER_GAIN.HIT_HEAVY);
      }
      this.hitstopTimer = 0.09;
      this.shakeTrauma = 0.7;
      this.setCallout('GUARD BREAK!');
      this.spawnBurst(updatedDef.x, ARENA_GROUND_Y - 74, '#facc15', 18);
      this.spawnDamagePopup(updatedDef.x, ARENA_GROUND_Y - 158, 'GUARD BREAK!', '#facc15', true);
    } else if (res.outcome === 'blocked') {
      audio.playBlock();
      if (attackerCharging) {
        attacker.superMeter = gainSuperMeter(attacker.superMeter, METER_GAIN.BLOCK_ATTACKER);
      }
      updatedDef.superMeter = gainSuperMeter(updatedDef.superMeter, METER_GAIN.BLOCK_DEFENDER);
      this.hitstopTimer = 0.03;
      this.setCallout('BLOCKED');
      this.spawnBurst(updatedDef.x, ARENA_GROUND_Y - 72, '#38bdf8', 7);
      this.slashEffects.push({
        x: updatedDef.x - attacker.facing * 12,
        y: ARENA_GROUND_Y - 72,
        facing: -attacker.facing as 1 | -1,
        kind: 'guard',
        color: '#38bdf8',
        timer: 0.18,
        duration: 0.18,
        scale: 1.0,
      });
      this.spawnDamagePopup(updatedDef.x, ARENA_GROUND_Y - 142, `-${res.damage}`, '#93c5fd', false);
    } else {
      if (attacker.isPlayer) {
        this.comboCount += 1;
        this.comboResetTimer = 1.6;
        this.maxCombo = Math.max(this.maxCombo, this.comboCount);
      } else {
        this.comboCount = 0;
      }

      if (attackerCharging) {
        const gain = move.isHeavy
          ? METER_GAIN.HIT_HEAVY
          : move.damage >= 22
          ? METER_GAIN.HIT_MED
          : METER_GAIN.HIT_LIGHT;
        attacker.superMeter = gainSuperMeter(attacker.superMeter, gain);
      }
      updatedDef.superMeter = gainSuperMeter(updatedDef.superMeter, METER_GAIN.DAMAGE_TAKEN);

      this.hitstopTimer = move.isHeavy ? 0.072 : 0.038;
      this.shakeTrauma = Math.min(1, this.shakeTrauma + (move.isHeavy ? 0.48 : 0.2));
      audio.playHit(move.isHeavy ? 'heavy' : move.damage >= 22 ? 'medium' : 'light');
      if (res.callout) this.setCallout(res.callout);
      this.spawnBurst(
        updatedDef.x,
        ARENA_GROUND_Y - updatedDef.airY - 68,
        voidBoost || animeBoost ? '#c084fc' : move.isHeavy ? '#facc15' : '#fef08a',
        move.isHeavy ? 15 : 9
      );
      this.spawnDamagePopup(
        updatedDef.x,
        ARENA_GROUND_Y - updatedDef.airY - 148,
        `-${res.damage}`,
        voidBoost || animeBoost ? '#e879f9' : attacker.isPlayer ? '#fef08a' : '#f87171',
        Boolean(move.isHeavy)
      );
      if (move.isSweep || move.knockdown) {
        this.spawnGroundDecal(updatedDef.x, 48, 'skid', 'rgba(15, 23, 42, 0.7)', 1.8);
      }
    }
  }

  private resolveActorThrow(attacker: FighterActor, defender: FighterActor): void {
    const prof = CHARACTERS[attacker.charId];
    if (defender.isDead || Math.abs(defender.x - attacker.x) > FIGHT_MOVES.throw_start.rangeX) {
      attacker.moveHitConnected = true;
      attacker.state = 'throw_whiff';
      attacker.stateTimer = 0.28;
      attacker.stateDuration = 0.28;
      attacker.activeMove = null;
      return;
    }

    const res = resolveThrowAttempt({
      attackerFacing: attacker.facing,
      attackerDamageMult: prof.damageMult,
      defender,
    });
    if (defender.isPlayer) this.player = res.defender;
    else this.opponent = res.defender;

    if (res.outcome === 'teched') {
      attacker.moveHitConnected = true;
      attacker.state = 'throw_tech';
      attacker.stateTimer = 0.34;
      attacker.stateDuration = 0.34;
      attacker.vx = -attacker.facing * 240;
      attacker.activeMove = null;
      audio.playParry();
      this.setCallout('THROW TECH!');
      this.spawnBurst((attacker.x + defender.x) / 2, ARENA_GROUND_Y - 72, '#38bdf8', 14);
      this.spawnDamagePopup((attacker.x + defender.x) / 2, ARENA_GROUND_Y - 152, 'TECH!', '#67e8f9', true);
    } else if (res.outcome === 'thrown') {
      attacker.moveHitConnected = true;
      attacker.state = 'throw_exec';
      attacker.stateTimer = 0.38;
      attacker.stateDuration = 0.38;
      attacker.activeMove = null;
      attacker.superMeter = gainSuperMeter(attacker.superMeter, METER_GAIN.THROW);
      const updatedDef = defender.isPlayer ? this.player : this.opponent;
      updatedDef.superMeter = gainSuperMeter(updatedDef.superMeter, METER_GAIN.DAMAGE_TAKEN);

      if (attacker.isPlayer) {
        this.totalDamageDealt += res.damage;
        this.comboCount += 1;
        this.comboResetTimer = 1.6;
        this.maxCombo = Math.max(this.maxCombo, this.comboCount);
      } else {
        this.comboCount = 0;
      }
      this.shakeTrauma = 0.55;
      audio.playThrow();
      this.setCallout('THROW!');
      this.spawnBurst(defender.x, ARENA_GROUND_Y - 66, '#facc15', 16);
      this.spawnDamagePopup(
        defender.x,
        ARENA_GROUND_Y - 152,
        `-${res.damage}`,
        attacker.isPlayer ? '#facc15' : '#f87171',
        true
      );
    }
  }

  private updateOpponentFighter(dt: number): void {
    const e = this.opponent;
    const p = this.player;
    const prof = CHARACTERS[e.charId];
    const diff = DIFFICULTY_PROFILES[this.difficulty];
    const voidBoost = e.voidBuffTimer > 0;
    const animeBoost = e.animeTimer > 0;
    const moveSpeedMult = animeBoost ? SUPER_CONSTANTS.M_ANIME_MOVE_SPEED_MULT : 1;

    this.updateCommonFighterTimers(e, dt);
    e.aiBurstCooldown = Math.max(0, e.aiBurstCooldown - dt);
    e.aiJumpCooldown = Math.max(0, e.aiJumpCooldown - dt);
    this.stepActorPhysics(e, dt);

    if (e.isDead || e.state === 'ko' || e.state === 'victory') return;

    if (e.voidStunTimer > 0) {
      e.vx = 0;
      return;
    }

    if (e.state === 'super_exec') {
      e.stateTimer -= dt;
      if (e.stateTimer <= 0) e.state = 'idle';
      return;
    }

    const lockedStates = [
      'intro',
      'hit_light_stand',
      'hit_light_crouch',
      'hit_heavy',
      'launch',
      'ground_bounce',
      'knockdown',
      'wakeup',
      'dizzy',
      'parry',
      'dodge_roll',
      'throw_whiff',
      'throw_exec',
      'throw_tech',
      'run_dash',
      'backdash',
      'turnaround',
      'look_up',
    ];
    if (lockedStates.includes(e.state)) {
      e.stateTimer -= dt;
      if (e.stateTimer <= 0) {
        if (e.state === 'ground_bounce') {
          e.state = 'knockdown';
          e.stateTimer = 0.42;
          e.stateDuration = 0.42;
        } else if (e.state === 'knockdown') {
          e.state = 'wakeup';
          e.stateTimer = 0.28;
          e.stateDuration = 0.28;
          e.invulnTimer = 0.34;
          e.vx = -e.facing * 100;
        } else {
          e.state = 'idle';
        }
      }
      return;
    }

    if (e.state === 'attack' && e.activeMove) {
      const move = FIGHT_MOVES[e.activeMove];
      const timing = getScaledMoveTiming(move, prof.attackSpeedMult, voidBoost, animeBoost);
      e.stateTimer -= dt;
      const elapsed = timing.totalSec - e.stateTimer;
      if (!e.moveHitConnected && elapsed >= timing.startupSec && elapsed <= timing.startupSec + timing.activeSec) {
        if (e.activeMove === 'throw_start') {
          this.resolveActorThrow(e, p);
        } else {
          this.resolveActorAttack(e, p, e.activeMove, voidBoost, animeBoost);
        }
      }

      // Combo cancel chain on higher difficulties (evaluate once per connected hit)
      if (e.moveCancelable) {
        e.moveCancelable = false;
        if (!p.isDead && Math.abs(p.x - e.x) <= 110 && Math.random() < diff.comboChainChance) {
          const followUp: FighterMoveId | null =
            e.activeMove === 'lp' || e.activeMove === 'clp' || e.activeMove === 'lk' || e.activeMove === 'clk'
              ? Math.random() < 0.55
                ? 'mp'
                : 'cmk'
              : e.activeMove === 'mp' || e.activeMove === 'mk' || e.activeMove === 'cmp' || e.activeMove === 'cmk'
              ? Math.random() < 0.5
                ? 'hk'
                : 'chk'
              : null;
          if (followUp && this.startActorMove(e, followUp, voidBoost, animeBoost, true)) {
            return;
          }
        }
      }

      if (e.stateTimer <= 0) {
        e.activeMove = null;
        e.moveCancelable = false;
        e.state = e.airY > 0 ? 'jump' : 'idle';
      }
      return;
    }

    if (e.airY > 0) {
      e.state = 'jump';
      e.jumpStage = getJumpStage(e.airY, e.vy, e.stateTimer, e.stateDuration);
      if (!e.activeMove && e.vy < 120 && Math.abs(p.x - e.x) < 115 && Math.random() < 0.45) {
        const airMove: FighterMoveId = Math.random() < 0.5 ? 'j_med' : 'j_heavy';
        this.startActorMove(e, airMove, voidBoost, animeBoost);
      }
      return;
    }

    e.facing = p.x >= e.x ? 1 : -1;
    const dist = Math.abs(p.x - e.x);
    e.aiThinkTimer -= dt;

    // 1. Throw-tech defense on Hard/Moderate
    if (p.state === 'attack' && p.activeMove === 'throw_start' && dist < 86 && e.aiThinkTimer <= 0) {
      if (Math.random() < diff.throwTechChance) {
        this.startActorMove(e, 'throw_start', voidBoost, animeBoost);
        e.aiThinkTimer = diff.reactionMinSec;
        return;
      }
    }

    // 2. Reactive Guard / Parry defense
    if (p.state === 'attack' && dist < 138 && e.aiThinkTimer <= 0) {
      const pMove = p.activeMove ? FIGHT_MOVES[p.activeMove] : null;
      if (pMove && pMove.isHeavy && Math.random() < diff.parryChance) {
        e.parryWindowTimer = 0.2;
        e.vx = 0;
        e.state = 'block_stand';
        e.aiThinkTimer = 0.22;
        return;
      }
      if (Math.random() < diff.blockChance) {
        const needsLow = pMove?.hitHeight === 'low';
        const accurate = Math.random() < diff.crouchBlockAccuracy;
        const chooseCrouch = accurate ? needsLow : Math.random() < 0.35;
        e.vx = 0;
        e.state = chooseCrouch ? 'block_crouch' : 'block_stand';
        e.aiThinkTimer = diff.reactionMinSec + Math.random() * (diff.reactionMaxSec - diff.reactionMinSec);
        return;
      }
    }

    // 3. Anti-Air uppercut when player jumps in
    if (p.airY > 30 && dist < 110 && e.aiThinkTimer <= 0 && e.aiBurstCooldown <= 0) {
      if (Math.random() < diff.antiAirChance) {
        this.startActorMove(e, 'chp', voidBoost, animeBoost);
        e.aiBurstCooldown = diff.attackCooldownSec;
        e.aiThinkTimer = diff.reactionMaxSec;
        return;
      }
    }

    // 4. Super Activation when meter hits 100%
    if (e.superMeter >= 100 && !this.activeSuper && e.aiThinkTimer <= 0) {
      const effectiveRange =
        e.charId === 'L' ? 420 : e.charId === 'K' ? 360 : e.charId === 'P' ? 320 : e.charId === 'M' ? 280 : 175;
      if (dist <= effectiveRange && Math.random() < diff.superEagerness) {
        if (this.tryTriggerActorSuper(e, p)) return;
      }
    }

    // 5. Spacing, dashes & jump-ins
    const desiredDist = e.charId === 'S' ? 84 : e.charId === 'J' || e.charId === 'M' ? 72 : 80;
    if (dist > 170 && e.aiThinkTimer <= 0 && Math.random() < diff.dashAggression * 0.45) {
      this.triggerDirectionalDash(e, e.facing);
      e.aiThinkTimer = 0.3;
      return;
    }

    if (dist > 145 && dist < 260 && e.aiJumpCooldown <= 0 && e.aiThinkTimer <= 0 && Math.random() < diff.jumpChance * 0.35) {
      e.state = 'jump';
      e.jumpStage = 'startup';
      e.vy = prof.jumpForce;
      e.vx = e.facing * prof.walkSpeed * moveSpeedMult * 1.18;
      e.airY = 2;
      e.stateDuration = 0.55;
      e.stateTimer = 0.55;
      e.aiJumpCooldown = 2.6;
      audio.playJump();
      return;
    }

    if (dist > desiredDist + 18) {
      e.vx = e.facing * prof.walkSpeed * moveSpeedMult;
      e.walkCycle += dt * 3.6 * moveSpeedMult;
      e.state = 'walk_fwd';
    } else if (dist < 44) {
      if (e.aiThinkTimer <= 0 && Math.random() < diff.dashAggression * 0.25) {
        this.triggerDirectionalDash(e, (-e.facing) as 1 | -1);
        e.aiThinkTimer = 0.28;
        return;
      }
      e.vx = -e.facing * prof.walkSpeed * moveSpeedMult * 0.78;
      e.walkCycle += dt * 3.1 * moveSpeedMult;
      e.state = 'walk_back';
    } else {
      e.vx = 0;
      e.state = 'idle';
    }

    // 6. Attack selection
    if (dist <= 114 && e.aiThinkTimer <= 0 && e.aiBurstCooldown <= 0) {
      const playerGuarding = p.state === 'block_stand' || p.state === 'block_crouch';
      let pool: FighterMoveId[];
      if (dist <= 70 && playerGuarding && this.difficulty !== 'easy') {
        pool = p.state === 'block_crouch' ? ['throw_start', 'overhead', 'lp'] : ['throw_start', 'chk', 'clk'];
      } else if (dist < 78) {
        pool = this.difficulty === 'easy' ? ['lp', 'lk', 'mp'] : ['lp', 'clp', 'clk', 'mp', 'chk'];
      } else {
        pool = this.difficulty === 'easy' ? ['mk', 'mp', 'hp'] : ['mk', 'cmk', 'hp', 'overhead', 'hk'];
      }

      const chosen = pool[Math.floor(Math.random() * pool.length)];
      this.startActorMove(e, chosen, voidBoost, animeBoost);
      e.aiBurstCooldown = diff.attackCooldownSec * (voidBoost || animeBoost ? 0.65 : 1);
      e.aiThinkTimer = diff.reactionMinSec + Math.random() * (diff.reactionMaxSec - diff.reactionMinSec);
    }
  }

  private stepActorPhysics(actor: FighterActor, dt: number): void {
    actor.x = clamp(actor.x + actor.vx * dt, ARENA_LEFT_BOUND, ARENA_RIGHT_BOUND);

    if (actor.airY > 0 || actor.vy > 0) {
      actor.airY += actor.vy * dt;
      actor.vy -= GRAVITY * dt;

      if (actor.airY <= 0) {
        actor.airY = 0;
        actor.vy = 0;
        if (actor.state === 'launch') {
          actor.state = 'ground_bounce';
          actor.stateTimer = 0.14;
          actor.stateDuration = 0.14;
          actor.vx *= 0.45;
          audio.playKnockdown();
          this.spawnBurst(actor.x, ARENA_GROUND_Y - 4, '#cbd5e1', 8);
          this.spawnGroundDecal(actor.x, 42, 'skid', 'rgba(15, 23, 42, 0.72)', 2.0);
        } else if (actor.state === 'ko') {
          actor.vx = 0;
          audio.playKnockdown();
          this.spawnBurst(actor.x, ARENA_GROUND_Y - 4, '#ef4444', 12);
          this.spawnGroundDecal(actor.x, 52, 'skid', 'rgba(15, 23, 42, 0.78)', 3.0);
        } else if (actor.state === 'jump') {
          actor.state = 'idle';
          actor.jumpStage = 'landing';
          actor.vx = 0;
          audio.playLand();
          this.spawnBurst(actor.x, ARENA_GROUND_Y - 3, '#cbd5e1', 5);
        }
      }
    } else if (
      actor.state !== 'walk_fwd' &&
      actor.state !== 'walk_back' &&
      actor.state !== 'run_dash' &&
      actor.state !== 'backdash' &&
      actor.state !== 'dodge_roll'
    ) {
      actor.vx *= Math.pow(0.008, dt);
    }
  }

  private resolvePushboxes(): void {
    const minGap = 44;
    if (this.player.isDead || this.opponent.isDead || this.player.airY > 24 || this.opponent.airY > 24) return;
    const dx = this.opponent.x - this.player.x;
    if (Math.abs(dx) < minGap) {
      const push = (minGap - Math.abs(dx)) * 0.5;
      const dir = dx >= 0 ? 1 : -1;
      this.player.x = clamp(this.player.x - dir * push, ARENA_LEFT_BOUND, ARENA_RIGHT_BOUND);
      this.opponent.x = clamp(this.opponent.x + dir * push, ARENA_LEFT_BOUND, ARENA_RIGHT_BOUND);
    }
  }

  private emitHud(force: boolean): void {
    const pProf = CHARACTERS[this.selectedCharacter];
    const oProf = CHARACTERS[this.opponentCharacter];
    const pActiveName =
      this.player.animeTimer > 0
        ? `ANIME MODE ${Math.max(0, this.player.animeTimer).toFixed(1)}s`
        : this.activeSuper?.owner === 'player'
        ? this.activeSuper.name
        : null;
    const oActiveName =
      this.opponent.animeTimer > 0
        ? `ANIME MODE ${Math.max(0, this.opponent.animeTimer).toFixed(1)}s`
        : this.activeSuper?.owner === 'opponent'
        ? this.activeSuper.name
        : null;

    const snapshot: HudSnapshot = {
      gameState: this.gameState,
      roundPhase: this.roundPhase,
      roundNumber: this.roundNumber,
      roundWinsNeeded: ROUNDS_TO_WIN,
      selectedCharacter: this.selectedCharacter,
      opponentCharacter: this.opponentCharacter,
      difficulty: this.difficulty,
      playerHp: Math.round(this.player.hp),
      playerTrailingHp: Math.round(this.player.trailingHp),
      playerMaxHp: this.player.maxHp,
      playerGuard: Math.round(this.player.guardMeter),
      playerDizzy: Math.round(this.player.dizzyMeter),
      playerSuperMeter: Math.round(this.player.superMeter),
      playerSuperReady: this.player.superMeter >= 100 && !this.activeSuper && this.roundPhase === 'live',
      playerSuperName: pProf.superName,
      playerSuperActiveName: pActiveName,
      playerState: this.player.state,
      playerWins: this.playerWins,
      opponentHp: Math.round(this.opponent.hp),
      opponentTrailingHp: Math.round(this.opponent.trailingHp),
      opponentMaxHp: this.opponent.maxHp,
      opponentGuard: Math.round(this.opponent.guardMeter),
      opponentDizzy: Math.round(this.opponent.dizzyMeter),
      opponentSuperMeter: Math.round(this.opponent.superMeter),
      opponentSuperName: oProf.superName,
      opponentSuperActiveName: oActiveName,
      opponentState: this.opponent.state,
      opponentWins: this.opponentWins,
      comboCount: this.comboCount,
      maxCombo: this.maxCombo,
      totalDamageDealt: this.totalDamageDealt,
      lastCallout: this.lastCallout,
      matchTimerSec: Math.ceil(this.matchTimerSec),
      alertBanner: this.alertBanner,
      muted: audio.isMuted(),
      outcome: this.outcome,
      defeatReason: this.defeatReason,
      elapsedSeconds: Math.round(this.runElapsedSeconds),
      score: this.finalScore,
      bestScore: this.bestScore,
    };

    const sig = JSON.stringify(snapshot);
    if (force || sig !== this.lastHudSignature) {
      this.lastHudSignature = sig;
      this.onHudChange(snapshot);
    }
  }

  // ==================== 2.5D PIXEL PARALLAX RENDERER ====================

  private render(): void {
    const ctx = this.ctx;
    ctx.save();

    if (this.shakeTrauma > 0) {
      const mag = this.shakeTrauma * this.shakeTrauma * 7;
      ctx.translate(
        Math.round((Math.random() - 0.5) * mag * 2),
        Math.round((Math.random() - 0.5) * mag * 2)
      );
    }

    if (this.gameState === 'title') {
      const computeFadeAlpha = (timer: number): number => {
        if (timer <= 0) return 0;
        const p = 1 - clamp(timer / this.titleFadeDuration, 0, 1);
        return (p < 0.5 ? smoothstep(p * 2) : smoothstep((1 - p) * 2)) * 0.92;
      };
      renderSplitVsTitleScreen(ctx, {
        leftChar: this.titleLeftChar,
        rightChar: this.titleRightChar,
        leftFadeAlpha: computeFadeAlpha(this.titleLeftFadeTimer),
        rightFadeAlpha: computeFadeAlpha(this.titleRightFadeTimer),
        time: this.elapsedTotal,
      });
      ctx.restore();
      return;
    }

    // Smooth zoom focus onto Pinku during Phase 1 of LADKIBAAZ CALL, then pull out for 10-girl swarm
    let pinkuZoomActive = false;
    if (this.activeSuper?.charId === 'L') {
      const caster = this.activeSuper.owner === 'player' ? this.player : this.opponent;
      const lProg = clamp(1 - this.activeSuper.timer / this.activeSuper.duration, 0, 1);
      const zoomIn = smoothstep(clamp(lProg / 0.14, 0, 1));
      const zoomOut = 1 - smoothstep(clamp((lProg - 0.34) / 0.1, 0, 1));
      const zoom = 1 + 0.54 * zoomIn * zoomOut;
      if (zoom > 1.005) {
        pinkuZoomActive = true;
        ctx.save();
        const focusX = clamp(caster.x, 190, VIRTUAL_WIDTH - 190);
        const focusY = ARENA_GROUND_Y - 96;
        ctx.translate(VIRTUAL_WIDTH / 2, VIRTUAL_HEIGHT / 2);
        ctx.scale(zoom, zoom);
        ctx.translate(-focusX, -focusY);
      }
    }

    // Clean Jungle Highway 1v1 fighting stage
    this.renderJungleBackdrop(ctx);
    this.renderJungleRoad(ctx);
    renderArenaEnvironmentDetails(ctx, this.scrollX, ROAD_TOP, ROAD_BOTTOM, this.elapsedTotal);
    this.renderFightArena(ctx);
    this.renderParticles(ctx);

    if (pinkuZoomActive) {
      ctx.restore();
    }

    // Screen-space cinema letterbox bars during Pinku's LADKIBAAZ CALL
    if (this.activeSuper?.charId === 'L') {
      ctx.save();
      ctx.fillStyle = '#04060a';
      ctx.fillRect(0, 0, VIRTUAL_WIDTH, 38);
      ctx.fillRect(0, VIRTUAL_HEIGHT - 38, VIRTUAL_WIDTH, 38);
      ctx.fillStyle = 'rgba(239, 68, 68, 0.75)';
      ctx.fillRect(0, 38, VIRTUAL_WIDTH, 2);
      ctx.fillRect(0, VIRTUAL_HEIGHT - 40, VIRTUAL_WIDTH, 2);
      ctx.restore();
    }

    if (
      !(
        this.activeSuper &&
        (this.activeSuper.charId === 'N' || this.activeSuper.charId === 'K' || this.activeSuper.charId === 'L')
      )
    ) {
      this.renderJungleForeground(ctx);
    }

    // Center "ROUND 1 / FIGHT! / K.O.!" arcade splash announcement
    if (this.fightSplashText && this.fightSplashTimer > 0) {
      const dur = Math.max(0.1, this.fightSplashDuration);
      const t = 1 - this.fightSplashTimer / dur;
      const alpha = t < 0.72 ? 1 : clamp((1 - t) / 0.28, 0, 1);
      const scale = t < 0.16 ? 1.45 - (t / 0.16) * 0.45 : 1 + t * 0.08;
      ctx.save();
      ctx.translate(VIRTUAL_WIDTH / 2, 224);
      ctx.scale(scale, scale);
      ctx.globalAlpha = alpha;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = 'bold 52px Silkscreen, monospace';
      ctx.fillStyle = '#090b10';
      ctx.fillText(this.fightSplashText, 4, 4);
      ctx.strokeStyle = '#7c2d12';
      ctx.lineWidth = 6;
      ctx.strokeText(this.fightSplashText, 0, 0);
      ctx.fillStyle = '#facc15';
      ctx.fillText(this.fightSplashText, 0, 0);
      ctx.restore();
    }

    ctx.restore();
  }

  private renderJungleBackdrop(ctx: CanvasRenderingContext2D): void {
    ctx.fillStyle = '#070e18';
    ctx.fillRect(-320, -160, VIRTUAL_WIDTH + 640, ROAD_TOP + 170);

    const canopyImg = spriteAtlas.get('jungle_canopy');
    if (canopyImg) {
      const tileW = canopyImg.naturalWidth;
      const ox = Math.floor(this.scrollX * 0.45) % tileW;
      const canopyY = -76;
      ctx.drawImage(canopyImg, -ox - tileW, canopyY);
      ctx.drawImage(canopyImg, -ox, canopyY);
      ctx.drawImage(canopyImg, -ox + tileW, canopyY);

      for (let i = 0; i < 18; i++) {
        const fx =
          ((i * 97 - Math.floor(this.scrollX * 0.58) + Math.sin(this.elapsedTotal * 1.4 + i) * 14) %
            VIRTUAL_WIDTH +
            VIRTUAL_WIDTH) %
          VIRTUAL_WIDTH;
        const fy = 48 + ((i * 43) % 210) + Math.cos(this.elapsedTotal * 1.8 + i * 2) * 8;
        const pulse = 0.45 + 0.55 * Math.abs(Math.sin(this.elapsedTotal * 2.6 + i));
        ctx.fillStyle = `rgba(163, 230, 53, ${pulse * 0.35})`;
        ctx.fillRect(Math.round(fx - 2), Math.round(fy - 2), 5, 5);
        ctx.fillStyle = `rgba(217, 249, 157, ${pulse})`;
        ctx.fillRect(Math.round(fx), Math.round(fy), 2, 2);
      }
      return;
    }

    ctx.fillStyle = '#0d1536';
    ctx.fillRect(-320, -120, VIRTUAL_WIDTH + 640, ROAD_TOP + 120);
  }

  private renderJungleRoad(ctx: CanvasRenderingContext2D): void {
    const startX = -320;
    const spanW = VIRTUAL_WIDTH + 640;

    const roadGrad = ctx.createLinearGradient(0, ROAD_TOP, 0, ROAD_BOTTOM);
    roadGrad.addColorStop(0, '#272d3c');
    roadGrad.addColorStop(0.42, '#333b4d');
    roadGrad.addColorStop(0.56, '#363f52');
    roadGrad.addColorStop(1, '#232836');
    ctx.fillStyle = roadGrad;
    ctx.fillRect(startX, ROAD_TOP, spanW, ROAD_BOTTOM - ROAD_TOP);

    ctx.fillStyle = 'rgba(13, 18, 30, 0.25)';
    ctx.fillRect(startX, ROAD_TOP + 26, spanW, 14);
    ctx.fillRect(startX, ROAD_TOP + 54, spanW, 12);
    ctx.fillRect(startX, ROAD_BOTTOM - 58, spanW, 14);
    ctx.fillRect(startX, ROAD_BOTTOM - 32, spanW, 12);

    const speckOffset = Math.floor(this.scrollX) % 96;
    ctx.fillStyle = 'rgba(186, 230, 253, 0.045)';
    for (let x = -speckOffset - 288; x < VIRTUAL_WIDTH + 360; x += 48) {
      ctx.fillRect(x + 6, ROAD_TOP + 22, 10, 1);
      ctx.fillRect(x + 26, ROAD_TOP + 68, 12, 1);
      ctx.fillRect(x + 14, ROAD_TOP + 114, 9, 1);
      ctx.fillRect(x + 34, ROAD_TOP + 148, 14, 1);
    }

    ctx.fillStyle = '#242c37';
    ctx.fillRect(startX, ROAD_TOP, spanW, 5);
    ctx.fillStyle = '#111622';
    ctx.fillRect(startX, ROAD_TOP + 5, spanW, 2);
    ctx.fillStyle = '#0c1018';
    ctx.fillRect(startX, ROAD_BOTTOM - 6, spanW, 8);
    ctx.fillStyle = '#070d10';
    ctx.fillRect(startX, ROAD_BOTTOM + 2, spanW, VIRTUAL_HEIGHT - ROAD_BOTTOM + 160);

    const dashOffset = Math.floor(this.scrollX) % 96;
    const midY = Math.round((ROAD_TOP + ROAD_BOTTOM) / 2);
    for (let x = -dashOffset - 288; x < VIRTUAL_WIDTH + 360; x += 96) {
      ctx.fillStyle = 'rgba(15, 23, 42, 0.45)';
      ctx.fillRect(x + 1, midY + 4, 52, 2);
      ctx.fillStyle = '#cbd5e1';
      ctx.fillRect(x, midY, 52, 4);
    }
  }


  private renderFightArena(ctx: CanvasRenderingContext2D): void {
    const inVoid = this.activeSuper?.charId === 'N';
    const isMirrorMatch = this.selectedCharacter === this.opponentCharacter;

    // Ground decals (skids, Moon crater, Ultimate Smash fractures)
    drawGroundDecals(ctx, this.groundDecals);

    // Super world FX BEFORE fighters/spotlights so Void Domain paints black behind fighters
    if (this.activeSuper) {
      const caster = this.activeSuper.owner === 'player' ? this.player : this.opponent;
      const target = this.activeSuper.owner === 'player' ? this.opponent : this.player;
      renderSuperWorldFx(ctx, this.activeSuper, caster, [target], ARENA_GROUND_Y, this.elapsedTotal);
    }

    // Subtle dramatic spotlights on both fighters
    drawActorSpotlight(
      ctx,
      this.opponent,
      ARENA_GROUND_Y,
      this.elapsedTotal,
      inVoid,
      this.opponent.animeTimer > 0
    );
    drawActorSpotlight(
      ctx,
      this.player,
      ARENA_GROUND_Y,
      this.elapsedTotal,
      inVoid,
      this.player.animeTimer > 0
    );

    // Draw opponent first, then player on top for crisp foreground readability
    drawFighterSprite(ctx, this.opponent, ARENA_GROUND_Y, this.elapsedTotal, this.activeSuper, isMirrorMatch);
    drawFighterSprite(ctx, this.player, ARENA_GROUND_Y, this.elapsedTotal, this.activeSuper, isMirrorMatch);

    // Move slash arcs & floating damage popups above fighters
    drawMoveSlashEffects(ctx, this.slashEffects);
    drawDamagePopups(ctx, this.damagePopups);
  }

  private renderParticles(ctx: CanvasRenderingContext2D): void {
    for (let i = 0; i < this.particles.length; i++) {
      const p = this.particles[i];
      if (!p.active) continue;
      ctx.save();
      ctx.globalAlpha = clamp(p.life / p.maxLife, 0, 1);
      ctx.fillStyle = p.color;
      ctx.fillRect(Math.round(p.x), Math.round(p.y), p.size + 1, p.size + 1);
      ctx.restore();
    }
  }

  private renderJungleForeground(ctx: CanvasRenderingContext2D): void {
    const fernImg = spriteAtlas.get('jungle_ferns');
    if (fernImg) {
      const tileW = fernImg.naturalWidth;
      const fgOffset = Math.floor(this.scrollX * 1.45) % tileW;
      ctx.drawImage(fernImg, -fgOffset, VIRTUAL_HEIGHT - fernImg.naturalHeight + 8);
      ctx.drawImage(fernImg, -fgOffset + tileW, VIRTUAL_HEIGHT - fernImg.naturalHeight + 8);
    }
  }
}
