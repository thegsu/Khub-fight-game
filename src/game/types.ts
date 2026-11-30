export type CharacterId = 'J' | 'N' | 'P' | 'S' | 'M' | 'K' | 'L';

export type DifficultyMode = 'easy' | 'moderate' | 'hard';

export type FighterSide = 'player' | 'opponent';

export type GameState = 'title' | 'playing' | 'paused' | 'gameover';

export type RoundPhase = 'round_intro' | 'live' | 'round_over';

export type HitHeight = 'high' | 'mid' | 'low' | 'overhead' | 'unblockable';

export type FighterMoveId =
  | 'lp'
  | 'mp'
  | 'hp'
  | 'lk'
  | 'mk'
  | 'hk'
  | 'overhead'
  | 'clp'
  | 'cmp'
  | 'chp'
  | 'clk'
  | 'cmk'
  | 'chk'
  | 'j_light'
  | 'j_med'
  | 'j_heavy'
  | 'throw_start';

export type JumpStage = 'startup' | 'rising' | 'apex' | 'falling' | 'landing';

export type FighterState =
  | 'intro'
  | 'idle'
  | 'crouch'
  | 'walk_fwd'
  | 'walk_back'
  | 'run_dash'
  | 'backdash'
  | 'jump'
  | 'turnaround'
  | 'block_stand'
  | 'block_crouch'
  | 'parry'
  | 'dodge_roll'
  | 'attack'
  | 'throw_whiff'
  | 'throw_exec'
  | 'throw_tech'
  | 'hit_light_stand'
  | 'hit_light_crouch'
  | 'hit_heavy'
  | 'launch'
  | 'ground_bounce'
  | 'knockdown'
  | 'wakeup'
  | 'dizzy'
  | 'taunt'
  | 'victory'
  | 'ko'
  | 'super_exec'
  | 'look_up';

export interface CharacterProfile {
  id: CharacterId;
  name: string;
  traitTitle: string;
  traitSummary: string;
  superName: string;
  superSummary: string;
  accentHex: string;
  jacketHex: string;
  pantsHex: string;
  hairHex: string;
  skinHex: string;
  maxHp: number;
  walkSpeed: number;
  dashSpeed: number;
  jumpForce: number;
  damageMult: number;
  attackSpeedMult: number;
  speedRating: number; // 1..5 for UI bars
  powerRating: number; // 1..5 for UI bars
  defenseRating: number; // 1..5 for UI bars
}

export interface DifficultyProfile {
  id: DifficultyMode;
  label: string;
  summary: string;
  reactionMinSec: number;
  reactionMaxSec: number;
  attackCooldownSec: number;
  blockChance: number;
  crouchBlockAccuracy: number;
  parryChance: number;
  throwTechChance: number;
  antiAirChance: number;
  comboChainChance: number;
  dashAggression: number;
  jumpChance: number;
  superEagerness: number;
}

export interface MoveSpec {
  id: FighterMoveId;
  label: string;
  hitHeight: HitHeight;
  startupSec: number;
  activeSec: number;
  recoverySec: number;
  damage: number;
  chipDamage: number;
  guardDamage: number;
  dizzyGain: number;
  hitstunSec: number;
  blockstunSec: number;
  rangeX: number;
  pushbackX: number;
  launchVy?: number;
  knockdown?: boolean;
  hardKnockdown?: boolean;
  crossUp?: boolean;
  isSweep?: boolean;
  crouchingMove?: boolean;
  aerialMove?: boolean;
  isHeavy?: boolean;
}

export interface FighterActor {
  id: string;
  name: string;
  isPlayer: boolean;
  charId: CharacterId;
  x: number;
  airY: number; // 0 = ground, > 0 = height above ground
  vx: number;
  vy: number;
  facing: 1 | -1;
  hp: number;
  trailingHp: number;
  maxHp: number;
  guardMeter: number; // 0..100, reaches 0 -> guard break -> dizzy
  dizzyMeter: number; // 0..100, reaches 100 -> dizzy
  superMeter: number; // 0..100, fills on hits, blocks, parries & taking damage
  state: FighterState;
  stateTimer: number;
  stateDuration: number;
  jumpStage: JumpStage;
  activeMove: FighterMoveId | null;
  moveHitConnected: boolean;
  moveCancelable: boolean;
  hitFlash: number;
  animTime: number;
  walkCycle: number;
  invulnTimer: number;
  parryWindowTimer: number;
  voidStunTimer: number;
  voidBuffTimer: number;
  animeTimer: number;
  aiThinkTimer: number;
  aiBurstCooldown: number;
  aiJumpCooldown: number;
  comboHitsTaken: number;
  isDead: boolean;
}

export interface ActiveSuperEffect {
  owner: FighterSide;
  charId: CharacterId;
  name: string;
  timer: number;
  duration: number;
  moonY: number;
  moonImpacted: boolean;
  smashFistScale: number;
  smashImpacted: boolean;
  thunderStrikesDone: number;
  ninjaSlashTimer?: number;
  ninjaSlashCount?: number;
  brainScale?: number;
  brainPopped?: boolean;
  swarmHitsDone?: number;
}

export interface MoveSlashFx {
  x: number;
  y: number;
  facing: 1 | -1;
  kind:
    | 'punch'
    | 'heavy_punch'
    | 'kick'
    | 'high_kick'
    | 'uppercut'
    | 'sweep'
    | 'overhead'
    | 'dive'
    | 'parry'
    | 'guard'
    | 'thunder'
    | 'void'
    | 'ninja_slash';
  color: string;
  timer: number;
  duration: number;
  scale: number;
}

export interface DamagePopup {
  x: number;
  y: number;
  vy: number;
  text: string;
  color: string;
  isCrit: boolean;
  timer: number;
  duration: number;
}

export interface GroundDecal {
  x: number;
  y: number;
  width: number;
  kind: 'skid' | 'crater' | 'scorch';
  color: string;
  timer: number;
  duration: number;
}

export interface HudSnapshot {
  gameState: GameState;
  roundPhase: RoundPhase;
  roundNumber: number;
  roundWinsNeeded: number;
  selectedCharacter: CharacterId;
  opponentCharacter: CharacterId;
  difficulty: DifficultyMode;
  playerHp: number;
  playerTrailingHp: number;
  playerMaxHp: number;
  playerGuard: number;
  playerDizzy: number;
  playerSuperMeter: number;
  playerSuperReady: boolean;
  playerSuperName: string;
  playerSuperActiveName: string | null;
  playerState: FighterState;
  playerWins: number;
  opponentHp: number;
  opponentTrailingHp: number;
  opponentMaxHp: number;
  opponentGuard: number;
  opponentDizzy: number;
  opponentSuperMeter: number;
  opponentSuperName: string;
  opponentSuperActiveName: string | null;
  opponentState: FighterState;
  opponentWins: number;
  comboCount: number;
  maxCombo: number;
  totalDamageDealt: number;
  lastCallout: string | null;
  matchTimerSec: number;
  alertBanner: string | null;
  muted: boolean;
  outcome: 'victory' | 'defeat' | null;
  defeatReason: string | null;
  elapsedSeconds: number;
  score: number;
  bestScore: number;
}
