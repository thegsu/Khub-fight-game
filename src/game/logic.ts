import { CHARACTERS, FIGHT_MOVES, ROUNDS_TO_WIN, SUPER_CONSTANTS } from './constants';
import type {
  CharacterId,
  FighterActor,
  FighterMoveId,
  FighterState,
  HitHeight,
  JumpStage,
  MoveSpec,
} from './types';

export function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

export function gainSuperMeter(current: number, amount: number): number {
  return clamp(Math.round(current + amount), 0, 100);
}

export function getScaledMoveTiming(
  move: MoveSpec,
  attackSpeedMult: number,
  voidBoost = false,
  animeBoost = false
): { startupSec: number; activeSec: number; recoverySec: number; totalSec: number } {
  const speed =
    attackSpeedMult *
    (voidBoost ? SUPER_CONSTANTS.N_VOID_ATK_SPEED_MULT : 1) *
    (animeBoost ? SUPER_CONSTANTS.M_ANIME_ATK_SPEED_MULT : 1);
  const startupSec = Math.max(0.038, move.startupSec / speed);
  const activeSec = Math.max(0.045, move.activeSec / Math.sqrt(speed));
  const recoverySec = Math.max(0.068, move.recoverySec / speed);
  return {
    startupSec,
    activeSec,
    recoverySec,
    totalSec: startupSec + activeSec + recoverySec,
  };
}

export function getComboScaling(comboCount: number): number {
  if (comboCount <= 0) return 1;
  return clamp(1 - comboCount * 0.08, 0.45, 1);
}

export function canBlockAttack(defenderState: FighterState, hitHeight: HitHeight): boolean {
  if (hitHeight === 'unblockable') return false;
  if (defenderState === 'block_stand') {
    return hitHeight === 'high' || hitHeight === 'mid' || hitHeight === 'overhead';
  }
  if (defenderState === 'block_crouch') {
    return hitHeight === 'high' || hitHeight === 'mid' || hitHeight === 'low';
  }
  return false;
}

export function getJumpStage(
  airY: number,
  vy: number,
  stateTimer: number,
  stateDuration: number
): JumpStage {
  if (airY <= 0 && vy > 0 && stateDuration - stateTimer < 0.06) {
    return 'startup';
  }
  if (airY <= 0 && vy <= 0) {
    return 'landing';
  }
  if (Math.abs(vy) < 95) {
    return 'apex';
  }
  return vy > 0 ? 'rising' : 'falling';
}

export interface StrikeResolution {
  outcome: 'whiff' | 'parried' | 'blocked' | 'guard_break' | 'hit';
  damage: number;
  defender: FighterActor;
  callout: string | null;
}

export function resolveStrike(params: {
  attackerDamageMult: number;
  attackerFacing: 1 | -1;
  moveId: FighterMoveId;
  defender: FighterActor;
  voidBoost?: boolean;
  animeBoost?: boolean;
  comboCount?: number;
}): StrikeResolution {
  const {
    attackerDamageMult,
    attackerFacing,
    moveId,
    defender,
    voidBoost = false,
    animeBoost = false,
    comboCount = 0,
  } = params;
  const move = FIGHT_MOVES[moveId];

  if (defender.isDead || defender.state === 'ko' || defender.invulnTimer > 0) {
    return { outcome: 'whiff', damage: 0, defender, callout: null };
  }

  // Parry window deflects incoming strikes cleanly (unless unblockable)
  if (defender.parryWindowTimer > 0 && move.hitHeight !== 'unblockable') {
    const nextDef: FighterActor = {
      ...defender,
      state: 'parry',
      stateTimer: 0.24,
      stateDuration: 0.24,
      parryWindowTimer: 0,
      invulnTimer: 0.22,
      guardMeter: clamp(defender.guardMeter + 18, 0, 100),
      hitFlash: 0.14,
      vx: -attackerFacing * 55,
    };
    return {
      outcome: 'parried',
      damage: 0,
      defender: nextDef,
      callout: 'PARRY!',
    };
  }

  const voidDmgMult = voidBoost ? SUPER_CONSTANTS.N_VOID_DMG_MULT : 1;
  const animeDmgMult = animeBoost ? SUPER_CONSTANTS.M_ANIME_DMG_MULT : 1;
  const rawBase = move.damage * attackerDamageMult * voidDmgMult * animeDmgMult;

  // Blocking check (disabled while stunned in Void Domain or Dizzy)
  const canDefend = defender.voidStunTimer <= 0 && defender.state !== 'dizzy' && defender.airY <= 0;
  if (canDefend && canBlockAttack(defender.state, move.hitHeight)) {
    const chip = Math.max(1, Math.round(move.chipDamage * attackerDamageMult));
    const nextHp = Math.max(1, defender.hp - chip);
    const guardDefMult = defender.charId === 'K' ? 0.75 : defender.charId === 'L' ? 1.2 : 1;
    const nextGuard =
      defender.guardMeter - move.guardDamage * (attackerDamageMult > 1.15 ? 1.2 : 1) * guardDefMult;

    if (nextGuard <= 0) {
      const brokenDef: FighterActor = {
        ...defender,
        hp: nextHp,
        guardMeter: 0,
        dizzyMeter: 100,
        state: 'dizzy',
        stateTimer: 2.0,
        stateDuration: 2.0,
        vx: attackerFacing * move.pushbackX * 0.9,
        hitFlash: 0.18,
      };
      return {
        outcome: 'guard_break',
        damage: chip,
        defender: brokenDef,
        callout: 'GUARD BREAK!',
      };
    }

    const blockedDef: FighterActor = {
      ...defender,
      hp: nextHp,
      guardMeter: clamp(nextGuard, 0, 100),
      stateTimer: move.blockstunSec,
      stateDuration: move.blockstunSec,
      vx: attackerFacing * move.pushbackX * 0.55,
      hitFlash: 0.08,
    };
    return {
      outcome: 'blocked',
      damage: chip,
      defender: blockedDef,
      callout: 'BLOCKED',
    };
  }

  // Clean hit!
  const isCounter = defender.state === 'attack' && !defender.moveHitConnected;
  const scaling = getComboScaling(comboCount);
  const counterBonus = isCounter ? 1.16 : 1;
  const finalDamage = Math.max(2, Math.round(rawBase * scaling * counterBonus));
  const nextHp = Math.max(0, defender.hp - finalDamage);

  if (nextHp <= 0) {
    const koDef: FighterActor = {
      ...defender,
      hp: 0,
      isDead: true,
      state: 'ko',
      stateTimer: 99,
      stateDuration: 99,
      vx: attackerFacing * Math.max(180, move.pushbackX * 1.4),
      vy: Math.max(260, move.launchVy ?? 240),
      airY: Math.max(defender.airY, 4),
      hitFlash: 0.24,
      comboHitsTaken: defender.comboHitsTaken + 1,
    };
    return {
      outcome: 'hit',
      damage: finalDamage,
      defender: koDef,
      callout: 'K.O.!',
    };
  }

  // Void stun locks defender briefly while taking amplified hits
  if (defender.voidStunTimer > 0) {
    const voidDef: FighterActor = {
      ...defender,
      hp: nextHp,
      state: 'hit_light_stand',
      stateTimer: 0.14,
      stateDuration: 0.14,
      hitFlash: 0.12,
      vx: attackerFacing * 18,
      comboHitsTaken: defender.comboHitsTaken + 1,
    };
    return {
      outcome: 'hit',
      damage: finalDamage,
      defender: voidDef,
      callout: 'VOID STRIKE!',
    };
  }

  const nextDizzy = clamp(defender.dizzyMeter + move.dizzyGain, 0, 100);
  const isAirborneOrLauncher = defender.airY > 0 || (move.launchVy ?? 0) > 0;

  let nextState: FighterState;
  let nextVy = defender.vy;
  let nextAirY = defender.airY;
  let nextDuration = move.hitstunSec;

  if (move.knockdown) {
    nextState = 'launch';
    nextVy = Math.max(190, move.launchVy ?? 210);
    nextAirY = Math.max(defender.airY, 4);
    nextDuration = 0.75;
  } else if (isAirborneOrLauncher) {
    nextState = 'launch';
    nextVy = move.launchVy ? move.launchVy : 240;
    nextAirY = Math.max(defender.airY, 6);
    nextDuration = 0.7;
  } else if (nextDizzy >= 100) {
    nextState = 'dizzy';
    nextDuration = 1.9;
  } else if (move.isHeavy) {
    nextState = 'hit_heavy';
  } else if (defender.state === 'crouch' || defender.state === 'block_crouch') {
    nextState = 'hit_light_crouch';
  } else {
    nextState = 'hit_light_stand';
  }

  const hitDef: FighterActor = {
    ...defender,
    hp: nextHp,
    dizzyMeter: nextState === 'dizzy' ? 0 : nextDizzy,
    state: nextState,
    stateTimer: nextDuration,
    stateDuration: nextDuration,
    vx: attackerFacing * move.pushbackX * (move.knockdown ? 1.15 : 1),
    vy: nextVy,
    airY: nextAirY,
    hitFlash: move.isHeavy ? 0.15 : 0.09,
    comboHitsTaken: defender.comboHitsTaken + 1,
  };

  const callout =
    nextState === 'dizzy'
      ? 'DIZZY!'
      : isCounter
      ? 'COUNTER HIT!'
      : move.isSweep
      ? 'SWEEP!'
      : move.id === 'chp'
      ? 'ANTI-AIR!'
      : move.hitHeight === 'overhead' && defender.state === 'crouch'
      ? 'OVERHEAD!'
      : null;

  return {
    outcome: 'hit',
    damage: finalDamage,
    defender: hitDef,
    callout,
  };
}

export function resolveThrowAttempt(params: {
  attackerFacing: 1 | -1;
  attackerDamageMult: number;
  defender: FighterActor;
}): {
  outcome: 'whiff' | 'teched' | 'thrown';
  damage: number;
  defender: FighterActor;
} {
  const { attackerFacing, attackerDamageMult, defender } = params;
  if (defender.isDead || defender.airY > 12 || defender.invulnTimer > 0) {
    return { outcome: 'whiff', damage: 0, defender };
  }

  // Throw tech if defender is also throwing
  if (defender.activeMove === 'throw_start' && defender.state === 'attack') {
    const teched: FighterActor = {
      ...defender,
      state: 'throw_tech',
      stateTimer: 0.34,
      stateDuration: 0.34,
      vx: attackerFacing * 240,
      activeMove: null,
    };
    return { outcome: 'teched', damage: 0, defender: teched };
  }

  const dmg = Math.round(FIGHT_MOVES.throw_start.damage * attackerDamageMult);
  const nextHp = Math.max(0, defender.hp - dmg);
  const ko = nextHp <= 0;
  const thrown: FighterActor = {
    ...defender,
    hp: nextHp,
    isDead: ko,
    state: ko ? 'ko' : 'launch',
    stateTimer: ko ? 99 : 0.72,
    stateDuration: ko ? 99 : 0.72,
    vx: attackerFacing * 270,
    vy: 280,
    airY: 12,
    hitFlash: 0.16,
    activeMove: null,
    comboHitsTaken: defender.comboHitsTaken + 1,
  };
  return { outcome: 'thrown', damage: dmg, defender: thrown };
}

export function resolveNinjaDashSlash(params: {
  attackerFacing: 1 | -1;
  defender: FighterActor;
  comboCount?: number;
}): StrikeResolution {
  const { attackerFacing, defender, comboCount = 0 } = params;
  if (defender.isDead || defender.state === 'ko' || defender.invulnTimer > 0) {
    return { outcome: 'whiff', damage: 0, defender, callout: null };
  }

  const canDefend = defender.voidStunTimer <= 0 && defender.state !== 'dizzy' && defender.airY <= 0;
  if (canDefend && canBlockAttack(defender.state, 'mid')) {
    const chip = 2;
    const blockedDef: FighterActor = {
      ...defender,
      hp: Math.max(1, defender.hp - chip),
      guardMeter: clamp(defender.guardMeter - 10, 0, 100),
      stateTimer: 0.14,
      stateDuration: 0.14,
      vx: attackerFacing * 26,
      hitFlash: 0.06,
    };
    return { outcome: 'blocked', damage: chip, defender: blockedDef, callout: 'BLOCKED' };
  }

  const scaling = getComboScaling(comboCount);
  const damage = Math.max(4, Math.round(SUPER_CONSTANTS.M_NINJA_DASH_SLASH_DMG * scaling));
  const nextHp = Math.max(0, defender.hp - damage);
  const ko = nextHp <= 0;

  if (ko) {
    const koDef: FighterActor = {
      ...defender,
      hp: 0,
      isDead: true,
      state: 'ko',
      stateTimer: 99,
      stateDuration: 99,
      vx: attackerFacing * 220,
      vy: 280,
      airY: Math.max(defender.airY, 4),
      hitFlash: 0.22,
      comboHitsTaken: defender.comboHitsTaken + 1,
    };
    return { outcome: 'hit', damage, defender: koDef, callout: 'K.O.!' };
  }

  const nextDizzy = clamp(defender.dizzyMeter + 10, 0, 100);
  const nextState: FighterState = nextDizzy >= 100 ? 'dizzy' : 'hit_light_stand';
  const nextDuration = nextState === 'dizzy' ? 1.9 : 0.22;

  const hitDef: FighterActor = {
    ...defender,
    hp: nextHp,
    dizzyMeter: nextState === 'dizzy' ? 0 : nextDizzy,
    state: nextState,
    stateTimer: nextDuration,
    stateDuration: nextDuration,
    vx: attackerFacing * 36,
    hitFlash: 0.14,
    comboHitsTaken: defender.comboHitsTaken + 1,
  };

  return {
    outcome: 'hit',
    damage,
    defender: hitDef,
    callout: nextState === 'dizzy' ? 'DIZZY!' : 'NINJA SLASH!',
  };
}

export function resolveRoundWinner(params: {
  playerHp: number;
  playerMaxHp: number;
  opponentHp: number;
  opponentMaxHp: number;
}): 'player' | 'opponent' | 'draw' {
  const playerPct = params.playerHp / Math.max(1, params.playerMaxHp);
  const oppPct = params.opponentHp / Math.max(1, params.opponentMaxHp);
  if (Math.abs(playerPct - oppPct) < 0.0001) return 'draw';
  return playerPct > oppPct ? 'player' : 'opponent';
}

export function evaluateMatchAfterRound(params: {
  playerWins: number;
  opponentWins: number;
  roundWinner: 'player' | 'opponent' | 'draw';
  roundNumber: number;
}): {
  playerWins: number;
  opponentWins: number;
  matchOutcome: 'victory' | 'defeat' | null;
  nextRoundNumber: number;
} {
  let { playerWins, opponentWins } = params;
  if (params.roundWinner === 'player') playerWins += 1;
  else if (params.roundWinner === 'opponent') opponentWins += 1;

  if (playerWins >= ROUNDS_TO_WIN) {
    return { playerWins, opponentWins, matchOutcome: 'victory', nextRoundNumber: params.roundNumber };
  }
  if (opponentWins >= ROUNDS_TO_WIN) {
    return { playerWins, opponentWins, matchOutcome: 'defeat', nextRoundNumber: params.roundNumber };
  }
  return {
    playerWins,
    opponentWins,
    matchOutcome: null,
    nextRoundNumber: params.roundNumber + 1,
  };
}

export function computeSuperSingleHitDamage(charId: CharacterId): number {
  if (charId === 'S') return SUPER_CONSTANTS.S_ULTIMATE_SMASH_DMG;
  if (charId === 'L') return SUPER_CONSTANTS.L_SWARM_TOTAL_DMG;
  if (charId === 'K') return SUPER_CONSTANTS.K_BRAIN_SLIME_DMG;
  if (charId === 'P') return SUPER_CONSTANTS.P_MOON_FIXED_DMG;
  if (charId === 'J') return SUPER_CONSTANTS.J_THUNDER_STRIKES * SUPER_CONSTANTS.J_THUNDER_PER_STRIKE_DMG;
  if (charId === 'M') {
    return Math.round(
      CHARACTERS.M.damageMult * SUPER_CONSTANTS.M_ANIME_DMG_MULT * 14 * 4 +
        SUPER_CONSTANTS.M_NINJA_DASH_SLASH_DMG * 2
    );
  }
  return Math.round(CHARACTERS.N.damageMult * SUPER_CONSTANTS.N_VOID_DMG_MULT * 14 * 5);
}

export function calculateFightScore(params: {
  victory: boolean;
  playerHp: number;
  playerMaxHp: number;
  playerWins: number;
  opponentWins: number;
  elapsedSeconds: number;
  maxCombo: number;
  totalDamageDealt: number;
}): number {
  const dmgPts = Math.round(params.totalDamageDealt * 1.4);
  const comboPts = params.maxCombo * 85;
  const roundPts = params.playerWins * 300;
  if (!params.victory) {
    return dmgPts + comboPts + roundPts;
  }
  const hpBonus = Math.round((params.playerHp / Math.max(1, params.playerMaxHp)) * 1000);
  const timeBonus = Math.max(0, Math.round((160 - params.elapsedSeconds) * 12));
  const cleanSweepBonus = params.opponentWins === 0 ? 450 : 0;
  return dmgPts + comboPts + roundPts + hpBonus + timeBonus + cleanSweepBonus + 500;
}
