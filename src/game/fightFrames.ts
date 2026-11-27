// Frame layout inside fight_*.png (16 columns x 8 rows of 128x128 cells, footY = 122)
export const FIGHT_SHEET_COLS = 16;
export const FIGHT_SHEET_ROWS = 8;
export const FIGHT_CELL_W = 128;
export const FIGHT_CELL_H = 128;
export const FIGHT_FOOT_Y = 122;

export const FIGHT_FRAMES = {
  idleStand: [0, 1, 2, 3],
  idleCrouch: [4, 5, 6],
  walkFwd: [7, 8, 9, 10, 11, 12],
  walkBack: [13, 14, 15, 16, 17, 18],
  runDash: [19, 20, 21, 22],
  backdash: [23, 24, 25],
  jumpStartup: 26,
  jumpRising: 27,
  jumpApex: 28,
  jumpFalling: 29,
  jumpLanding: 30,
  turnaround: [31, 125],

  blockStand: [32, 33],
  blockCrouch: [34, 35],
  parry: [36, 37, 38],
  dodgeRoll: [39, 40, 41, 42],
  throwStart: 43,
  throwWhiff: 44,
  throwExec: [45, 46],
  throwTech: 47,

  lp: [48, 49, 50],
  mp: [51, 52, 53, 54],
  hp: [55, 56, 57, 58],
  lk: [59, 60, 61],
  mk: [62, 63, 64, 65],
  hk: [66, 67, 68, 69],
  overhead: [70, 71, 72, 73],

  clp: [74, 75, 76],
  cmp: [77, 78, 79],
  chp: [80, 81, 82, 83],
  clk: [84, 85, 86],
  cmk: [87, 88, 89],
  chk: [90, 91, 92, 93],

  jLight: [94, 95],
  jMed: [96, 97],
  jHeavy: [98, 99, 100],

  hitLightStand: 101,
  hitLightCrouch: 102,
  hitHeavy: [103, 104],
  juggleSpin: [105, 106],
  groundBounce: 107,
  knockdownFlat: 108,
  wakeupRoll: 109,
  wakeupRise: 110,
  victoryAlt: 111,
  dizzy: [112, 113],
  intro: [114, 115],
  taunt: [116, 117],
  victory: [118, 119],
  ko: 120,
  superWindup: 121,
  superAura: 122,
  superAirSmash: 123,
  lookUpSky: 124,
} as const;
