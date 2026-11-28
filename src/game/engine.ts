import { audio } from './audio';
import {
  ARENA_GROUND_Y,
  ARENA_LEFT_BOUND,
  ARENA_RIGHT_BOUND,
  CHARACTERS,
  CHARACTER_ORDER,
  ENEMY_CONFIGS,
  FIGHT_MOVES,
  INTRO_CUTSCENE_BEATS,
  MATCH_TIME_LIMIT_SEC,
  ROAD_BOTTOM,
  ROAD_TOP,
  SUPER_CONSTANTS,
  VIRTUAL_HEIGHT,
  VIRTUAL_WIDTH,
} from './constants';
import {
  calculateFightScore,
  clamp,
  getJumpStage,
  getScaledMoveTiming,
  resolveNinjaDashSlash,
  resolveStrike,
  resolveThrowAttempt,
} from './logic';
import {
  drawActorSpotlight,
  drawBanditMotorbike,
  drawBanditSprite,
  drawCharacterSprite,
  drawDamagePopups,
  drawFighterSprite,
  drawGroundDecals,
  drawMoveSlashEffects,
  drawRideSheet,
  drawScooterWithRiders,
  RIDE_SHEET_LAYOUT,
  drawShadow,
  renderArenaEnvironmentDetails,
  renderSuperWorldFx,
  renderTitleHomeAnimeScene,
} from './pixelSprites';
import { spriteAtlas } from './spriteAtlas';
import type {
  ActiveSuperEffect,
  ChapterPhase,
  CharacterId,
  DamagePopup,
  FighterActor,
  FighterMoveId,
  GameState,
  GroundDecal,
  HudSnapshot,
  MoveSlashFx,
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

const TITLE_CAMERA_TARGETS: Record<CharacterId, { x: number; y: number; zoom: number }> = {
  J: { x: 531, y: 262, zoom: 1.24 },
  N: { x: 508, y: 260, zoom: 1.24 },
  P: { x: 641, y: 278, zoom: 1.22 },
  S: { x: 672, y: 280, zoom: 1.22 },
  M: { x: 480, y: 270, zoom: 1.0 },
};

function smoothstep(t: number): number {
  const c = clamp(t, 0, 1);
  return c * c * (3 - 2 * c);
}

function easeOutCubic(t: number): number {
  const c = clamp(t, 0, 1);
  return 1 - Math.pow(1 - c, 3);
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * clamp(t, 0, 1);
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
  private phase: ChapterPhase = 'cutscene_intro';
  private selectedCharacter: CharacterId = 'J';
  private outcome: 'victory' | 'defeat' | null = null;
  private defeatReason: string | null = null;
  private bestScore = 0;
  private finalScore = 0;

  // Slow cinematic transition & FIGHT! callout
  private transitionMode: 'none' | 'fade_out' | 'fade_in' = 'none';
  private transitionTimer = 0;
  private transitionDuration = 0.6;
  private fightSplashTimer = 0;
  private fightSplashText: string | null = null;

  // Title camera focus & fade transition on character switch
  private titleCamX = TITLE_CAMERA_TARGETS.J.x;
  private titleCamY = TITLE_CAMERA_TARGETS.J.y;
  private titleCamZoom = TITLE_CAMERA_TARGETS.J.zoom;
  private titleDisplayChar: CharacterId = 'J';
  private titleFadeFullBlack = false;
  private titleCharFadeTimer = 0;
  private titleCharFadeDuration = 0.42;

  // Cutscene cinema camera rig & scroll physics
  private cutsceneCamX = 480;
  private cutsceneCamY = 272;
  private cutsceneCamZoom = 1.05;
  private cutsceneScrollSpeed = 172;
  private cutsceneSkidSpawned = false;

  // Timing & juice
  private hitstopTimer = 0;
  private shakeTrauma = 0;
  private runElapsedSeconds = 0;
  private matchTimerSec = MATCH_TIME_LIMIT_SEC;
  private finishDelayTimer = 0;
  private pendingOutcome: { outcome: 'victory' | 'defeat'; reason: string | null } | null = null;
  private scrollX = 0;

  // Cutscene
  private cutsceneIndex = 0;
  private cutsceneTimer = 0;

  // Arena fighters
  private player!: FighterActor;
  private enemies: FighterActor[] = [];
  private superCooldown = 0;
  private superMaxCooldown = 12;
  private activeSuper: ActiveSuperEffect | null = null;
  private comboCount = 0;
  private comboResetTimer = 0;
  private maxCombo = 0;
  private totalDamageDealt = 0;
  private lastCallout: string | null = null;
  private calloutTimer = 0;
  private alertBanner: string | null = null;
  private alertTimer = 0;
  private moveCancelable = false;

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

    this.resetFightActors();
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
        this.startNewRun(this.selectedCharacter);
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

    if (this.gameState === 'playing' && this.phase === 'cutscene_intro') {
      if (this.transitionMode === 'none' && (code === 'Enter' || code === 'Space' || code === 'KeyE')) {
        this.advanceCutscene();
      }
      return;
    }

    // Double-tap Left / Right detection for Run / Backdash in live fight
    if (this.gameState === 'playing' && this.phase === 'fight' && this.transitionMode === 'none' && !wasHeld) {
      if (code === 'KeyA' || code === 'ArrowLeft') {
        if (this.elapsedTotal - this.lastTapLeftAt < 0.26) {
          this.triggerDirectionalDash(-1);
          this.lastTapLeftAt = -10;
        } else {
          this.lastTapLeftAt = this.elapsedTotal;
        }
      } else if (code === 'KeyD' || code === 'ArrowRight') {
        if (this.elapsedTotal - this.lastTapRightAt < 0.26) {
          this.triggerDirectionalDash(1);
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

  /**
   * Bridge for on-screen touch controls. Mirrors the keyboard input state so
   * the exact same combat logic runs on mobile and desktop.
   */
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

  /** Dash toward the joystick direction, falling back to the fighter's facing. */
  public triggerDash(): void {
    if (this.gameState !== 'playing' || this.phase !== 'fight' || this.transitionMode !== 'none') return;
    const leftHeld = this.heldKeys.has('KeyA') || this.heldKeys.has('ArrowLeft');
    const rightHeld = this.heldKeys.has('KeyD') || this.heldKeys.has('ArrowRight');
    const dir: 1 | -1 = leftHeld !== rightHeld ? (rightHeld ? 1 : -1) : this.player.facing;
    this.triggerDirectionalDash(dir);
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
      // Start the selection soundtrack from the user's character-selection interaction.
      audio.startCharacterSelectMusic();
    }
    const changed = this.selectedCharacter !== charId;
    this.selectedCharacter = charId;
    if (changed && this.gameState === 'title' && !immediate) {
      const involvesManu = charId === 'M' || this.titleDisplayChar === 'M';
      if (involvesManu) {
        this.titleFadeFullBlack = true;
        this.titleCharFadeDuration = 0.54;
        this.titleCharFadeTimer = 0.54;
      } else {
        this.titleFadeFullBlack = false;
        this.titleCharFadeDuration = 0.42;
        this.titleCharFadeTimer = 0.42;
        this.titleDisplayChar = charId;
      }
    } else if (this.gameState !== 'title' || immediate) {
      this.titleDisplayChar = charId;
      this.titleFadeFullBlack = false;
      this.titleCharFadeTimer = 0;
      const target = TITLE_CAMERA_TARGETS[charId];
      this.titleCamX = target.x;
      this.titleCamY = target.y;
      this.titleCamZoom = target.zoom;
    }
    this.syncBodyDataset();
    this.emitHud(true);
  }

  private resetFightActors(): void {
    const prof = CHARACTERS[this.selectedCharacter];
    this.player = {
      id: 'player',
      name: prof.name,
      isPlayer: true,
      charId: prof.id,
      x: 270,
      airY: 0,
      vx: 0,
      vy: 0,
      facing: 1,
      hp: prof.maxHp,
      trailingHp: prof.maxHp,
      maxHp: prof.maxHp,
      guardMeter: 100,
      dizzyMeter: 0,
      state: 'intro',
      stateTimer: 0.75,
      stateDuration: 0.75,
      jumpStage: 'landing',
      activeMove: null,
      moveHitConnected: false,
      hitFlash: 0,
      animTime: 0,
      walkCycle: 0,
      invulnTimer: 0,
      parryWindowTimer: 0,
      voidStunTimer: 0,
      aiThinkTimer: 0,
      aiBurstCooldown: 0,
      comboHitsTaken: 0,
      isDead: false,
    };

    this.enemies = [
      {
        id: 'raider',
        name: ENEMY_CONFIGS.raider.name,
        isPlayer: false,
        enemyKind: 'raider',
        weapon: ENEMY_CONFIGS.raider.weapon,
        x: 640,
        airY: 0,
        vx: 0,
        vy: 0,
        facing: -1,
        hp: ENEMY_CONFIGS.raider.maxHp,
        trailingHp: ENEMY_CONFIGS.raider.maxHp,
        maxHp: ENEMY_CONFIGS.raider.maxHp,
        guardMeter: 100,
        dizzyMeter: 0,
        state: 'intro',
        stateTimer: 0.75,
        stateDuration: 0.75,
        jumpStage: 'landing',
        activeMove: null,
        moveHitConnected: false,
        hitFlash: 0,
        animTime: 0,
        walkCycle: 0,
        invulnTimer: 0,
        parryWindowTimer: 0,
        voidStunTimer: 0,
        aiThinkTimer: 0.9,
        aiBurstCooldown: 0,
        comboHitsTaken: 0,
        isDead: false,
      },
      {
        id: 'enforcer',
        name: ENEMY_CONFIGS.enforcer.name,
        isPlayer: false,
        enemyKind: 'enforcer',
        weapon: ENEMY_CONFIGS.enforcer.weapon,
        x: 750,
        airY: 0,
        vx: 0,
        vy: 0,
        facing: -1,
        hp: ENEMY_CONFIGS.enforcer.maxHp,
        trailingHp: ENEMY_CONFIGS.enforcer.maxHp,
        maxHp: ENEMY_CONFIGS.enforcer.maxHp,
        guardMeter: 100,
        dizzyMeter: 0,
        state: 'intro',
        stateTimer: 0.75,
        stateDuration: 0.75,
        jumpStage: 'landing',
        activeMove: null,
        moveHitConnected: false,
        hitFlash: 0,
        animTime: 0,
        walkCycle: 0,
        invulnTimer: 0,
        parryWindowTimer: 0,
        voidStunTimer: 0,
        aiThinkTimer: 1.25,
        aiBurstCooldown: 0,
        comboHitsTaken: 0,
        isDead: false,
      },
    ];
  }

  public startNewRun(charId?: CharacterId, skipCutscene = false): void {
    if (charId) this.selectedCharacter = charId;
    const profile = CHARACTERS[this.selectedCharacter];

    audio.stopBattleMusic();
    audio.stopCharacterSelectMusic();
    this.gameState = 'playing';
    this.phase = skipCutscene ? 'fight' : 'cutscene_intro';
    this.outcome = null;
    this.defeatReason = null;
    this.finalScore = 0;
    this.runElapsedSeconds = 0;
    this.matchTimerSec = MATCH_TIME_LIMIT_SEC;
    this.hitstopTimer = 0;
    this.shakeTrauma = 0;
    this.finishDelayTimer = 0;
    this.pendingOutcome = null;
    this.transitionMode = 'none';
    this.transitionTimer = 0;
    this.fightSplashTimer = 0;
    this.fightSplashText = null;
    this.cutsceneIndex = 0;
    this.cutsceneTimer = INTRO_CUTSCENE_BEATS[0].durationSec;
    this.cutsceneCamX = 480;
    this.cutsceneCamY = 272;
    this.cutsceneCamZoom = 1.05;
    this.cutsceneScrollSpeed = 172;
    this.cutsceneSkidSpawned = false;
    this.heldKeys.clear();
    this.justPressed.clear();

    this.superMaxCooldown = profile.superCooldownSec;
    this.superCooldown = 0;
    this.activeSuper = null;
    this.comboCount = 0;
    this.comboResetTimer = 0;
    this.maxCombo = 0;
    this.totalDamageDealt = 0;
    this.lastCallout = null;
    this.calloutTimer = 0;
    this.moveCancelable = false;
    this.slashEffects = [];
    this.damagePopups = [];
    this.groundDecals = [];

    this.resetFightActors();

    if (skipCutscene) {
      this.enterFightPhaseImmediate();
    } else {
      this.alertBanner = null;
      this.alertTimer = 0;
      this.syncBodyDataset();
      this.emitHud(true);
    }

    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
  }

  public advanceCutscene(): void {
    if (this.gameState !== 'playing' || this.phase !== 'cutscene_intro' || this.transitionMode !== 'none') return;
    if (this.cutsceneIndex < INTRO_CUTSCENE_BEATS.length - 1) {
      this.cutsceneIndex += 1;
      this.cutsceneTimer = INTRO_CUTSCENE_BEATS[this.cutsceneIndex].durationSec;
      audio.playAlert();
      this.emitHud(true);
    } else {
      this.beginFightTransition();
    }
  }

  public skipCutscene(): void {
    if (this.gameState !== 'playing' || this.phase !== 'cutscene_intro' || this.transitionMode !== 'none') return;
    this.beginFightTransition();
  }

  private beginFightTransition(): void {
    this.transitionMode = 'fade_out';
    this.transitionDuration = 0.55;
    this.transitionTimer = 0.55;
    this.heldKeys.clear();
    this.justPressed.clear();
    audio.playTransitionRiser();
  }

  private enterFightPhaseAfterFadeOut(): void {
    this.phase = 'fight';
    this.transitionMode = 'fade_in';
    this.transitionDuration = 1.15;
    this.transitionTimer = 1.15;
    this.player.state = 'intro';
    this.player.stateTimer = 1.15;
    this.player.stateDuration = 1.15;
    for (const e of this.enemies) {
      e.state = 'intro';
      e.stateTimer = 1.15;
      e.stateDuration = 1.15;
    }
    audio.startBattleMusic();
    this.syncBodyDataset();
    this.emitHud(true);
  }

  private announceFightStart(): void {
    this.transitionMode = 'none';
    this.justPressed.clear();
    this.heldKeys.clear();
    this.fightSplashText = 'FIGHT!';
    this.fightSplashTimer = 1.2;
    this.alertBanner = null;
    this.alertTimer = 0;
    audio.playFightVoice();
    this.syncBodyDataset();
    this.emitHud(true);
  }

  private enterFightPhaseImmediate(): void {
    this.phase = 'fight';
    this.transitionMode = 'none';
    this.justPressed.clear();
    this.heldKeys.clear();
    this.player.state = 'idle';
    for (const e of this.enemies) e.state = 'idle';
    this.fightSplashText = 'FIGHT!';
    this.fightSplashTimer = 1.15;
    audio.startBattleMusic();
    audio.playFightVoice();
    this.syncBodyDataset();
    this.emitHud(true);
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
    if (this.phase === 'fight') {
      audio.startBattleMusic();
    }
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
    this.transitionMode = 'none';
    this.fightSplashText = null;
    const camTarget = TITLE_CAMERA_TARGETS[this.selectedCharacter];
    this.titleDisplayChar = this.selectedCharacter;
    this.titleFadeFullBlack = false;
    this.titleCamX = camTarget.x;
    this.titleCamY = camTarget.y;
    this.titleCamZoom = camTarget.zoom;
    this.titleCharFadeDuration = 0.42;
    this.titleCharFadeTimer = 0.35;
    this.heldKeys.clear();
    this.syncBodyDataset();
    this.emitHud(true);
  }

  public toggleMute(): void {
    const nextMuted = !audio.isMuted();
    audio.setMuted(nextMuted);
    if (!nextMuted && this.gameState === 'playing' && this.phase === 'fight') {
      audio.startBattleMusic();
    } else if (!nextMuted && this.gameState === 'title') {
      audio.startCharacterSelectMusic();
    }
    this.emitHud(true);
  }

  private spawnMoveSlash(actor: FighterActor, moveId: FighterMoveId): void {
    const isManuSamurai = actor.isPlayer && actor.charId === 'M' && this.activeSuper?.charId === 'M';
    const color = actor.isPlayer
      ? isManuSamurai
        ? '#c084fc'
        : CHARACTERS[actor.charId ?? 'J'].accentHex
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
    if (this.gameState !== 'playing' || this.phase !== 'fight' || this.transitionMode !== 'none') return;
    if (this.superCooldown > 0 || this.activeSuper || this.player.isDead || this.pendingOutcome) return;

    const charId = this.selectedCharacter;
    const prof = CHARACTERS[charId];
    this.superCooldown = prof.superCooldownSec;
    this.player.activeMove = null;
    this.moveCancelable = false;

    if (charId === 'J') {
      this.activeSuper = {
        charId: 'J',
        name: prof.superName,
        timer: 1.35,
        duration: 1.35,
        moonY: -100,
        moonImpacted: false,
        smashFistScale: 1,
        smashImpacted: false,
        thunderStrikesDone: 0,
      };
      this.player.state = 'super_exec';
      this.player.stateTimer = 1.35;
      this.player.stateDuration = 1.35;
      this.player.invulnTimer = 1.45;
      this.player.airY = 0;
      this.player.vy = 0;
      audio.playSuperThunder();
      this.setCallout('THUNDER SPEED!');
      this.shakeTrauma = 0.55;
    } else if (charId === 'N') {
      this.activeSuper = {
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
      this.player.state = 'super_exec';
      this.player.stateTimer = 0.28;
      this.player.stateDuration = 0.28;
      this.player.invulnTimer = 0.5;
      for (const e of this.enemies) {
        if (!e.isDead) {
          e.voidStunTimer = SUPER_CONSTANTS.N_VOID_DURATION;
          e.activeMove = null;
          e.state = 'dizzy';
          e.stateTimer = SUPER_CONSTANTS.N_VOID_DURATION;
          e.stateDuration = SUPER_CONSTANTS.N_VOID_DURATION;
        }
      }
      audio.playSuperVoid();
      this.setCallout('VOID DOMAIN!');
      this.shakeTrauma = 0.45;
    } else if (charId === 'P') {
      this.activeSuper = {
        charId: 'P',
        name: prof.superName,
        timer: 1.9,
        duration: 1.9,
        moonY: -86,
        moonImpacted: false,
        smashFistScale: 1,
        smashImpacted: false,
        thunderStrikesDone: 0,
      };
      this.player.state = 'super_exec';
      this.player.stateTimer = 1.9;
      this.player.stateDuration = 1.9;
      this.player.invulnTimer = 1.95;
      for (const e of this.enemies) {
        if (!e.isDead) {
          e.activeMove = null;
          e.state = 'look_up';
          e.stateTimer = 1.1;
          e.stateDuration = 1.1;
          e.vx = 0;
        }
      }
      audio.playSuperMoon();
      this.setCallout('LOOK AT THE MOON!');
    } else if (charId === 'S') {
      this.activeSuper = {
        charId: 'S',
        name: prof.superName,
        timer: 1.45,
        duration: 1.45,
        moonY: -100,
        moonImpacted: false,
        smashFistScale: 1.2,
        smashImpacted: false,
        thunderStrikesDone: 0,
      };
      this.player.state = 'super_exec';
      this.player.stateTimer = 1.45;
      this.player.stateDuration = 1.45;
      this.player.invulnTimer = 1.5;
      const target = this.getNearestLivingEnemy(this.player);
      if (target) {
        this.player.facing = target.x >= this.player.x ? 1 : -1;
      }
      this.player.vy = 540;
      this.player.vx = this.player.facing * 230;
      this.player.airY = 8;
      audio.playSuperSmash();
      this.setCallout('ULTIMATE SMASH!');
    } else if (charId === 'M') {
      this.activeSuper = {
        charId: 'M',
        name: prof.superName,
        timer: SUPER_CONSTANTS.M_ANIME_DURATION,
        duration: SUPER_CONSTANTS.M_ANIME_DURATION,
        moonY: -100,
        moonImpacted: false,
        smashFistScale: 1,
        smashImpacted: false,
        thunderStrikesDone: 0,
        ninjaSlashTimer: 0,
        ninjaSlashCount: 0,
      };
      this.player.state = 'super_exec';
      this.player.stateTimer = 0.36;
      this.player.stateDuration = 0.36;
      this.player.invulnTimer = 0.72;
      this.player.vx = 0;
      this.hitstopTimer = 0.08;
      this.shakeTrauma = 0.75;
      audio.playSuperAnime();
      this.setCallout('ANIME AWAKENING!');
      this.spawnBurst(this.player.x, ARENA_GROUND_Y - 72, '#c084fc', 24);
      this.spawnDamagePopup(this.player.x, ARENA_GROUND_Y - 166, 'AWAKENING!', '#e879f9', true);
      this.spawnGroundDecal(this.player.x, 125, 'scorch', 'rgba(168, 85, 247, 0.55)', 2.4);
    }

    this.emitHud(true);
  }

  private setCallout(text: string): void {
    this.lastCallout = text;
    this.calloutTimer = 1.35;
  }

  private syncBodyDataset(): void {
    document.body.dataset.state = this.gameState;
    document.body.dataset.phase = this.phase;
    document.body.dataset.char = this.selectedCharacter;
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
      if (this.titleCharFadeTimer > 0) {
        this.titleCharFadeTimer = Math.max(0, this.titleCharFadeTimer - dt);
        if (
          this.titleFadeFullBlack &&
          this.titleCharFadeTimer <= this.titleCharFadeDuration * 0.5 &&
          this.titleDisplayChar !== this.selectedCharacter
        ) {
          this.titleDisplayChar = this.selectedCharacter;
          const snap = TITLE_CAMERA_TARGETS[this.titleDisplayChar];
          this.titleCamX = snap.x;
          this.titleCamY = snap.y;
          this.titleCamZoom = snap.zoom;
        }
        if (this.titleCharFadeTimer <= 0) {
          this.titleFadeFullBlack = false;
        }
      }
      const target = TITLE_CAMERA_TARGETS[this.titleDisplayChar];
      const follow = Math.min(1, dt * 8.5);
      this.titleCamX += (target.x - this.titleCamX) * follow;
      this.titleCamY += (target.y - this.titleCamY) * follow;
      this.titleCamZoom += (target.zoom - this.titleCamZoom) * follow;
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

    // Handle slow fade-out / fade-in transition between cutscene & battlefield
    if (this.transitionMode !== 'none') {
      this.transitionTimer -= dt;
      if (this.transitionTimer <= 0) {
        if (this.transitionMode === 'fade_out') {
          this.enterFightPhaseAfterFadeOut();
        } else {
          this.announceFightStart();
        }
      }
      return;
    }

    // Smooth trailing white/amber HP damage indicator
    this.player.trailingHp += (this.player.hp - this.player.trailingHp) * Math.min(1, dt * 5);
    for (const e of this.enemies) {
      e.trailingHp += (e.hp - e.trailingHp) * Math.min(1, dt * 5);
    }

    if (this.hitstopTimer > 0) {
      this.hitstopTimer = Math.max(0, this.hitstopTimer - dt);
      this.player.hitFlash = Math.max(0, this.player.hitFlash - dt);
      for (const e of this.enemies) e.hitFlash = Math.max(0, e.hitFlash - dt);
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

    if (this.phase === 'cutscene_intro') {
      this.updateCutscene(dt);
    } else {
      this.updateFight(dt);
    }

    this.hudSyncAccumulator += dt;
    if (this.hudSyncAccumulator >= 0.06) {
      this.hudSyncAccumulator = 0;
      this.emitHud(false);
    }
  }

  private updateCutscene(dt: number): void {
    const beat = INTRO_CUTSCENE_BEATS[this.cutsceneIndex];
    const progress = clamp(1 - this.cutsceneTimer / Math.max(0.01, beat.durationSec), 0, 1);

    let targetCamX = 480;
    let targetCamY = 272;
    let targetZoom = 1.06;
    let targetScrollSpeed = 0;

    if (beat.sceneState === 'riding') {
      targetScrollSpeed = 175;
      targetCamX = 472;
      targetCamY = 272;
      targetZoom = 1.06;
    } else if (beat.sceneState === 'malfunction') {
      targetScrollSpeed = progress < 0.25 ? lerp(175, 0, smoothstep(progress / 0.25)) : 0;
      targetCamX = 446;
      targetCamY = 294;
      targetZoom = 1.18;
      if (progress > 0.15 && Math.random() < dt * 4.5) {
        this.spawnBurst(436, 356, 'rgba(203, 213, 225, 0.7)', 1);
      }
    } else if (beat.sceneState === 'bandits_arrive') {
      targetScrollSpeed = 0;
      targetCamX = 542;
      targetCamY = 290;
      targetZoom = 1.12;
      if (progress >= 0.78 && !this.cutsceneSkidSpawned) {
        this.cutsceneSkidSpawned = true;
        this.spawnGroundDecal(756, 62, 'skid', 'rgba(10, 14, 24, 0.72)', 3.6);
        this.spawnBurst(742, 378, '#cbd5e1', 7);
        this.shakeTrauma = Math.max(this.shakeTrauma, 0.24);
      }
    } else {
      targetScrollSpeed = 0;
      targetCamX = 516;
      targetCamY = 294;
      targetZoom = 1.18;
    }

    this.cutsceneScrollSpeed += (targetScrollSpeed - this.cutsceneScrollSpeed) * Math.min(1, dt * 6);
    this.scrollX += this.cutsceneScrollSpeed * dt;

    const camFollow = Math.min(1, dt * 3.4);
    this.cutsceneCamX += (targetCamX - this.cutsceneCamX) * camFollow;
    this.cutsceneCamY += (targetCamY - this.cutsceneCamY) * camFollow;
    this.cutsceneCamZoom += (targetZoom - this.cutsceneCamZoom) * camFollow;

    this.cutsceneTimer -= dt;
    if (this.cutsceneTimer <= 0) {
      this.advanceCutscene();
    }
  }

  // ==================== FIGHTING ARENA ENGINE ====================

  private getNearestLivingEnemy(actor: FighterActor): FighterActor | null {
    const candidates = actor.isPlayer ? this.enemies : [this.player];
    let best: FighterActor | null = null;
    let bestDist = Infinity;
    for (const c of candidates) {
      if (c.isDead) continue;
      const d = Math.abs(c.x - actor.x);
      if (d < bestDist) {
        bestDist = d;
        best = c;
      }
    }
    return best;
  }

  private triggerDirectionalDash(dir: 1 | -1): void {
    if (
      this.player.isDead ||
      this.player.airY > 0 ||
      this.player.state === 'dizzy' ||
      this.player.state === 'knockdown' ||
      this.player.state === 'launch' ||
      this.player.state === 'super_exec'
    ) {
      return;
    }
    const isFwd = dir === this.player.facing;
    const prof = CHARACTERS[this.selectedCharacter];
    const animeBoost = this.activeSuper?.charId === 'M';
    const dashSpeed = prof.dashSpeed * (animeBoost ? SUPER_CONSTANTS.M_ANIME_MOVE_SPEED_MULT : 1);
    if (isFwd) {
      this.player.state = 'run_dash';
      this.player.stateTimer = 0.24;
      this.player.stateDuration = 0.24;
      this.player.vx = dir * dashSpeed;
      audio.playDash();
    } else {
      this.player.state = 'backdash';
      this.player.stateTimer = 0.22;
      this.player.stateDuration = 0.22;
      this.player.invulnTimer = 0.16;
      this.player.vx = dir * dashSpeed * 0.85;
      audio.playDash();
    }
    if (animeBoost && this.activeSuper) {
      this.activeSuper.ninjaSlashTimer = 0;
      this.activeSuper.ninjaSlashCount = 0;
      this.player.invulnTimer = Math.max(this.player.invulnTimer, 0.24);
    }
    this.spawnBurst(this.player.x, ARENA_GROUND_Y - 6, animeBoost ? '#c084fc' : '#cbd5e1', animeBoost ? 10 : 6);
    this.spawnGroundDecal(
      this.player.x,
      34,
      'skid',
      animeBoost ? 'rgba(168, 85, 247, 0.55)' : 'rgba(148, 163, 184, 0.45)',
      1.2
    );
  }

  private updateFight(dt: number): void {
    if (this.pendingOutcome) {
      this.finishDelayTimer -= dt;
      this.stepActorPhysics(this.player, dt);
      for (const e of this.enemies) this.stepActorPhysics(e, dt);
      if (this.finishDelayTimer <= 0) {
        const res = this.pendingOutcome;
        this.pendingOutcome = null;
        this.finishRun(res.outcome, res.reason);
      }
      return;
    }

    this.superCooldown = Math.max(0, this.superCooldown - dt);
    this.matchTimerSec = Math.max(0, this.matchTimerSec - dt);

    if (this.justPressed.has('Space')) {
      this.triggerSuper();
    }

    if (this.activeSuper) {
      this.updateActiveSuper(dt);
    }

    this.updatePlayerFighter(dt);
    for (let i = 0; i < this.enemies.length; i++) {
      this.updateEnemyFighter(this.enemies[i], i, dt);
    }
    this.resolvePushboxes();

    const allEnemiesDead = this.enemies.every((e) => e.isDead);
    if (allEnemiesDead) {
      this.player.state = 'victory';
      this.player.vx = 0;
      this.alertBanner = 'K.O.! RAIDERS DEFEATED!';
      this.alertTimer = 2.0;
      this.pendingOutcome = { outcome: 'victory', reason: null };
      this.finishDelayTimer = 1.05;
      return;
    }

    if (this.player.isDead) {
      this.alertBanner = 'DEFEATED!';
      this.alertTimer = 2.0;
      this.pendingOutcome = {
        outcome: 'defeat',
        reason: `${CHARACTERS[this.selectedCharacter].name} was knocked out by the Jungle Raiders.`,
      };
      this.finishDelayTimer = 1.05;
      return;
    }

    if (this.matchTimerSec <= 0) {
      const playerPct = this.player.hp / this.player.maxHp;
      const enemyPct =
        this.enemies.reduce((acc, e) => acc + e.hp, 0) /
        this.enemies.reduce((acc, e) => acc + e.maxHp, 0);
      const win = playerPct >= enemyPct;
      this.pendingOutcome = {
        outcome: win ? 'victory' : 'defeat',
        reason: win ? null : 'Time expired with raiders holding higher vitality.',
      };
      this.finishDelayTimer = 0.9;
    }
  }

  private updateActiveSuper(dt: number): void {
    const fx = this.activeSuper;
    if (!fx) return;
    fx.timer -= dt;

    if (fx.charId === 'J') {
      const progress = 1 - fx.timer / fx.duration;
      const expectedStrikes = Math.min(
        SUPER_CONSTANTS.J_THUNDER_STRIKES,
        Math.floor(progress * SUPER_CONSTANTS.J_THUNDER_STRIKES) + 1
      );
      if (expectedStrikes > fx.thunderStrikesDone) {
        fx.thunderStrikesDone = expectedStrikes;
        const alive = this.enemies.filter((e) => !e.isDead);
        if (alive.length > 0) {
          const target = alive[(expectedStrikes - 1) % alive.length];
          const side = expectedStrikes % 2 === 0 ? -1 : 1;
          this.player.x = clamp(target.x + side * 52, ARENA_LEFT_BOUND, ARENA_RIGHT_BOUND);
          this.player.facing = target.x >= this.player.x ? 1 : -1;

          const dmg = SUPER_CONSTANTS.J_THUNDER_PER_STRIKE_DMG;
          target.hp = Math.max(0, target.hp - dmg);
          target.hitFlash = 0.14;
          target.state = target.hp <= 0 ? 'ko' : 'hit_heavy';
          target.stateTimer = target.hp <= 0 ? 99 : 0.25;
          target.stateDuration = target.stateTimer;
          target.isDead = target.hp <= 0;
          this.totalDamageDealt += dmg;
          this.comboCount += 1;
          this.comboResetTimer = 1.6;
          this.maxCombo = Math.max(this.maxCombo, this.comboCount);
          this.shakeTrauma = Math.min(1, this.shakeTrauma + 0.35);
          audio.playHit('medium');
          this.spawnBurst(target.x, ARENA_GROUND_Y - 68, '#38bdf8', 14);
          this.slashEffects.push({
            x: target.x,
            y: ARENA_GROUND_Y - 68,
            facing: this.player.facing,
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
          const alive = this.enemies.filter((e) => !e.isDead);
          const craterX =
            alive.length > 0
              ? alive.reduce((acc, e) => acc + e.x, 0) / alive.length
              : this.player.x + this.player.facing * 180;
          this.spawnGroundDecal(craterX, 175, 'crater', '#2dd4bf', 3.4);

          for (const e of this.enemies) {
            if (e.isDead) continue;
            const dmg = SUPER_CONSTANTS.P_MOON_FIXED_DMG;
            e.hp = Math.max(0, e.hp - dmg);
            e.isDead = e.hp <= 0;
            e.state = e.isDead ? 'ko' : 'launch';
            e.stateTimer = e.isDead ? 99 : 0.85;
            e.stateDuration = e.stateTimer;
            e.vy = 380;
            e.airY = 12;
            e.vx = (e.x >= this.player.x ? 1 : -1) * 160;
            e.hitFlash = 0.24;
            this.totalDamageDealt += dmg;
            this.comboCount += 1;
            this.comboResetTimer = 1.8;
            this.maxCombo = Math.max(this.maxCombo, this.comboCount);
            this.spawnBurst(e.x, ARENA_GROUND_Y - 52, '#2dd4bf', 22);
            this.spawnDamagePopup(e.x, ARENA_GROUND_Y - 160, `-${dmg}`, '#5eead4', true);
          }
        }
      }
    } else if (fx.charId === 'S') {
      const progress = 1 - fx.timer / fx.duration;
      fx.smashFistScale = 1.1 + Math.sin(Math.min(1, progress * 1.4) * Math.PI * 0.5) * 2.3;
      if (!fx.smashImpacted && progress >= 0.52) {
        fx.smashImpacted = true;
        this.player.vy = -520;
        this.shakeTrauma = 1.0;
        this.hitstopTimer = 0.1;
        audio.playHit('heavy');
        this.spawnGroundDecal(this.player.x + this.player.facing * 48, 195, 'crater', '#a3e635', 3.8);
        for (const e of this.enemies) {
          if (e.isDead) continue;
          if (Math.abs(e.x - this.player.x) <= 230) {
            const dmg = SUPER_CONSTANTS.S_ULTIMATE_SMASH_DMG;
            e.hp = Math.max(0, e.hp - dmg);
            e.isDead = e.hp <= 0;
            e.state = e.isDead ? 'ko' : 'launch';
            e.stateTimer = e.isDead ? 99 : 0.95;
            e.stateDuration = e.stateTimer;
            e.vy = 450;
            e.airY = 14;
            e.vx = this.player.facing * 280;
            e.hitFlash = 0.28;
            this.totalDamageDealt += dmg;
            this.comboCount += 1;
            this.comboResetTimer = 1.9;
            this.maxCombo = Math.max(this.maxCombo, this.comboCount);
            this.spawnBurst(e.x, ARENA_GROUND_Y - 58, '#84cc16', 26);
            this.spawnDamagePopup(e.x, ARENA_GROUND_Y - 166, `-${dmg}`, '#bef264', true);
          }
        }
      }
    } else if (fx.charId === 'M') {
      // Manu - ANIME AWAKENING: 10s purple aura transformation + rapid ninja slashes on dash
      if (Math.random() < dt * 14) {
        this.spawnBurst(this.player.x + (Math.random() - 0.5) * 32, ARENA_GROUND_Y - 36 - Math.random() * 56, '#c084fc', 1);
      }
      if (this.player.state === 'run_dash' || this.player.state === 'backdash') {
        fx.ninjaSlashTimer = (fx.ninjaSlashTimer ?? 0) - dt;
        while ((fx.ninjaSlashTimer ?? 0) <= 0 && (fx.ninjaSlashCount ?? 0) < 3) {
          fx.ninjaSlashTimer = (fx.ninjaSlashTimer ?? 0) + SUPER_CONSTANTS.M_NINJA_DASH_SLASH_INTERVAL;
          fx.ninjaSlashCount = (fx.ninjaSlashCount ?? 0) + 1;
          this.executeManuNinjaDashSlash();
        }
      }
    }

    if (fx.timer <= 0) {
      const wasManu = fx.charId === 'M';
      this.activeSuper = null;
      if (this.player.state === 'super_exec') {
        this.player.state = 'idle';
      }
      if (wasManu) {
        this.setCallout('BACK TO NORMAL');
        this.spawnBurst(this.player.x, ARENA_GROUND_Y - 68, '#facc15', 12);
      }
    }
  }

  private executeManuNinjaDashSlash(): void {
    const p = this.player;
    audio.playNinjaSlash();
    this.slashEffects.push({
      x: p.x + p.facing * 26,
      y: ARENA_GROUND_Y - p.airY - 70,
      facing: p.facing,
      kind: 'ninja_slash',
      color: '#c084fc',
      timer: 0.24,
      duration: 0.24,
      scale: 1.25,
    });
    this.spawnBurst(p.x + p.facing * 28, ARENA_GROUND_Y - p.airY - 68, '#e879f9', 7);

    for (let i = 0; i < this.enemies.length; i++) {
      const e = this.enemies[i];
      if (e.isDead) continue;
      if (
        Math.abs(e.x - p.x) <= SUPER_CONSTANTS.M_NINJA_DASH_SLASH_RANGE &&
        Math.abs(e.airY - p.airY) <= 105
      ) {
        const res = resolveNinjaDashSlash({
          attackerFacing: p.facing,
          defender: e,
          comboCount: this.comboCount,
        });
        this.enemies[i] = res.defender;
        if (res.outcome === 'hit') {
          this.totalDamageDealt += res.damage;
          this.comboCount += 1;
          this.comboResetTimer = 1.6;
          this.maxCombo = Math.max(this.maxCombo, this.comboCount);
          this.shakeTrauma = Math.min(1, this.shakeTrauma + 0.25);
          this.hitstopTimer = 0.025;
          if (res.callout) this.setCallout(res.callout);
          this.spawnBurst(e.x, ARENA_GROUND_Y - e.airY - 68, '#e879f9', 12);
          this.spawnDamagePopup(e.x, ARENA_GROUND_Y - e.airY - 152, `-${res.damage}`, '#f0abfc', true);
        }
      }
    }
  }

  private updatePlayerFighter(dt: number): void {
    const p = this.player;
    const prof = CHARACTERS[this.selectedCharacter];
    const voidBoost = this.activeSuper?.charId === 'N';
    const animeBoost = this.activeSuper?.charId === 'M';
    const moveSpeedMult = animeBoost ? SUPER_CONSTANTS.M_ANIME_MOVE_SPEED_MULT : 1;

    p.hitFlash = Math.max(0, p.hitFlash - dt);
    p.invulnTimer = Math.max(0, p.invulnTimer - dt);
    p.parryWindowTimer = Math.max(0, p.parryWindowTimer - dt);
    p.animTime += dt;

    if (p.state !== 'block_stand' && p.state !== 'block_crouch') {
      p.guardMeter = clamp(p.guardMeter + 9 * dt, 0, 100);
    }
    p.dizzyMeter = Math.max(0, p.dizzyMeter - 6 * dt);

    this.stepActorPhysics(p, dt);

    if (p.isDead || p.state === 'ko' || p.state === 'victory') return;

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
    ];
    if (lockedStates.includes(p.state)) {
      p.stateTimer -= dt;
      if (p.state === 'run_dash') {
        if (this.tryStartAttackOrThrow(voidBoost, animeBoost)) return;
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
          this.resolvePlayerThrow();
        } else {
          this.resolvePlayerAttack(p.activeMove, voidBoost, animeBoost);
        }
      }

      if (this.moveCancelable && this.tryStartAttackOrThrow(voidBoost, animeBoost, true)) {
        return;
      }

      if (p.stateTimer <= 0) {
        p.activeMove = null;
        this.moveCancelable = false;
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

    const nearest = this.getNearestLivingEnemy(p);
    if (p.airY <= 0 && nearest) {
      const desiredFacing: 1 | -1 = nearest.x >= p.x ? 1 : -1;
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
      p.stateTimer = 0.55;
      p.stateDuration = 0.55;
      p.vx = 0;
      if (this.selectedCharacter === 'M') {
        audio.playManuTaunt();
        this.setCallout('COME ON!');
        this.spawnDamagePopup(p.x, ARENA_GROUND_Y - 152, 'COME ON!', animeBoost ? '#e879f9' : prof.accentHex, false);
      } else {
        audio.playTaunt();
        this.setCallout('TAUNT!');
        this.spawnDamagePopup(p.x, ARENA_GROUND_Y - 152, 'BRING IT!', prof.accentHex, false);
      }
      return;
    }

    if (this.tryStartAttackOrThrow(voidBoost, animeBoost)) {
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

    const enemyThreatening = this.enemies.some(
      (e) => !e.isDead && e.state === 'attack' && Math.abs(e.x - p.x) < 165
    );
    const holdingBack = moveX === -p.facing;
    if (blockHeld || (holdingBack && enemyThreatening)) {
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

  private tryStartAttackOrThrow(voidBoost: boolean, animeBoost: boolean, onlyHigherCancel = false): boolean {
    const p = this.player;
    const prof = CHARACTERS[this.selectedCharacter];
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

    if (onlyHigherCancel && p.activeMove) {
      const tier = (m: FighterMoveId) =>
        m.includes('l') && !m.includes('heavy') ? 1 : m.includes('m') ? 2 : 3;
      if (tier(requested) <= tier(p.activeMove)) return false;
    }

    const move = FIGHT_MOVES[requested];
    const timing = getScaledMoveTiming(move, prof.attackSpeedMult, voidBoost, animeBoost);
    p.state = 'attack';
    p.activeMove = requested;
    p.moveHitConnected = false;
    this.moveCancelable = false;
    p.stateDuration = timing.totalSec;
    p.stateTimer = timing.totalSec;
    if (p.airY <= 0) {
      p.vx = requested === 'overhead' || move.isHeavy ? p.facing * 95 : p.facing * 35;
    }
    this.spawnMoveSlash(p, requested);
    if (voidBoost || animeBoost) {
      this.slashEffects.push({
        x: p.x + p.facing * 32,
        y: ARENA_GROUND_Y - p.airY - 72,
        facing: p.facing,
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

  private resolvePlayerAttack(moveId: FighterMoveId, voidBoost: boolean, animeBoost: boolean): void {
    const p = this.player;
    const prof = CHARACTERS[this.selectedCharacter];
    const move = FIGHT_MOVES[moveId];

    for (let i = 0; i < this.enemies.length; i++) {
      const e = this.enemies[i];
      if (e.isDead) continue;

      const dx = e.x - p.x;
      const inRange = move.crossUp
        ? Math.abs(dx) <= move.rangeX
        : dx * p.facing >= -26 && Math.abs(dx) <= move.rangeX;
      const yOk = Math.abs(e.airY - p.airY) <= (moveId === 'chp' ? 145 : 95);
      if (!inRange || !yOk) continue;

      const res = resolveStrike({
        attackerDamageMult: prof.damageMult,
        attackerFacing: p.facing,
        moveId,
        defender: e,
        voidBoost,
        animeBoost,
        comboCount: this.comboCount,
      });
      this.enemies[i] = res.defender;
      if (res.outcome === 'whiff') continue;

      p.moveHitConnected = true;
      this.moveCancelable = res.outcome === 'hit' || res.outcome === 'blocked';
      this.totalDamageDealt += res.damage;

      if (res.outcome === 'parried') {
        audio.playParry();
        this.hitstopTimer = 0.08;
        this.setCallout('PARRIED!');
        this.spawnBurst(e.x, ARENA_GROUND_Y - 78, '#67e8f9', 14);
        this.slashEffects.push({
          x: e.x,
          y: ARENA_GROUND_Y - 78,
          facing: -p.facing as 1 | -1,
          kind: 'parry',
          color: '#67e8f9',
          timer: 0.26,
          duration: 0.26,
          scale: 1.0,
        });
        this.spawnDamagePopup(e.x, ARENA_GROUND_Y - 150, 'PARRIED', '#67e8f9', true);
      } else if (res.outcome === 'guard_break') {
        audio.playGuardBreak();
        this.hitstopTimer = 0.09;
        this.shakeTrauma = 0.7;
        this.setCallout('GUARD BREAK!');
        this.spawnBurst(e.x, ARENA_GROUND_Y - 74, '#facc15', 18);
        this.spawnDamagePopup(e.x, ARENA_GROUND_Y - 158, 'GUARD BREAK!', '#facc15', true);
      } else if (res.outcome === 'blocked') {
        audio.playBlock();
        this.hitstopTimer = 0.03;
        this.setCallout('BLOCKED');
        this.spawnBurst(e.x, ARENA_GROUND_Y - 72, '#38bdf8', 7);
        this.slashEffects.push({
          x: e.x - p.facing * 12,
          y: ARENA_GROUND_Y - 72,
          facing: -p.facing as 1 | -1,
          kind: 'guard',
          color: '#38bdf8',
          timer: 0.18,
          duration: 0.18,
          scale: 1.0,
        });
        this.spawnDamagePopup(e.x, ARENA_GROUND_Y - 142, `-${res.damage}`, '#93c5fd', false);
      } else {
        this.comboCount += 1;
        this.comboResetTimer = 1.6;
        this.maxCombo = Math.max(this.maxCombo, this.comboCount);
        this.superCooldown = Math.max(0, this.superCooldown - 0.35);
        this.hitstopTimer = move.isHeavy ? 0.075 : 0.038;
        this.shakeTrauma = Math.min(1, this.shakeTrauma + (move.isHeavy ? 0.52 : 0.22));
        audio.playHit(move.isHeavy ? 'heavy' : move.damage >= 22 ? 'medium' : 'light');
        if (res.callout) this.setCallout(res.callout);
        this.spawnBurst(
          e.x,
          ARENA_GROUND_Y - e.airY - 68,
          voidBoost || animeBoost ? '#c084fc' : move.isHeavy ? '#facc15' : '#fef08a',
          move.isHeavy ? 16 : 9
        );
        this.spawnDamagePopup(
          e.x,
          ARENA_GROUND_Y - e.airY - 148,
          `-${res.damage}`,
          voidBoost || animeBoost ? '#e879f9' : move.isHeavy ? '#facc15' : '#ffffff',
          Boolean(move.isHeavy)
        );
        if (move.isSweep || move.knockdown) {
          this.spawnGroundDecal(e.x, 48, 'skid', 'rgba(15, 23, 42, 0.7)', 1.8);
        }
      }
    }
  }

  private resolvePlayerThrow(): void {
    const p = this.player;
    const prof = CHARACTERS[this.selectedCharacter];
    const target = this.getNearestLivingEnemy(p);
    if (!target || Math.abs(target.x - p.x) > FIGHT_MOVES.throw_start.rangeX) {
      p.moveHitConnected = true;
      p.state = 'throw_whiff';
      p.stateTimer = 0.28;
      p.stateDuration = 0.28;
      p.activeMove = null;
      return;
    }

    const res = resolveThrowAttempt({
      attackerFacing: p.facing,
      attackerDamageMult: prof.damageMult,
      defender: target,
    });
    const idx = this.enemies.findIndex((e) => e.id === target.id);
    if (idx >= 0) this.enemies[idx] = res.defender;

    if (res.outcome === 'teched') {
      p.moveHitConnected = true;
      p.state = 'throw_tech';
      p.stateTimer = 0.34;
      p.stateDuration = 0.34;
      p.vx = -p.facing * 240;
      p.activeMove = null;
      audio.playParry();
      this.setCallout('THROW TECH!');
      this.spawnBurst((p.x + target.x) / 2, ARENA_GROUND_Y - 72, '#38bdf8', 14);
      this.spawnDamagePopup((p.x + target.x) / 2, ARENA_GROUND_Y - 152, 'TECH!', '#67e8f9', true);
    } else if (res.outcome === 'thrown') {
      p.moveHitConnected = true;
      p.state = 'throw_exec';
      p.stateTimer = 0.38;
      p.stateDuration = 0.38;
      p.activeMove = null;
      this.totalDamageDealt += res.damage;
      this.comboCount += 1;
      this.comboResetTimer = 1.6;
      this.maxCombo = Math.max(this.maxCombo, this.comboCount);
      this.shakeTrauma = 0.55;
      audio.playThrow();
      this.setCallout('THROW!');
      this.spawnBurst(target.x, ARENA_GROUND_Y - 66, '#facc15', 16);
      this.spawnDamagePopup(target.x, ARENA_GROUND_Y - 152, `-${res.damage}`, '#facc15', true);
    }
  }

  private updateEnemyFighter(e: FighterActor, idx: number, dt: number): void {
    e.hitFlash = Math.max(0, e.hitFlash - dt);
    e.invulnTimer = Math.max(0, e.invulnTimer - dt);
    e.parryWindowTimer = Math.max(0, e.parryWindowTimer - dt);
    e.voidStunTimer = Math.max(0, e.voidStunTimer - dt);
    e.aiBurstCooldown = Math.max(0, e.aiBurstCooldown - dt);
    e.animTime += dt;

    if (e.state !== 'block_stand' && e.state !== 'block_crouch') {
      e.guardMeter = clamp(e.guardMeter + 7 * dt, 0, 100);
    }
    e.dizzyMeter = Math.max(0, e.dizzyMeter - 5 * dt);

    this.stepActorPhysics(e, dt);

    if (e.isDead || e.state === 'ko') return;

    if (e.voidStunTimer > 0) {
      e.vx = 0;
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
      'throw_tech',
      'look_up',
    ];
    if (lockedStates.includes(e.state)) {
      e.stateTimer -= dt;
      if (e.stateTimer <= 0) {
        if (e.state === 'ground_bounce') {
          e.state = 'knockdown';
          e.stateTimer = 0.45;
          e.stateDuration = 0.45;
        } else if (e.state === 'knockdown') {
          e.state = 'wakeup';
          e.stateTimer = 0.3;
          e.stateDuration = 0.3;
          e.invulnTimer = 0.36;
          e.vx = -e.facing * 120;
        } else {
          e.state = 'idle';
        }
      }
      return;
    }

    const cfg = e.enemyKind === 'enforcer' ? ENEMY_CONFIGS.enforcer : ENEMY_CONFIGS.raider;

    if (e.state === 'attack' && e.activeMove) {
      const move = FIGHT_MOVES[e.activeMove];
      const timing = getScaledMoveTiming(move, cfg.attackSpeedMult);
      e.stateTimer -= dt;
      const elapsed = timing.totalSec - e.stateTimer;
      if (!e.moveHitConnected && elapsed >= timing.startupSec && elapsed <= timing.startupSec + timing.activeSec) {
        e.moveHitConnected = true;
        const dx = this.player.x - e.x;
        if (dx * e.facing >= -24 && Math.abs(dx) <= move.rangeX && Math.abs(this.player.airY - e.airY) <= 92) {
          const res = resolveStrike({
            attackerDamageMult: cfg.damageMult,
            attackerFacing: e.facing,
            moveId: e.activeMove,
            defender: this.player,
            comboCount: 0,
          });
          this.player = res.defender;
          if (res.outcome === 'parried') {
            audio.playParry();
            this.superCooldown = Math.max(0, this.superCooldown - 2.0);
            this.hitstopTimer = 0.08;
            this.setCallout('PARRY!');
            this.spawnBurst(this.player.x + this.player.facing * 24, ARENA_GROUND_Y - 76, '#67e8f9', 16);
            this.slashEffects.push({
              x: this.player.x + this.player.facing * 24,
              y: ARENA_GROUND_Y - 76,
              facing: this.player.facing,
              kind: 'parry',
              color: '#67e8f9',
              timer: 0.28,
              duration: 0.28,
              scale: 1.15,
            });
            this.spawnDamagePopup(this.player.x, ARENA_GROUND_Y - 156, 'PARRY!', '#67e8f9', true);
            e.state = 'hit_light_stand';
            e.stateTimer = 0.36;
            e.stateDuration = 0.36;
            e.activeMove = null;
            return;
          } else if (res.outcome === 'guard_break') {
            audio.playGuardBreak();
            this.hitstopTimer = 0.08;
            this.shakeTrauma = 0.7;
            this.setCallout('GUARD BROKEN!');
            this.spawnBurst(this.player.x, ARENA_GROUND_Y - 74, '#ef4444', 16);
            this.spawnDamagePopup(this.player.x, ARENA_GROUND_Y - 158, 'GUARD BROKEN!', '#f87171', true);
          } else if (res.outcome === 'blocked') {
            audio.playBlock();
            this.hitstopTimer = 0.03;
            this.spawnBurst(this.player.x + this.player.facing * 24, ARENA_GROUND_Y - 72, '#38bdf8', 7);
            this.slashEffects.push({
              x: this.player.x + this.player.facing * 22,
              y: ARENA_GROUND_Y - 72,
              facing: this.player.facing,
              kind: 'guard',
              color: '#38bdf8',
              timer: 0.2,
              duration: 0.2,
              scale: 1.0,
            });
          } else if (res.outcome === 'hit') {
            this.comboCount = 0;
            this.hitstopTimer = move.isHeavy ? 0.07 : 0.04;
            this.shakeTrauma = Math.min(1, this.shakeTrauma + 0.45);
            audio.playHit(move.isHeavy ? 'heavy' : 'medium');
            this.spawnBurst(this.player.x, ARENA_GROUND_Y - this.player.airY - 68, '#ef4444', 14);
            this.spawnDamagePopup(this.player.x, ARENA_GROUND_Y - this.player.airY - 148, `-${res.damage}`, '#f87171', Boolean(move.isHeavy));
          }
        }
      }
      if (e.stateTimer <= 0) {
        e.activeMove = null;
        e.state = 'idle';
      }
      return;
    }

    e.facing = this.player.x >= e.x ? 1 : -1;
    const dist = Math.abs(this.player.x - e.x);
    const otherAttacking = this.enemies.some((other, oi) => oi !== idx && !other.isDead && other.state === 'attack');

    if (this.player.state === 'attack' && dist < 130 && e.aiThinkTimer <= 0.15) {
      const roll = Math.random();
      if (roll < 0.34) {
        e.vx = 0;
        e.state = this.player.activeMove?.startsWith('c') ? 'block_crouch' : 'block_stand';
        e.aiThinkTimer = 0.24;
        return;
      }
    }

    e.aiThinkTimer -= dt;
    const desiredDist = idx === 0 ? 78 : 132;
    if (dist > desiredDist + 16) {
      e.vx = e.facing * cfg.walkSpeed;
      e.walkCycle += dt * 3.5;
      e.state = 'walk_fwd';
    } else if (dist < 48) {
      e.vx = -e.facing * cfg.walkSpeed * 0.72;
      e.walkCycle += dt * 3.0;
      e.state = 'walk_back';
    } else {
      e.vx = 0;
      e.state = 'idle';
    }

    if (!otherAttacking && dist <= 104 && e.aiThinkTimer <= 0 && e.aiBurstCooldown <= 0) {
      const pool: FighterMoveId[] =
        dist < 76 ? ['lp', 'mp', 'clk', 'chk'] : ['mk', 'hp', 'overhead', 'hk'];
      const chosen = pool[Math.floor(Math.random() * pool.length)];
      const move = FIGHT_MOVES[chosen];
      const timing = getScaledMoveTiming(move, cfg.attackSpeedMult);
      e.state = 'attack';
      e.activeMove = chosen;
      e.moveHitConnected = false;
      e.stateDuration = timing.totalSec;
      e.stateTimer = timing.totalSec;
      e.vx = e.facing * 45;
      e.aiBurstCooldown = e.enemyKind === 'enforcer' ? 0.92 : 1.18;
      e.aiThinkTimer = 0.35;
      this.spawnMoveSlash(e, chosen);
      audio.playStrike(move.isHeavy ? 'heavy' : 'light');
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
    const minGap = 42;
    for (const e of this.enemies) {
      if (e.isDead || this.player.airY > 24 || e.airY > 24) continue;
      const dx = e.x - this.player.x;
      if (Math.abs(dx) < minGap) {
        const push = (minGap - Math.abs(dx)) * 0.5;
        const dir = dx >= 0 ? 1 : -1;
        this.player.x = clamp(this.player.x - dir * push, ARENA_LEFT_BOUND, ARENA_RIGHT_BOUND);
        e.x = clamp(e.x + dir * push, ARENA_LEFT_BOUND, ARENA_RIGHT_BOUND);
      }
    }
  }

  private emitHud(force: boolean): void {
    const prof = CHARACTERS[this.selectedCharacter];
    const snapshot: HudSnapshot = {
      gameState: this.gameState,
      phase: this.phase,
      selectedCharacter: this.selectedCharacter,
      cutsceneIndex: this.cutsceneIndex,
      cutsceneBeat:
        this.phase === 'cutscene_intro' ? INTRO_CUTSCENE_BEATS[this.cutsceneIndex] : null,
      playerHp: Math.round(this.player.hp),
      playerTrailingHp: Math.round(this.player.trailingHp),
      playerMaxHp: this.player.maxHp,
      playerGuard: Math.round(this.player.guardMeter),
      playerDizzy: Math.round(this.player.dizzyMeter),
      playerState: this.player.state,
      superName: prof.superName,
      superCooldown: Number(this.superCooldown.toFixed(1)),
      superMaxCooldown: this.superMaxCooldown,
      superReady: this.superCooldown <= 0 && !this.activeSuper,
      superActiveName: this.activeSuper
        ? this.activeSuper.charId === 'M'
          ? `ANIME MODE ${Math.max(0, this.activeSuper.timer).toFixed(1)}s`
          : this.activeSuper.name
        : null,
      comboCount: this.comboCount,
      maxCombo: this.maxCombo,
      totalDamageDealt: this.totalDamageDealt,
      lastCallout: this.lastCallout,
      enemies: this.enemies.map((e) => ({
        id: e.id,
        name: e.name,
        hp: Math.round(e.hp),
        trailingHp: Math.round(e.trailingHp),
        maxHp: e.maxHp,
        guardMeter: Math.round(e.guardMeter),
        dizzyMeter: Math.round(e.dizzyMeter),
        state: e.state,
        isDead: e.isDead,
      })),
      enemiesAlive: this.enemies.filter((e) => !e.isDead).length,
      enemiesTotal: this.enemies.length,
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
      if (this.titleDisplayChar === 'M') {
        renderTitleHomeAnimeScene(ctx, this.elapsedTotal);
      } else {
        const swayX = Math.sin(this.elapsedTotal * 0.75) * 4;
        const swayY = Math.cos(this.elapsedTotal * 0.55) * 2;
        ctx.save();
        ctx.translate(580, 270);
        ctx.scale(this.titleCamZoom, this.titleCamZoom);
        ctx.translate(-(this.titleCamX + swayX), -(this.titleCamY + swayY));

        this.renderJungleBackdrop(ctx);
        this.renderJungleRoad(ctx);
        renderArenaEnvironmentDetails(ctx, this.scrollX, ROAD_TOP, ROAD_BOTTOM, this.elapsedTotal);
        this.renderTitleCruise(ctx);
        this.renderParticles(ctx);
        this.renderJungleForeground(ctx);
        ctx.restore();

        this.renderCinemaAtmosphere(ctx, true);
      }

      // Soft left gradient behind minimal dropdown selector for crisp contrast
      const shadeW = this.titleDisplayChar === 'M' ? 360 : 420;
      const leftShade = ctx.createLinearGradient(0, 0, shadeW, 0);
      leftShade.addColorStop(0, 'rgba(5, 9, 14, 0.72)');
      leftShade.addColorStop(0.7, 'rgba(5, 9, 14, 0.25)');
      leftShade.addColorStop(1, 'rgba(5, 9, 14, 0)');
      ctx.fillStyle = leftShade;
      ctx.fillRect(0, 0, shadeW, VIRTUAL_HEIGHT);

      // Black fadeout / fade-in veil when switching characters on the main menu
      if (this.titleCharFadeTimer > 0) {
        let fadeAlpha: number;
        if (this.titleFadeFullBlack) {
          const p = 1 - clamp(this.titleCharFadeTimer / this.titleCharFadeDuration, 0, 1);
          fadeAlpha = p < 0.5 ? smoothstep(p * 2) : smoothstep((1 - p) * 2);
        } else {
          const ratio = clamp(this.titleCharFadeTimer / this.titleCharFadeDuration, 0, 1);
          fadeAlpha = ratio * ratio * 0.58;
        }
        ctx.fillStyle = `rgba(4, 7, 12, ${fadeAlpha.toFixed(3)})`;
        ctx.fillRect(0, 0, VIRTUAL_WIDTH, VIRTUAL_HEIGHT);
      }

      ctx.restore();
      return;
    }

    if (this.phase === 'cutscene_intro') {
      const swayX = Math.sin(this.elapsedTotal * 0.8) * 2.2;
      const swayY = Math.cos(this.elapsedTotal * 0.6) * 1.1;
      const stalled = INTRO_CUTSCENE_BEATS[this.cutsceneIndex]?.sceneState !== 'riding';

      ctx.save();
      ctx.translate(VIRTUAL_WIDTH / 2, VIRTUAL_HEIGHT / 2);
      ctx.scale(this.cutsceneCamZoom, this.cutsceneCamZoom);
      ctx.translate(-(this.cutsceneCamX + swayX), -(this.cutsceneCamY + swayY));

      this.renderJungleBackdrop(ctx);
      this.renderJungleRoad(ctx);
      renderArenaEnvironmentDetails(
        ctx,
        this.scrollX,
        ROAD_TOP,
        ROAD_BOTTOM,
        this.elapsedTotal,
        stalled ? 446 : undefined,
        stalled ? 396 : undefined
      );
      drawGroundDecals(ctx, this.groundDecals);
      this.renderCutsceneActors(ctx);
      this.renderParticles(ctx);
      this.renderJungleForeground(ctx);
      ctx.restore();

      this.renderCinemaAtmosphere(ctx, false);
    } else {
      this.renderJungleBackdrop(ctx);
      this.renderJungleRoad(ctx);
      renderArenaEnvironmentDetails(
        ctx,
        this.scrollX,
        ROAD_TOP,
        ROAD_BOTTOM,
        this.elapsedTotal,
        218,
        356
      );
      this.renderFightArena(ctx);
      this.renderParticles(ctx);

      if (!(this.activeSuper && this.activeSuper.charId === 'N')) {
        this.renderJungleForeground(ctx);
      }
    }

    // Center "FIGHT!" arcade splash announcement
    if (this.fightSplashText && this.fightSplashTimer > 0) {
      const t = 1 - this.fightSplashTimer / 1.2;
      const alpha = t < 0.72 ? 1 : clamp((1 - t) / 0.28, 0, 1);
      const scale = t < 0.16 ? 1.45 - (t / 0.16) * 0.45 : 1 + t * 0.08;
      ctx.save();
      ctx.translate(VIRTUAL_WIDTH / 2, 224);
      ctx.scale(scale, scale);
      ctx.globalAlpha = alpha;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = 'bold 54px Silkscreen, monospace';
      ctx.fillStyle = '#090b10';
      ctx.fillText(this.fightSplashText, 4, 4);
      ctx.strokeStyle = '#7c2d12';
      ctx.lineWidth = 6;
      ctx.strokeText(this.fightSplashText, 0, 0);
      ctx.fillStyle = '#facc15';
      ctx.fillText(this.fightSplashText, 0, 0);
      ctx.restore();
    }

    // Slow cinematic fade veil between cutscene and battlefield
    if (this.transitionMode !== 'none') {
      const p = clamp(this.transitionTimer / Math.max(0.01, this.transitionDuration), 0, 1);
      const fadeAlpha = this.transitionMode === 'fade_out' ? 1 - p : p;
      ctx.fillStyle = `rgba(4, 7, 12, ${fadeAlpha.toFixed(3)})`;
      ctx.fillRect(0, 0, VIRTUAL_WIDTH, VIRTUAL_HEIGHT);
    }

    ctx.restore();
  }

  private renderCinemaAtmosphere(ctx: CanvasRenderingContext2D, isTitle: boolean): void {
    ctx.save();

    // Oblique cool moonbeam shafts piercing the jungle canopy
    for (let i = 0; i < 3; i++) {
      const drift = ((i * 340 - Math.floor(this.scrollX * 0.22)) % 1160 + 1160) % 1160 - 120;
      const beam = ctx.createLinearGradient(drift, 0, drift + 160, ROAD_BOTTOM);
      beam.addColorStop(0, 'rgba(186, 230, 253, 0.055)');
      beam.addColorStop(0.55, 'rgba(148, 163, 184, 0.032)');
      beam.addColorStop(1, 'rgba(148, 163, 184, 0)');
      ctx.fillStyle = beam;
      ctx.beginPath();
      ctx.moveTo(drift, 0);
      ctx.lineTo(drift + 92, 0);
      ctx.lineTo(drift + 240, ROAD_BOTTOM);
      ctx.lineTo(drift + 95, ROAD_BOTTOM);
      ctx.closePath();
      ctx.fill();
    }

    // Subtle midnight highway mist hugging upper guardrail & shoulder
    const mist = ctx.createLinearGradient(0, ROAD_TOP - 24, 0, ROAD_TOP + 34);
    mist.addColorStop(0, 'rgba(148, 163, 184, 0)');
    mist.addColorStop(0.5, 'rgba(186, 230, 253, 0.065)');
    mist.addColorStop(1, 'rgba(148, 163, 184, 0)');
    ctx.fillStyle = mist;
    ctx.fillRect(0, ROAD_TOP - 24, VIRTUAL_WIDTH, 58);

    // Subtle theatrical cinema vignette around edges
    const vig = ctx.createRadialGradient(
      isTitle ? 560 : VIRTUAL_WIDTH / 2,
      VIRTUAL_HEIGHT * 0.5,
      VIRTUAL_WIDTH * 0.28,
      VIRTUAL_WIDTH / 2,
      VIRTUAL_HEIGHT * 0.5,
      VIRTUAL_WIDTH * 0.68
    );
    vig.addColorStop(0, 'rgba(4, 7, 14, 0)');
    vig.addColorStop(1, 'rgba(4, 7, 14, 0.42)');
    ctx.fillStyle = vig;
    ctx.fillRect(0, 0, VIRTUAL_WIDTH, VIRTUAL_HEIGHT);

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

    // Rich nocturnal wet asphalt gradient (zero ugly brown blocks)
    const roadGrad = ctx.createLinearGradient(0, ROAD_TOP, 0, ROAD_BOTTOM);
    roadGrad.addColorStop(0, '#272d3c');
    roadGrad.addColorStop(0.42, '#333b4d');
    roadGrad.addColorStop(0.56, '#363f52');
    roadGrad.addColorStop(1, '#232836');
    ctx.fillStyle = roadGrad;
    ctx.fillRect(startX, ROAD_TOP, spanW, ROAD_BOTTOM - ROAD_TOP);

    // Subtle longitudinal tire-wear grooves in both lanes
    ctx.fillStyle = 'rgba(13, 18, 30, 0.25)';
    ctx.fillRect(startX, ROAD_TOP + 26, spanW, 14);
    ctx.fillRect(startX, ROAD_TOP + 54, spanW, 12);
    ctx.fillRect(startX, ROAD_BOTTOM - 58, spanW, 14);
    ctx.fillRect(startX, ROAD_BOTTOM - 32, spanW, 12);

    // Subtle moonlight sheen streaks & asphalt aggregate texture
    const speckOffset = Math.floor(this.scrollX) % 96;
    ctx.fillStyle = 'rgba(186, 230, 253, 0.045)';
    for (let x = -speckOffset - 288; x < VIRTUAL_WIDTH + 360; x += 48) {
      ctx.fillRect(x + 6, ROAD_TOP + 22, 10, 1);
      ctx.fillRect(x + 26, ROAD_TOP + 68, 12, 1);
      ctx.fillRect(x + 14, ROAD_TOP + 114, 9, 1);
      ctx.fillRect(x + 34, ROAD_TOP + 148, 14, 1);
    }

    // Curb edge & foreground earth verge
    ctx.fillStyle = '#242c37';
    ctx.fillRect(startX, ROAD_TOP, spanW, 5);
    ctx.fillStyle = '#111622';
    ctx.fillRect(startX, ROAD_TOP + 5, spanW, 2);
    ctx.fillStyle = '#0c1018';
    ctx.fillRect(startX, ROAD_BOTTOM - 6, spanW, 8);
    ctx.fillStyle = '#070d10';
    ctx.fillRect(startX, ROAD_BOTTOM + 2, spanW, VIRTUAL_HEIGHT - ROAD_BOTTOM + 160);

    // Painted highway lane dashes with crisp dark edge contrast
    const dashOffset = Math.floor(this.scrollX) % 96;
    const midY = Math.round((ROAD_TOP + ROAD_BOTTOM) / 2);
    for (let x = -dashOffset - 288; x < VIRTUAL_WIDTH + 360; x += 96) {
      ctx.fillStyle = 'rgba(15, 23, 42, 0.45)';
      ctx.fillRect(x + 1, midY + 4, 52, 2);
      ctx.fillStyle = '#cbd5e1';
      ctx.fillRect(x, midY, 52, 4);
    }
  }

  private renderTitleCruise(ctx: CanvasRenderingContext2D): void {
    const weaveRed = Math.sin(this.elapsedTotal * 1.15) * 5;
    const weaveWhite = Math.sin(this.elapsedTotal * 1.15 + 1.4) * 5;
    const redX = 508 + weaveRed;
    const redY = 338;
    const whiteX = 684 + weaveWhite;
    const whiteY = 384;

    const selectedOnRed = this.selectedCharacter === 'J' || this.selectedCharacter === 'N';
    const focusX = selectedOnRed ? redX - 6 : whiteX - 6;
    const focusY = selectedOnRed ? redY : whiteY;

    // Subtle cinema key-light pool beneath the focused scooter
    const accent = CHARACTERS[this.selectedCharacter].accentHex;
    const keyPool = ctx.createRadialGradient(focusX, focusY - 12, 8, focusX, focusY - 12, 92);
    keyPool.addColorStop(0, 'rgba(250, 204, 21, 0.14)');
    keyPool.addColorStop(0.65, 'rgba(56, 189, 248, 0.05)');
    keyPool.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = keyPool;
    ctx.beginPath();
    ctx.ellipse(focusX, focusY - 6, 92, 28, 0, 0, Math.PI * 2);
    ctx.fill();

    const redLean = Math.cos(this.elapsedTotal * 1.15) * 0.08;
    drawShadow(ctx, redX, redY, 50, 10);
    if (!drawRideSheet(ctx, { x: redX, y: redY, scooter: 'red', time: this.elapsedTotal, lean: redLean })) {
      drawScooterWithRiders(ctx, {
        x: redX,
        y: redY,
        scooter: 'red',
        driver: 'J',
        passenger: 'N',
        speedRatio: 0.92,
        lean: redLean,
        lookback: this.elapsedTotal % 4.2 > 3.1,
        time: this.elapsedTotal,
      });
    }

    const whiteLean = Math.cos(this.elapsedTotal * 1.15 + 1.4) * 0.08;
    drawShadow(ctx, whiteX, whiteY, 52, 10);
    if (
      !drawRideSheet(ctx, { x: whiteX, y: whiteY, scooter: 'white', time: this.elapsedTotal + 0.3, lean: whiteLean })
    ) {
      drawScooterWithRiders(ctx, {
        x: whiteX,
        y: whiteY,
        scooter: 'white',
        driver: 'S',
        passenger: 'P',
        speedRatio: 0.92,
        lean: whiteLean,
        time: this.elapsedTotal + 0.3,
      });
    }

    // Subtle overhead cinema rim spotlight centered softly on chosen character
    const redLayout = RIDE_SHEET_LAYOUT.red;
    const whiteLayout = RIDE_SHEET_LAYOUT.white;
    const spotFocusX =
      this.selectedCharacter === 'J'
        ? redX + redLayout.driverX
        : this.selectedCharacter === 'N'
        ? redX + redLayout.passengerX
        : this.selectedCharacter === 'S'
        ? whiteX + whiteLayout.driverX
        : whiteX + whiteLayout.passengerX;
    ctx.save();
    const beam = ctx.createLinearGradient(spotFocusX, focusY - 190, spotFocusX, focusY + 12);
    beam.addColorStop(0, 'rgba(255, 255, 255, 0)');
    beam.addColorStop(0.55, 'rgba(250, 204, 21, 0.065)');
    beam.addColorStop(1, 'rgba(250, 204, 21, 0.14)');
    ctx.fillStyle = beam;
    ctx.beginPath();
    ctx.moveTo(spotFocusX - 12, focusY - 190);
    ctx.lineTo(spotFocusX + 12, focusY - 190);
    ctx.lineTo(spotFocusX + 46, focusY + 10);
    ctx.lineTo(spotFocusX - 46, focusY + 10);
    ctx.closePath();
    ctx.fill();

    // Subtle glowing accent ring directly under selected character's scooter
    ctx.strokeStyle = accent;
    ctx.globalAlpha = 0.35 + Math.sin(this.elapsedTotal * 4) * 0.12;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.ellipse(focusX, focusY + 1, 52, 12, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  private renderCutsceneActors(ctx: CanvasRenderingContext2D): void {
    const beat = INTRO_CUTSCENE_BEATS[this.cutsceneIndex];
    const progress = clamp(1 - this.cutsceneTimer / Math.max(0.01, beat.durationSec), 0, 1);

    if (beat.sceneState === 'riding') {
      const redX = 330 + Math.sin(this.elapsedTotal * 1.4) * 8;
      const redY = 358 + Math.sin(this.elapsedTotal * 1.1) * 3;
      const whiteX = 516 + Math.cos(this.elapsedTotal * 1.3) * 8;
      const whiteY = 412 + Math.cos(this.elapsedTotal * 1.0) * 3;

      drawShadow(ctx, redX, redY, 44, 10);
      drawScooterWithRiders(ctx, {
        x: redX,
        y: redY,
        scooter: 'red',
        driver: 'J',
        passenger: 'N',
        speedRatio: 1,
        lean: Math.cos(this.elapsedTotal * 1.4) * 0.1,
        lookback: this.elapsedTotal % 3.2 > 2.1,
        time: this.elapsedTotal,
      });

      drawShadow(ctx, whiteX, whiteY, 44, 10);
      drawScooterWithRiders(ctx, {
        x: whiteX,
        y: whiteY,
        scooter: 'white',
        driver: 'S',
        passenger: 'P',
        speedRatio: 1,
        lean: -Math.sin(this.elapsedTotal * 1.3) * 0.1,
        time: this.elapsedTotal + 0.35,
      });
      return;
    }

    // Scene 2+: Red scooter pulls over left, White scooter stalls in lane
    const brakeT = beat.sceneState === 'malfunction' ? easeOutCubic(progress / 0.28) : 1;
    const redX = lerp(330, 238, brakeT);
    const redY = lerp(358, 350, brakeT);
    const whiteX = lerp(516, 446, brakeT);
    const whiteY = lerp(412, 396, brakeT);
    const rollSpeed = beat.sceneState === 'malfunction' ? Math.max(0, 1 - progress / 0.28) : 0;

    drawShadow(ctx, redX, redY, 44, 10);
    drawScooterWithRiders(ctx, {
      x: redX,
      y: redY,
      scooter: 'red',
      driver: beat.sceneState === 'malfunction' && progress < 0.3 ? 'J' : undefined,
      passenger: beat.sceneState === 'malfunction' && progress < 0.3 ? 'N' : undefined,
      speedRatio: rollSpeed,
      time: this.elapsedTotal,
    });

    drawShadow(ctx, whiteX, whiteY, 44, 10);
    drawScooterWithRiders(ctx, {
      x: whiteX,
      y: whiteY,
      scooter: 'white',
      driver: beat.sceneState === 'malfunction' && progress < 0.3 ? 'S' : undefined,
      passenger: beat.sceneState === 'malfunction' && progress < 0.3 ? 'P' : undefined,
      speedRatio: rollSpeed,
      sputtering: true,
      time: this.elapsedTotal,
    });

    // Smooth walking dismount into natural blocking once scooters pull over
    if (beat.sceneState === 'malfunction' && progress < 0.3) {
      return;
    }

    const walkT = beat.sceneState === 'malfunction' ? smoothstep((progress - 0.3) / 0.34) : 1;
    const walkingOut = beat.sceneState === 'malfunction' && walkT < 0.99;

    const jX = lerp(236, 314, walkT);
    const jY = lerp(354, 368, walkT);
    const nX = lerp(212, 354, walkT);
    const nY = lerp(358, 386, walkT);
    const sX = lerp(448, 514, walkT);
    const sY = lerp(398, 408, walkT);
    const pX = lerp(420, 406, walkT);
    const pY = lerp(404, 412, walkT);

    const isMalfunction = beat.sceneState === 'malfunction';
    const isArrive = beat.sceneState === 'bandits_arrive';

    const actors: Array<{
      id: CharacterId;
      x: number;
      y: number;
      facing: 1 | -1;
      action: 'idle' | 'walk' | 'talk' | 'repair';
      walkPhase: number;
    }> = [
      {
        id: 'J',
        x: jX,
        y: jY,
        facing: 1,
        action: walkingOut ? 'walk' : 'idle',
        walkPhase: walkT * 10,
      },
      {
        id: 'N',
        x: nX,
        y: nY,
        facing: 1,
        action: walkingOut ? 'walk' : 'idle',
        walkPhase: walkT * 10 + 1.2,
      },
      {
        id: 'S',
        x: sX,
        y: sY,
        facing: isArrive || beat.sceneState === 'threaten' ? 1 : -1,
        action: walkingOut ? 'walk' : isMalfunction ? 'talk' : 'idle',
        walkPhase: walkT * 9 + 0.5,
      },
      {
        id: 'P',
        x: pX,
        y: pY,
        facing: 1,
        action: walkingOut ? 'walk' : isMalfunction ? 'repair' : isArrive ? 'talk' : 'idle',
        walkPhase: walkT * 9.5 + 2.0,
      },
    ];

    // Sort actors by Y depth so foreground characters overlap cleanly
    actors.sort((a, b) => a.y - b.y);
    for (const a of actors) {
      drawShadow(ctx, a.x, a.y, 18, 6);
      drawCharacterSprite(ctx, a.id, a.x, a.y, {
        facing: a.facing,
        action: a.action,
        walkPhase: a.walkPhase,
        time: this.elapsedTotal,
      });
    }

    // Oncoming headlight sweep from offscreen right before chopper enters
    if (isArrive && progress < 0.45) {
      const sweepAlpha = clamp(1 - progress / 0.45, 0, 1) * 0.28;
      const preGlow = ctx.createLinearGradient(VIRTUAL_WIDTH + 60, 320, 680, 380);
      preGlow.addColorStop(0, `rgba(254, 240, 138, ${sweepAlpha.toFixed(3)})`);
      preGlow.addColorStop(1, 'rgba(254, 240, 138, 0)');
      ctx.fillStyle = preGlow;
      ctx.beginPath();
      ctx.moveTo(VIRTUAL_WIDTH + 80, 260);
      ctx.lineTo(VIRTUAL_WIDTH + 80, 440);
      ctx.lineTo(660, 395);
      ctx.lineTo(660, 325);
      ctx.closePath();
      ctx.fill();
    }

    if (isArrive || beat.sceneState === 'threaten') {
      const bikeEase = isArrive ? easeOutCubic((progress - 0.14) / 0.72) : 1;
      const bikeX = lerp(1040, 748, bikeEase);
      drawShadow(ctx, bikeX, 380, 56, 12);
      drawBanditMotorbike(ctx, bikeX, 380, {
        hasDriver: isArrive,
        hasSecondRider: isArrive,
        facing: -1,
        time: this.elapsedTotal,
      });

      if (beat.sceneState === 'threaten') {
        const strideT = smoothstep(progress / 0.36);
        const striding = strideT < 0.99;
        const b1X = lerp(724, 608, strideT);
        const b1Y = lerp(374, 370, strideT);
        const b2X = lerp(754, 658, strideT);
        const b2Y = lerp(392, 420, strideT);

        drawShadow(ctx, b1X, b1Y, 20, 7);
        drawBanditSprite(ctx, {
          x: b1X,
          y: b1Y,
          facing: -1,
          weapon: 'wrench',
          state: striding ? 'approach' : 'idle',
          walkPhase: strideT * 9,
          hitFlash: false,
          talking: !striding,
          time: this.elapsedTotal,
        });

        drawShadow(ctx, b2X, b2Y, 20, 7);
        drawBanditSprite(ctx, {
          x: b2X,
          y: b2Y,
          facing: -1,
          weapon: 'crowbar',
          state: striding ? 'approach' : 'idle',
          walkPhase: strideT * 9 + 1.5,
          hitFlash: false,
          talking: false,
          time: this.elapsedTotal,
        });
      }
    }
  }

  private renderFightArena(ctx: CanvasRenderingContext2D): void {
    const inVoid = this.activeSuper?.charId === 'N';
    if (!inVoid) {
      drawShadow(ctx, 168, 324, 40, 8, 0.35);
      drawScooterWithRiders(ctx, { x: 168, y: 324, scooter: 'red', speedRatio: 0, time: this.elapsedTotal });

      drawShadow(ctx, 218, 356, 40, 8, 0.35);
      drawScooterWithRiders(ctx, {
        x: 218,
        y: 356,
        scooter: 'white',
        speedRatio: 0,
        sputtering: true,
        time: this.elapsedTotal,
      });

      drawShadow(ctx, 825, 336, 50, 10, 0.35);
      drawBanditMotorbike(ctx, 825, 336, {
        hasDriver: false,
        hasSecondRider: false,
        facing: -1,
        time: this.elapsedTotal,
      });

      const friends: CharacterId[] = (['J', 'N', 'P', 'S'] as CharacterId[]).filter(
        (id) => id !== this.selectedCharacter
      );
      friends.forEach((fid, idx) => {
        const fx = 84 + idx * 30;
        const fy = 324 + (idx % 2) * 12;
        drawShadow(ctx, fx, fy, 14, 5, 0.3);
        drawCharacterSprite(ctx, fid, fx, fy, {
          facing: 1,
          action: this.comboCount >= 3 && idx === 0 ? 'talk' : 'idle',
          time: this.elapsedTotal + idx * 0.7,
        });
      });
    }

    // Ground decals (skids, Moon crater, Ultimate Smash fractures)
    drawGroundDecals(ctx, this.groundDecals);

    // Super world FX BEFORE fighters/spotlights so Void Domain paints black behind fighters
    if (this.activeSuper) {
      renderSuperWorldFx(ctx, this.activeSuper, this.player, this.enemies, ARENA_GROUND_Y, this.elapsedTotal);
    }

    // Subtle dramatic spotlights on living enemies & player
    for (const e of this.enemies) {
      drawActorSpotlight(ctx, e, ARENA_GROUND_Y, this.elapsedTotal, inVoid);
    }
    drawActorSpotlight(
      ctx,
      this.player,
      ARENA_GROUND_Y,
      this.elapsedTotal,
      inVoid,
      this.activeSuper?.charId === 'M'
    );

    // Draw enemies first, then player on top for clear foreground readability
    for (const e of this.enemies) {
      drawFighterSprite(ctx, e, ARENA_GROUND_Y, this.elapsedTotal, this.activeSuper);
    }
    drawFighterSprite(ctx, this.player, ARENA_GROUND_Y, this.elapsedTotal, this.activeSuper);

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
