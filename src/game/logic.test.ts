import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CHARACTER_ORDER,
  CHARACTERS,
  DIFFICULTY_PROFILES,
  FIGHT_MOVES,
  METER_GAIN,
  ROUNDS_TO_WIN,
  SUPER_CONSTANTS,
} from './constants';
import {
  calculateFightScore,
  canBlockAttack,
  computeSuperSingleHitDamage,
  evaluateMatchAfterRound,
  gainSuperMeter,
  getJumpStage,
  getScaledMoveTiming,
  resolveNinjaDashSlash,
  resolveRoundWinner,
  resolveStrike,
  resolveThrowAttempt,
} from './logic';
import type { FighterActor } from './types';

function makeActor(overrides: Partial<FighterActor> = {}): FighterActor {
  return {
    id: 'cpu',
    name: 'Nikita',
    isPlayer: false,
    charId: 'N',
    x: 520,
    airY: 0,
    vx: 0,
    vy: 0,
    facing: -1,
    hp: 295,
    trailingHp: 295,
    maxHp: 295,
    guardMeter: 100,
    dizzyMeter: 0,
    superMeter: 0,
    state: 'idle',
    stateTimer: 0,
    stateDuration: 0,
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
    aiThinkTimer: 0,
    aiBurstCooldown: 0,
    aiJumpCooldown: 0,
    comboHitsTaken: 0,
    isDead: false,
    ...overrides,
  };
}

test('rebalanced 5-fighter stats keep clear archetypes without extreme outliers', () => {
  const { J, N, P, S, M } = CHARACTERS;
  assert.ok(M.walkSpeed > J.walkSpeed && J.walkSpeed > N.walkSpeed && N.walkSpeed > P.walkSpeed && P.walkSpeed > S.walkSpeed);
  assert.ok(M.attackSpeedMult > J.attackSpeedMult && J.attackSpeedMult > N.attackSpeedMult && N.attackSpeedMult > P.attackSpeedMult && P.attackSpeedMult > S.attackSpeedMult);
  assert.ok(S.damageMult > P.damageMult && P.damageMult > N.damageMult && N.damageMult > J.damageMult && J.damageMult > M.damageMult);
  assert.ok(S.maxHp > P.maxHp && P.maxHp > N.maxHp && N.maxHp > J.maxHp && J.maxHp > M.maxHp);

  assert.equal(J.name, 'JISHU');
  assert.equal(N.name, 'Nikita');
  assert.equal(P.name, 'Pallabi');
  assert.equal(S.name, 'Smartabya');
  assert.equal(M.name, 'Manu');
  assert.equal('superCooldownSec' in J, false);

  const mTiming = getScaledMoveTiming(FIGHT_MOVES.hp, M.attackSpeedMult);
  const sTiming = getScaledMoveTiming(FIGHT_MOVES.hp, S.attackSpeedMult);
  assert.ok(mTiming.totalSec < sTiming.totalSec);
});

test('difficulty modes scale AI reaction speed, defense, and combos monotonically', () => {
  const { easy, moderate, hard } = DIFFICULTY_PROFILES;
  assert.ok(easy.reactionMinSec > moderate.reactionMinSec && moderate.reactionMinSec > hard.reactionMinSec);
  assert.ok(easy.attackCooldownSec > moderate.attackCooldownSec && moderate.attackCooldownSec > hard.attackCooldownSec);
  assert.ok(easy.blockChance < moderate.blockChance && moderate.blockChance < hard.blockChance);
  assert.ok(easy.parryChance < moderate.parryChance && moderate.parryChance < hard.parryChance);
  assert.ok(easy.antiAirChance < moderate.antiAirChance && moderate.antiAirChance < hard.antiAirChance);
  assert.ok(easy.comboChainChance < moderate.comboChainChance && moderate.comboChainChance < hard.comboChainChance);
});

test('high/low/overhead blocking rules work accurately', () => {
  assert.equal(canBlockAttack('block_stand', 'high'), true);
  assert.equal(canBlockAttack('block_stand', 'overhead'), true);
  assert.equal(canBlockAttack('block_stand', 'low'), false);

  assert.equal(canBlockAttack('block_crouch', 'low'), true);
  assert.equal(canBlockAttack('block_crouch', 'overhead'), false);
  assert.equal(canBlockAttack('block_stand', 'unblockable'), false);
});

test('parry deflects attacks cleanly with zero damage and refills guard', () => {
  const defender = makeActor({ state: 'parry', parryWindowTimer: 0.14, guardMeter: 60 });
  const res = resolveStrike({
    attackerDamageMult: CHARACTERS.S.damageMult,
    attackerFacing: 1,
    moveId: 'hp',
    defender,
  });
  assert.equal(res.outcome, 'parried');
  assert.equal(res.damage, 0);
  assert.ok(res.defender.guardMeter > 60);
});

test('guard break triggers dizzy when guardMeter depletes', () => {
  const defender = makeActor({ state: 'block_stand', guardMeter: 12 });
  const res = resolveStrike({
    attackerDamageMult: CHARACTERS.S.damageMult,
    attackerFacing: 1,
    moveId: 'hp',
    defender,
  });
  assert.equal(res.outcome, 'guard_break');
  assert.equal(res.defender.state, 'dizzy');
});

test('crouch HK sweep causes hard knockdown launch and crouch HP launches anti-air', () => {
  const sweepRes = resolveStrike({
    attackerDamageMult: 1,
    attackerFacing: 1,
    moveId: 'chk',
    defender: makeActor(),
  });
  assert.equal(sweepRes.outcome, 'hit');
  assert.equal(sweepRes.defender.state, 'launch');
  assert.equal(sweepRes.callout, 'SWEEP!');

  const antiAirRes = resolveStrike({
    attackerDamageMult: 1,
    attackerFacing: 1,
    moveId: 'chp',
    defender: makeActor({ airY: 36 }),
  });
  assert.equal(antiAirRes.outcome, 'hit');
  assert.equal(antiAirRes.callout, 'ANTI-AIR!');
  assert.ok(antiAirRes.defender.vy >= 400);
});

test('throw techs when both actors throw, otherwise launches opponent', () => {
  const techRes = resolveThrowAttempt({
    attackerFacing: 1,
    attackerDamageMult: 1,
    defender: makeActor({ state: 'attack', activeMove: 'throw_start' }),
  });
  assert.equal(techRes.outcome, 'teched');
  assert.equal(techRes.defender.state, 'throw_tech');

  const thrownRes = resolveThrowAttempt({
    attackerFacing: 1,
    attackerDamageMult: CHARACTERS.S.damageMult,
    defender: makeActor({ state: 'block_stand' }),
  });
  assert.equal(thrownRes.outcome, 'thrown');
  assert.ok(thrownRes.damage > 40);
  assert.equal(thrownRes.defender.state, 'launch');
});

test('super meter clamps 0..100 and rebalanced Super damage favors Smartabya for single hit', () => {
  assert.equal(gainSuperMeter(0, METER_GAIN.HIT_LIGHT), 10);
  assert.equal(gainSuperMeter(92, METER_GAIN.PARRY_DEFENDER), 100);
  assert.equal(gainSuperMeter(5, -20), 0);

  assert.equal(SUPER_CONSTANTS.J_THUNDER_PER_STRIKE_DMG, 14);
  assert.equal(SUPER_CONSTANTS.N_VOID_DURATION, 1.8);
  assert.equal(SUPER_CONSTANTS.N_VOID_STUN_DURATION, 1.4);
  assert.equal(SUPER_CONSTANTS.P_MOON_FIXED_DMG, 76);
  assert.equal(SUPER_CONSTANTS.S_ULTIMATE_SMASH_DMG, 92);

  assert.equal(computeSuperSingleHitDamage('P'), SUPER_CONSTANTS.P_MOON_FIXED_DMG);
  assert.ok(computeSuperSingleHitDamage('S') > computeSuperSingleHitDamage('P'));
  assert.ok(computeSuperSingleHitDamage('S') > computeSuperSingleHitDamage('J'));

  // Void-stunned defender cannot block and takes amplified Void Strike damage
  const stunnedDef = makeActor({ state: 'block_stand', voidStunTimer: 1.4 });
  const voidHit = resolveStrike({
    attackerDamageMult: CHARACTERS.N.damageMult,
    attackerFacing: 1,
    moveId: 'lp',
    defender: stunnedDef,
    voidBoost: true,
  });
  assert.equal(voidHit.outcome, 'hit');
  assert.equal(voidHit.callout, 'VOID STRIKE!');
});

test('Manu rebalanced stats and 3s Anime Awakening boost speed, damage, and blockable ninja dash slashes', () => {
  const { J, M } = CHARACTERS;
  assert.equal(M.name, 'Manu');
  assert.equal(M.maxHp, 280);
  assert.equal(M.damageMult, 0.65);
  assert.ok(M.walkSpeed > J.walkSpeed);
  assert.ok(M.dashSpeed > J.dashSpeed);
  assert.ok(M.attackSpeedMult > J.attackSpeedMult);
  assert.equal(SUPER_CONSTANTS.M_ANIME_DURATION, 3.0);
  assert.equal(SUPER_CONSTANTS.M_NINJA_DASH_SLASH_DMG, 11);

  const baseTiming = getScaledMoveTiming(FIGHT_MOVES.hp, M.attackSpeedMult, false, false);
  const animeTiming = getScaledMoveTiming(FIGHT_MOVES.hp, M.attackSpeedMult, false, true);
  assert.ok(animeTiming.totalSec < baseTiming.totalSec);

  const baseHit = resolveStrike({
    attackerDamageMult: M.damageMult,
    attackerFacing: 1,
    moveId: 'hp',
    defender: makeActor(),
    animeBoost: false,
  });
  const animeHit = resolveStrike({
    attackerDamageMult: M.damageMult,
    attackerFacing: 1,
    moveId: 'hp',
    defender: makeActor(),
    animeBoost: true,
  });
  assert.ok(animeHit.damage >= Math.round(baseHit.damage * 1.35));

  const blockedSlash = resolveNinjaDashSlash({
    attackerFacing: 1,
    defender: makeActor({ state: 'block_stand' }),
    comboCount: 0,
  });
  assert.equal(blockedSlash.outcome, 'blocked');
  assert.equal(blockedSlash.callout, 'BLOCKED');

  const cleanSlash = resolveNinjaDashSlash({
    attackerFacing: 1,
    defender: makeActor({ state: 'idle' }),
    comboCount: 0,
  });
  assert.equal(cleanSlash.outcome, 'hit');
  assert.equal(cleanSlash.callout, 'NINJA SLASH!');
  assert.equal(cleanSlash.damage, SUPER_CONSTANTS.M_NINJA_DASH_SLASH_DMG);
  assert.equal(cleanSlash.defender.state, 'hit_light_stand');
});

test('Best-of-3 round winner and match progression evaluate HP percentage and 2-win threshold', () => {
  assert.equal(ROUNDS_TO_WIN, 2);
  assert.equal(
    resolveRoundWinner({ playerHp: 140, playerMaxHp: 280, opponentHp: 150, opponentMaxHp: 340 }),
    'player'
  );
  assert.equal(
    resolveRoundWinner({ playerHp: 140, playerMaxHp: 280, opponentHp: 170, opponentMaxHp: 340 }),
    'draw'
  );

  const afterR1 = evaluateMatchAfterRound({
    playerWins: 0,
    opponentWins: 0,
    roundWinner: 'player',
    roundNumber: 1,
  });
  assert.equal(afterR1.playerWins, 1);
  assert.equal(afterR1.matchOutcome, null);
  assert.equal(afterR1.nextRoundNumber, 2);

  const afterR2 = evaluateMatchAfterRound({
    playerWins: 1,
    opponentWins: 1,
    roundWinner: 'opponent',
    roundNumber: 3,
  });
  assert.equal(afterR2.opponentWins, 2);
  assert.equal(afterR2.matchOutcome, 'defeat');
});

test('getJumpStage classifies 5 distinct aerial mini-states', () => {
  assert.equal(getJumpStage(0, 500, 0.4, 0.42), 'startup');
  assert.equal(getJumpStage(40, 320, 0.2, 0.5), 'rising');
  assert.equal(getJumpStage(120, 20, 0.2, 0.5), 'apex');
  assert.equal(getJumpStage(70, -280, 0.2, 0.5), 'falling');
  assert.equal(getJumpStage(0, -100, 0.1, 0.5), 'landing');
});

test('calculateFightScore rewards victory, round wins, health, and combos', () => {
  const winScore = calculateFightScore({
    victory: true,
    playerHp: 240,
    playerMaxHp: 295,
    playerWins: 2,
    opponentWins: 0,
    elapsedSeconds: 48,
    maxCombo: 7,
    totalDamageDealt: 620,
  });
  const loseScore = calculateFightScore({
    victory: false,
    playerHp: 0,
    playerMaxHp: 295,
    playerWins: 1,
    opponentWins: 2,
    elapsedSeconds: 65,
    maxCombo: 3,
    totalDamageDealt: 410,
  });
  assert.ok(winScore > loseScore);
});

test('Piku (K) joins the playable roster with low attack, high defense, decent speed, and Brain Overload super', () => {
  assert.equal(CHARACTER_ORDER.includes('K'), true);
  const { K, S, M } = CHARACTERS;
  assert.equal(K.name, 'Piku');
  assert.equal(K.superName, 'BRAIN OVERLOAD');

  // Low attack damage, good defense, decent speed
  assert.equal(K.damageMult, 0.7);
  assert.equal(K.powerRating, 2);
  assert.equal(K.maxHp, 325);
  assert.equal(K.defenseRating, 4);
  assert.equal(K.speedRating, 3);
  assert.ok(K.walkSpeed > S.walkSpeed && K.walkSpeed < M.walkSpeed);

  // Piku takes reduced guard meter drain when blocking
  const pikuGuard = makeActor({ charId: 'K', name: 'Piku', state: 'block_stand', guardMeter: 100 });
  const nikitaGuard = makeActor({ charId: 'N', name: 'Nikita', state: 'block_stand', guardMeter: 100 });
  const pikuBlocked = resolveStrike({
    attackerDamageMult: 1,
    attackerFacing: 1,
    moveId: 'hp',
    defender: pikuGuard,
  });
  const nikitaBlocked = resolveStrike({
    attackerDamageMult: 1,
    attackerFacing: 1,
    moveId: 'hp',
    defender: nikitaGuard,
  });
  assert.equal(pikuBlocked.outcome, 'blocked');
  assert.ok(pikuBlocked.defender.guardMeter > nikitaBlocked.defender.guardMeter);

  // Brain Overload super damage matches balanced constant
  assert.equal(computeSuperSingleHitDamage('K'), SUPER_CONSTANTS.K_BRAIN_SLIME_DMG);
  assert.equal(SUPER_CONSTANTS.K_BRAIN_SLIME_DMG, 80);
  assert.ok(computeSuperSingleHitDamage('S') > computeSuperSingleHitDamage('K'));
  assert.ok(computeSuperSingleHitDamage('K') > computeSuperSingleHitDamage('P'));
});

test('Pinku (L) joins the playable roster as an extreme glass cannon with LADKIBAAZ CALL super', () => {
  assert.equal(CHARACTER_ORDER.includes('L'), true);
  const { L, S, M } = CHARACTERS;
  assert.equal(L.name, 'Pinku');
  assert.equal(L.superName, 'LADKIBAAZ CALL');

  // Extreme glass cannon: highest base damage, lowest maxHp, slowest speed
  assert.equal(L.powerRating, 5);
  assert.equal(L.defenseRating, 1);
  assert.equal(L.speedRating, 1);
  assert.ok(L.damageMult > S.damageMult);
  assert.ok(L.maxHp < M.maxHp);
  assert.ok(L.walkSpeed < S.walkSpeed);

  // Pinku takes 1.2x guard meter drain when blocking
  const pinkuGuard = makeActor({ charId: 'L', name: 'Pinku', state: 'block_stand', guardMeter: 100 });
  const nikitaGuard = makeActor({ charId: 'N', name: 'Nikita', state: 'block_stand', guardMeter: 100 });
  const pinkuBlocked = resolveStrike({
    attackerDamageMult: 1,
    attackerFacing: 1,
    moveId: 'hp',
    defender: pinkuGuard,
  });
  const nikitaBlocked = resolveStrike({
    attackerDamageMult: 1,
    attackerFacing: 1,
    moveId: 'hp',
    defender: nikitaGuard,
  });
  assert.equal(pinkuBlocked.outcome, 'blocked');
  assert.ok(pinkuBlocked.defender.guardMeter < nikitaBlocked.defender.guardMeter);

  // LADKIBAAZ CALL super damage totals 82 (balanced below Smartabya's 92 ceiling)
  assert.equal(computeSuperSingleHitDamage('L'), SUPER_CONSTANTS.L_SWARM_TOTAL_DMG);
  assert.equal(SUPER_CONSTANTS.L_SWARM_TOTAL_DMG, 82);
  assert.ok(computeSuperSingleHitDamage('S') > computeSuperSingleHitDamage('L'));
  assert.ok(computeSuperSingleHitDamage('L') > computeSuperSingleHitDamage('P'));
});

