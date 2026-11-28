import { CHARACTERS, VIRTUAL_HEIGHT, VIRTUAL_WIDTH } from './constants';
import {
  FIGHT_CELL_H,
  FIGHT_CELL_W,
  FIGHT_FOOT_Y,
  FIGHT_FRAMES,
  FIGHT_SHEET_COLS,
} from './fightFrames';
import { spriteAtlas, type SpriteKey } from './spriteAtlas';
import type {
  ActiveSuperEffect,
  CharacterId,
  DamagePopup,
  FighterActor,
  GroundDecal,
  MoveSlashFx,
} from './types';

const CELL_W = 128;
const CELL_H = 128;
const FOOT_Y = 122;

// Cutscene 16-frame layout inside sheet_*.png
const FRAME_IDLE_0 = 0;
const FRAME_IDLE_1 = 1;
const FRAME_WALK = [2, 3, 4, 5] as const;
const FRAME_WINDUP = 6;
const FRAME_PUNCH = 7;
const FRAME_KICK = 8;
const FRAME_TALK = 9;
const FRAME_REPAIR = 10;
const FRAME_RIDE_DRIVER = 11;
const FRAME_RIDE_PASSENGER = 12;
const FRAME_RIDE_PASSENGER_LOOKBACK = 13;
const FRAME_RIDE_PASSENGER_REPAIR = 14;

function px(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  color: string
): void {
  ctx.fillStyle = color;
  ctx.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h));
}

function drawSheetFrame(
  ctx: CanvasRenderingContext2D,
  sheetKey: SpriteKey,
  frameIdx: number,
  x: number,
  y: number,
  targetH: number,
  opts: {
    cols?: number;
    facing?: 1 | -1;
    tilt?: number;
    scaleX?: number;
    scaleY?: number;
    hitFlash?: boolean;
    alpha?: number;
  } = {}
): boolean {
  const img = spriteAtlas.get(sheetKey);
  if (!img) return false;

  const src: CanvasImageSource = opts.hitFlash
    ? spriteAtlas.getFlashSilhouette(sheetKey) ?? img
    : img;
  const cols = opts.cols ?? 16;
  const col = frameIdx % cols;
  const row = Math.floor(frameIdx / cols);
  const scale = targetH / 120;
  const drawW = Math.round(CELL_W * scale);
  const drawH = Math.round(CELL_H * scale);
  const footScreen = Math.round(FOOT_Y * scale);

  ctx.save();
  ctx.translate(Math.round(x), Math.round(y));
  ctx.scale((opts.facing ?? 1) * (opts.scaleX ?? 1), opts.scaleY ?? 1);
  if (opts.tilt) ctx.rotate(opts.tilt);
  if (opts.alpha !== undefined) ctx.globalAlpha = opts.alpha;

  ctx.drawImage(
    src,
    col * FIGHT_CELL_W,
    row * FIGHT_CELL_H,
    FIGHT_CELL_W,
    FIGHT_CELL_H,
    Math.round(-drawW / 2),
    -footScreen,
    drawW,
    drawH
  );
  ctx.restore();
  return true;
}

export function drawShadow(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  alpha = 0.42
): void {
  ctx.save();
  ctx.fillStyle = `rgba(4, 7, 15, ${alpha})`;
  ctx.beginPath();
  ctx.ellipse(Math.round(cx), Math.round(cy), Math.max(4, rx), Math.max(2, ry), 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function drawSparks(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  time: number,
  tint = '#38bdf8'
): void {
  ctx.save();
  const pulse = 0.55 + 0.45 * Math.sin(time * 22);
  const glow = ctx.createRadialGradient(x, y, 1, x, y, 15);
  glow.addColorStop(0, `rgba(254, 240, 138, ${(0.45 * pulse).toFixed(2)})`);
  glow.addColorStop(0.5, `rgba(56, 189, 248, ${(0.22 * pulse).toFixed(2)})`);
  glow.addColorStop(1, 'rgba(56, 189, 248, 0)');
  ctx.fillStyle = glow;
  ctx.beginPath();
  ctx.arc(Math.round(x), Math.round(y), 15, 0, Math.PI * 2);
  ctx.fill();

  for (let i = 0; i < 4; i++) {
    const phase = (time * 8.5 + i * 0.25) % 1;
    const ang = -2.4 + i * 0.52;
    const dist = 3 + phase * 14;
    const sx = x + Math.cos(ang) * dist;
    const sy = y + Math.sin(ang) * dist - phase * 4;
    ctx.globalAlpha = Math.max(0, 1 - phase);
    px(ctx, sx, sy, 2, 2, i % 2 === 0 ? '#fef08a' : tint);
  }
  ctx.restore();
}

function drawWheelMotion(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  radius: number,
  time: number,
  speedRatio: number
): void {
  if (speedRatio <= 0.05) return;
  const rot = time * 19 * Math.max(0.35, speedRatio);
  const innerR = Math.max(3, radius * 0.52);

  ctx.save();
  // Subtle internal spinning rim sheen (never extends outside tire silhouette)
  ctx.strokeStyle = `rgba(226, 232, 240, ${(0.28 * Math.min(1, speedRatio)).toFixed(2)})`;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.arc(Math.round(cx), Math.round(cy), innerR, rot, rot + 1.15);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(Math.round(cx), Math.round(cy), innerR, rot + Math.PI, rot + Math.PI + 1.15);
  ctx.stroke();

  // Subtle asphalt speed streaks trailing low behind tire contact patch
  if (speedRatio > 0.28) {
    const streakOff = (time * 120) % 14;
    ctx.fillStyle = `rgba(186, 230, 253, ${(0.18 * Math.min(1, speedRatio)).toFixed(2)})`;
    ctx.fillRect(Math.round(cx - radius - 14 - streakOff * 0.4), Math.round(cy + radius - 2), 10, 1);
    ctx.fillRect(Math.round(cx - radius - 22 + streakOff * 0.3), Math.round(cy + radius), 7, 1);
  }
  ctx.restore();
}

// ==================== ENVIRONMENT DETAILS & SPOTLIGHTS ====================

export function renderArenaEnvironmentDetails(
  ctx: CanvasRenderingContext2D,
  scrollX: number,
  roadTop: number,
  roadBottom: number,
  time: number,
  stalledScooterX?: number,
  stalledScooterY?: number
): void {
  const ox = Math.floor(scrollX * 0.45);
  ctx.save();

  // Hanging swaying canopy vines along the top edges
  for (let i = 0; i < 8; i++) {
    const baseX = ((i * 145 - Math.floor(ox * 0.35)) % (VIRTUAL_WIDTH + 120) + VIRTUAL_WIDTH + 120) % (VIRTUAL_WIDTH + 120) - 60;
    const sway = Math.sin(time * 1.6 + i * 1.1) * 4;
    const vLen = 36 + (i % 3) * 16;
    px(ctx, baseX, 0, 3, vLen * 0.6, '#0f291e');
    px(ctx, baseX + sway * 0.5, vLen * 0.6, 2, vLen * 0.4, '#1a3a2a');
    px(ctx, baseX + sway * 0.6 - 2, vLen * 0.72, 4, 3, '#2d5a3b');
  }

  // Guardrail posts & moonlight reflectors along upper curb
  const postStep = 140;
  const postOffset = Math.floor(scrollX) % postStep;
  for (let x = -postOffset; x < VIRTUAL_WIDTH + postStep; x += postStep) {
    px(ctx, x, roadTop - 16, 4, 16, '#18202c');
    px(ctx, x + 1, roadTop - 15, 2, 13, '#3b485c');
    const glint = 0.5 + 0.5 * Math.sin(time * 3 + x * 0.05);
    px(ctx, x + 1, roadTop - 13, 2, 3, `rgba(251, 191, 36, ${0.42 + glint * 0.48})`);
  }

  // Roadside Jungle Highway Mile Marker ("KM 42")
  const markerX = ((-Math.floor(scrollX) + 520) % 980 + 980) % 980;
  if (markerX > 120 && markerX < VIRTUAL_WIDTH - 120) {
    px(ctx, markerX, roadTop - 28, 18, 28, '#161f2b');
    px(ctx, markerX + 2, roadTop - 26, 14, 16, '#cbd5e1');
    px(ctx, markerX + 4, roadTop - 23, 10, 3, '#0f172a');
    px(ctx, markerX + 5, roadTop - 17, 8, 3, '#16a34a');
  }

  // Subtle wet moonlight puddles on asphalt
  const puddlePositions = [180, 440, 710];
  for (let i = 0; i < puddlePositions.length; i++) {
    const pxX = ((puddlePositions[i] - Math.floor(scrollX)) % (VIRTUAL_WIDTH + 180) + VIRTUAL_WIDTH + 180) % (VIRTUAL_WIDTH + 180) - 90;
    const py = i % 2 === 0 ? roadTop + 34 : roadBottom - 36;
    ctx.fillStyle = 'rgba(12, 18, 32, 0.42)';
    ctx.beginPath();
    ctx.ellipse(pxX, py, 28 + i * 4, 6, 0, 0, Math.PI * 2);
    ctx.fill();
    const ripple = Math.sin(time * 2.4 + i * 2) * 3;
    px(ctx, pxX - 12 + ripple, py - 1, 16, 1, 'rgba(186, 230, 253, 0.2)');
    px(ctx, pxX - 4 - ripple, py + 1, 9, 1, 'rgba(224, 242, 254, 0.16)');
  }

  // Subtle asphalt seam cracks
  const crackOff = Math.floor(scrollX) % 240;
  ctx.fillStyle = 'rgba(12, 17, 29, 0.42)';
  for (let x = -crackOff; x < VIRTUAL_WIDTH + 240; x += 240) {
    ctx.fillRect(x + 60, roadTop + 44, 16, 1);
    ctx.fillRect(x + 74, roadTop + 45, 10, 1);
    ctx.fillRect(x + 160, roadBottom - 46, 20, 1);
    ctx.fillRect(x + 178, roadBottom - 45, 11, 1);
  }

  // Soft amber hazard pulse & drifting engine steam on stalled White Scooter
  if (stalledScooterX !== undefined && stalledScooterY !== undefined) {
    const blink = Math.max(0, Math.sin(time * 7));
    if (blink > 0.08) {
      const hGlow = ctx.createRadialGradient(
        stalledScooterX - 24,
        stalledScooterY - 42,
        1,
        stalledScooterX - 24,
        stalledScooterY - 42,
        18
      );
      hGlow.addColorStop(0, `rgba(251, 191, 36, ${(0.55 * blink).toFixed(2)})`);
      hGlow.addColorStop(0.5, `rgba(245, 158, 11, ${(0.2 * blink).toFixed(2)})`);
      hGlow.addColorStop(1, 'rgba(245, 158, 11, 0)');
      ctx.fillStyle = hGlow;
      ctx.beginPath();
      ctx.arc(stalledScooterX - 24, stalledScooterY - 42, 18, 0, Math.PI * 2);
      ctx.fill();
      px(ctx, stalledScooterX - 26, stalledScooterY - 43, 3, 2, '#fde047');
    }

    for (let s = 0; s < 4; s++) {
      const phase = (time * 0.72 + s * 0.25) % 1;
      const sx = stalledScooterX - 20 + Math.sin(time * 2.2 + s * 1.4) * (3 + phase * 5);
      const sy = stalledScooterY - 36 - phase * 30;
      const radius = 3.5 + phase * 5.5;
      ctx.fillStyle = `rgba(203, 213, 225, ${(0.22 * (1 - phase)).toFixed(2)})`;
      ctx.beginPath();
      ctx.ellipse(sx, sy, radius, radius * 0.72, 0, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  ctx.restore();
}

export function drawActorSpotlight(
  ctx: CanvasRenderingContext2D,
  actor: FighterActor,
  groundY: number,
  time: number,
  inVoid: boolean,
  animeAura = false
): void {
  if (actor.isDead) return;

  const isPlayer = actor.isPlayer;
  const tintRgb = isPlayer
    ? actor.charId === 'N'
      ? '192, 132, 252'
      : actor.charId === 'P'
      ? '94, 234, 212'
      : actor.charId === 'S'
      ? '163, 230, 53'
      : actor.charId === 'M'
      ? animeAura
        ? '192, 132, 252'
        : '250, 204, 21'
      : '56, 189, 248'
    : '248, 113, 113';

  const pulse = 1 + Math.sin(time * 3.2 + (isPlayer ? 0 : 1.7)) * 0.05;
  const baseAlpha = inVoid ? (isPlayer ? 0.22 : 0.16) : isPlayer ? 0.11 : 0.085;
  const cx = Math.round(actor.x);

  ctx.save();
  // Soft feathered outer + inner spotlight beam
  const outerGrad = ctx.createLinearGradient(cx, 36, cx, groundY + 12);
  outerGrad.addColorStop(0, `rgba(${tintRgb}, 0)`);
  outerGrad.addColorStop(0.55, `rgba(${tintRgb}, ${baseAlpha * 0.35})`);
  outerGrad.addColorStop(1, `rgba(${tintRgb}, ${baseAlpha * 0.68})`);

  ctx.fillStyle = outerGrad;
  ctx.beginPath();
  ctx.moveTo(cx - 22, 0);
  ctx.lineTo(cx + 22, 0);
  ctx.lineTo(cx + 54 * pulse, groundY + 10);
  ctx.lineTo(cx - 54 * pulse, groundY + 10);
  ctx.closePath();
  ctx.fill();

  const innerGrad = ctx.createLinearGradient(cx, 64, cx, groundY + 10);
  innerGrad.addColorStop(0, `rgba(${tintRgb}, 0)`);
  innerGrad.addColorStop(0.6, `rgba(${tintRgb}, ${baseAlpha * 0.42})`);
  innerGrad.addColorStop(1, `rgba(${tintRgb}, ${baseAlpha * 0.78})`);

  ctx.fillStyle = innerGrad;
  ctx.beginPath();
  ctx.moveTo(cx - 12, 0);
  ctx.lineTo(cx + 12, 0);
  ctx.lineTo(cx + 32 * pulse, groundY + 8);
  ctx.lineTo(cx - 32 * pulse, groundY + 8);
  ctx.closePath();
  ctx.fill();

  // Soft elliptical ground pool under actor
  ctx.fillStyle = `rgba(${tintRgb}, ${baseAlpha * 1.25})`;
  ctx.beginPath();
  ctx.ellipse(cx, groundY + 4, 38 * pulse, 10, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = `rgba(248, 250, 252, ${inVoid ? 0.14 : 0.07})`;
  ctx.beginPath();
  ctx.ellipse(cx, groundY + 4, 22 * pulse, 5, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.restore();
}

export function drawGroundDecals(ctx: CanvasRenderingContext2D, decals: GroundDecal[]): void {
  for (const d of decals) {
    const alpha = Math.max(0, Math.min(1, d.timer / d.duration));
    ctx.save();
    ctx.globalAlpha = alpha * 0.85;
    if (d.kind === 'skid') {
      px(ctx, d.x - d.width / 2, d.y - 2, d.width, 3, d.color);
      px(ctx, d.x - d.width * 0.35, d.y + 2, d.width * 0.7, 2, 'rgba(15, 23, 42, 0.7)');
    } else if (d.kind === 'crater') {
      ctx.fillStyle = 'rgba(9, 11, 16, 0.8)';
      ctx.beginPath();
      ctx.ellipse(Math.round(d.x), Math.round(d.y), d.width * 0.5, 11, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = d.color;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(d.x - d.width * 0.45, d.y);
      ctx.lineTo(d.x - d.width * 0.2, d.y - 8);
      ctx.moveTo(d.x + d.width * 0.45, d.y);
      ctx.lineTo(d.x + d.width * 0.22, d.y + 7);
      ctx.moveTo(d.x - 10, d.y + 6);
      ctx.lineTo(d.x + 14, d.y - 7);
      ctx.stroke();
    } else {
      ctx.fillStyle = d.color;
      ctx.beginPath();
      ctx.ellipse(Math.round(d.x), Math.round(d.y), d.width * 0.42, 8, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }
}

export function drawMoveSlashEffects(ctx: CanvasRenderingContext2D, slashes: MoveSlashFx[]): void {
  for (const s of slashes) {
    const progress = 1 - s.timer / s.duration;
    const alpha = Math.max(0, 1 - progress * 0.85);
    ctx.save();
    ctx.translate(Math.round(s.x), Math.round(s.y));
    ctx.scale(s.facing * s.scale, s.scale);
    ctx.globalAlpha = alpha;

    if (s.kind === 'punch' || s.kind === 'heavy_punch') {
      const r = s.kind === 'heavy_punch' ? 38 : 26;
      ctx.strokeStyle = s.color;
      ctx.lineWidth = s.kind === 'heavy_punch' ? 5 : 3;
      ctx.beginPath();
      ctx.arc(0, 0, r + progress * 12, -0.75, 0.75);
      ctx.stroke();

      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(3, 0, r * 0.82 + progress * 10, -0.5, 0.5);
      ctx.stroke();

      if (s.kind === 'heavy_punch') {
        px(ctx, 18 + progress * 18, -3, 18, 6, '#fef08a');
        ctx.strokeStyle = 'rgba(250, 204, 21, 0.7)';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.ellipse(26, 0, 8 + progress * 14, 18 + progress * 10, 0, 0, Math.PI * 2);
        ctx.stroke();
      }
    } else if (s.kind === 'kick' || s.kind === 'high_kick') {
      const r = s.kind === 'high_kick' ? 42 : 30;
      ctx.strokeStyle = s.color;
      ctx.lineWidth = s.kind === 'high_kick' ? 5 : 3;
      ctx.beginPath();
      ctx.arc(-4, 4, r + progress * 10, -1.1, 0.35);
      ctx.stroke();

      ctx.strokeStyle = '#f8fafc';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(-2, 4, r * 0.84 + progress * 8, -0.85, 0.2);
      ctx.stroke();
    } else if (s.kind === 'uppercut') {
      const h = 44 + progress * 58;
      ctx.fillStyle = s.color;
      ctx.fillRect(6, -h, 14, h);
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(10, -h + 6, 6, h - 10);
      ctx.strokeStyle = '#fef08a';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(12, -h * 0.45, 22 + progress * 12, -1.5, 0.6);
      ctx.stroke();
    } else if (s.kind === 'sweep') {
      ctx.strokeStyle = s.color;
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.ellipse(16, 0, 34 + progress * 18, 9, 0, -0.4, Math.PI * 0.9);
      ctx.stroke();
      for (let i = 0; i < 4; i++) {
        px(ctx, 14 + i * 9 + progress * 14, -4 - i * 2, 5, 4, '#cbd5e1');
      }
    } else if (s.kind === 'overhead' || s.kind === 'dive') {
      ctx.strokeStyle = s.color;
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.arc(0, 0, 34 + progress * 10, -1.35, 1.05);
      ctx.stroke();
      ctx.strokeStyle = '#fef08a';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(4, 2, 26 + progress * 8, -0.9, 0.9);
      ctx.stroke();
    } else if (s.kind === 'parry') {
      const r = 18 + progress * 24;
      ctx.strokeStyle = '#67e8f9';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(0, 0, r, 0, Math.PI * 2);
      ctx.stroke();
      px(ctx, -r * 1.2, -2, r * 2.4, 4, '#ffffff');
      px(ctx, -2, -r * 1.2, 4, r * 2.4, '#ffffff');
    } else if (s.kind === 'guard') {
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(4, 0, 22 + progress * 10, -1.1, 1.1);
      ctx.stroke();
    } else if (s.kind === 'thunder') {
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(-14, -68);
      ctx.lineTo(10, -24);
      ctx.lineTo(-8, 6);
      ctx.lineTo(14, 42);
      ctx.stroke();
      ctx.strokeStyle = '#fef08a';
      ctx.lineWidth = 2;
      ctx.stroke();
    } else if (s.kind === 'void') {
      ctx.strokeStyle = '#c084fc';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(0, 0, 34 + progress * 14, -1.1, 1.1);
      ctx.stroke();
      ctx.strokeStyle = '#f3e8ff';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(4, 0, 24 + progress * 10, -0.7, 0.7);
      ctx.stroke();
    } else if (s.kind === 'ninja_slash') {
      // Razor-sharp purple anime katana slash arcs + motion streaks
      ctx.strokeStyle = '#a855f7';
      ctx.lineWidth = 6;
      ctx.beginPath();
      ctx.arc(-8, 0, 44 + progress * 18, -1.15, 0.95);
      ctx.stroke();

      ctx.strokeStyle = '#f3e8ff';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(-2, -2, 38 + progress * 14, -0.95, 0.78);
      ctx.stroke();

      // Diagonal cross-cut blade streak
      ctx.strokeStyle = '#e879f9';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(-26, -30);
      ctx.lineTo(44 + progress * 22, 24);
      ctx.stroke();

      px(ctx, 22 + progress * 16, -6, 20, 3, '#ffffff');
    }

    ctx.restore();
  }
}

export function drawDamagePopups(ctx: CanvasRenderingContext2D, popups: DamagePopup[]): void {
  ctx.save();
  ctx.textAlign = 'center';
  for (const p of popups) {
    const alpha = Math.max(0, Math.min(1, p.timer / (p.duration * 0.45)));
    ctx.globalAlpha = alpha;
    ctx.font = p.isCrit ? 'bold 16px Silkscreen, monospace' : 'bold 12px Silkscreen, monospace';
    ctx.fillStyle = '#090b10';
    ctx.fillText(p.text, Math.round(p.x) + 2, Math.round(p.y) + 2);
    ctx.fillStyle = p.color;
    ctx.fillText(p.text, Math.round(p.x), Math.round(p.y));
  }
  ctx.restore();
}

// ==================== CUTSCENE SPRITES ====================

function drawVolumetricBeam(
  ctx: CanvasRenderingContext2D,
  lampX: number,
  lampY: number,
  beamLength: number,
  spreadY: number,
  warmIntensity = 1
): void {
  // Soft volumetric beam cone
  const coneGrad = ctx.createLinearGradient(lampX, lampY, lampX + beamLength, lampY + 12);
  coneGrad.addColorStop(0, `rgba(254, 243, 199, ${(0.28 * warmIntensity).toFixed(3)})`);
  coneGrad.addColorStop(0.45, `rgba(254, 249, 195, ${(0.11 * warmIntensity).toFixed(3)})`);
  coneGrad.addColorStop(1, 'rgba(254, 249, 195, 0)');

  ctx.fillStyle = coneGrad;
  ctx.beginPath();
  ctx.moveTo(lampX, lampY - 5);
  ctx.lineTo(lampX + beamLength, lampY - spreadY * 0.42);
  ctx.lineTo(lampX + beamLength, lampY + spreadY * 0.72);
  ctx.lineTo(lampX, lampY + 5);
  ctx.closePath();
  ctx.fill();

  // Bright headlamp core halo
  const halo = ctx.createRadialGradient(lampX, lampY, 1, lampX, lampY, 16);
  halo.addColorStop(0, `rgba(255, 251, 235, ${(0.85 * warmIntensity).toFixed(3)})`);
  halo.addColorStop(0.35, `rgba(254, 240, 138, ${(0.34 * warmIntensity).toFixed(3)})`);
  halo.addColorStop(1, 'rgba(254, 240, 138, 0)');
  ctx.fillStyle = halo;
  ctx.beginPath();
  ctx.arc(Math.round(lampX), Math.round(lampY), 16, 0, Math.PI * 2);
  ctx.fill();

  // Warm road reflection spill ahead of front tire
  const spill = ctx.createRadialGradient(
    lampX + beamLength * 0.5,
    lampY + 54,
    4,
    lampX + beamLength * 0.5,
    lampY + 54,
    beamLength * 0.45
  );
  spill.addColorStop(0, `rgba(254, 240, 138, ${(0.11 * warmIntensity).toFixed(3)})`);
  spill.addColorStop(1, 'rgba(254, 240, 138, 0)');
  ctx.fillStyle = spill;
  ctx.beginPath();
  ctx.ellipse(lampX + beamLength * 0.52, lampY + 56, beamLength * 0.46, 15, 0, 0, Math.PI * 2);
  ctx.fill();
}

export function drawCharacterSprite(
  ctx: CanvasRenderingContext2D,
  charId: CharacterId,
  x: number,
  y: number,
  opts: {
    facing?: 1 | -1;
    walkPhase?: number;
    action?: 'idle' | 'walk' | 'fight' | 'dodge' | 'hurt' | 'talk' | 'repair';
    attacking?: boolean;
    attackStyle?: 'jab' | 'hook' | 'kick';
    attackProgress?: number;
    hitFlash?: boolean;
    talking?: boolean;
    repairing?: boolean;
    scaleX?: number;
    scaleY?: number;
    time?: number;
  } = {}
): void {
  const facing = opts.facing ?? 1;
  const walk = opts.walkPhase ?? 0;
  const time = opts.time ?? 0;
  const profile = CHARACTERS[charId];
  const sheetKey: SpriteKey = `sheet_${charId}`;

  const action =
    opts.action ??
    (opts.repairing
      ? 'repair'
      : opts.talking
      ? 'talk'
      : walk > 0.01
      ? 'walk'
      : 'idle');

  const targetH = 96;
  let frame = FRAME_IDLE_0;
  let bob = 0;
  let tilt = 0;

  if (action === 'idle') {
    frame = time % 3.8 > 3.55 ? FRAME_IDLE_1 : FRAME_IDLE_0;
    bob = Math.sin(time * 2.5) * 0.55;
  } else if (action === 'walk') {
    const norm = ((walk % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
    const idx = Math.floor((norm / (Math.PI * 2)) * 4) % 4;
    frame = FRAME_WALK[idx];
    bob = idx % 2 === 1 ? 1.8 : 0;
  } else if (action === 'talk') {
    frame = Math.sin(time * 9.5) > -0.1 ? FRAME_TALK : FRAME_IDLE_0;
    bob = Math.sin(time * 5.2) * 0.55;
  } else if (action === 'repair') {
    frame = FRAME_REPAIR;
    bob = Math.sin(time * 9) * 0.85;
    tilt = Math.sin(time * 9) * 0.02;
  } else if (action === 'fight') {
    frame = opts.attackStyle === 'kick' ? FRAME_KICK : FRAME_PUNCH;
  } else if (action === 'hurt') {
    frame = FRAME_WINDUP;
    tilt = -0.14;
  }

  const drawn = drawSheetFrame(ctx, sheetKey, frame, x, y - bob, targetH, {
    facing,
    tilt,
    scaleX: opts.scaleX,
    scaleY: opts.scaleY,
    hitFlash: opts.hitFlash,
  });

  if (!drawn) {
    ctx.save();
    ctx.translate(Math.round(x), Math.round(y));
    px(ctx, -10, -86, 20, 86, opts.hitFlash ? '#ffffff' : profile.jacketHex);
    ctx.restore();
    return;
  }

  if (action === 'repair' && !opts.hitFlash) {
    drawSparks(ctx, x + facing * 24, y - 34, time, '#38bdf8');
  }
}

export function drawBanditSprite(
  ctx: CanvasRenderingContext2D,
  opts: {
    x: number;
    y: number;
    facing: 1 | -1;
    weapon: 'wrench' | 'crowbar';
    state: 'idle' | 'approach' | 'windup' | 'attack' | 'hurt' | 'numbed';
    walkPhase: number;
    hitFlash: boolean;
    talking?: boolean;
    time: number;
  }
): void {
  const { x, y, facing, weapon, state, walkPhase, hitFlash, talking, time } = opts;
  const sheetKey: SpriteKey = weapon === 'wrench' ? 'sheet_bandit1' : 'sheet_bandit2';
  const targetH = 100;

  let frame = FRAME_IDLE_0;
  let bob = Math.sin(time * 2.5) * 0.55;
  if (state === 'approach') {
    const norm = ((walkPhase % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
    const idx = Math.floor((norm / (Math.PI * 2)) * 4) % 4;
    frame = FRAME_WALK[idx];
    bob = idx % 2 === 1 ? 1.8 : 0;
  } else if (talking) {
    frame = Math.sin(time * 9.5) > -0.15 ? FRAME_TALK : FRAME_IDLE_0;
    bob = Math.sin(time * 5.2) * 0.6;
  }

  drawSheetFrame(ctx, sheetKey, frame, x, y - bob, targetH, {
    facing,
    hitFlash,
  });
}

/** Rider offsets (relative to scooter x) inside the 4-frame riding sheets, at RIDE_SHEET_HEIGHT. */
export const RIDE_SHEET_HEIGHT = 112;
export const RIDE_SHEET_LAYOUT: Record<
  'red' | 'white',
  { driverX: number; passengerX: number; lamp: [number, number]; tail: [number, number] }
> = {
  red: { driverX: 1, passengerX: -21, lamp: [36, -67], tail: [-48, -36] },
  white: { driverX: 6, passengerX: -25, lamp: [30, -65], tail: [-53, -39] },
};

/**
 * Draws the pre-composed scooter + both riders from the 4-frame horizontal riding sheet,
 * bottom-centred at (x, y). Returns false when the sheet isn't loaded yet.
 */
export function drawRideSheet(
  ctx: CanvasRenderingContext2D,
  opts: { x: number; y: number; scooter: 'red' | 'white'; time: number; lean?: number }
): boolean {
  const { x, y, scooter, time, lean = 0 } = opts;
  const img = spriteAtlas.get(scooter === 'red' ? 'ride_red' : 'ride_white');
  if (!img) return false;
  const cellW = img.naturalWidth / 4;
  const cellH = img.naturalHeight;
  const drawH = RIDE_SHEET_HEIGHT;
  const drawW = (cellW / cellH) * drawH;
  const frame = Math.floor(time * 8) % 4;
  const vibration = Math.sin(time * 34) * 0.6;
  const layout = RIDE_SHEET_LAYOUT[scooter];

  ctx.save();
  ctx.translate(Math.round(x), Math.round(y + vibration));
  ctx.rotate(lean * 0.03);

  drawVolumetricBeam(ctx, layout.lamp[0] - 7, layout.lamp[1], 168, 72, 1.0);
  const [tx, ty] = layout.tail;
  const tail = ctx.createRadialGradient(tx, ty, 1, tx, ty, 13);
  tail.addColorStop(0, 'rgba(248, 113, 113, 0.72)');
  tail.addColorStop(0.5, 'rgba(220, 38, 38, 0.28)');
  tail.addColorStop(1, 'rgba(220, 38, 38, 0)');
  ctx.fillStyle = tail;
  ctx.beginPath();
  ctx.arc(tx, ty, 13, 0, Math.PI * 2);
  ctx.fill();

  ctx.drawImage(img, frame * cellW, 0, cellW, cellH, Math.round(-drawW / 2), -drawH, drawW, drawH);
  ctx.restore();
  return true;
}

export function drawScooterWithRiders(
  ctx: CanvasRenderingContext2D,
  opts: {
    x: number;
    y: number;
    scooter: 'red' | 'white';
    driver?: CharacterId;
    passenger?: CharacterId;
    speedRatio?: number;
    lean?: number;
    boosting?: boolean;
    sputtering?: boolean;
    repairing?: boolean;
    lookback?: boolean;
    talkingId?: CharacterId;
    hitFlash?: boolean;
    time: number;
    facing?: 1 | -1;
  }
): void {
  const {
    x,
    y,
    scooter,
    driver,
    passenger,
    speedRatio = 0,
    lean = 0,
    boosting = false,
    sputtering = false,
    repairing = false,
    lookback = false,
    hitFlash = false,
    time,
    facing = 1,
  } = opts;
  const isMoving = speedRatio > 0.05;
  const vibration = speedRatio > 0.08 ? Math.sin(time * 34) * (sputtering ? 2.0 : 0.75) : 0;
  const pitch = boosting ? -0.04 : lean * 0.03;

  const baseKey: SpriteKey = isMoving ? `scooter_${scooter}_drive` : `scooter_${scooter}`;
  const fallbackKey: SpriteKey = `scooter_${scooter}`;
  const img = spriteAtlas.get(baseKey) ?? spriteAtlas.get(fallbackKey);
  const frontImg = driver ? spriteAtlas.get(`scooter_${scooter}_front`) : null;

  ctx.save();
  ctx.translate(Math.round(x), Math.round(y + vibration));
  ctx.scale(facing, 1);
  ctx.rotate(pitch);

  if (img) {
    const targetH = 92;
    const drawW = Math.round((img.naturalWidth / img.naturalHeight) * targetH);

    // Volumetric headlamp beam & warm rear taillight when engine is running
    if (isMoving && !hitFlash) {
      drawVolumetricBeam(ctx, 29, -66, 168, 72, boosting ? 1.25 : 1.0);

      const tail = ctx.createRadialGradient(-42, -42, 1, -42, -42, 13);
      tail.addColorStop(0, 'rgba(248, 113, 113, 0.72)');
      tail.addColorStop(0.5, 'rgba(220, 38, 38, 0.28)');
      tail.addColorStop(1, 'rgba(220, 38, 38, 0)');
      ctx.fillStyle = tail;
      ctx.beginPath();
      ctx.arc(-42, -42, 13, 0, Math.PI * 2);
      ctx.fill();
    }

    // 1. Scooter chassis (facing right via horizontal flip)
    ctx.save();
    ctx.scale(-1, 1);
    const activeKey: SpriteKey = spriteAtlas.get(baseKey) ? baseKey : fallbackKey;
    const src: CanvasImageSource = hitFlash ? spriteAtlas.getFlashSilhouette(activeKey) ?? img : img;
    ctx.drawImage(src, Math.round(-drawW / 2), -targetH, drawW, targetH);
    ctx.restore();

    if (!hitFlash) {
      drawWheelMotion(ctx, -31, -17, 10, time, speedRatio);
      drawWheelMotion(ctx, 28, -15, 10, time, speedRatio);
    }

    const riderBob = isMoving ? Math.sin(time * 26) * 0.75 : 0;

    // 2. Passenger seated on rear pillion
    if (passenger) {
      const pFrame = repairing
        ? FRAME_RIDE_PASSENGER_REPAIR
        : lookback
        ? FRAME_RIDE_PASSENGER_LOOKBACK
        : FRAME_RIDE_PASSENGER;
      const pX = -29;
      const pY = -17 + riderBob;
      drawSheetFrame(ctx, `sheet_${passenger}`, pFrame, pX, pY, 94, {
        tilt: (repairing ? 0.12 : 0.03) + lean * 0.07,
        hitFlash,
      });
      if (repairing && !hitFlash) {
        drawSparks(ctx, pX + 18, pY - 38, time, '#38bdf8');
      }
    }

    // 3. Driver seated cleanly behind front leg-shield
    if (driver) {
      const dX = -11;
      const dY = -15 + riderBob * 0.8;
      drawSheetFrame(ctx, `sheet_${driver}`, FRAME_RIDE_DRIVER, dX, dY, 94, {
        tilt: (boosting ? 0.09 : 0.05) + lean * 0.08,
        hitFlash,
      });
    }

    // 4. Front apron / leg-shield overlay so driver's knees sit inside the scooter body
    if (frontImg && driver && !hitFlash) {
      ctx.save();
      ctx.scale(-1, 1);
      const frontW = Math.round((frontImg.naturalWidth / frontImg.naturalHeight) * targetH);
      ctx.drawImage(frontImg, Math.round(-frontW / 2), -targetH, frontW, targetH);
      ctx.restore();
    }

    if (sputtering) {
      for (let i = 0; i < 3; i++) {
        const phase = (time * 1.4 + i * 0.33) % 1;
        const pxX = -44 - phase * 18;
        const pxY = -36 - phase * 18;
        const r = 3.5 + phase * 4.5;
        ctx.fillStyle = `rgba(148, 163, 184, ${(0.45 * (1 - phase)).toFixed(2)})`;
        ctx.beginPath();
        ctx.ellipse(pxX, pxY, r, r * 0.72, 0, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    ctx.restore();
    return;
  }

  px(ctx, -36, -48, 72, 42, scooter === 'red' ? '#dc2626' : '#f1f5f9');
  ctx.restore();
}

export function drawBanditMotorbike(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  opts: {
    hasDriver?: boolean;
    hasSecondRider?: boolean;
    hitFlash?: boolean;
    facing?: 1 | -1;
    time: number;
  }
): void {
  const { hasDriver = true, hasSecondRider = true, hitFlash = false, facing = 1, time } = opts;
  const vib = hasDriver ? Math.sin(time * 40) * 1.0 : 0;
  const img = spriteAtlas.get('badguy_bike');

  ctx.save();
  ctx.translate(Math.round(x), Math.round(y + vib));
  ctx.scale(facing, 1);

  if (img) {
    const targetH = 98;
    const drawW = Math.round((img.naturalWidth / img.naturalHeight) * targetH);

    // Menacing skull headlight beam & exhaust rumble smoke when chopper is running
    if (hasDriver && !hitFlash) {
      drawVolumetricBeam(ctx, 41, -64, 188, 78, 1.15);

      for (let i = 0; i < 3; i++) {
        const phase = (time * 1.9 + i * 0.33) % 1;
        const exX = -68 - phase * 24;
        const exY = -20 - phase * 10 + Math.sin(time * 5 + i) * 2;
        const r = 3.5 + phase * 4.5;
        ctx.fillStyle = `rgba(148, 163, 184, ${(0.28 * (1 - phase)).toFixed(2)})`;
        ctx.beginPath();
        ctx.ellipse(exX, exY, r, r * 0.7, 0, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    const src: CanvasImageSource = hitFlash ? spriteAtlas.getFlashSilhouette('badguy_bike') ?? img : img;
    ctx.drawImage(src, Math.round(-drawW / 2), -targetH, drawW, targetH);

    // Chrome gleam on parked/moving chopper
    if (!hitFlash && Math.sin(time * 3.5) > 0.5) {
      px(ctx, -6, -46, 5, 2, '#f8fafc');
      px(ctx, 18, -32, 4, 2, '#bae6fd');
    }

    if (hasDriver && !hitFlash) {
      drawWheelMotion(ctx, -50, -21, 13, time, 1.15);
      drawWheelMotion(ctx, 50, -20, 13, time, 1.15);
    }

    const bBob = hasDriver ? Math.sin(time * 28) * 0.75 : 0;
    if (hasSecondRider) {
      drawSheetFrame(ctx, 'sheet_bandit2', FRAME_RIDE_PASSENGER, -36, -16 + bBob, 92, {
        tilt: 0.03,
        hitFlash,
      });
    }
    if (hasDriver) {
      drawSheetFrame(ctx, 'sheet_bandit1', FRAME_RIDE_DRIVER, -18, -14 + bBob, 92, {
        tilt: 0.04,
        hitFlash,
      });
    }
    ctx.restore();
    return;
  }

  px(ctx, -56, -52, 112, 48, '#7f1d1d');
  ctx.restore();
}

// ==================== 128-FRAME FIGHTING SPRITE RENDERER ====================

function pickSeqFrame(seq: readonly number[], progress: number): number {
  const idx = Math.min(seq.length - 1, Math.max(0, Math.floor(progress * seq.length)));
  return seq[idx];
}

export function selectFightFrame(actor: FighterActor, time: number): number {
  const progress =
    actor.stateDuration > 0
      ? Math.max(0, Math.min(0.999, 1 - actor.stateTimer / actor.stateDuration))
      : 0;

  switch (actor.state) {
    case 'intro':
      return FIGHT_FRAMES.intro[Math.floor(time * 5) % FIGHT_FRAMES.intro.length];
    case 'idle':
      return FIGHT_FRAMES.idleStand[Math.floor(time * 6.5) % FIGHT_FRAMES.idleStand.length];
    case 'crouch':
      return FIGHT_FRAMES.idleCrouch[Math.floor(time * 5) % FIGHT_FRAMES.idleCrouch.length];
    case 'walk_fwd':
      return FIGHT_FRAMES.walkFwd[Math.floor(actor.walkCycle * 3.2) % FIGHT_FRAMES.walkFwd.length];
    case 'walk_back':
      return FIGHT_FRAMES.walkBack[Math.floor(actor.walkCycle * 3.0) % FIGHT_FRAMES.walkBack.length];
    case 'run_dash':
      return FIGHT_FRAMES.runDash[Math.floor(time * 16) % FIGHT_FRAMES.runDash.length];
    case 'backdash':
      return pickSeqFrame(FIGHT_FRAMES.backdash, progress);
    case 'jump': {
      if (actor.jumpStage === 'startup') return FIGHT_FRAMES.jumpStartup;
      if (actor.jumpStage === 'rising') return FIGHT_FRAMES.jumpRising;
      if (actor.jumpStage === 'apex') return FIGHT_FRAMES.jumpApex;
      if (actor.jumpStage === 'falling') return FIGHT_FRAMES.jumpFalling;
      return FIGHT_FRAMES.jumpLanding;
    }
    case 'turnaround':
      return pickSeqFrame(FIGHT_FRAMES.turnaround, progress);
    case 'block_stand':
      return actor.stateTimer > 0.04 ? FIGHT_FRAMES.blockStand[1] : FIGHT_FRAMES.blockStand[0];
    case 'block_crouch':
      return actor.stateTimer > 0.04 ? FIGHT_FRAMES.blockCrouch[1] : FIGHT_FRAMES.blockCrouch[0];
    case 'parry':
      return pickSeqFrame(FIGHT_FRAMES.parry, progress);
    case 'dodge_roll':
      return pickSeqFrame(FIGHT_FRAMES.dodgeRoll, progress);
    case 'throw_whiff':
      return progress < 0.35 ? FIGHT_FRAMES.throwStart : FIGHT_FRAMES.throwWhiff;
    case 'throw_exec':
      return pickSeqFrame(FIGHT_FRAMES.throwExec, progress);
    case 'throw_tech':
      return FIGHT_FRAMES.throwTech;
    case 'hit_light_stand':
      return FIGHT_FRAMES.hitLightStand;
    case 'hit_light_crouch':
      return FIGHT_FRAMES.hitLightCrouch;
    case 'hit_heavy':
      return pickSeqFrame(FIGHT_FRAMES.hitHeavy, progress);
    case 'launch':
      return FIGHT_FRAMES.juggleSpin[Math.floor(time * 12) % FIGHT_FRAMES.juggleSpin.length];
    case 'ground_bounce':
      return FIGHT_FRAMES.groundBounce;
    case 'knockdown':
      return FIGHT_FRAMES.knockdownFlat;
    case 'wakeup':
      return progress < 0.5 ? FIGHT_FRAMES.wakeupRoll : FIGHT_FRAMES.wakeupRise;
    case 'dizzy':
      return FIGHT_FRAMES.dizzy[Math.floor(time * 4.5) % FIGHT_FRAMES.dizzy.length];
    case 'taunt':
      return FIGHT_FRAMES.taunt[Math.floor(time * 6) % FIGHT_FRAMES.taunt.length];
    case 'victory':
      return FIGHT_FRAMES.victory[Math.floor(time * 4) % FIGHT_FRAMES.victory.length];
    case 'ko':
      return actor.airY > 4 ? FIGHT_FRAMES.juggleSpin[0] : FIGHT_FRAMES.ko;
    case 'look_up':
      return FIGHT_FRAMES.lookUpSky;
    case 'super_exec': {
      if (actor.charId === 'S') {
        return actor.airY > 10 ? FIGHT_FRAMES.superAirSmash : FIGHT_FRAMES.superWindup;
      }
      if (actor.charId === 'J') {
        return progress < 0.25 ? FIGHT_FRAMES.superWindup : FIGHT_FRAMES.hk[2];
      }
      return progress < 0.45 ? FIGHT_FRAMES.superWindup : FIGHT_FRAMES.superAura;
    }
    case 'attack': {
      switch (actor.activeMove) {
        case 'lp':
          return pickSeqFrame(FIGHT_FRAMES.lp, progress);
        case 'mp':
          return pickSeqFrame(FIGHT_FRAMES.mp, progress);
        case 'hp':
          return pickSeqFrame(FIGHT_FRAMES.hp, progress);
        case 'lk':
          return pickSeqFrame(FIGHT_FRAMES.lk, progress);
        case 'mk':
          return pickSeqFrame(FIGHT_FRAMES.mk, progress);
        case 'hk':
          return pickSeqFrame(FIGHT_FRAMES.hk, progress);
        case 'overhead':
          return pickSeqFrame(FIGHT_FRAMES.overhead, progress);
        case 'clp':
          return pickSeqFrame(FIGHT_FRAMES.clp, progress);
        case 'cmp':
          return pickSeqFrame(FIGHT_FRAMES.cmp, progress);
        case 'chp':
          return pickSeqFrame(FIGHT_FRAMES.chp, progress);
        case 'clk':
          return pickSeqFrame(FIGHT_FRAMES.clk, progress);
        case 'cmk':
          return pickSeqFrame(FIGHT_FRAMES.cmk, progress);
        case 'chk':
          return pickSeqFrame(FIGHT_FRAMES.chk, progress);
        case 'j_light':
          return pickSeqFrame(FIGHT_FRAMES.jLight, progress);
        case 'j_med':
          return pickSeqFrame(FIGHT_FRAMES.jMed, progress);
        case 'j_heavy':
          return pickSeqFrame(FIGHT_FRAMES.jHeavy, progress);
        case 'throw_start':
          return FIGHT_FRAMES.throwStart;
        default:
          return FIGHT_FRAMES.lp[1];
      }
    }
    default:
      return FIGHT_FRAMES.idleStand[0];
  }
}

function drawGiantSmashFist(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  facing: 1 | -1,
  scale: number,
  time: number
): void {
  const s = Math.max(1.2, scale);
  ctx.save();
  ctx.translate(Math.round(x + facing * (22 + s * 10)), Math.round(y - 66));
  ctx.scale(facing * s, s);

  const pulse = 0.72 + Math.sin(time * 24) * 0.28;
  // Wind shock rings around massive fist
  ctx.strokeStyle = `rgba(250, 204, 21, ${pulse * 0.7})`;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(10, 0, 25 + Math.sin(time * 18) * 3, 0, Math.PI * 2);
  ctx.stroke();

  ctx.fillStyle = `rgba(132, 204, 22, ${pulse * 0.48})`;
  ctx.beginPath();
  ctx.arc(8, 0, 22, 0, Math.PI * 2);
  ctx.fill();

  px(ctx, -10, -8, 12, 16, '#090b10');
  px(ctx, -9, -7, 10, 14, '#84cc16');
  px(ctx, 0, -13, 24, 26, '#090b10');
  px(ctx, 2, -11, 20, 22, '#eeb690');
  px(ctx, 2, -11, 20, 6, '#fef08a');
  px(ctx, 2, 5, 20, 6, '#c6865c');
  px(ctx, 18, -9, 3, 4, '#7c4427');
  px(ctx, 18, -3, 3, 4, '#7c4427');
  px(ctx, 18, 3, 3, 4, '#7c4427');
  px(ctx, 5, 7, 11, 6, '#d99b72');

  ctx.restore();
}

export function drawFighterSprite(
  ctx: CanvasRenderingContext2D,
  actor: FighterActor,
  groundY: number,
  time: number,
  superFx: ActiveSuperEffect | null
): void {
  const isManuAnime = Boolean(superFx && superFx.charId === 'M' && actor.isPlayer && actor.charId === 'M');
  const animeSheetReady = isManuAnime && spriteAtlas.get('fight_M_anime') !== null;
  const sheetKey: SpriteKey = actor.isPlayer
    ? animeSheetReady
      ? 'fight_M_anime'
      : `fight_${actor.charId ?? 'J'}`
    : actor.enemyKind === 'enforcer'
    ? 'fight_bandit2'
    : 'fight_bandit1';

  const screenY = groundY - actor.airY;
  const targetH = actor.isPlayer ? 168 : 172;
  const frame = selectFightFrame(actor, time);

  // Ground shadow shrinks slightly when airborne
  const shadowScale = Math.max(0.45, 1 - actor.airY / 260);
  drawShadow(ctx, actor.x, groundY + 3, 34 * shadowScale, 9 * shadowScale, 0.48 * shadowScale);

  // Run dash / backdash / roll dust puffs
  if (actor.state === 'run_dash' || actor.state === 'backdash' || actor.state === 'dodge_roll') {
    const dir = actor.state === 'backdash' ? actor.facing : -actor.facing;
    for (let i = 0; i < 4; i++) {
      const puffX = actor.x + dir * (14 + i * 10);
      const puffY = groundY - 4 - ((time * 32 + i * 4) % 10);
      px(
        ctx,
        puffX,
        puffY,
        6 - i,
        5 - i,
        isManuAnime ? 'rgba(192, 132, 252, 0.85)' : 'rgba(203, 213, 225, 0.7)'
      );
    }
  }

  // JISHU's Thunder Speed multi-ghost trail
  if (superFx && superFx.charId === 'J' && actor.isPlayer) {
    for (let g = 1; g <= 4; g++) {
      drawSheetFrame(ctx, sheetKey, frame, actor.x - actor.facing * g * 24, screenY, targetH, {
        cols: FIGHT_SHEET_COLS,
        facing: actor.facing,
        alpha: 0.42 - g * 0.09,
      });
    }
  }

  // Nikita's Void Domain rapid-strike phantom echo
  if (superFx && superFx.charId === 'N' && actor.isPlayer && (actor.state === 'attack' || actor.state === 'run_dash')) {
    for (let g = 1; g <= 2; g++) {
      drawSheetFrame(ctx, sheetKey, frame, actor.x - actor.facing * g * 18, screenY, targetH, {
        cols: FIGHT_SHEET_COLS,
        facing: actor.facing,
        alpha: 0.36 - g * 0.1,
      });
    }
  }

  // Manu's Anime Awakening purple aura flames + ninja speed afterimages
  if (isManuAnime) {
    const dashOrAttack =
      actor.state === 'run_dash' || actor.state === 'backdash' || actor.state === 'attack';
    const ghosts = dashOrAttack ? 4 : 2;
    const stepDist = dashOrAttack ? 20 : 10;
    for (let g = 1; g <= ghosts; g++) {
      drawSheetFrame(ctx, sheetKey, frame, actor.x - actor.facing * g * stepDist, screenY, targetH, {
        cols: FIGHT_SHEET_COLS,
        facing: actor.facing,
        alpha: (dashOrAttack ? 0.44 : 0.22) - g * 0.075,
      });
    }

    ctx.save();
    const auraPulse = 1 + Math.sin(time * 16) * 0.1;
    const auraGrad = ctx.createRadialGradient(
      actor.x,
      screenY - 68,
      10,
      actor.x,
      screenY - 68,
      64 * auraPulse
    );
    auraGrad.addColorStop(0, 'rgba(192, 132, 252, 0.42)');
    auraGrad.addColorStop(0.55, 'rgba(147, 51, 234, 0.26)');
    auraGrad.addColorStop(1, 'rgba(88, 28, 135, 0)');
    ctx.fillStyle = auraGrad;
    ctx.beginPath();
    ctx.ellipse(Math.round(actor.x), Math.round(screenY - 66), 44 * auraPulse, 72 * auraPulse, 0, 0, Math.PI * 2);
    ctx.fill();

    // Rising purple flame wisps around Manu
    for (let f = 0; f < 6; f++) {
      const phase = (time * 3.4 + f * 0.17) % 1;
      const fx = actor.x + Math.sin(time * 7 + f * 1.9) * 26;
      const fy = screenY - 14 - phase * 112;
      const h = 10 + (1 - phase) * 12;
      ctx.globalAlpha = Math.max(0, 0.78 * (1 - phase));
      px(ctx, fx - 2, fy, 4, h, f % 2 === 0 ? '#c084fc' : '#a855f7');
      px(ctx, fx - 1, fy + 2, 2, Math.max(2, h - 5), '#f3e8ff');
    }
    ctx.restore();
  }

  // Smartabya's Ultimate Smash charge aura while rising
  if (superFx && superFx.charId === 'S' && actor.isPlayer && !superFx.smashImpacted) {
    ctx.save();
    ctx.strokeStyle = 'rgba(163, 230, 53, 0.78)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.ellipse(Math.round(actor.x), Math.round(screenY - 76), 40 + Math.sin(time * 24) * 6, 68, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  // Main pixel fighter frame
  const alpha = actor.invulnTimer > 0 && actor.state !== 'parry' ? 0.76 : 1;
  drawSheetFrame(ctx, sheetKey, frame, actor.x, screenY, targetH, {
    cols: FIGHT_SHEET_COLS,
    facing: actor.facing,
    hitFlash: actor.hitFlash > 0,
    alpha,
  });

  // Smartabya's Massive Growing Fist overlay during ULTIMATE SMASH
  if (superFx && superFx.charId === 'S' && actor.isPlayer && superFx.smashFistScale > 1.05) {
    drawGiantSmashFist(ctx, actor.x, screenY, actor.facing, superFx.smashFistScale, time);
  }

  // Guard Shield Visual
  if (actor.state === 'block_stand' || actor.state === 'block_crouch') {
    const sy = actor.state === 'block_crouch' ? screenY - 98 : screenY - 138;
    const sh = actor.state === 'block_crouch' ? 68 : 104;
    px(ctx, actor.x + actor.facing * 30, sy, 7, sh, 'rgba(56, 189, 248, 0.85)');
    px(ctx, actor.x + actor.facing * 37, sy + 7, 3, sh - 14, 'rgba(224, 242, 254, 0.92)');
  }

  // Parry Burst Ring
  if (actor.state === 'parry') {
    ctx.save();
    ctx.strokeStyle = '#67e8f9';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(Math.round(actor.x + actor.facing * 28), Math.round(screenY - 94), 28, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  // Void Stun arcane eclipse rings & shadow shackles during Nikita's Void Domain
  if (actor.voidStunTimer > 0 && !actor.isDead) {
    ctx.save();
    ctx.strokeStyle = 'rgba(192, 132, 252, 0.88)';
    ctx.lineWidth = 2;
    for (let r = 0; r < 2; r++) {
      const ry = screenY - 52 - r * 54;
      const pulseW = 28 + Math.sin(time * 8 + r * 2) * 3;
      ctx.beginPath();
      ctx.ellipse(Math.round(actor.x), Math.round(ry), pulseW, 7, 0, 0, Math.PI * 2);
      ctx.stroke();
    }
    for (let p = 0; p < 4; p++) {
      const ang = time * 4.5 + (p * Math.PI) / 2;
      const sx = actor.x + Math.cos(ang) * 32;
      const sy = screenY - 80 + Math.sin(ang) * 22;
      px(ctx, sx - 2, sy - 4, 4, 8, '#c084fc');
    }
    ctx.restore();
  }

  // Dizzy / Guard-Break orbiting stars
  if (actor.state === 'dizzy' && !actor.isDead) {
    for (let i = 0; i < 3; i++) {
      const ang = time * 5.8 + (i * Math.PI * 2) / 3;
      const sx = actor.x + Math.cos(ang) * 28;
      const sy = screenY - 168 + Math.sin(ang) * 7;
      px(ctx, sx - 3, sy - 3, 6, 6, '#090b10');
      px(ctx, sx - 2, sy - 2, 4, 4, '#facc15');
    }
  }
}

// ==================== SIGNATURE SUPER WORLD EFFECTS ====================

function drawPixelCircle(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  r: number,
  color: string
): void {
  ctx.fillStyle = color;
  for (let dy = -r; dy <= r; dy += 4) {
    const half = Math.floor(Math.sqrt(Math.max(0, r * r - dy * dy)) / 4) * 4;
    if (half > 0) {
      ctx.fillRect(Math.round(cx - half), Math.round(cy + dy), half * 2, 4);
    }
  }
}

export function renderSuperWorldFx(
  ctx: CanvasRenderingContext2D,
  superFx: ActiveSuperEffect,
  player: FighterActor,
  enemies: FighterActor[],
  groundY: number,
  time: number
): void {
  const progress = Math.max(0, Math.min(1, 1 - superFx.timer / superFx.duration));

  if (superFx.charId === 'N') {
    // Nikita - VOID DOMAIN: World turns pitch black with arcane magic circle & nebula!
    ctx.save();
    ctx.fillStyle = '#030207';
    ctx.fillRect(0, 0, VIRTUAL_WIDTH, VIRTUAL_HEIGHT);

    // Double arcane eclipse floor seal beneath Nikita
    ctx.strokeStyle = 'rgba(168, 85, 247, 0.7)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.ellipse(Math.round(player.x), groundY + 4, 162, 22, 0, 0, Math.PI * 2);
    ctx.stroke();

    ctx.strokeStyle = 'rgba(216, 180, 254, 0.45)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.ellipse(Math.round(player.x), groundY + 4, 114, 14, 0, 0, Math.PI * 2);
    ctx.stroke();

    for (let r = 0; r < 6; r++) {
      const ang = time * 2.2 + (r * Math.PI * 2) / 6;
      const rx = player.x + Math.cos(ang) * 138;
      const ry = groundY + 4 + Math.sin(ang) * 18;
      px(ctx, rx - 3, ry - 3, 6, 6, '#d8b4fe');
    }

    // Floating violet nebula motes around the domain
    for (let i = 0; i < 24; i++) {
      const vx = ((i * 89 + Math.floor(time * 52)) % VIRTUAL_WIDTH);
      const vy = 60 + ((i * 53) % 360) + Math.sin(time * 4 + i) * 10;
      px(ctx, vx, vy, 3, 3, i % 2 === 0 ? 'rgba(192, 132, 252, 0.5)' : 'rgba(126, 34, 206, 0.38)');
    }
    ctx.restore();
    return;
  }

  if (superFx.charId === 'J') {
    // JISHU - THUNDER SPEED: Electric storm sky + sonic speed lines + branching sky lightning!
    ctx.save();
    ctx.fillStyle = 'rgba(6, 22, 46, 0.56)';
    ctx.fillRect(0, 0, VIRTUAL_WIDTH, VIRTUAL_HEIGHT);

    // Horizontal high-speed cyan streak lines
    for (let i = 0; i < 12; i++) {
      const ly = 54 + i * 36;
      const lx = ((i * 190 - Math.floor(time * 950)) % (VIRTUAL_WIDTH + 240) + VIRTUAL_WIDTH + 240) % (VIRTUAL_WIDTH + 240) - 120;
      px(ctx, lx, ly, 84, 2, i % 2 === 0 ? 'rgba(56, 189, 248, 0.55)' : 'rgba(254, 240, 138, 0.45)');
    }

    for (const e of enemies) {
      if (e.isDead) continue;
      // Sky-to-enemy vertical jagged bolt
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(e.x + Math.sin(time * 40) * 14, 0);
      ctx.lineTo(e.x - 16, groundY * 0.35);
      ctx.lineTo(e.x + 14, groundY * 0.65);
      ctx.lineTo(e.x, groundY - 56);
      ctx.stroke();

      // Player-to-enemy arc
      ctx.beginPath();
      ctx.moveTo(player.x, groundY - 64);
      const midX = (player.x + e.x) / 2;
      ctx.lineTo(midX - 18, groundY - 120 + Math.sin(time * 45) * 18);
      ctx.lineTo(midX + 18, groundY - 40 + Math.cos(time * 45) * 18);
      ctx.lineTo(e.x, groundY - 64);
      ctx.stroke();

      ctx.strokeStyle = '#fef08a';
      ctx.lineWidth = 2;
      ctx.stroke();

      // Electric ground shock ring
      ctx.strokeStyle = 'rgba(103, 232, 249, 0.72)';
      ctx.beginPath();
      ctx.ellipse(Math.round(e.x), groundY + 4, 42 + Math.sin(time * 28) * 6, 10, 0, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.restore();
    return;
  }

  if (superFx.charId === 'P') {
    // Pallabi - LOOK AT THE MOON: Celestial twilight + colossal Moon + crater wave + moon pillars!
    ctx.save();
    ctx.fillStyle = 'rgba(5, 11, 28, 0.62)';
    ctx.fillRect(0, 0, VIRTUAL_WIDTH, VIRTUAL_HEIGHT);

    // Starlight sparkles across sky
    for (let s = 0; s < 16; s++) {
      const sx = (s * 73 + 40) % VIRTUAL_WIDTH;
      const sy = 26 + ((s * 41) % 210);
      if (Math.sin(time * 7 + s) > 0) {
        px(ctx, sx, sy, 3, 3, '#e0f2fe');
      }
    }

    const aliveEnemies = enemies.filter((e) => !e.isDead);
    const targetX =
      aliveEnemies.length > 0
        ? aliveEnemies.reduce((acc, e) => acc + e.x, 0) / aliveEnemies.length
        : player.x + player.facing * 200;

    const moonR = 78;
    const moonY = superFx.moonY;
    // Celestial comet tail behind falling Moon
    px(ctx, targetX - 46, Math.max(0, moonY - 180), 92, 160, 'rgba(45, 212, 191, 0.14)');
    drawPixelCircle(ctx, targetX, moonY, moonR + 16, 'rgba(45, 212, 191, 0.25)');
    drawPixelCircle(ctx, targetX, moonY, moonR, '#cbd5e1');
    drawPixelCircle(ctx, targetX - 6, moonY - 6, moonR - 10, '#f8fafc');
    drawPixelCircle(ctx, targetX - 24, moonY - 18, 16, '#94a3b8');
    drawPixelCircle(ctx, targetX + 22, moonY + 14, 20, '#94a3b8');
    drawPixelCircle(ctx, targetX + 10, moonY - 30, 10, '#cbd5e1');

    if (superFx.moonImpacted) {
      const waveW = 90 + progress * 350;
      px(ctx, targetX - waveW, groundY - 12, waveW * 2, 14, 'rgba(45, 212, 191, 0.78)');
      px(ctx, targetX - waveW * 0.75, groundY - 26, waveW * 1.5, 10, '#f8fafc');
      // Twin celestial lunar pillars
      px(ctx, targetX - waveW * 0.48 - 14, groundY - 150, 28, 150, 'rgba(153, 246, 228, 0.5)');
      px(ctx, targetX + waveW * 0.48 - 14, groundY - 150, 28, 150, 'rgba(153, 246, 228, 0.5)');
    }
    ctx.restore();
    return;
  }

  if (superFx.charId === 'S') {
    // Smartabya - ULTIMATE SMASH: Swirling charge vortex + towering tectonic energy pillars!
    ctx.save();
    if (!superFx.smashImpacted) {
      ctx.fillStyle = 'rgba(14, 24, 10, 0.34)';
      ctx.fillRect(0, 0, VIRTUAL_WIDTH, VIRTUAL_HEIGHT);
    } else {
      const spread = 60 + (1 - superFx.timer / 0.65) * 270;
      for (let side = -1; side <= 1; side += 2) {
        const pxX = player.x + player.facing * 52 + side * spread * 0.46;
        px(ctx, pxX - 22, groundY - 120, 44, 120, 'rgba(132, 204, 22, 0.68)');
        px(ctx, pxX - 11, groundY - 156, 22, 156, 'rgba(254, 240, 138, 0.85)');
      }
      ctx.strokeStyle = '#facc15';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.ellipse(Math.round(player.x + player.facing * 45), groundY + 2, 90 + spread * 0.45, 16, 0, 0, Math.PI * 2);
      ctx.stroke();
      px(ctx, player.x + player.facing * 45 - 105, groundY - 10, 210, 12, '#facc15');
    }
    ctx.restore();
    return;
  }

  if (superFx.charId === 'M') {
    // Manu - ANIME AWAKENING: Dramatic purple chakra surge, speed-lines & 10s aura field
    const elapsed = superFx.duration - superFx.timer;
    ctx.save();

    // Dark violet anime battle tint around edges
    const vig = ctx.createRadialGradient(
      player.x,
      groundY - 72,
      80,
      VIRTUAL_WIDTH / 2,
      VIRTUAL_HEIGHT / 2,
      VIRTUAL_WIDTH * 0.65
    );
    vig.addColorStop(0, 'rgba(88, 28, 135, 0.08)');
    vig.addColorStop(1, 'rgba(18, 6, 36, 0.56)');
    ctx.fillStyle = vig;
    ctx.fillRect(0, 0, VIRTUAL_WIDTH, VIRTUAL_HEIGHT);

    // Initial dramatic burst pillar & flash on activation
    if (elapsed < 0.48) {
      const burstRatio = 1 - elapsed / 0.48;
      ctx.fillStyle = `rgba(216, 180, 254, ${(burstRatio * 0.34).toFixed(3)})`;
      ctx.fillRect(0, 0, VIRTUAL_WIDTH, VIRTUAL_HEIGHT);
      const beamW = 34 + (1 - burstRatio) * 68;
      px(ctx, player.x - beamW / 2, 0, beamW, groundY + 8, `rgba(168, 85, 247, ${(burstRatio * 0.65).toFixed(2)})`);
      px(ctx, player.x - beamW * 0.25, 0, beamW * 0.5, groundY + 8, `rgba(250, 245, 255, ${(burstRatio * 0.78).toFixed(2)})`);
      ctx.strokeStyle = `rgba(232, 121, 249, ${burstRatio.toFixed(2)})`;
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.ellipse(Math.round(player.x), groundY + 2, 48 + (1 - burstRatio) * 210, 18 + (1 - burstRatio) * 28, 0, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Manga / anime horizontal speed lines along top & bottom edges
    for (let i = 0; i < 10; i++) {
      const ly = i < 5 ? 58 + i * 18 : groundY + 26 + (i - 5) * 14;
      const lx =
        ((i * 195 - Math.floor(time * 920)) % (VIRTUAL_WIDTH + 220) + VIRTUAL_WIDTH + 220) %
          (VIRTUAL_WIDTH + 220) -
        110;
      px(ctx, lx, ly, 72 + (i % 3) * 24, 2, i % 2 === 0 ? 'rgba(192, 132, 252, 0.42)' : 'rgba(245, 208, 254, 0.32)');
    }

    // Pulsing purple chakra ring under Manu's feet
    const ringPulse = 1 + Math.sin(time * 12) * 0.08;
    ctx.strokeStyle = 'rgba(192, 132, 252, 0.8)';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.ellipse(Math.round(player.x), groundY + 3, 58 * ringPulse, 13 * ringPulse, 0, 0, Math.PI * 2);
    ctx.stroke();

    // Floating violet energy sparks
    for (let i = 0; i < 14; i++) {
      const sx = ((i * 83 + Math.floor(time * 70)) % VIRTUAL_WIDTH);
      const sy = 80 + ((i * 59) % 330) + Math.sin(time * 5 + i) * 9;
      px(ctx, sx, sy, 3, 3, i % 3 === 0 ? 'rgba(250, 204, 21, 0.55)' : 'rgba(192, 132, 252, 0.65)');
    }

    ctx.restore();
  }
}

// ==================== TITLE SCREEN: MANU HOME ANIME SCENE ====================

export function renderTitleHomeAnimeScene(ctx: CanvasRenderingContext2D, time: number): void {
  ctx.save();
  ctx.imageSmoothingEnabled = false;

  const bgImg = spriteAtlas.get('manu_home_bg');
  const chillImg = spriteAtlas.get('manu_home_chill');

  if (bgImg) {
    ctx.drawImage(bgImg, 0, 0, VIRTUAL_WIDTH, VIRTUAL_HEIGHT);

    // Subtle twinkling stars inside the moonlit window (left side of room)
    const winStars = [
      [112, 134],
      [148, 178],
      [196, 128],
      [212, 206],
      [126, 232],
    ];
    for (let i = 0; i < winStars.length; i++) {
      const tw = 0.35 + 0.65 * Math.abs(Math.sin(time * 2.2 + i * 1.3));
      ctx.fillStyle = `rgba(224, 242, 254, ${tw.toFixed(2)})`;
      ctx.fillRect(winStars[i][0], winStars[i][1], 2, 2);
    }

    // Animated Pixel Anime Show inside exact TV Screen Bezel (749, 217, 148x105)
    const scrX = 749;
    const scrY = 217;
    const scrW = 148;
    const scrH = 105;
    const sceneCycle = Math.floor(time * 0.85) % 3;
    const flicker = 0.88 + Math.sin(time * 17) * 0.07 + Math.cos(time * 29) * 0.05;

    ctx.save();
    ctx.beginPath();
    ctx.rect(scrX, scrY, scrW, scrH);
    ctx.clip();

    px(
      ctx,
      scrX,
      scrY,
      scrW,
      scrH,
      sceneCycle === 0 ? '#2e1065' : sceneCycle === 1 ? '#1e1b4b' : '#4a044e'
    );

    // Speed lines on TV screen
    for (let l = 0; l < 7; l++) {
      const lx = scrX + ((Math.floor(time * 170) + l * 26) % (scrW - 22));
      px(ctx, lx, scrY + 10 + l * 13, 22, 2, 'rgba(244, 114, 182, 0.52)');
    }

    if (sceneCycle === 0) {
      // Scene A: Samurai Aura Awakening Burst
      const pulse = Math.sin(time * 12) * 3;
      drawPixelCircle(ctx, scrX + 94, scrY + 50, 22 + pulse, 'rgba(192, 132, 252, 0.55)');
      drawPixelCircle(ctx, scrX + 94, scrY + 50, 10, '#f5d0fe');
      px(ctx, scrX + 36, scrY + 34, 16, 46, '#090b10');
      px(ctx, scrX + 39, scrY + 36, 10, 12, '#fde68a');
      px(ctx, scrX + 37, scrY + 48, 14, 24, '#a855f7');
    } else if (sceneCycle === 1) {
      // Scene B: Purple Katana Moon Slash
      drawPixelCircle(ctx, scrX + 110, scrY + 28, 14, '#fef08a');
      ctx.strokeStyle = '#c084fc';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(scrX + 20, scrY + 78);
      ctx.lineTo(scrX + 124, scrY + 20);
      ctx.stroke();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2;
      ctx.stroke();
    } else {
      // Scene C: Chibi Anime Hero Closeup
      px(ctx, scrX + 56, scrY + 24, 34, 58, '#ec4899');
      px(ctx, scrX + 60, scrY + 28, 26, 22, '#fde68a');
      px(ctx, scrX + 56, scrY + 22, 34, 10, '#1e1b4b');
      px(ctx, scrX + 28, scrY + 22, 6, 6, '#fef08a');
      px(ctx, scrX + 114, scrY + 20, 6, 6, '#67e8f9');
    }

    // Subtitles bar + subtle scanlines
    px(ctx, scrX + 22, scrY + scrH - 12, scrW - 44, 4, 'rgba(248, 250, 252, 0.82)');
    ctx.fillStyle = 'rgba(15, 23, 42, 0.14)';
    for (let sy = scrY; sy < scrY + scrH; sy += 4) {
      ctx.fillRect(scrX, sy, scrW, 1);
    }
    ctx.restore();

    // Multi-frame Manu Chilling Sprite Sheet lounging on the sofa
    if (chillImg) {
      const chillCycle = time % 6.4;
      const frameIdx =
        chillCycle < 2.2
          ? 0 // Relaxed lounge
          : chillCycle < 3.6
          ? 1 // Leaning forward excited
          : chillCycle < 5.1
          ? 2 // Reaching/eating popcorn
          : chillCycle < 6.0
          ? 0
          : 3; // Happy blink nod

      const cellW = Math.floor(chillImg.naturalWidth / 4);
      const cellH = chillImg.naturalHeight;
      const drawW = 166;
      const drawH = Math.round((cellH / cellW) * drawW);
      const seatAnchorX = 326;
      const seatAnchorY = 408;

      // Soft contact shadow on sofa cushion
      drawShadow(ctx, seatAnchorX + drawW * 0.42, seatAnchorY - 6, 56, 8, 0.34);
      ctx.drawImage(
        chillImg,
        frameIdx * cellW,
        0,
        cellW,
        cellH,
        seatAnchorX,
        seatAnchorY - drawH,
        drawW,
        drawH
      );
    }

    // Dynamic volumetric TV glow cone onto sofa, coffee table, and Manu
    const tvGlowRgb =
      sceneCycle === 0 ? '192, 132, 252' : sceneCycle === 1 ? '168, 85, 247' : '244, 114, 182';
    const tvCone = ctx.createLinearGradient(scrX, scrY + 52, 410, 385);
    tvCone.addColorStop(0, `rgba(${tvGlowRgb}, ${(0.24 * flicker).toFixed(3)})`);
    tvCone.addColorStop(0.55, `rgba(${tvGlowRgb}, ${(0.09 * flicker).toFixed(3)})`);
    tvCone.addColorStop(1, `rgba(${tvGlowRgb}, 0)`);
    ctx.fillStyle = tvCone;
    ctx.beginPath();
    ctx.moveTo(scrX, scrY + 6);
    ctx.lineTo(scrX, scrY + scrH - 6);
    ctx.lineTo(395, 430);
    ctx.lineTo(395, 290);
    ctx.closePath();
    ctx.fill();

    // Floating dust motes in moonlight & TV beam
    for (let d = 0; d < 12; d++) {
      const dx = 330 + ((d * 47 + Math.sin(time * 0.8 + d) * 16) % 410);
      const dy = 150 + ((d * 31 + Math.cos(time * 0.7 + d * 2) * 14) % 240);
      ctx.fillStyle = `rgba(243, 232, 255, ${(0.2 + 0.18 * Math.sin(time * 2 + d)).toFixed(2)})`;
      ctx.fillRect(Math.round(dx), Math.round(dy), 2, 2);
    }

    ctx.restore();
    return;
  }

  // 1. Cozy midnight bedroom wall & warm wooden floor
  const wallGrad = ctx.createLinearGradient(0, 0, 0, 392);
  wallGrad.addColorStop(0, '#100d1f');
  wallGrad.addColorStop(0.55, '#191430');
  wallGrad.addColorStop(1, '#231b3d');
  ctx.fillStyle = wallGrad;
  ctx.fillRect(0, 0, VIRTUAL_WIDTH, 392);

  // Wall wainscoting & trim
  px(ctx, 0, 376, VIRTUAL_WIDTH, 16, '#2f244a');
  px(ctx, 0, 374, VIRTUAL_WIDTH, 3, '#46376b');

  // Wooden floorboards
  const floorGrad = ctx.createLinearGradient(0, 392, 0, VIRTUAL_HEIGHT);
  floorGrad.addColorStop(0, '#36231a');
  floorGrad.addColorStop(1, '#1d120e');
  ctx.fillStyle = floorGrad;
  ctx.fillRect(0, 392, VIRTUAL_WIDTH, VIRTUAL_HEIGHT - 392);
  for (let py = 408; py < VIRTUAL_HEIGHT; py += 24) {
    px(ctx, 0, py, VIRTUAL_WIDTH, 2, 'rgba(12, 7, 5, 0.45)');
  }
  for (let pxX = 48; pxX < VIRTUAL_WIDTH; pxX += 112) {
    px(ctx, pxX, 392, 2, VIRTUAL_HEIGHT - 392, 'rgba(12, 7, 5, 0.3)');
  }

  // 2. Moonlit night window (center-left behind couch)
  const winX = 405;
  const winY = 66;
  const winW = 122;
  const winH = 148;
  px(ctx, winX - 6, winY - 6, winW + 12, winH + 12, '#2d2346');
  px(ctx, winX, winY, winW, winH, '#091024');
  // Crescent moon & stars
  px(ctx, winX + 86, winY + 24, 18, 18, '#fef08a');
  px(ctx, winX + 82, winY + 22, 14, 14, '#091024');
  const stars = [
    [18, 22],
    [42, 46],
    [66, 18],
    [24, 72],
    [54, 86],
    [98, 64],
  ];
  for (let i = 0; i < stars.length; i++) {
    const twinkle = Math.sin(time * 2.5 + i * 1.4) > -0.2 ? 1 : 0.4;
    ctx.fillStyle = `rgba(224, 242, 254, ${twinkle})`;
    ctx.fillRect(winX + stars[i][0], winY + stars[i][1], 2, 2);
  }
  // Distant night treetops in window
  px(ctx, winX, winY + 114, winW, 34, '#0d1e2b');
  px(ctx, winX + 12, winY + 102, 28, 16, '#0f2733');
  px(ctx, winX + 54, winY + 98, 36, 20, '#0f2733');
  // Window crossbars
  px(ctx, winX + winW / 2 - 2, winY, 4, winH, '#2d2346');
  px(ctx, winX, winY + winH / 2 - 2, winW, 4, '#2d2346');
  // Curtains
  px(ctx, winX - 16, winY - 8, 22, winH + 24, '#4c1d95');
  px(ctx, winX - 12, winY - 8, 6, winH + 24, '#6d28d9');
  px(ctx, winX + winW - 6, winY - 8, 22, winH + 24, '#4c1d95');
  px(ctx, winX + winW + 2, winY - 8, 6, winH + 24, '#6d28d9');

  // Soft moonlight shaft onto floor
  const moonShaft = ctx.createLinearGradient(winX + 40, winY + winH, winX + 140, 460);
  moonShaft.addColorStop(0, 'rgba(186, 230, 253, 0.11)');
  moonShaft.addColorStop(1, 'rgba(186, 230, 253, 0)');
  ctx.fillStyle = moonShaft;
  ctx.beginPath();
  ctx.moveTo(winX, winY + winH);
  ctx.lineTo(winX + winW, winY + winH);
  ctx.lineTo(winX + winW + 105, 470);
  ctx.lineTo(winX + 20, 470);
  ctx.closePath();
  ctx.fill();

  // 3. Framed Anime Wall Poster ("NINJA AURA")
  const postX = 568;
  const postY = 80;
  px(ctx, postX - 4, postY - 4, 88, 114, '#111827');
  px(ctx, postX, postY, 80, 106, '#3b0764');
  px(ctx, postX + 4, postY + 4, 72, 98, '#581c87');
  // Stylized pixel anime ninja hero on poster
  px(ctx, postX + 28, postY + 26, 24, 24, '#090b10');
  px(ctx, postX + 32, postY + 34, 16, 12, '#f3ccb0');
  px(ctx, postX + 24, postY + 50, 32, 34, '#1e1b4b');
  px(ctx, postX + 12, postY + 42, 52, 4, '#e879f9');
  px(ctx, postX + 14, postY + 12, 52, 7, '#facc15');

  // 4. Floating Shelf with Manga & Succulent
  px(ctx, 686, 146, 158, 9, '#5c3a28');
  px(ctx, 698, 155, 8, 8, '#3f2619');
  px(ctx, 824, 155, 8, 8, '#3f2619');
  // Manga stack
  const bookColors = ['#ef4444', '#38bdf8', '#facc15', '#a855f7', '#22c55e', '#f97316'];
  for (let b = 0; b < bookColors.length; b++) {
    px(ctx, 700 + b * 9, 118 + (b % 2) * 3, 7, 28 - (b % 2) * 3, bookColors[b]);
  }
  // Tiny potted succulent
  px(ctx, 788, 130, 18, 16, '#c2410c');
  px(ctx, 791, 120, 12, 10, '#22c55e');
  px(ctx, 794, 116, 6, 6, '#4ade80');

  // 5. Plush Rug under Manu & TV setup
  px(ctx, 435, 398, 430, 68, '#2b1d3d');
  px(ctx, 443, 404, 414, 56, '#3b2854');
  px(ctx, 452, 412, 396, 40, '#4a3269');

  // 6. Warm Side Table & Lamp (left of couch)
  px(ctx, 406, 336, 46, 66, '#472c1e');
  px(ctx, 402, 332, 54, 6, '#66402c');
  // Lamp base + shade
  px(ctx, 424, 314, 10, 18, '#d97706');
  px(ctx, 412, 290, 34, 24, '#fef3c7');
  px(ctx, 415, 293, 28, 18, '#fde68a');
  const lampGlow = ctx.createRadialGradient(429, 305, 6, 429, 305, 115);
  lampGlow.addColorStop(0, 'rgba(254, 240, 138, 0.25)');
  lampGlow.addColorStop(0.5, 'rgba(251, 191, 36, 0.08)');
  lampGlow.addColorStop(1, 'rgba(251, 191, 36, 0)');
  ctx.fillStyle = lampGlow;
  ctx.beginPath();
  ctx.arc(429, 305, 115, 0, Math.PI * 2);
  ctx.fill();

  // 7. Cozy Purple Couch & Throw Pillows (where Manu lounges facing the TV)
  const couchX = 466;
  const couchY = 294;
  // Backrest & cushion
  px(ctx, couchX, couchY, 178, 92, '#312554');
  px(ctx, couchX + 8, couchY + 6, 162, 52, '#433373');
  // Seat cushion
  px(ctx, couchX + 6, couchY + 56, 166, 36, '#513e8a');
  // Armrests & wooden legs
  px(ctx, couchX - 10, couchY + 34, 22, 62, '#3b2d66');
  px(ctx, couchX + 166, couchY + 34, 22, 62, '#3b2d66');
  px(ctx, couchX + 8, couchY + 96, 10, 14, '#2b1b12');
  px(ctx, couchX + 160, couchY + 96, 10, 14, '#2b1b12');
  // Throw pillow
  px(ctx, couchX + 18, couchY + 34, 24, 24, '#facc15');
  px(ctx, couchX + 22, couchY + 38, 16, 16, '#eab308');

  // 8. Manu Chilling Watching Anime (yellow t-shirt, black long pants, straight black hair, light skin)
  const bob = Math.sin(time * 2.4) * 1.2;
  const mX = couchX + 94;
  const mY = couchY + 56 + bob;
  // Relaxed legs in black long pants stretched slightly toward TV
  px(ctx, mX + 4, mY + 2, 46, 14, '#090b10');
  px(ctx, mX + 6, mY + 4, 42, 10, '#18181b');
  px(ctx, mX + 42, mY - 2, 10, 14, '#18181b');
  // Yellow t-shirt torso leaned back cozily
  px(ctx, mX - 14, mY - 34, 28, 38, '#090b10');
  px(ctx, mX - 12, mY - 32, 24, 34, '#facc15');
  px(ctx, mX - 12, mY - 32, 8, 34, '#eab308');
  // Forearm holding snack / relaxing
  px(ctx, mX + 10, mY - 22, 16, 8, '#f3ccb0');
  // Head & straight black hair (facing right toward TV)
  px(ctx, mX - 14, mY - 62, 26, 28, '#090b10');
  px(ctx, mX - 8, mY - 58, 18, 22, '#f3ccb0');
  // Straight black hair flowing down back & clean bangs
  px(ctx, mX - 16, mY - 62, 16, 40, '#111827');
  px(ctx, mX - 12, mY - 64, 22, 9, '#111827');
  px(ctx, mX - 4, mY - 60, 8, 12, '#1f2937');
  // Animated blinking / excited eyes watching TV
  const eyeBlink = time % 4.1 > 3.92 ? 1 : 3;
  px(ctx, mX + 3, mY - 50, 3, eyeBlink, '#111827');
  px(ctx, mX + 4, mY - 50, 1, 1, '#c084fc');

  // Snack bowl + remote + soda on low coffee table between couch & TV
  const tblX = 636;
  const tblY = 382;
  px(ctx, tblX, tblY, 72, 8, '#5c3a28');
  px(ctx, tblX + 8, tblY + 8, 6, 24, '#3f2619');
  px(ctx, tblX + 58, tblY + 8, 6, 24, '#3f2619');
  // Popcorn bowl
  px(ctx, tblX + 14, tblY - 12, 22, 12, '#ef4444');
  px(ctx, tblX + 16, tblY - 16, 18, 5, '#fef08a');
  // Soda can
  px(ctx, tblX + 44, tblY - 14, 10, 14, '#38bdf8');
  px(ctx, tblX + 44, tblY - 10, 10, 3, '#f8fafc');

  // 9. Retro-Modern Entertainment Stand + Glowing Animated Anime TV
  const standX = 742;
  const standY = 344;
  px(ctx, standX, standY, 152, 68, '#2b1d17');
  px(ctx, standX - 4, standY - 4, 160, 7, '#4a3126');
  px(ctx, standX + 10, standY + 10, 62, 20, '#140e0c');
  px(ctx, standX + 80, standY + 10, 62, 20, '#140e0c');

  // TV Bezel
  const tvX = 752;
  const tvY = 222;
  const tvW = 138;
  const tvH = 112;
  px(ctx, tvX + 48, tvY + tvH, 42, 8, '#1e293b');
  px(ctx, tvX, tvY, tvW, tvH, '#0f172a');
  px(ctx, tvX + 4, tvY + 4, tvW - 8, tvH - 8, '#1e293b');

  // Animated Pixel Anime Episode inside TV Screen
  const scrX = tvX + 8;
  const scrY = tvY + 8;
  const scrW = tvW - 16;
  const scrH = tvH - 16;
  const sceneCycle = Math.floor(time * 0.9) % 3;
  const flicker = 0.86 + Math.sin(time * 17) * 0.08 + Math.cos(time * 29) * 0.06;

  // TV screen sky backdrop per anime scene
  px(
    ctx,
    scrX,
    scrY,
    scrW,
    scrH,
    sceneCycle === 0 ? '#2e1065' : sceneCycle === 1 ? '#1e1b4b' : '#4a044e'
  );

  // Anime action speed lines on TV
  for (let l = 0; l < 6; l++) {
    const lx = scrX + ((Math.floor(time * 160) + l * 28) % (scrW - 24));
    px(ctx, lx, scrY + 10 + l * 14, 22, 2, 'rgba(244, 114, 182, 0.55)');
  }

  if (sceneCycle === 0) {
    // Scene A: Purple aura anime hero charging energy blast
    const pulse = Math.sin(time * 12) * 3;
    drawPixelCircle(ctx, scrX + 78, scrY + 50, 20 + pulse, 'rgba(192, 132, 252, 0.55)');
    drawPixelCircle(ctx, scrX + 78, scrY + 50, 10, '#f5d0fe');
    px(ctx, scrX + 32, scrY + 34, 16, 46, '#090b10');
    px(ctx, scrX + 35, scrY + 36, 10, 12, '#fde68a');
    px(ctx, scrX + 33, scrY + 48, 14, 24, '#a855f7');
  } else if (sceneCycle === 1) {
    // Scene B: Anime katana slash flash across moonlit screen
    drawPixelCircle(ctx, scrX + 94, scrY + 28, 14, '#fef08a');
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(scrX + 18, scrY + 76);
    ctx.lineTo(scrX + 106, scrY + 20);
    ctx.stroke();
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 2;
    ctx.stroke();
  } else {
    // Scene C: Chibi victory sparkle closeup
    px(ctx, scrX + 46, scrY + 26, 30, 56, '#ec4899');
    px(ctx, scrX + 49, scrY + 30, 24, 20, '#fde68a');
    px(ctx, scrX + 46, scrY + 24, 30, 10, '#1e1b4b');
    px(ctx, scrX + 24, scrY + 22, 6, 6, '#fef08a');
    px(ctx, scrX + 92, scrY + 20, 6, 6, '#67e8f9');
  }

  // Anime TV subtitles bar at bottom of screen
  px(ctx, scrX + 18, scrY + scrH - 13, scrW - 36, 5, 'rgba(248, 250, 252, 0.85)');

  // Dynamic TV glow cone illuminating Manu & the cozy living room
  const tvGlowRgb = sceneCycle === 0 ? '192, 132, 252' : sceneCycle === 1 ? '56, 189, 248' : '244, 114, 182';
  const tvCone = ctx.createLinearGradient(tvX, tvY + 56, couchX + 50, couchY + 40);
  tvCone.addColorStop(0, `rgba(${tvGlowRgb}, ${(0.28 * flicker).toFixed(3)})`);
  tvCone.addColorStop(0.55, `rgba(${tvGlowRgb}, ${(0.11 * flicker).toFixed(3)})`);
  tvCone.addColorStop(1, `rgba(${tvGlowRgb}, 0)`);
  ctx.fillStyle = tvCone;
  ctx.beginPath();
  ctx.moveTo(tvX + 6, tvY + 12);
  ctx.lineTo(tvX + 6, tvY + tvH - 12);
  ctx.lineTo(couchX + 40, couchY + 95);
  ctx.lineTo(couchX + 40, couchY - 12);
  ctx.closePath();
  ctx.fill();

  // Subtle floating dust motes in TV & moonlight
  for (let d = 0; d < 12; d++) {
    const dx = 430 + ((d * 47 + Math.sin(time * 0.8 + d) * 18) % 340);
    const dy = 140 + ((d * 31 + Math.cos(time * 0.7 + d * 2) * 14) % 240);
    ctx.fillStyle = `rgba(243, 232, 255, ${(0.22 + 0.2 * Math.sin(time * 2 + d)).toFixed(2)})`;
    ctx.fillRect(Math.round(dx), Math.round(dy), 2, 2);
  }

  ctx.restore();
}
