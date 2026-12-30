import type { Mochi } from './types';
import { BOY_LAYOUT } from './boySprite';
import { traceSketchEllipse } from './sketchDraw';

const MAX_ACTIVE_STOMACH_MOCHI = 20;

/**
 * Draws a single mochi polygon onto any CanvasRenderingContext2D.
 */
export function drawMochiShape(
  ctx: CanvasRenderingContext2D,
  m: Mochi,
  offsetX = 0,
  offsetY = 0
): void {
  if (m.points.length < 3) return;
  ctx.save();
  ctx.translate(m.x + offsetX, m.y + offsetY);
  ctx.rotate(m.angle);

  ctx.beginPath();
  ctx.moveTo(m.points[0].x, m.points[0].y);
  for (let i = 1; i < m.points.length; i++) {
    ctx.lineTo(m.points[i].x, m.points[i].y);
  }
  ctx.closePath();

  // Fill: soft warm white for normal mochi, ochre gold for kinako
  ctx.fillStyle = m.isKinako ? '#deb05b' : '#fffdf8';
  ctx.fill();

  // Subtle inner hand-drawn highlight / shade
  ctx.strokeStyle = m.isKinako ? '#8a5514' : '#1a1816';
  ctx.lineWidth = 2.4;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.stroke();

  // Kinako powder speckles
  if (m.isKinako) {
    ctx.fillStyle = '#8b5716';
    for (const sp of m.speckles) {
      ctx.beginPath();
      ctx.arc(sp.x, sp.y, 1.4, 0, Math.PI * 2);
      ctx.fill();
    }
  } else {
    // Subtle pencil highlight stroke
    ctx.fillStyle = 'rgba(220, 212, 198, 0.55)';
    ctx.beginPath();
    ctx.arc(-m.radius * 0.22, -m.radius * 0.22, Math.max(2, m.radius * 0.16), 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.restore();
}

interface StomachSlot {
  mochi: Mochi;
  /** Normalized horizontal slot in [-0.88, 0.88] */
  u: number;
  /** Normalized vertical slot in [0.18, 0.94] */
  v: number;
}

/**
 * Stomach ("胃袋") with:
 * - Fixed top rim anchored below the throat; expands sideways and downward like a rubber balloon
 * - Mochi spread across the expanding stomach via lightweight normalized slots (no heavy collision)
 * - Offscreen canvas texture baking once > 20 mochi accumulate (per GDD Section 5)
 */
export class StomachModel {
  public centerX: number;
  private readonly fixedTopY = 532;
  public rx = 46;
  public ry = 48;
  public targetRx = 46;
  public targetRy = 48;
  public totalKcal = 0;
  public totalArea = 0;
  private insertedCount = 0;

  /** Active mochi inside the stomach with their spread slots */
  public activeSlots: StomachSlot[] = [];

  /** Offscreen canvas for baked older mochi */
  private bakedCanvas: HTMLCanvasElement;
  private bakedCtx: CanvasRenderingContext2D;
  private readonly bakeW = 360;
  private readonly bakeH = 640;

  constructor() {
    this.centerX = BOY_LAYOUT.throatCenterX;

    this.bakedCanvas = document.createElement('canvas');
    this.bakedCanvas.width = this.bakeW;
    this.bakedCanvas.height = this.bakeH;
    this.bakedCtx = this.bakedCanvas.getContext('2d')!;
  }

  reset(): void {
    this.rx = 46;
    this.ry = 48;
    this.targetRx = 46;
    this.targetRy = 48;
    this.totalKcal = 0;
    this.totalArea = 0;
    this.insertedCount = 0;
    this.activeSlots = [];
    this.bakedCtx.clearRect(0, 0, this.bakeW, this.bakeH);
  }

  /** Fixed top rim of the stomach so it never creeps upward over the neck/face */
  public get topRimY(): number {
    return this.fixedTopY;
  }

  /** Center Y moves downward as ry grows, keeping topRimY pinned at fixedTopY */
  public get centerY(): number {
    return this.fixedTopY + this.ry;
  }

  private recalculateTargetSize(moisture: number): void {
    // Endless rubber-balloon expansion based on total mochi area + green tea moisture!
    // Stays modest early on, then swells progressively toward endgame (and puffs up with tea too!)
    const baseStomachArea = Math.PI * 46 * 48; // ~6936 px^2
    const mochiFill = this.totalArea / baseStomachArea;
    const teaFill = (Math.max(0, Math.min(100, moisture)) / 100) * 2.4;
    const swell = Math.pow(mochiFill + teaFill, 1.15);
    this.targetRx = 46 + swell * 16;
    this.targetRy = 48 + swell * 10;
  }

  addMochi(m: Mochi): void {
    this.totalKcal += m.kcal;
    this.totalArea += m.area;
    this.recalculateTargetSize(0);

    // Ordered horizontal rows from bottom upward, fanning center -> left -> right -> outer-left -> outer-right
    // (No collision physics needed; neatly spreads left & right as the stomach expands!)
    const k = this.insertedCount++;
    const orderedSlots: Array<{ u: number; v: number }> = [
      // Row 0 (bottom)
      { u: 0.0, v: 0.88 },
      { u: -0.36, v: 0.88 },
      { u: 0.36, v: 0.88 },
      { u: -0.72, v: 0.86 },
      { u: 0.72, v: 0.86 },
      // Row 1 (lower-mid, staggered)
      { u: -0.18, v: 0.68 },
      { u: 0.18, v: 0.68 },
      { u: -0.54, v: 0.68 },
      { u: 0.54, v: 0.68 },
      { u: -0.84, v: 0.66 },
      { u: 0.84, v: 0.66 },
      // Row 2 (upper-mid)
      { u: 0.0, v: 0.48 },
      { u: -0.36, v: 0.48 },
      { u: 0.36, v: 0.48 },
      { u: -0.7, v: 0.48 },
      { u: 0.7, v: 0.48 },
      // Row 3 (upper)
      { u: -0.2, v: 0.28 },
      { u: 0.2, v: 0.28 },
      { u: -0.56, v: 0.28 },
      { u: 0.56, v: 0.28 },
    ];
    const baseSlot = orderedSlots[k % orderedSlots.length];
    // Slight deterministic offset on subsequent wraps (>20 mochi) so layers look rich
    const wrap = Math.floor(k / orderedSlots.length);
    const jitterU = wrap === 0 ? 0 : ((wrap % 2 === 1 ? 1 : -1) * 0.07);
    const jitterV = wrap === 0 ? 0 : ((wrap % 3) - 1) * 0.05;
    const u = Math.max(-0.88, Math.min(0.88, baseSlot.u + jitterU));
    const v = Math.max(0.2, Math.min(0.92, baseSlot.v + jitterV));

    m.angularVel = (Math.random() - 0.5) * 2.4;
    this.activeSlots.push({ mochi: m, u, v });

    // Performance optimization (GDD 5): bake oldest mochi when > 20
    while (this.activeSlots.length > MAX_ACTIVE_STOMACH_MOCHI) {
      const oldest = this.activeSlots.shift()!;
      drawMochiShape(this.bakedCtx, oldest.mochi);
    }
  }

  update(dt: number, moisture = 0): void {
    this.recalculateTargetSize(moisture);

    // Elastic balloon inflation
    this.rx += (this.targetRx - this.rx) * Math.min(1, dt * 6);
    this.ry += (this.targetRy - this.ry) * Math.min(1, dt * 6);

    const cy = this.centerY;
    const visTop = this.fixedTopY + 18;
    const visBottom = Math.min(632, this.fixedTopY + this.ry * 2 - 10);
    const visSpan = Math.max(24, visBottom - visTop);
    const ease = 1 - Math.exp(-4.2 * dt);

    for (const slot of this.activeSlots) {
      const m = slot.mochi;

      // Compute target position inside the current visible stomach ellipse
      const targetY = Math.min(
        visBottom - m.radius * 0.35,
        Math.max(visTop + m.radius * 0.35, visTop + slot.v * visSpan)
      );

      // Exact horizontal half-width of the ellipse at targetY
      const dyNorm = (targetY - cy) / Math.max(1, this.ry);
      const ellipseFactor = Math.sqrt(Math.max(0.12, 1 - dyNorm * dyNorm));
      const halfWidthAtY = this.rx * ellipseFactor;
      const usableHalfW = Math.max(6, halfWidthAtY - m.radius * 0.65);

      const rawTargetX = this.centerX + slot.u * usableHalfW;
      const minX = Math.max(m.radius * 0.45, this.centerX - usableHalfW);
      const maxX = Math.min(360 - m.radius * 0.45, this.centerX + usableHalfW);
      const targetX = Math.max(minX, Math.min(maxX, rawTargetX));

      // Smoothly drift outward as the stomach expands (no heavy collision needed!)
      m.x += (targetX - m.x) * ease;
      m.y += (targetY - m.y) * ease;
      m.angle += m.angularVel * dt;
      m.angularVel *= Math.exp(-3.5 * dt);
    }
  }

  draw(
    ctx: CanvasRenderingContext2D,
    moisture: number,
    isPouringTea: boolean,
    boilFrame: number
  ): void {
    const cx = this.centerX;
    const cy = this.centerY;

    ctx.save();

    // Trace stomach balloon shape (more segments so huge balloon curves stay smooth & sketchy)
    traceSketchEllipse(ctx, cx, cy, this.rx, this.ry, boilFrame * 11 + 7, 2.2, 36);

    // Fill stomach interior
    ctx.fillStyle = '#fae1dd';
    ctx.fill();

    // Clip to stomach interior to draw tea splash, tea level & mochi inside
    ctx.save();
    ctx.clip();

    // If tea is actively pouring, draw vertical green splash stream continuing down into the stomach!
    if (isPouringTea) {
      ctx.strokeStyle = 'rgba(72, 160, 58, 0.58)';
      ctx.lineWidth = 3;
      ctx.lineCap = 'round';
      for (let s = -1; s <= 1; s++) {
        ctx.beginPath();
        ctx.moveTo(cx + s * 7, this.fixedTopY - 4);
        ctx.lineTo(cx + s * 10, 645);
        ctx.stroke();
      }
    }

    // Draw baked mochi layer
    ctx.drawImage(this.bakedCanvas, 0, 0);

    // Draw active mochi spread across stomach
    for (const slot of this.activeSlots) {
      drawMochiShape(ctx, slot.mochi);
    }

    // Green tea sloshing level rising from bottom of visible stomach proportional to moisture!
    if (moisture > 1) {
      const topOfStomach = this.fixedTopY;
      const bottomOfStomach = Math.min(640, cy + this.ry);
      const waterTop =
        bottomOfStomach - (bottomOfStomach - topOfStomach) * (moisture / 100);

      ctx.fillStyle = 'rgba(104, 186, 92, 0.42)';
      ctx.beginPath();
      ctx.moveTo(cx - this.rx - 10, bottomOfStomach + 10);
      ctx.lineTo(cx - this.rx - 10, waterTop);
      for (let x = cx - this.rx - 10; x <= cx + this.rx + 10; x += 14) {
        const wave = Math.sin(x * 0.08 + boilFrame * 0.9) * 3.5;
        ctx.lineTo(x, waterTop + wave);
      }
      ctx.lineTo(cx + this.rx + 10, bottomOfStomach + 10);
      ctx.closePath();
      ctx.fill();
    }

    ctx.restore();

    // Draw bold sketchy rubber-balloon stomach contour on top
    traceSketchEllipse(ctx, cx, cy, this.rx, this.ry, boilFrame * 11 + 7, 2.2, 36);
    ctx.strokeStyle = '#753333';
    ctx.lineWidth = 3;
    ctx.stroke();

    // Label "いぶくろ" dead-center inside the visible stomach with soft white halo
    const visibleBottom = Math.min(640, cy + this.ry);
    const labelY = (this.fixedTopY + visibleBottom) * 0.5;
    ctx.font = '17px Yomogi, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineWidth = 4;
    ctx.strokeStyle = 'rgba(255, 250, 248, 0.88)';
    ctx.strokeText('いぶくろ', cx, labelY);
    ctx.fillStyle = 'rgba(117, 51, 51, 0.78)';
    ctx.fillText('いぶくろ', cx, labelY);

    ctx.restore();
  }
}
