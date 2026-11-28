import test from 'node:test';
import assert from 'node:assert/strict';
import { CHARACTERS, FIGHT_MOVES, SUPER_CONSTANTS } from './constants';
import {
  calculateFightScore,
  canBlockAttack,
  computeSuperSingleHitDamage,
  getJumpStage,
  getScaledMoveTiming,
  resolveNinjaDashSlash,
  resolveStrike,
  resolveThrowAttempt,
} from './logic';
import type { FighterActor } from './types';

function makeActor(overrides: Partial<FighterActor> = {}): FighterActor {
  return {
    id: 'enemy_1',
    name: 'Road Raider',
    isPlayer: false,
    enemyKind: 'raider',
    weapon: 'wrench',
    x: 420,
    airY: 0,
    vx: 0,
    vy: 0,
    facing: -1,
    hp: 420,
    trailingHp: 420,
    maxHp: 420,
    guardMeter: 100,
    dizzyMeter: 0,
    state: 'idle',
    stateTimer: 0,
    stateDuration: 0,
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
    ...overrides,
  };
}

test('character stats enforce J speed/low dmg, N fast atk/med move, P balanced, S brute dmg/slow', () => {
  const { J, N, P, S } = CHARACTERS;
  assert.ok(J.walkSpeed > N.walkSpeed && N.walkSpeed >= P.walkSpeed && P.walkSpeed > S.walkSpeed);
  assert.ok(J.attackSpeedMult > N.attackSpeedMult && N.attackSpeedMult > P.attackSpeedMult && P.attackSpeedMult > S.attackSpeedMult);
  assert.ok(S.damageMult > P.damageMult && S.damageMult > J.damageMult);
  assert.ok(J.damageMult < P.damageMult);

  assert.equal(J.name, 'JISHU');
  assert.equal(N.name, 'Nikita');
  assert.equal(P.name, 'Pallabi');
  assert.equal(S.name, 'Smartabya');
  assert.equal('genderLabel' in J, false);

  const jTiming = getScaledMoveTiming(FIGHT_MOVES.hp, J.attackSpeedMult);
  const sTiming = getScaledMoveTiming(FIGHT_MOVES.hp, S.attackSpeedMult);
  assert.ok(jTiming.totalSec < sTiming.totalSec);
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
  assert.ok(thrownRes.damage > 50);
  assert.equal(thrownRes.defender.state, 'launch');
});

test('super cooldown & damage balance matches N OP short cooldown and S max single hit', () => {
  assert.ok(CHARACTERS.N.superCooldownSec < CHARACTERS.J.superCooldownSec);
  assert.ok(CHARACTERS.P.superCooldownSec < CHARACTERS.S.superCooldownSec);
  assert.equal(computeSuperSingleHitDamage('P'), SUPER_CONSTANTS.P_MOON_FIXED_DMG);
  assert.ok(computeSuperSingleHitDamage('S') > computeSuperSingleHitDamage('P'));
  assert.ok(computeSuperSingleHitDamage('S') > computeSuperSingleHitDamage('J'));

  // Void-stunned defender cannot block and takes amplified Void Strike damage
  const stunnedDef = makeActor({ state: 'block_stand', voidStunTimer: 3.0 });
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

test('getJumpStage classifies 5 distinct aerial mini-states', () => {
  assert.equal(getJumpStage(0, 500, 0.4, 0.42), 'startup');
  assert.equal(getJumpStage(40, 320, 0.2, 0.5), 'rising');
  assert.equal(getJumpStage(120, 20, 0.2, 0.5), 'apex');
  assert.equal(getJumpStage(70, -280, 0.2, 0.5), 'falling');
  assert.equal(getJumpStage(0, -100, 0.1, 0.5), 'landing');
});

test('calculateFightScore rewards victory, health, speed, and combos', () => {
  const winScore = calculateFightScore({
    victory: true,
    playerHp: 280,
    playerMaxHp: 320,
    elapsedSeconds: 38,
    maxCombo: 9,
    totalDamageDealt: 800,
  });
  const loseScore = calculateFightScore({
    victory: false,
    playerHp: 0,
    playerMaxHp: 320,
    elapsedSeconds: 45,
    maxCombo: 3,
    totalDamageDealt: 320,
  });
  assert.ok(winScore > loseScore);
});

test('Manu stats match fastest teen sister archetype & Anime Awakening amplifies speed, damage, and ninja dash slashes', () => {
  const { J, M } = CHARACTERS;
  assert.equal(M.name, 'Manu');
  assert.equal(M.maxHp, 300);
  assert.equal(M.damageMult, 0.4);
  assert.ok(M.walkSpeed > J.walkSpeed);
  assert.ok(M.dashSpeed > J.dashSpeed);
  assert.ok(M.attackSpeedMult > J.attackSpeedMult);
  assert.equal(M.superCooldownSec, 18);
  assert.equal(SUPER_CONSTANTS.M_ANIME_DURATION, 10);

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
  assert.ok(animeHit.damage > baseHit.damage * 2);

  const dashSlash = resolveNinjaDashSlash({
    attackerFacing: 1,
    defender: makeActor({ state: 'block_stand' }),
    comboCount: 0,
  });
  assert.equal(dashSlash.outcome, 'hit');
  assert.equal(dashSlash.callout, 'NINJA SLASH!');
  assert.ok(dashSlash.damage >= 20);
  assert.equal(dashSlash.defender.state, 'hit_light_stand');
});
