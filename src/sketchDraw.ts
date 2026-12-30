import type { Vec2 } from './types';

/** Deterministic pseudo-random in [-1, 1] from integer seed */
export function hashSigned(seed: number): number {
  const x = Math.sin(seed * 127.1 + 311.7) * 43758.5453;
  return (x - Math.floor(x)) * 2 - 1;
}

/**
 * Draws a hand-drawn slightly wobbly line between (x1,y1) and (x2,y2).
 */
export function sketchLine(
  ctx: CanvasRenderingContext2D,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  seed: number,
  wobble = 1.4,
  segments = 6
): void {
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  for (let i = 1; i < segments; i++) {
    const t = i / segments;
    const x = x1 + (x2 - x1) * t + hashSigned(seed + i * 13) * wobble;
    const y = y1 + (y2 - y1) * t + hashSigned(seed + i * 29) * wobble;
    ctx.lineTo(x, y);
  }
  ctx.lineTo(x2, y2);
  ctx.stroke();
}

/**
 * Traces a hand-drawn wobbly rounded rectangle path.
 */
export function traceSketchRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  seed: number,
  wobble = 1.3
): void {
  const pts: Vec2[] = [];
  const topSteps = Math.max(3, Math.round(w / 18));
  const sideSteps = Math.max(2, Math.round(h / 18));

  for (let i = 0; i <= topSteps; i++) {
    const t = i / topSteps;
    pts.push({
      x: x + w * t + hashSigned(seed + i * 7) * wobble,
      y: y + hashSigned(seed + i * 11) * wobble,
    });
  }
  for (let i = 1; i <= sideSteps; i++) {
    const t = i / sideSteps;
    pts.push({
      x: x + w + hashSigned(seed + 100 + i * 7) * wobble,
      y: y + h * t + hashSigned(seed + 100 + i * 11) * wobble,
    });
  }
  for (let i = 1; i <= topSteps; i++) {
    const t = 1 - i / topSteps;
    pts.push({
      x: x + w * t + hashSigned(seed + 200 + i * 7) * wobble,
      y: y + h + hashSigned(seed + 200 + i * 11) * wobble,
    });
  }
  for (let i = 1; i < sideSteps; i++) {
    const t = 1 - i / sideSteps;
    pts.push({
      x: x + hashSigned(seed + 300 + i * 7) * wobble,
      y: y + h * t + hashSigned(seed + 300 + i * 11) * wobble,
    });
  }

  ctx.beginPath();
  ctx.moveTo(pts[0].x, pts[0].y);
  for (let i = 1; i < pts.length; i++) {
    ctx.lineTo(pts[i].x, pts[i].y);
  }
  ctx.closePath();
}

/**
 * Draws a hand-drawn wobbly ellipse/circle path.
 */
export function traceSketchEllipse(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  seed: number,
  wobble = 1.6,
  steps = 24
): void {
  ctx.beginPath();
  for (let i = 0; i <= steps; i++) {
    const a = (i / steps) * Math.PI * 2;
    const idx = i % steps;
    const jx = hashSigned(seed + idx * 17) * wobble;
    const jy = hashSigned(seed + idx * 31) * wobble;
    const px = cx + Math.cos(a) * rx + jx;
    const py = cy + Math.sin(a) * ry + jy;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
}

/**
 * Draws notebook grid paper background.
 */
export function drawNotebookPaper(
  ctx: CanvasRenderingContext2D,
  width: number,
  topY: number,
  bottomY: number
): void {
  ctx.fillStyle = '#fdfbf7';
  ctx.fillRect(0, topY, width, bottomY - topY);

  // Subtle graph-paper lines
  ctx.strokeStyle = 'rgba(130, 168, 212, 0.16)';
  ctx.lineWidth = 1;
  const grid = 20;
  ctx.beginPath();
  for (let x = grid; x < width; x += grid) {
    ctx.moveTo(x, topY);
    ctx.lineTo(x, bottomY);
  }
  const startY = Math.floor(topY / grid) * grid;
  for (let y = startY; y < bottomY; y += grid) {
    ctx.moveTo(0, y);
    ctx.lineTo(width, y);
  }
  ctx.stroke();

  // Subtle red notebook margin line on far left
  ctx.strokeStyle = 'rgba(220, 110, 110, 0.18)';
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.moveTo(22, topY);
  ctx.lineTo(22, bottomY);
  ctx.stroke();
}

let cachedCanvasPattern: CanvasPattern | null = null;

function getCanvasWeavePattern(ctx: CanvasRenderingContext2D): CanvasPattern | null {
  if (cachedCanvasPattern) return cachedCanvasPattern;
  const tile = document.createElement('canvas');
  tile.width = 12;
  tile.height = 12;
  const tctx = tile.getContext('2d');
  if (!tctx) return null;

  // Warm artist canvas base
  tctx.fillStyle = '#fffdf7';
  tctx.fillRect(0, 0, 12, 12);

  // Subtle woven linen fabric texture
  tctx.strokeStyle = 'rgba(176, 158, 130, 0.17)';
  tctx.lineWidth = 1;
  tctx.beginPath();
  tctx.moveTo(0, 3.5);
  tctx.lineTo(12, 3.5);
  tctx.moveTo(0, 9.5);
  tctx.lineTo(12, 9.5);
  tctx.moveTo(3.5, 0);
  tctx.lineTo(3.5, 12);
  tctx.moveTo(9.5, 0);
  tctx.lineTo(9.5, 12);
  tctx.stroke();

  // Tiny warm thread flecks
  tctx.fillStyle = 'rgba(165, 145, 115, 0.12)';
  tctx.fillRect(2, 2, 2, 2);
  tctx.fillRect(8, 8, 2, 2);

  cachedCanvasPattern = ctx.createPattern(tile, 'repeat');
  return cachedCanvasPattern;
}

/**
 * Draws a hand-drawn wooden-framed artist's canvas for the upper drawing area.
 */
export function drawArtistCanvasFrame(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  boilFrame: number
): void {
  const frameT = 8;
  ctx.save();

  // Soft drop shadow onto the paper behind the canvas board
  ctx.fillStyle = 'rgba(70, 56, 40, 0.14)';
  traceSketchRect(ctx, x + 4, y + 5, w, h, boilFrame + 201, 1.4);
  ctx.fill();

  // Wooden outer frame fill
  ctx.fillStyle = '#d8b489';
  traceSketchRect(ctx, x, y, w, h, boilFrame + 202, 1.4);
  ctx.fill();

  // Subtle wood highlight on top/left bevel and shade on bottom/right bevel
  ctx.fillStyle = 'rgba(255, 244, 224, 0.35)';
  ctx.fillRect(x + 2, y + 2, w - 4, frameT - 2);
  ctx.fillStyle = 'rgba(120, 78, 36, 0.22)';
  ctx.fillRect(x + 2, y + h - frameT, w - 4, frameT - 2);

  // Outer sketchy ink border of wooden frame
  ctx.strokeStyle = '#1a1816';
  ctx.lineWidth = 2.4;
  traceSketchRect(ctx, x, y, w, h, boilFrame + 202, 1.4);
  ctx.stroke();

  // Mitered corner join lines on the wooden frame
  ctx.lineWidth = 1.6;
  ctx.strokeStyle = 'rgba(72, 46, 22, 0.55)';
  sketchLine(ctx, x + 1, y + 1, x + frameT, y + frameT, 211, 0.4, 2);
  sketchLine(ctx, x + w - 1, y + 1, x + w - frameT, y + frameT, 212, 0.4, 2);
  sketchLine(ctx, x + 1, y + h - 1, x + frameT, y + h - frameT, 213, 0.4, 2);
  sketchLine(ctx, x + w - 1, y + h - 1, x + w - frameT, y + h - frameT, 214, 0.4, 2);

  // Inner painting canvas area with woven cloth texture
  const ix = x + frameT;
  const iy = y + frameT;
  const iw = w - frameT * 2;
  const ih = h - frameT * 2;

  const pattern = getCanvasWeavePattern(ctx);
  ctx.fillStyle = pattern ?? '#fffdf7';
  traceSketchRect(ctx, ix, iy, iw, ih, boilFrame + 205, 1.0);
  ctx.fill();

  // Inner shadow under top/left frame rim (makes the cloth feel recessed in the wood frame!)
  ctx.save();
  ctx.clip();
  ctx.fillStyle = 'rgba(92, 68, 42, 0.08)';
  ctx.fillRect(ix, iy, iw, 5);
  ctx.fillRect(ix, iy, 5, ih);
  ctx.restore();

  // Inner sketchy frame ink edge
  ctx.strokeStyle = '#3d2c1e';
  ctx.lineWidth = 1.8;
  traceSketchRect(ctx, ix, iy, iw, ih, boilFrame + 205, 1.0);
  ctx.stroke();

  // Tiny subtle wooden easel clasp/clip at the top center of the canvas
  const clipW = 28;
  const clipH = 7;
  const clipX = x + w * 0.5 - clipW * 0.5;
  const clipY = y - 2;
  ctx.fillStyle = '#c49865';
  traceSketchRect(ctx, clipX, clipY, clipW, clipH, boilFrame + 220, 0.7);
  ctx.fill();
  ctx.strokeStyle = '#1a1816';
  ctx.lineWidth = 1.8;
  ctx.stroke();

  ctx.restore();
}
