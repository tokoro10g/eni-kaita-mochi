import { sketchLine, traceSketchEllipse } from './sketchDraw';

export interface BoyLayout {
  scale: number;
  offsetX: number;
  offsetY: number;
  mouthCenterX: number;
  mouthLeftX: number;
  mouthRightX: number;
  mouthWidth: number;
  mouthEntryY: number;
  throatCenterX: number;
  throatTopY: number;
  throatBottomY: number;
  eyeX: number;
  eyeY: number;
}

/**
 * Coordinates aligned specifically to design/boy.png (620x730)
 * inside our 360x640 virtual coordinate space.
 */
export const BOY_LAYOUT: BoyLayout = (() => {
  const scale = 0.56;
  const offsetX = 12;
  // Place boy.png's y=301 at virtual y=282
  const offsetY = 282 - 301 * scale; // 113.44

  const toVX = (px: number) => offsetX + px * scale;
  const toVY = (py: number) => offsetY + py * scale;

  const mouthLeftX = toVX(132); // ~86
  const mouthRightX = toVX(304); // ~182
  const throatCenterX = toVX(239); // ~146

  return {
    scale,
    offsetX,
    offsetY,
    mouthCenterX: (mouthLeftX + mouthRightX) * 0.5, // ~134
    mouthLeftX,
    mouthRightX,
    mouthWidth: mouthRightX - mouthLeftX, // ~96
    mouthEntryY: toVY(372), // ~322
    throatCenterX, // ~146
    throatTopY: toVY(478), // ~381 (hugs cleanly below mouth curve)
    throatBottomY: 540,
    eyeX: toVX(445), // ~261.2 (exact center of smile-eye in boy.png)
    eyeY: toVY(398), // ~336.3
  };
})();

/**
 * Loads /boy.png and prepares:
 * 1. lineCanvas: crisp black hand-drawn lines on transparent background
 * 2. skinMaskCanvas: white silhouette of the boy's face & neck (excluding hair & background)
 *    so we can dynamically tint skin color from peach -> red -> purple!
 * 3. hairMaskCanvas: white silhouette of the boy's spiky hair so background grid doesn't show inside hair
 */
export class BoySprite {
  private lineCanvas: HTMLCanvasElement | null = null;
  private skinMaskCanvas: HTMLCanvasElement | null = null;
  private tintedSkinCanvas: HTMLCanvasElement | null = null;
  private hairMaskCanvas: HTMLCanvasElement | null = null;
  public ready = false;
  public imgWidth = 620;
  public imgHeight = 730;

  async load(src = './boy.png'): Promise<void> {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = (e) => reject(e);
      img.src = src;
    });

    this.imgWidth = img.naturalWidth || 620;
    this.imgHeight = img.naturalHeight || 730;
    const w = this.imgWidth;
    const h = this.imgHeight;

    // Draw original image onto temp canvas to inspect pixels
    const srcCanvas = document.createElement('canvas');
    srcCanvas.width = w;
    srcCanvas.height = h;
    const sctx = srcCanvas.getContext('2d', { willReadFrequently: true });
    if (!sctx) return;
    sctx.drawImage(img, 0, 0);

    const srcData = sctx.getImageData(0, 0, w, h);
    const data = srcData.data;

    // Mark dark pixels (the hand-drawn ink lines)
    const isInk = new Uint8Array(w * h);
    for (let i = 0; i < w * h; i++) {
      const r = data[i * 4];
      const g = data[i * 4 + 1];
      const b = data[i * 4 + 2];
      const lum = 0.299 * r + 0.587 * g + 0.114 * b;
      if (lum < 210) {
        isInk[i] = 1;
      }
    }

    // 1. Build lineCanvas (transparent where background, dark ink where drawn)
    const lineCanvas = document.createElement('canvas');
    lineCanvas.width = w;
    lineCanvas.height = h;
    const lctx = lineCanvas.getContext('2d')!;
    const lineImg = lctx.createImageData(w, h);
    for (let i = 0; i < w * h; i++) {
      const r = data[i * 4];
      const g = data[i * 4 + 1];
      const b = data[i * 4 + 2];
      const lum = 0.299 * r + 0.587 * g + 0.114 * b;
      if (lum < 235) {
        // Convert brightness to alpha so anti-aliased edges stay smooth
        const alpha = Math.min(255, Math.round(((235 - lum) / 235) * 255 * 1.15));
        lineImg.data[i * 4] = 26;
        lineImg.data[i * 4 + 1] = 24;
        lineImg.data[i * 4 + 2] = 22;
        lineImg.data[i * 4 + 3] = alpha;
      }
    }
    lctx.putImageData(lineImg, 0, 0);
    this.lineCanvas = lineCanvas;

    // 2. Build barrier map for flood-fill:
    // Close bottom of neck (y=712..729, left neck x=154..158, bottom edge y=729 x=154..322)
    // so flood-fill from outside doesn't leak into the neck!
    const barrier = new Uint8Array(isInk);
    for (let y = 710; y < h; y++) {
      for (let x = 152; x <= 160; x++) {
        barrier[y * w + x] = 1;
      }
      for (let x = 315; x <= 324; x++) {
        barrier[y * w + x] = 1;
      }
    }
    for (let x = 152; x <= 324; x++) {
      barrier[(h - 1) * w + x] = 1;
    }

    // Flood-fill outside background starting from (0, 0)
    const outside = new Uint8Array(w * h);
    const queue = new Int32Array(w * h);
    let head = 0;
    let tail = 0;
    const push = (idx: number) => {
      if (!outside[idx] && !barrier[idx]) {
        outside[idx] = 1;
        queue[tail++] = idx;
      }
    };
    push(0);
    push(w - 1);
    push((h - 1) * w);
    push(h * w - 1);

    while (head < tail) {
      const idx = queue[head++];
      const x = idx % w;
      const y = (idx - x) / w;
      if (x > 0) push(idx - 1);
      if (x < w - 1) push(idx + 1);
      if (y > 0) push(idx - w);
      if (y < h - 1) push(idx + w);
    }

    // Now flood-fill the boy's face & neck interior from seed (240, 560)
    const skinRegion = new Uint8Array(w * h);
    head = 0;
    tail = 0;
    const pushSkin = (idx: number) => {
      if (!skinRegion[idx] && !barrier[idx] && !outside[idx]) {
        skinRegion[idx] = 1;
        queue[tail++] = idx;
      }
    };
    pushSkin(560 * w + 240);
    // Also seed the lower jaw / chin area in case a line separates it
    pushSkin(450 * w + 95);
    pushSkin(380 * w + 75);

    while (head < tail) {
      const idx = queue[head++];
      const x = idx % w;
      const y = (idx - x) / w;
      if (x > 0) pushSkin(idx - 1);
      if (x < w - 1) pushSkin(idx + 1);
      if (y > 0) pushSkin(idx - w);
      if (y < h - 1) pushSkin(idx + w);
    }

    // Create skinMaskCanvas and hairMaskCanvas (remaining interior pixels = hair/tongue/etc.)
    const skinMaskCanvas = document.createElement('canvas');
    skinMaskCanvas.width = w;
    skinMaskCanvas.height = h;
    const smCtx = skinMaskCanvas.getContext('2d')!;
    const smImg = smCtx.createImageData(w, h);

    const hairMaskCanvas = document.createElement('canvas');
    hairMaskCanvas.width = w;
    hairMaskCanvas.height = h;
    const hmCtx = hairMaskCanvas.getContext('2d')!;
    const hmImg = hmCtx.createImageData(w, h);

    for (let i = 0; i < w * h; i++) {
      const x = i % w;
      const y = (i - x) / w;
      const isArtificialNeckCap =
        y >= 710 && x >= 156 && x <= 320 && barrier[i] && !isInk[i];

      if (skinRegion[i] || isArtificialNeckCap) {
        smImg.data[i * 4] = 255;
        smImg.data[i * 4 + 1] = 255;
        smImg.data[i * 4 + 2] = 255;
        smImg.data[i * 4 + 3] = 255;
      } else if (!outside[i] && !isInk[i] && !barrier[i]) {
        // Interior regions not connected to skin (hair or tongue inside mouth)
        if (x > 460) {
          // Hair: sketchy dark pencil-gray/warm charcoal fill
          hmImg.data[i * 4] = 68;
          hmImg.data[i * 4 + 1] = 62;
          hmImg.data[i * 4 + 2] = 58;
          hmImg.data[i * 4 + 3] = 235;
        } else if (x < 165 && y < 465) {
          // Tongue / mouth bump ONLY (never neck bottom!)
          hmImg.data[i * 4] = 242;
          hmImg.data[i * 4 + 1] = 175;
          hmImg.data[i * 4 + 2] = 175;
          hmImg.data[i * 4 + 3] = 235;
        }
      }
    }
    smCtx.putImageData(smImg, 0, 0);
    hmCtx.putImageData(hmImg, 0, 0);

    this.skinMaskCanvas = skinMaskCanvas;
    this.hairMaskCanvas = hairMaskCanvas;

    const tinted = document.createElement('canvas');
    tinted.width = w;
    tinted.height = h;
    this.tintedSkinCanvas = tinted;

    this.ready = true;
  }

  /**
   * Computes skin color from suffocation (0..100):
   * 0% -> 肌色 (#fde5cc)
   * 45% -> 赤 (#f48a82)
   * 85% -> 紫 (#a775c4)
   * 100% -> 青紫 (#7c6fa8)
   */
  public getSkinColor(suffocation: number): string {
    const t = Math.max(0, Math.min(1, suffocation / 100));
    const lerp = (a: number, b: number, k: number) => Math.round(a + (b - a) * k);

    let r: number, g: number, b: number;
    if (t < 0.45) {
      const k = t / 0.45;
      r = lerp(253, 245, k);
      g = lerp(230, 140, k);
      b = lerp(206, 132, k);
    } else if (t < 0.85) {
      const k = (t - 0.45) / 0.4;
      r = lerp(245, 168, k);
      g = lerp(140, 114, k);
      b = lerp(132, 196, k);
    } else {
      const k = (t - 0.85) / 0.15;
      r = lerp(168, 128, k);
      g = lerp(114, 110, k);
      b = lerp(196, 172, k);
    }
    return `rgb(${r}, ${g}, ${b})`;
  }

  /**
   * Draws the boy's tinted body & chest continuation (underneath the throat/stomach cutaway).
   */
  drawUnderlay(
    ctx: CanvasRenderingContext2D,
    suffocation: number,
    boilFrame: number
  ): void {
    const { scale, offsetX, offsetY } = BOY_LAYOUT;
    const skinColor = this.getSkinColor(suffocation);

    // Draw chest/torso continuation seamlessly below boy.png's neck (y=505..645)
    ctx.save();
    ctx.fillStyle = skinColor;
    ctx.beginPath();
    ctx.moveTo(99, 505);
    ctx.lineTo(191, 505);
    ctx.quadraticCurveTo(206, 560, 218, 645);
    ctx.lineTo(66, 645);
    ctx.quadraticCurveTo(82, 560, 99, 505);
    ctx.closePath();
    ctx.fill();

    // Hand-drawn neck-to-shoulder outline continuation starting right at boy.png's neck ends
    ctx.strokeStyle = '#1a1816';
    ctx.lineWidth = 2.6;
    ctx.lineCap = 'round';
    sketchLine(ctx, 99, 513, 72, 642, boilFrame * 13 + 1, 1.4, 5);
    sketchLine(ctx, 190, 520, 216, 642, boilFrame * 13 + 2, 1.4, 5);
    ctx.restore();

    if (!this.ready || !this.skinMaskCanvas || !this.tintedSkinCanvas || !this.hairMaskCanvas) {
      return;
    }

    // Tint the skin mask onto tintedSkinCanvas
    const tctx = this.tintedSkinCanvas.getContext('2d')!;
    tctx.clearRect(0, 0, this.imgWidth, this.imgHeight);
    tctx.globalCompositeOperation = 'source-over';
    tctx.drawImage(this.skinMaskCanvas, 0, 0);
    tctx.globalCompositeOperation = 'source-in';
    tctx.fillStyle = skinColor;
    tctx.fillRect(0, 0, this.imgWidth, this.imgHeight);
    tctx.globalCompositeOperation = 'source-over';

    const dw = this.imgWidth * scale;
    const dh = this.imgHeight * scale;

    ctx.drawImage(this.tintedSkinCanvas, offsetX, offsetY, dw, dh);
    ctx.drawImage(this.hairMaskCanvas, offsetX, offsetY, dw, dh);
  }

  /**
   * Draws the crisp hand-drawn lines of boy.png on top + suffocation sweat/white-eye effects.
   */
  drawOverlay(
    ctx: CanvasRenderingContext2D,
    suffocation: number,
    isWaterlogged: boolean,
    boilFrame: number
  ): void {
    const { scale, offsetX, offsetY, eyeX, eyeY } = BOY_LAYOUT;
    const dw = this.imgWidth * scale;
    const dh = this.imgHeight * scale;

    if (this.ready && this.lineCanvas) {
      ctx.drawImage(this.lineCanvas, offsetX, offsetY, dw, dh);
    }

    // Suffocation expressions: sweat drops, trembling veins, and white eyes (白目)!
    if (suffocation > 30) {
      ctx.save();
      // Hand-drawn sweat drop near temple
      const dropY = eyeY + 14 + (boilFrame % 3) * 1.8;
      const dropX = eyeX + 26;
      ctx.fillStyle = '#c8ebff';
      ctx.strokeStyle = '#1a1816';
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.moveTo(dropX, dropY - 9);
      ctx.quadraticCurveTo(dropX + 6, dropY + 2, dropX, dropY + 6);
      ctx.quadraticCurveTo(dropX - 6, dropY + 2, dropX, dropY - 9);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }

    // White-eye ("白目") at high suffocation (>= 72%)
    if (suffocation >= 72) {
      ctx.save();
      const skinColor = this.getSkinColor(suffocation);

      // 1. Completely mask out the entire original smiling eye arc (px=428..462, py=368..428)
      //    while keeping the eyebrow (vx=274..284) intact!
      ctx.fillStyle = skinColor;
      ctx.beginPath();
      ctx.ellipse(eyeX - 3, eyeY + 2, 16.5, 25, 0.16, 0, Math.PI * 2);
      ctx.fill();

      // 2. Draw a BIG comical bulging hand-drawn white eye completely covering the eye area!
      ctx.translate(eyeX - 3, eyeY + 2);
      ctx.rotate(0.16);

      ctx.fillStyle = '#ffffff';
      ctx.strokeStyle = '#1a1816';
      ctx.lineWidth = 2.6;
      traceSketchEllipse(ctx, 0, 0, 16.5, 23.5, boilFrame * 7 + 5, 1.1, 18);
      ctx.fill();
      ctx.stroke();

      // Subtle sketchy bloodshot veins at the edges when choking hard
      ctx.strokeStyle = 'rgba(215, 55, 55, 0.72)';
      ctx.lineWidth = 1.2;
      sketchLine(ctx, -13, -9, -6, -5, boilFrame + 31, 0.9, 3);
      sketchLine(ctx, -12, 12, -5, 8, boilFrame + 37, 0.9, 3);
      sketchLine(ctx, 12, 13, 6, 8, boilFrame + 41, 0.9, 3);

      // Rolling pupil: tiny frantic pupil at 72..88%, rolled almost completely back (純白目) at >= 88%!
      if (suffocation < 88) {
        ctx.fillStyle = '#1a1816';
        const px = 4 + (boilFrame % 2) * 1.2;
        const py = -10 - ((suffocation - 72) / 16) * 6;
        ctx.beginPath();
        ctx.arc(px, py, 2.6, 0, Math.PI * 2);
        ctx.fill();
      } else {
        // Rolled-back eyelid/vein tension crease + tiny crescent sliver at top edge
        ctx.fillStyle = 'rgba(26, 24, 22, 0.25)';
        ctx.beginPath();
        ctx.ellipse(5, -18, 4.8, 2.1, 0.1, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    // Waterlogged (タプタプ) big dizzy swirl eye covering smile-eye completely!
    if (isWaterlogged) {
      ctx.save();
      const skinColor = this.getSkinColor(suffocation);
      ctx.fillStyle = skinColor;
      ctx.beginPath();
      ctx.ellipse(eyeX - 3, eyeY + 2, 16.5, 25, 0.16, 0, Math.PI * 2);
      ctx.fill();

      ctx.translate(eyeX - 3, eyeY + 2);
      ctx.rotate(0.16);

      ctx.fillStyle = '#ffffff';
      ctx.strokeStyle = '#1a1816';
      ctx.lineWidth = 2.5;
      traceSketchEllipse(ctx, 0, 0, 16.5, 23.5, boilFrame * 5 + 3, 1.1, 18);
      ctx.fill();
      ctx.stroke();

      // Big swirl inside eye
      ctx.strokeStyle = '#1a1816';
      ctx.lineWidth = 2.0;
      ctx.beginPath();
      for (let a = 0; a < Math.PI * 4.5; a += 0.3) {
        const r = a * 0.92;
        const sx = Math.cos(a) * r * 0.85;
        const sy = Math.sin(a) * r * 1.15;
        if (a === 0) ctx.moveTo(sx, sy);
        else ctx.lineTo(sx, sy);
      }
      ctx.stroke();
      ctx.restore();
    }
  }
}
