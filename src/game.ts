import type { EndReason, GamePhase, GameStats, Mochi, Vec2 } from './types';
import { BoySprite, BOY_LAYOUT } from './boySprite';
import { computePolygonMetrics, dist, findSelfIntersectionLoop } from './geometry';
import { ThroatModel } from './throat';
import { drawMochiShape, StomachModel } from './stomach';
import {
  drawArtistCanvasFrame,
  drawNotebookPaper,
  hashSigned,
  sketchLine,
  traceSketchEllipse,
  traceSketchRect,
} from './sketchDraw';
import { SoundFX } from './sfx';
import {
  buildShareText,
  dataUrlToPngBlob,
  ensureYomogiLoaded,
  generateResultImage,
  getEndReasonLabel,
  pickBoyEndComment,
  YOMOGI_RESULT_BASE_CHARS,
  type ResultShareData,
} from './shareImage';

const VIRTUAL_WIDTH = 360;
const VIRTUAL_BASE_HEIGHT = 640;
const GAME_DURATION = 30.0;
const KINAKO_PROBABILITY = 0.18; // 15%〜20% per GDD 3.3
const KCAL_PER_AREA = 0.5; // area * 0.5 kcal per GDD 3.1
const WASTE_PENALTY = 300; // kcal penalty per wasted mochi
const MIN_MOCHI_AREA = 150;
const MIN_MOCHI_WIDTH = 10;

// Tea button rect in virtual coordinates (bottom-right)
const TEA_BTN = {
  x: 234,
  y: 528,
  w: 86,
  h: 92,
};

// Moisture gauge next to tea button
const MOISTURE_GAUGE = {
  x: 328,
  y: 528,
  w: 20,
  h: 92,
};

// Start button rect on title screen
const START_BTN = {
  x: 92,
  y: 192,
  w: 176,
  h: 56,
};

// Title bubble refresh button center & hit area (right below the speech bubble)
const BUBBLE_REFRESH_BTN = {
  cx: 272,
  cy: 540,
  r: 15,
};

const TITLE_BUBBLE_LINES = [
  '噛まずにいくね',
  'のどごしで\n食べるタイプ',
  'お母さんには\n内緒だよ',
  '白いから\nゼロカロリー',
  'あーーーん',
  'ギネス記録に挑戦',
  'これがホントの\nのど自慢大会',
  'コンディション\n最高です',
];

interface FoodLossPopup {
  x: number;
  y: number;
  age: number;
  duration: number;
  tilt: number;
  seed: number;
}

// Mute button rect in top-right of header
const MUTE_BTN = {
  x: 322,
  y: 6,
  w: 30,
  h: 26,
};

export class MochiGame {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private boy = new BoySprite();
  private throat = new ThroatModel();
  private stomach = new StomachModel();
  private sfx = new SoundFX();

  private phase: GamePhase = 'title';
  private stats: GameStats = this.createInitialStats();
  private reachedOvertime = false;
  private titleBubbleText: string =
    TITLE_BUBBLE_LINES[Math.floor(Math.random() * TITLE_BUBBLE_LINES.length)];
  private bubbleRefreshSpin = 0;

  private mochis: Mochi[] = [];
  private nextMochiId = 1;
  private foodLossPopups: FoodLossPopup[] = [];
  private wasteShakeTimer = 0;
  private isThroatChoking = false;

  // Responsive viewport state
  private topExtra = 0; // Extra height added above y=0 on tall devices
  private renderScale = 1;
  private dpr = 1;

  // Drawing stroke state
  private drawPointerId: number | null = null;
  private currentStroke: Vec2[] = [];
  private currentStrokeKinako = false;
  private kinakoBannerTimer = 0;

  // Tea button state
  private teaPointerId: number | null = null;
  private teaKeyHeld = false;
  private teaTickTimer = 0;

  // Animation & timing
  private lastTimestamp = 0;
  private elapsedTime = 0;
  private boilFrame = 0;
  private rafId = 0;

  // Result modal DOM refs
  private titleCredit: HTMLAnchorElement;
  private resultOverlay: HTMLElement;
  private resultTitle: HTMLElement;
  private resultSubtitle: HTMLElement;
  private resultPreview: HTMLImageElement;
  private resultScore: HTMLElement;
  private resultEaten: HTMLElement;
  private resultWaste: HTMLElement;
  private shareHint: HTMLElement;
  private btnShare: HTMLButtonElement;
  private btnCopyText: HTMLButtonElement;
  private btnSaveImg: HTMLButtonElement;
  private btnRetry: HTMLButtonElement;
  private lastResultImageUrl = '';
  private lastShareData: ResultShareData | null = null;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas 2D context unavailable');
    this.ctx = ctx;

    this.titleCredit = document.getElementById('title-credit') as HTMLAnchorElement;
    this.resultOverlay = document.getElementById('result-overlay')!;
    this.resultTitle = document.getElementById('result-title')!;
    this.resultSubtitle = document.getElementById('result-subtitle')!;
    this.resultPreview = document.getElementById('result-preview') as HTMLImageElement;
    this.resultScore = document.getElementById('result-score')!;
    this.resultEaten = document.getElementById('result-eaten')!;
    this.resultWaste = document.getElementById('result-waste')!;
    this.shareHint = document.getElementById('share-hint')!;
    this.btnShare = document.getElementById('btn-share') as HTMLButtonElement;
    this.btnCopyText = document.getElementById('btn-copy-text') as HTMLButtonElement;
    this.btnSaveImg = document.getElementById('btn-save-img') as HTMLButtonElement;
    this.btnRetry = document.getElementById('btn-retry') as HTMLButtonElement;

    this.bindEvents();
    this.resize();
  }

  private createInitialStats(): GameStats {
    return {
      timeLeft: GAME_DURATION,
      eatenKcal: 0,
      eatenCount: 0,
      wasteCount: 0,
      suffocation: 0,
      moisture: 0,
      endReason: null,
    };
  }

  async init(): Promise<void> {
    // Preload all Yomogi unicode-range subsets used on Canvas & Result Image in background
    const preloadText =
      YOMOGI_RESULT_BASE_CHARS +
      TITLE_BUBBLE_LINES.join('') +
      'ぐるぐる餅を描いて秒で食べまくれ詰まったらお茶長押し飲みすぎ注意はじめるキャンバスに描こうこの幅より大きいとフードロスきなこ倍詰まり注意ジャバジャバ注ぐのどいぶくろ落ち切ればクリア押し込め絶対にマネしないでください';
    void ensureYomogiLoaded(preloadText, 4000);

    try {
      await this.boy.load(`${import.meta.env.BASE_URL}boy.png`);
    } catch (err) {
      console.error('Failed to load boy.png:', err);
    }
    this.lastTimestamp = performance.now();
    this.rafId = requestAnimationFrame((t) => this.loop(t));
  }

  destroy(): void {
    cancelAnimationFrame(this.rafId);
  }

  private resize(): void {
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);

    const baseAspect = VIRTUAL_WIDTH / VIRTUAL_BASE_HEIGHT;
    const screenAspect = vw / vh;

    let cssW: number;
    let cssH: number;

    if (screenAspect < baseAspect) {
      // Taller/narrower mobile screen: fit width, extend top drawing area per GDD Section 2!
      cssW = vw;
      cssH = vh;
      this.renderScale = cssW / VIRTUAL_WIDTH;
      const totalVirtualHeight = cssH / this.renderScale;
      this.topExtra = Math.max(0, Math.min(220, totalVirtualHeight - VIRTUAL_BASE_HEIGHT));
      // Re-clamp cssH in case screen is ultra-tall beyond max extension
      cssH = (VIRTUAL_BASE_HEIGHT + this.topExtra) * this.renderScale;
    } else {
      // Wider screen (desktop/tablet): fit height, center 9:16 canvas
      cssH = vh;
      this.renderScale = cssH / VIRTUAL_BASE_HEIGHT;
      cssW = VIRTUAL_WIDTH * this.renderScale;
      this.topExtra = 0;
    }

    this.canvas.style.width = `${Math.round(cssW)}px`;
    this.canvas.style.height = `${Math.round(cssH)}px`;
    this.canvas.width = Math.round(cssW * this.dpr);
    this.canvas.height = Math.round(cssH * this.dpr);

    // Scale title credit proportionally with canvas virtual coordinates
    const creditFontPx = Math.round(18 * this.renderScale);
    const creditMarginPx = Math.round(10 * this.renderScale);
    this.titleCredit.style.fontSize = `${creditFontPx}px`;
    this.titleCredit.style.right = `${creditMarginPx}px`;
    this.titleCredit.style.bottom = `${creditMarginPx}px`;
  }

  private clientToVirtual(clientX: number, clientY: number): Vec2 {
    const rect = this.canvas.getBoundingClientRect();
    const vx = (clientX - rect.left) / this.renderScale;
    const vy = (clientY - rect.top) / this.renderScale - this.topExtra;
    return { x: vx, y: vy };
  }

  private isInside(p: Vec2, r: { x: number; y: number; w: number; h: number }): boolean {
    return p.x >= r.x && p.x <= r.x + r.w && p.y >= r.y && p.y <= r.y + r.h;
  }

  private get headerTopY(): number {
    return -this.topExtra;
  }

  private get drawZoneTopY(): number {
    return -this.topExtra + 68;
  }

  private get drawZoneBottomY(): number {
    return 294;
  }

  private bindEvents(): void {
    window.addEventListener('resize', () => this.resize());

    this.canvas.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      this.sfx.unlock();
      const p = this.clientToVirtual(e.clientX, e.clientY);

      // Mute toggle in header
      const muteRect = {
        x: MUTE_BTN.x,
        y: this.headerTopY + MUTE_BTN.y,
        w: MUTE_BTN.w,
        h: MUTE_BTN.h,
      };
      if (this.isInside(p, muteRect)) {
        this.sfx.muted = !this.sfx.muted;
        return;
      }

      if (this.phase === 'title') {
        if (this.isInside(p, START_BTN)) {
          this.startGame();
          return;
        }
        // Tap either the refresh icon OR the speech bubble itself to cycle to a new line!
        const hitRefresh =
          Math.hypot(p.x - BUBBLE_REFRESH_BTN.cx, p.y - BUBBLE_REFRESH_BTN.cy) <= 24 ||
          (p.x >= 188 && p.x <= 354 && p.y >= 454 && p.y <= 526);
        if (hitRefresh) {
          this.cycleTitleBubble();
        }
        return;
      }

      if (this.phase !== 'playing' && this.phase !== 'overtime') return;

      // Check Tea button first (supports simultaneous multi-touch!)
      const teaHit = {
        x: TEA_BTN.x - 8,
        y: TEA_BTN.y - 8,
        w: TEA_BTN.w + 16,
        h: TEA_BTN.h + 16,
      };
      if (this.teaPointerId === null && this.isInside(p, teaHit)) {
        this.teaPointerId = e.pointerId;
        this.canvas.setPointerCapture(e.pointerId);
        return;
      }

      // Drawing only allowed during 'playing' phase and within/near drawing area
      if (
        this.phase === 'playing' &&
        this.drawPointerId === null &&
        p.y >= this.drawZoneTopY - 8 &&
        p.y <= this.drawZoneBottomY + 20
      ) {
        this.drawPointerId = e.pointerId;
        this.canvas.setPointerCapture(e.pointerId);
        this.beginNewStroke(this.clampToDrawZone(p));
      }
    });

    this.canvas.addEventListener('pointermove', (e) => {
      if (e.pointerId !== this.drawPointerId || this.phase !== 'playing') return;
      e.preventDefault();
      const p = this.clampToDrawZone(this.clientToVirtual(e.clientX, e.clientY));
      this.appendStrokePoint(p);
    });

    const endPointer = (e: PointerEvent) => {
      if (e.pointerId === this.teaPointerId) {
        this.teaPointerId = null;
      }
      if (e.pointerId === this.drawPointerId) {
        this.drawPointerId = null;
        this.finishStroke();
      }
    };

    this.canvas.addEventListener('pointerup', endPointer);
    this.canvas.addEventListener('pointercancel', endPointer);

    // Keyboard shortcut (Space to pour tea on PC!)
    window.addEventListener('keydown', (e) => {
      if (e.code === 'Space' && (this.phase === 'playing' || this.phase === 'overtime')) {
        e.preventDefault();
        this.sfx.unlock();
        this.teaKeyHeld = true;
      }
    });
    window.addEventListener('keyup', (e) => {
      if (e.code === 'Space') {
        this.teaKeyHeld = false;
      }
    });

    // Result modal buttons
    this.btnRetry.addEventListener('click', () => {
      this.hideResultModal();
      this.startGame();
    });

    this.btnSaveImg.addEventListener('click', () => {
      this.downloadResultImage();
    });

    this.btnShare.addEventListener('click', () => {
      void this.handleShare();
    });

    this.btnCopyText.addEventListener('click', () => {
      void this.handleCopyShareText();
    });
  }

  private async handleCopyShareText(): Promise<void> {
    if (!this.lastShareData) return;
    const text = buildShareText(this.lastShareData);
    let ok = false;

    if (typeof navigator.clipboard?.writeText === 'function') {
      try {
        await navigator.clipboard.writeText(text);
        ok = true;
      } catch {
        ok = false;
      }
    }

    if (!ok) {
      // Fallback for older / non-HTTPS mobile browsers
      try {
        const ta = document.createElement('textarea');
        ta.value = text;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.focus();
        ta.select();
        ok = document.execCommand('copy');
        document.body.removeChild(ta);
      } catch {
        ok = false;
      }
    }

    if (ok) {
      this.showShareHint('シェア文をコピーしました！');
    } else {
      this.showShareHint('コピーに失敗しました。長押しなどでコピーしてね');
    }
  }

  private downloadResultImage(): void {
    if (!this.lastResultImageUrl) return;
    const a = document.createElement('a');
    a.href = this.lastResultImageUrl;
    a.download = `eni-kaita-mochi-${Date.now()}.png`;
    a.click();
  }

  private showShareHint(msg: string): void {
    this.shareHint.textContent = msg;
    this.shareHint.classList.remove('hidden');
  }

  /**
   * Standard OS Share Sheet (iOS / Android / supported browsers) via Web Share API:
   * 1. Shares both the generated PNG image and text via native OS share sheet (Bluesky, X, LINE, etc.).
   * 2. Falls back to text-only Web Share if file sharing isn't supported.
   * 3. On desktop/non-Web-Share browsers: copies the PNG image (or text) to clipboard and notifies the user.
   */
  private async handleShare(): Promise<void> {
    if (!this.lastShareData || !this.lastResultImageUrl) return;
    const text = buildShareText(this.lastShareData);

    try {
      const blob = await dataUrlToPngBlob(this.lastResultImageUrl);
      const file = new File([blob], 'eni-kaita-mochi.png', { type: 'image/png' });

      // Tier 1: Native OS Share Sheet with PNG image + text (iOS Safari / Android Chrome on HTTPS)
      if (typeof navigator.share === 'function') {
        if (
          typeof navigator.canShare === 'function' &&
          navigator.canShare({ files: [file] })
        ) {
          await navigator.share({
            title: '絵に描いた餅',
            text,
            files: [file],
          });
          return;
        }

        // Tier 2: Native OS Share Sheet (text only, if device disallows file attachment)
        await navigator.share({
          title: '絵に描いた餅',
          text,
        });
        this.showShareHint('テキストを共有しました。画像は「画像を保存」から添付できます！');
        return;
      }

      // Tier 3: Desktop / non-HTTPS fallback — copy PNG image (or text) to clipboard
      if (
        typeof navigator.clipboard?.write === 'function' &&
        typeof ClipboardItem !== 'undefined'
      ) {
        try {
          await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
          this.showShareHint(
            '画像をクリップボードにコピーしました！お好きなSNSに貼り付けてシェアしてね'
          );
          return;
        } catch {
          // Fall through to text copy
        }
      }

      if (typeof navigator.clipboard?.writeText === 'function') {
        try {
          await navigator.clipboard.writeText(text);
          this.showShareHint(
            'シェア文をコピーしました！画像も「画像を保存」してSNSに投稿してね'
          );
          return;
        } catch {
          // Fall through to save hint
        }
      }

      this.showShareHint(
        'お使いの環境では共有メニューが開けませんでした。「画像を保存」してシェアしてね！（※HTTPS公開後はスマホの共有シートから画像付きでシェアできます）'
      );
    } catch (err) {
      // Ignore user cancelling native share sheet
      if (err instanceof DOMException && err.name === 'AbortError') return;
      this.showShareHint('共有できませんでした。「画像を保存」してシェアしてね！');
    }
  }

  private clampToDrawZone(p: Vec2): Vec2 {
    return {
      x: Math.max(18, Math.min(VIRTUAL_WIDTH - 18, p.x)),
      y: Math.max(this.drawZoneTopY + 12, Math.min(this.drawZoneBottomY - 8, p.y)),
    };
  }

  private beginNewStroke(start: Vec2): void {
    this.currentStroke = [start];
    this.currentStrokeKinako = Math.random() < KINAKO_PROBABILITY;
    this.kinakoBannerTimer = this.currentStrokeKinako ? 0.35 : 0;
  }

  private appendStrokePoint(p: Vec2): void {
    const stroke = this.currentStroke;
    if (stroke.length === 0) {
      stroke.push(p);
      return;
    }
    const last = stroke[stroke.length - 1];
    if (dist(last, p) < 4.5) return;

    stroke.push(p);

    // GDD 3.1: Continuous scribble auto-loop detection!
    const hit = findSelfIntersectionLoop(stroke);
    if (hit) {
      const created = this.trySpawnMochi(hit.loop, this.currentStrokeKinako);
      if (created) {
        // Keep drawing seamlessly from the intersection point with a fresh kinako roll!
        this.currentStroke = [hit.intersection, p];
        this.currentStrokeKinako = Math.random() < KINAKO_PROBABILITY;
        this.kinakoBannerTimer = this.currentStrokeKinako ? 0.35 : 0;
      }
    }

    // Prevent absurdly long unclosed paths
    if (this.currentStroke.length > 180) {
      this.currentStroke.shift();
    }
  }

  private finishStroke(): void {
    const wasKinako = this.currentStrokeKinako;
    if (this.currentStroke.length >= 4 && this.phase === 'playing') {
      this.trySpawnMochi(this.currentStroke, this.currentStrokeKinako);
    }
    this.currentStroke = [];
    this.currentStrokeKinako = false;
    this.kinakoBannerTimer = wasKinako ? 0.25 : 0;
  }

  private trySpawnMochi(rawPoints: Vec2[], isKinako: boolean): boolean {
    const metrics = computePolygonMetrics(rawPoints);
    if (metrics.area < MIN_MOCHI_AREA || metrics.width < MIN_MOCHI_WIDTH) {
      return false;
    }

    // Convert vertices relative to centroid
    const relPoints: Vec2[] = rawPoints.map((pt) => ({
      x: pt.x - metrics.centroid.x,
      y: pt.y - metrics.centroid.y,
    }));

    // Effective horizontal half-width for throat wall contact (based on actual horizontal width,
    // NOT vertical height, so tall skinny mochi never falsely jam in the throat!)
    const radius = Math.max(8, metrics.width * 0.5 * 0.92);

    const kcal = Math.round(metrics.area * KCAL_PER_AREA * (isKinako ? 2.0 : 1.0));

    // Generate deterministic kinako powder speckles inside the mochi
    const speckles: Vec2[] = [];
    if (isKinako) {
      const equivRadius = Math.sqrt(metrics.area / Math.PI);
      const count = Math.min(18, Math.max(5, Math.floor(metrics.area / 180)));
      for (let i = 0; i < count; i++) {
        const a = (i / count) * Math.PI * 2 + i * 0.7;
        const r = (0.15 + ((i * 37) % 65) / 100) * equivRadius * 0.72;
        speckles.push({ x: Math.cos(a) * r, y: Math.sin(a) * r });
      }
    }

    const mochi: Mochi = {
      id: this.nextMochiId++,
      points: relPoints,
      x: metrics.centroid.x,
      y: metrics.centroid.y,
      vx: 0,
      vy: 35,
      area: metrics.area,
      width: metrics.width,
      height: metrics.height,
      radius,
      irregularity: metrics.irregularity,
      isKinako,
      kcal,
      state: 'falling',
      angle: 0,
      angularVel: (Math.random() - 0.5) * 1.2,
      stuckTime: 0,
      speckles,
    };

    this.mochis.push(mochi);
    this.sfx.playMochiSpawn(isKinako);
    return true;
  }

  private get isPouringTea(): boolean {
    return (
      (this.phase === 'playing' || this.phase === 'overtime') &&
      (this.teaPointerId !== null || this.teaKeyHeld)
    );
  }

  private cycleTitleBubble(): void {
    const candidates = TITLE_BUBBLE_LINES.filter((line) => line !== this.titleBubbleText);
    this.titleBubbleText =
      candidates[Math.floor(Math.random() * candidates.length)] ?? TITLE_BUBBLE_LINES[0];
    this.bubbleRefreshSpin = Math.PI * 2;
    this.sfx.playMochiSpawn(false);
  }

  private startGame(): void {
    this.phase = 'playing';
    this.titleCredit.classList.add('hidden');
    this.reachedOvertime = false;
    this.stats = this.createInitialStats();
    this.mochis = [];
    this.foodLossPopups = [];
    this.wasteShakeTimer = 0;
    this.isThroatChoking = false;
    this.currentStroke = [];
    this.drawPointerId = null;
    this.teaPointerId = null;
    this.teaKeyHeld = false;
    this.throat.reset();
    this.stomach.reset();
    this.hideResultModal();
  }

  private triggerEnd(reason: EndReason): void {
    if (this.phase === 'result') return;
    this.phase = 'result';
    this.stats.endReason = reason;
    this.drawPointerId = null;
    this.teaPointerId = null;
    this.teaKeyHeld = false;
    this.isThroatChoking = false;
    this.currentStroke = [];

    this.sfx.playEnd(reason === 'clear');

    // Render one final frame so the snapshot captures exact death/clear expression!
    this.render();

    const finalScore = Math.round(
      this.stats.eatenKcal - this.stats.wasteCount * WASTE_PENALTY
    );

    const boyComment = pickBoyEndComment(reason);

    const shareData: ResultShareData = {
      score: finalScore,
      eatenKcal: Math.round(this.stats.eatenKcal),
      eatenCount: this.stats.eatenCount,
      wasteCount: this.stats.wasteCount,
      suffocation: this.stats.suffocation,
      moisture: this.stats.moisture,
      timeLeft: this.stats.timeLeft,
      wasOvertime: this.reachedOvertime,
      endReason: reason,
      boyComment,
    };
    this.lastShareData = shareData;

    const labels = getEndReasonLabel(reason);
    this.resultTitle.textContent = labels.title;
    this.resultSubtitle.textContent = `「${boyComment.replace(/\n/g, ' ')}」`;
    this.resultScore.textContent = `${finalScore} kcal`;
    this.resultEaten.textContent = `食べた餅: ${shareData.eatenCount}個`;
    this.resultWaste.textContent = `廃棄: ${shareData.wasteCount}個`;
    this.shareHint.classList.add('hidden');

    this.resultOverlay.classList.remove('hidden');
    this.resultOverlay.setAttribute('aria-hidden', 'false');

    // Generate clean result PNG immediately, and guarantee all Yomogi unicode-range subsets
    // (e.g. 窒, 質, 残, 噛) are loaded before finalizing the PNG!
    const requiredChars = `${YOMOGI_RESULT_BASE_CHARS}${labels.title}${boyComment}`;
    const rebuildSharePng = () => {
      const cleanScene = this.captureCleanSceneCanvas(boyComment);
      this.lastResultImageUrl = generateResultImage(cleanScene, shareData);
      this.resultPreview.src = this.lastResultImageUrl;
    };

    rebuildSharePng();
    void ensureYomogiLoaded(requiredChars, 2000).then(() => {
      if (this.phase === 'result' && this.lastShareData === shareData) {
        rebuildSharePng();
      }
    });
  }

  /**
   * Renders a clean, unobstructed high-res snapshot focusing on the boy, mochi, throat & stomach
   * plus the boy's ending speech bubble (omitting Tea button, Moisture gauge, Header HUD, Mute button).
   */
  private captureCleanSceneCanvas(boyComment: string): HTMLCanvasElement {
    const cropTop = 224;
    const cropBottom = VIRTUAL_BASE_HEIGHT;
    const cropH = cropBottom - cropTop;
    const scale = 2;

    const snap = document.createElement('canvas');
    snap.width = VIRTUAL_WIDTH * scale;
    snap.height = cropH * scale;
    const sctx = snap.getContext('2d')!;

    sctx.save();
    sctx.scale(scale, scale);
    sctx.translate(0, -cropTop);

    // 1. Clean sketchbook paper background (omit wooden frame & hints so boy+mochi+stomach take center stage!)
    drawNotebookPaper(sctx, VIRTUAL_WIDTH, 0, VIRTUAL_BASE_HEIGHT);

    // 2. Boy + inflated stomach + throat + all mochi (no tea button, no mute/header UI!)
    this.boy.drawUnderlay(sctx, this.stats.suffocation, this.boilFrame);
    this.boy.drawOverlay(
      sctx,
      this.stats.suffocation,
      this.stats.endReason === 'waterlogged',
      this.boilFrame
    );
    this.stomach.draw(sctx, this.stats.moisture, false, this.boilFrame);
    this.throat.draw(
      sctx,
      false,
      this.stats.suffocation,
      this.boilFrame,
      this.stomach.topRimY
    );
    for (const m of this.mochis) {
      drawMochiShape(sctx, m);
    }

    // 3. Hand-drawn speech bubble with the boy's ending remark right below his head!
    this.drawSpeechBubble(sctx, boyComment, 272, 492, this.boilFrame + 170);

    sctx.restore();
    return snap;
  }

  private hideResultModal(): void {
    this.resultOverlay.classList.add('hidden');
    this.resultOverlay.setAttribute('aria-hidden', 'true');
  }

  private loop(timestamp: number): void {
    // Frame-rate independent dt with upper cap (GDD Section 5)
    const rawDt = (timestamp - this.lastTimestamp) / 1000;
    this.lastTimestamp = timestamp;
    const dt = Math.min(0.05, Math.max(0.001, rawDt));

    this.elapsedTime += dt;
    // Gentle 4 FPS flipbook hand-drawn line boil
    this.boilFrame = Math.floor(this.elapsedTime * 4);

    this.update(dt);
    this.render();

    this.rafId = requestAnimationFrame((t) => this.loop(t));
  }

  private update(dt: number): void {
    if (this.kinakoBannerTimer > 0) {
      this.kinakoBannerTimer = Math.max(0, this.kinakoBannerTimer - dt);
    }
    if (this.bubbleRefreshSpin > 0) {
      this.bubbleRefreshSpin = Math.max(0, this.bubbleRefreshSpin - dt * 16);
    }
    if (this.wasteShakeTimer > 0) {
      this.wasteShakeTimer = Math.max(0, this.wasteShakeTimer - dt);
    }
    if (this.foodLossPopups.length > 0) {
      for (const pop of this.foodLossPopups) {
        pop.age += dt;
        pop.y -= 28 * dt;
      }
      this.foodLossPopups = this.foodLossPopups.filter((p) => p.age < p.duration);
    }

    if (this.phase !== 'playing' && this.phase !== 'overtime') {
      return;
    }

    // 1. Timer countdown
    if (this.phase === 'playing') {
      this.stats.timeLeft = Math.max(0, this.stats.timeLeft - dt);
      if (this.stats.timeLeft <= 0) {
        // Cancel any in-progress stroke
        this.drawPointerId = null;
        this.currentStroke = [];

        const stillActive = this.mochis.some(
          (m) => m.state === 'falling' || m.state === 'throat'
        );
        if (stillActive) {
          this.phase = 'overtime';
          this.reachedOvertime = true;
        } else {
          this.triggerEnd('clear');
          return;
        }
      }
    }

    // 2. Tea moisture update
    const pouring = this.isPouringTea;
    if (pouring) {
      this.stats.moisture = Math.min(100, this.stats.moisture + 24.5 * dt);
      this.teaTickTimer += dt;
      if (this.teaTickTimer > 0.11) {
        this.teaTickTimer = 0;
        this.sfx.playTeaTick();
      }
      if (this.stats.moisture >= 100) {
        this.triggerEnd('waterlogged');
        return;
      }
    }

    // 3. Kirby-style suction into the boy's open mouth & mouth-width pass/reject check
    const suctionX = BOY_LAYOUT.mouthCenterX + 4;
    const suctionY = BOY_LAYOUT.mouthEntryY + 18;
    const remaining: Mochi[] = [];
    for (const m of this.mochis) {
      if (m.state === 'falling') {
        const dx = suctionX - m.x;
        const dy = suctionY - m.y;
        const d = Math.max(1, Math.hypot(dx, dy));
        const nx = dx / d;
        const ny = dy / d;

        // Suction accelerates dramatically as mochi nears the mouth (Kirby-style inhale!)
        const pull = 360 + 28000 / (d + 36);
        m.vx += nx * pull * dt;
        m.vy += ny * pull * dt;

        // Gentle aerodynamic damping so mochi curves cleanly into the mouth without orbiting
        const damp = Math.exp(-2.1 * dt);
        m.vx *= damp;
        m.vy *= damp;

        // Slight vortex spin as it gets sucked in
        m.angularVel += (dx > 0 ? 1 : -1) * 3.5 * dt;
        m.angularVel = Math.max(-6, Math.min(6, m.angularVel));

        m.x += m.vx * dt;
        m.y += m.vy * dt;
        m.angle += m.angularVel * dt;

        // Check mouth arrival
        const reachedMouth =
          d < 26 ||
          (m.y + m.height * 0.22 >= BOY_LAYOUT.mouthEntryY &&
            Math.abs(m.x - suctionX) <= BOY_LAYOUT.mouthWidth * 0.65);

        if (reachedMouth) {
          const fitsMouthWidth = m.width <= BOY_LAYOUT.mouthWidth;

          if (fitsMouthWidth) {
            // Slurped into throat!
            m.state = 'throat';
            m.x = suctionX + (m.x - suctionX) * 0.35;
            m.y = Math.max(m.y, BOY_LAYOUT.throatTopY - 4);
            m.vy = Math.min(Math.max(m.vy, 95), 145);
            remaining.push(m);
          } else {
            // Rejected at mouth -> Hip-hop scratch SFX + "フードロス！" callout!
            this.stats.wasteCount += 1;
            this.wasteShakeTimer = 0.35;
            this.sfx.playFoodLoss();
            this.foodLossPopups.push({
              x: Math.max(82, Math.min(278, suctionX + (Math.random() - 0.5) * 26)),
              y: BOY_LAYOUT.mouthEntryY - 12,
              age: 0,
              duration: 0.95,
              tilt: (Math.random() - 0.5) * 0.26,
              seed: Math.floor(Math.random() * 1000),
            });
          }
        } else {
          remaining.push(m);
        }
      } else if (m.state === 'throat') {
        remaining.push(m);
      }
      // Mochi in 'stomach' are managed by StomachModel
    }
    this.mochis = remaining;

    // 4. Throat elastic physics & peristalsis
    const throatResult = this.throat.update(dt, this.mochis, pouring, (m) => {
      this.stats.eatenKcal += m.kcal;
      this.stats.eatenCount += 1;
      this.stomach.addMochi(m);
      this.sfx.playSwallow();
    });

    // Remove mochi that just moved into stomach from main active list
    this.mochis = this.mochis.filter((m) => m.state !== 'stomach');

    // 5. Suffocation gauge update (GDD 4)
    this.isThroatChoking = throatResult.maxStuckRatio > 0;
    if (this.isThroatChoking) {
      // Rises faster the longer a mochi stagnates in the throat
      const rate = 14 + throatResult.maxStuckRatio * 24;
      this.stats.suffocation = Math.min(100, this.stats.suffocation + rate * dt);
      if (this.stats.suffocation >= 100) {
        this.triggerEnd('suffocation');
        return;
      }
    } else {
      // Recover breath when nothing is stuck
      this.stats.suffocation = Math.max(0, this.stats.suffocation - 16 * dt);
    }

    // 6. Stomach physics & inflation (both mochi area and tea moisture!)
    this.stomach.update(dt, this.stats.moisture);

    // 7. Overtime completion check
    if (
      this.phase === 'overtime' &&
      !throatResult.hasThroatMochi &&
      this.mochis.length === 0
    ) {
      this.triggerEnd('clear');
    }
  }

  private render(): void {
    const ctx = this.ctx;
    ctx.save();
    ctx.scale(this.dpr * this.renderScale, this.dpr * this.renderScale);
    ctx.translate(0, this.topExtra);

    const topY = -this.topExtra;
    const bottomY = VIRTUAL_BASE_HEIGHT;

    // 1. Notebook sketchbook paper background
    drawNotebookPaper(ctx, VIRTUAL_WIDTH, topY, bottomY);

    // 2. Drawing zone guide, mouth alignment guide & Kirby-style suction wind lines!
    this.drawPlayfieldGuides(ctx);
    this.drawSuctionWind(ctx);

    // Compute boy trembling offset as suffocation rises (ramps from gentle shiver to frantic shake!)
    let boyShakeX = 0;
    let boyShakeY = 0;
    if (
      (this.phase === 'playing' || this.phase === 'overtime') &&
      this.stats.suffocation > 18
    ) {
      const intensity = Math.min(1, (this.stats.suffocation - 18) / 82);
      const amp = Math.pow(intensity, 1.35) * 5.8;
      const t = this.elapsedTime;
      boyShakeX = (Math.sin(t * 62) * 0.7 + Math.sin(t * 97 + 1.3) * 0.3) * amp;
      boyShakeY = (Math.cos(t * 74) * 0.65 + Math.sin(t * 113 + 0.7) * 0.35) * amp * 0.65;
    }

    // 3–6. Boy + stomach + throat rendered with trembling offset when suffocating!
    ctx.save();
    ctx.translate(boyShakeX, boyShakeY);

    // 3. Boy underlay (skin tint + chest continuation + hair fill)
    this.boy.drawUnderlay(ctx, this.stats.suffocation, this.boilFrame);

    // 4. Boy hand-drawn black line art (under stomach balloon so inflated stomach pops cleanly!)
    this.boy.drawOverlay(
      ctx,
      this.stats.suffocation,
      this.stats.endReason === 'waterlogged',
      this.boilFrame
    );

    // 5. Stomach ("胃袋") inflating like a rubber balloon from bottom edge
    this.stomach.draw(ctx, this.stats.moisture, this.isPouringTea, this.boilFrame);

    // 6. Throat cutaway tube connecting mouth seamlessly into stomach rim
    this.throat.draw(
      ctx,
      this.isPouringTea,
      this.stats.suffocation,
      this.boilFrame,
      this.stomach.topRimY
    );

    // 7. Tea pouring stream (above mouth into throat)
    if (this.isPouringTea) {
      this.drawTeaStream(ctx);
    }

    // 8a. Throat mochi tremble together with the boy's neck!
    for (const m of this.mochis) {
      if (m.state === 'throat') {
        drawMochiShape(ctx, m);
      }
    }

    ctx.restore();

    // 8b. Mid-air inhaling mochi (unshaken in the drawing space)
    for (const m of this.mochis) {
      if (m.state === 'falling') {
        drawMochiShape(ctx, m);
      }
    }

    // 9. Active drawing stroke, fixed Kinako banner, & "フードロス！" rejection popups
    this.drawCurrentStroke(ctx);
    this.drawKinakoBanner(ctx);
    this.drawFoodLossPopups(ctx);

    // 10. Tea button & moisture gauge (bottom-right)
    if (this.phase !== 'title') {
      this.drawTeaControls(ctx);
    }

    // 11. Header HUD (top)
    this.drawHeaderHUD(ctx);

    // 12. Title screen overlay (hand-drawn right on the notebook!)
    if (this.phase === 'title') {
      this.drawTitleOverlay(ctx);
    }

    // 13. Overtime banner
    if (this.phase === 'overtime') {
      this.drawOvertimeBanner(ctx);
    }

    ctx.restore();
  }

  private drawPlayfieldGuides(ctx: CanvasRenderingContext2D): void {
    ctx.save();

    // Hand-drawn wooden-framed artist's canvas for the upper drawing area!
    const canvasX = 10;
    const canvasY = this.drawZoneTopY + 4;
    const canvasW = VIRTUAL_WIDTH - 20;
    const canvasH = this.drawZoneBottomY - canvasY;
    drawArtistCanvasFrame(ctx, canvasX, canvasY, canvasW, canvasH, this.boilFrame);

    // Mouth width alignment brackets ("口の広さ" visual cue right at bottom of canvas!)
    const { mouthLeftX, mouthRightX, mouthCenterX } = BOY_LAYOUT;
    ctx.strokeStyle = 'rgba(180, 75, 60, 0.38)';
    ctx.lineWidth = 1.5;
    ctx.setLineDash([4, 5]);
    ctx.beginPath();
    ctx.moveTo(mouthLeftX, this.drawZoneBottomY - 26);
    ctx.lineTo(mouthLeftX, BOY_LAYOUT.mouthEntryY + 4);
    ctx.moveTo(mouthRightX, this.drawZoneBottomY - 26);
    ctx.lineTo(mouthRightX, BOY_LAYOUT.mouthEntryY + 4);
    ctx.stroke();
    ctx.setLineDash([]);

    // Subtle hand-drawn hint inside the artist's canvas during early play
    if (this.phase === 'playing' && this.stats.eatenCount + this.stats.wasteCount < 2) {
      ctx.font = '14px Yomogi, sans-serif';
      ctx.fillStyle = 'rgba(110, 95, 80, 0.72)';
      ctx.textAlign = 'center';
      ctx.fillText('キャンバスにぐるぐる餅を描こう！', VIRTUAL_WIDTH / 2, this.drawZoneBottomY - 126);
      ctx.font = '11px Yomogi, sans-serif';
      ctx.fillStyle = 'rgba(180, 75, 60, 0.72)';
      ctx.fillText('← この幅より大きいとフードロス →', mouthCenterX, this.drawZoneBottomY - 14);
    }

    // TV variety-show style deadpan safety telop at top-right of canvas!
    if (this.phase === 'playing' || this.phase === 'overtime') {
      const telopX = VIRTUAL_WIDTH - 22;
      const telopY = this.drawZoneTopY + 26;
      ctx.font = '11px Yomogi, sans-serif';
      ctx.textAlign = 'right';
      ctx.lineWidth = 3;
      ctx.strokeStyle = 'rgba(255, 253, 247, 0.9)';
      ctx.strokeText('※絶対にマネしないでください', telopX, telopY);
      ctx.fillStyle = 'rgba(155, 42, 34, 0.85)';
      ctx.fillText('※絶対にマネしないでください', telopX, telopY);
    }

    ctx.restore();
  }

  /**
   * Kirby-style curving wind streamlines converging into the boy's wide-open mouth!
   */
  private drawSuctionWind(ctx: CanvasRenderingContext2D): void {
    if (this.phase === 'result') return;

    const mouthX = BOY_LAYOUT.mouthCenterX + 4;
    const mouthY = BOY_LAYOUT.mouthEntryY + 22;
    const isActive = this.phase === 'playing' || this.phase === 'overtime';
    // Slightly calmer wind on Title screen, vigorous Kirby-style inhale during gameplay
    const speed = isActive ? 1.05 : 0.55;
    const baseAlpha = isActive ? 0.52 : 0.28;

    // 9 curved Bezier wind lanes fanning across the entire upper drawing area into the mouth
    const topRef = this.drawZoneTopY + 12;
    const lanes: Array<{
      sx: number;
      sy: number;
      cx: number;
      cy: number;
      ex: number;
      ey: number;
      phase: number;
      width: number;
    }> = [
      { sx: 14, sy: 215, cx: 48, cy: 278, ex: mouthX - 24, ey: mouthY + 2, phase: 0.0, width: 1.8 },
      { sx: 22, sy: 130, cx: 74, cy: 235, ex: mouthX - 18, ey: mouthY, phase: 0.35, width: 2.1 },
      { sx: 70, sy: topRef + 6, cx: 95, cy: 195, ex: mouthX - 11, ey: mouthY - 2, phase: 0.72, width: 1.9 },
      { sx: 136, sy: topRef, cx: 138, cy: 185, ex: mouthX - 2, ey: mouthY - 3, phase: 0.18, width: 2.2 },
      { sx: 205, sy: topRef + 8, cx: 175, cy: 198, ex: mouthX + 7, ey: mouthY - 2, phase: 0.54, width: 2.0 },
      { sx: 272, sy: topRef + 28, cx: 218, cy: 224, ex: mouthX + 14, ey: mouthY, phase: 0.88, width: 2.1 },
      { sx: 334, sy: 122, cx: 258, cy: 248, ex: mouthX + 20, ey: mouthY + 2, phase: 0.27, width: 1.9 },
      { sx: 348, sy: 196, cx: 268, cy: 274, ex: mouthX + 25, ey: mouthY + 4, phase: 0.63, width: 1.7 },
      { sx: 312, sy: 256, cx: 246, cy: 292, ex: mouthX + 26, ey: mouthY + 6, phase: 0.44, width: 1.6 },
    ];

    const evalQuad = (
      sx: number,
      sy: number,
      cx: number,
      cy: number,
      ex: number,
      ey: number,
      t: number
    ): Vec2 => {
      const omt = 1 - t;
      return {
        x: omt * omt * sx + 2 * omt * t * cx + t * t * ex,
        y: omt * omt * sy + 2 * omt * t * cy + t * t * ey,
      };
    };

    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    for (let i = 0; i < lanes.length; i++) {
      const L = lanes[i];

      // Draw 2 animated wind streaks per lane rushing toward the mouth
      for (let k = 0; k < 2; k++) {
        const rawT = (this.elapsedTime * speed + L.phase + k * 0.5) % 1;
        // Accelerate into the mouth (ease-in) so streaks rush faster near the mouth!
        const headT = Math.min(1, Math.pow(rawT, 1.35));
        const tailLen = 0.22 + headT * 0.14;
        const tailT = Math.max(0, headT - tailLen);
        if (headT - tailT < 0.03) continue;

        // Smooth fade in at start and fade out right as it enters the mouth
        const fadeIn = Math.min(1, rawT * 4.5);
        const fadeOut = Math.min(1, (1 - rawT) * 5.0);
        const alpha = baseAlpha * fadeIn * fadeOut;
        if (alpha <= 0.02) continue;

        ctx.strokeStyle = `rgba(88, 128, 166, ${alpha.toFixed(3)})`;
        ctx.lineWidth = L.width * (0.75 + (1 - headT) * 0.45);

        ctx.beginPath();
        const steps = 8;
        for (let s = 0; s <= steps; s++) {
          const t = tailT + ((headT - tailT) * s) / steps;
          const pt = evalQuad(L.sx, L.sy, L.cx, L.cy, L.ex, L.ey, t);
          const wobble = hashSigned(this.boilFrame * 13 + i * 31 + k * 17 + s) * 1.1;
          const px = pt.x + wobble;
          const py = pt.y + wobble * 0.6;
          if (s === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.stroke();
      }
    }

    // Little Kirby-style floating air curl/puff flecks spiraling inward near the mouth
    if (isActive) {
      for (let p = 0; p < 4; p++) {
        const rawT = (this.elapsedTime * 0.9 + p * 0.25) % 1;
        const t = Math.pow(rawT, 1.4);
        const lane = lanes[(p * 2 + 1) % lanes.length];
        const pt = evalQuad(lane.sx, lane.sy, lane.cx, lane.cy, lane.ex, lane.ey, t);
        const alpha = 0.42 * Math.min(1, rawT * 4) * Math.min(1, (1 - rawT) * 4);
        const r = (1 - t * 0.55) * 4.5;
        ctx.strokeStyle = `rgba(92, 134, 172, ${alpha.toFixed(3)})`;
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, r, this.elapsedTime * 6 + p, this.elapsedTime * 6 + p + Math.PI * 1.35);
        ctx.stroke();
      }
    }

    ctx.restore();
  }

  /**
   * Renders punchy hand-drawn "フードロス！" rejection callouts when an oversized mochi is rejected.
   */
  private drawFoodLossPopups(ctx: CanvasRenderingContext2D): void {
    if (this.foodLossPopups.length === 0) return;

    ctx.save();
    for (const pop of this.foodLossPopups) {
      const progress = pop.age / pop.duration;
      // Elastic punch-in scale (pops big immediately, settles to 1.0)
      let scale = 1.0;
      if (progress < 0.14) {
        scale = 0.45 + (progress / 0.14) * 0.78;
      } else if (progress < 0.28) {
        scale = 1.23 - ((progress - 0.14) / 0.14) * 0.23;
      }
      const alpha = progress > 0.65 ? Math.max(0, 1 - (progress - 0.65) / 0.35) : 1;

      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.translate(pop.x, pop.y);
      ctx.rotate(pop.tilt);
      ctx.scale(scale, scale);

      // Brief sketchy impact burst lines in the first 0.28s
      if (progress < 0.28) {
        ctx.strokeStyle = '#d62828';
        ctx.lineWidth = 2.2;
        ctx.lineCap = 'round';
        for (let r = 0; r < 6; r++) {
          const ang = (r / 6) * Math.PI * 2 + 0.3;
          const r1 = 44 + progress * 24;
          const r2 = 56 + progress * 42;
          ctx.beginPath();
          ctx.moveTo(Math.cos(ang) * r1, Math.sin(ang) * r1 * 0.55);
          ctx.lineTo(Math.cos(ang) * r2, Math.sin(ang) * r2 * 0.55);
          ctx.stroke();
        }
      }

      // Sketchy tilted stamp badge background
      ctx.fillStyle = '#fff5f2';
      traceSketchRect(ctx, -64, -20, 128, 36, pop.seed, 1.4);
      ctx.fill();
      ctx.strokeStyle = '#1a1816';
      ctx.lineWidth = 2.6;
      ctx.stroke();

      // Red "フードロス！" text (regular Yomogi, no faux-bold)
      ctx.font = '21px Yomogi, sans-serif';
      ctx.textAlign = 'center';
      ctx.lineWidth = 3.5;
      ctx.strokeStyle = '#ffffff';
      ctx.strokeText('フードロス！', 0, 5);
      ctx.fillStyle = '#d62828';
      ctx.fillText('フードロス！', 0, 5);

      ctx.restore();
    }
    ctx.restore();
  }

  private drawTeaStream(ctx: CanvasRenderingContext2D): void {
    const cx = BOY_LAYOUT.mouthCenterX + 6;
    ctx.save();
    ctx.strokeStyle = 'rgba(78, 166, 62, 0.82)';
    ctx.lineCap = 'round';

    for (let i = -2; i <= 2; i++) {
      ctx.lineWidth = i === 0 ? 4.5 : 2.2;
      ctx.beginPath();
      const startX = cx + i * 5;
      ctx.moveTo(startX, this.drawZoneTopY + 12);
      for (let y = this.drawZoneTopY + 32; y <= BOY_LAYOUT.throatTopY + 4; y += 22) {
        const wave =
          Math.sin(y * 0.08 - this.elapsedTime * 22 + i) * 3.5 +
          hashSigned(this.boilFrame * 11 + y + i) * 1.2;
        ctx.lineTo(startX + wave, y);
      }
      ctx.stroke();
    }

    // Little splash arcs at mouth
    ctx.strokeStyle = 'rgba(92, 180, 74, 0.75)';
    ctx.lineWidth = 2;
    const my = BOY_LAYOUT.mouthEntryY + 8;
    sketchLine(ctx, cx - 14, my, cx - 24, my - 10, this.boilFrame + 1, 1.5, 3);
    sketchLine(ctx, cx + 14, my, cx + 25, my - 9, this.boilFrame + 2, 1.5, 3);

    ctx.restore();
  }

  private drawCurrentStroke(ctx: CanvasRenderingContext2D): void {
    if (this.currentStroke.length < 2) return;
    ctx.save();
    ctx.strokeStyle = this.currentStrokeKinako ? '#c98a2c' : '#1a1816';
    ctx.lineWidth = 3.2;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    ctx.beginPath();
    ctx.moveTo(this.currentStroke[0].x, this.currentStroke[0].y);
    for (let i = 1; i < this.currentStroke.length; i++) {
      ctx.lineTo(this.currentStroke[i].x, this.currentStroke[i].y);
    }
    ctx.stroke();
    ctx.restore();
  }

  /**
   * Fixed, unmistakable Kinako alert positioned at the top ~1/4 of the artist's canvas
   * so it is never hidden beneath the player's finger!
   */
  private drawKinakoBanner(ctx: CanvasRenderingContext2D): void {
    if (this.phase !== 'playing') return;
    if (!this.currentStrokeKinako && this.kinakoBannerTimer <= 0) return;

    const canvasInnerTop = this.drawZoneTopY + 12;
    const canvasInnerBottom = this.drawZoneBottomY - 8;
    const bannerY = canvasInnerTop + (canvasInnerBottom - canvasInnerTop) * 0.22;
    const bannerW = 266;
    const bannerH = 38;
    const bannerX = (VIRTUAL_WIDTH - bannerW) * 0.5;

    const alpha = this.currentStrokeKinako
      ? 1
      : Math.min(1, this.kinakoBannerTimer / 0.25);

    ctx.save();
    ctx.globalAlpha = alpha;

    // Warm ochre hand-drawn banner card
    ctx.fillStyle = '#fff3d4';
    traceSketchRect(ctx, bannerX, bannerY - bannerH * 0.5, bannerW, bannerH, this.boilFrame + 145, 1.4);
    ctx.fill();
    ctx.strokeStyle = '#b56e12';
    ctx.lineWidth = 2.4;
    ctx.stroke();

    // Decorative kinako powder dots on left & right inside banner
    ctx.fillStyle = '#c98a2c';
    for (const dx of [-114, -106, 106, 114]) {
      ctx.beginPath();
      ctx.arc(VIRTUAL_WIDTH * 0.5 + dx, bannerY - 4, 2.2, 0, Math.PI * 2);
      ctx.arc(VIRTUAL_WIDTH * 0.5 + dx * 0.96, bannerY + 6, 1.8, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.font = '15px Yomogi, sans-serif';
    ctx.fillStyle = '#8f5208';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('きなこ餅！（2倍・詰まり注意）', VIRTUAL_WIDTH * 0.5, bannerY + 1);
    ctx.restore();
  }

  private drawTeaControls(ctx: CanvasRenderingContext2D): void {
    const pressed = this.isPouringTea;
    const urgent =
      (this.phase === 'playing' || this.phase === 'overtime') &&
      this.isThroatChoking &&
      !pressed;

    const pulse = urgent ? Math.sin(this.elapsedTime * 14) : 0;
    const urgentScale = urgent ? 1 + pulse * 0.065 : 1;
    const urgentWobbleX = urgent ? Math.sin(this.elapsedTime * 34) * 1.4 : 0;
    const urgentWobbleY = urgent ? Math.cos(this.elapsedTime * 29) * 1.0 : 0;

    const btnCx = TEA_BTN.x + TEA_BTN.w * 0.5;
    const btnCy = TEA_BTN.y + TEA_BTN.h * 0.5;

    ctx.save();

    // Draw the Tea button with optional urgent pulse & hand-drawn emphasis!
    ctx.save();
    ctx.translate(btnCx + urgentWobbleX, btnCy + urgentWobbleY);
    ctx.scale(urgentScale, urgentScale);
    const bx = -TEA_BTN.w * 0.5 + (pressed ? 2 : 0);
    const by = -TEA_BTN.h * 0.5 + (pressed ? 2 : 0);

    // Radiating hand-drawn emphasis ticks + glowing ring when throat is clogged!
    if (urgent) {
      const ringAlpha = 0.55 + Math.abs(pulse) * 0.4;
      ctx.save();
      ctx.strokeStyle = `rgba(217, 67, 67, ${ringAlpha.toFixed(2)})`;
      ctx.lineWidth = 3;
      traceSketchRect(
        ctx,
        bx - 6,
        by - 6,
        TEA_BTN.w + 12,
        TEA_BTN.h + 12,
        this.boilFrame + 55,
        1.6
      );
      ctx.stroke();

      // Little hand-drawn comic emphasis lines around top & left edges
      ctx.lineWidth = 2.4;
      ctx.lineCap = 'round';
      const rayExtend = Math.abs(pulse) * 5;
      const rays: Array<[number, number, number, number]> = [
        [bx - 8, by + 18, bx - 17 - rayExtend, by + 14],
        [bx - 9, by + 46, bx - 19 - rayExtend, by + 46],
        [bx - 8, by + 74, bx - 17 - rayExtend, by + 78],
        [bx + 18, by - 8, bx + 14, by - 16 - rayExtend],
        [bx + TEA_BTN.w - 18, by - 8, bx + TEA_BTN.w - 14, by - 16 - rayExtend],
      ];
      for (const [x1, y1, x2, y2] of rays) {
        ctx.beginPath();
        ctx.moveTo(x1, y1);
        ctx.lineTo(x2, y2);
        ctx.stroke();
      }
      ctx.restore();
    }

    // Button drop shadow (hand-drawn offset)
    if (!pressed) {
      ctx.fillStyle = urgent ? '#c62828' : '#1a1816';
      traceSketchRect(ctx, bx + 3, by + 4, TEA_BTN.w, TEA_BTN.h, this.boilFrame + 51, 1.2);
      ctx.fill();
    }

    // Button body (flashes warm alert cream/bright green when clogged)
    ctx.fillStyle = pressed
      ? '#bfe6b3'
      : urgent
        ? pulse > 0
          ? '#fff0b3'
          : '#c8f0b8'
        : '#e4f5dc';
    traceSketchRect(ctx, bx, by, TEA_BTN.w, TEA_BTN.h, this.boilFrame + 50, 1.3);
    ctx.fill();
    ctx.strokeStyle = urgent ? '#c62828' : '#1a1816';
    ctx.lineWidth = urgent ? 3.2 : 2.6;
    ctx.stroke();

    // Cute hand-drawn teacup ("湯呑み") icon inside button
    const cupCx = bx + TEA_BTN.w * 0.5;
    const cupY = by + 26;
    ctx.fillStyle = '#73b864';
    ctx.fillRect(cupCx - 14, cupY + 4, 28, 12);
    ctx.strokeStyle = '#1a1816';
    ctx.lineWidth = 2.2;
    traceSketchRect(ctx, cupCx - 15, cupY, 30, 22, this.boilFrame + 60, 0.9);
    ctx.stroke();
    // Steam squiggles
    sketchLine(ctx, cupCx - 6, cupY - 4, cupCx - 8, cupY - 13, this.boilFrame + 61, 1.2, 3);
    sketchLine(ctx, cupCx + 5, cupY - 4, cupCx + 7, cupY - 14, this.boilFrame + 62, 1.2, 3);

    // Label
    ctx.fillStyle = urgent ? '#a81e1e' : '#1a1816';
    ctx.textAlign = 'center';
    ctx.font = '18px Yomogi, sans-serif';
    ctx.fillText('お茶', cupCx, by + 68);
    ctx.font = '11px Yomogi, sans-serif';
    ctx.fillStyle = urgent ? '#c62828' : '#386b2c';
    ctx.fillText(
      pressed ? 'ジャバジャバ！' : urgent ? '今すぐ長押し！' : '長押しで注ぐ',
      cupCx,
      by + 84
    );

    ctx.restore();

    // Bouncing hand-drawn alert tag right above the Tea button when choking!
    if (urgent) {
      const tagW = 84;
      const tagH = 22;
      const tagX = btnCx - tagW * 0.5;
      const tagY = TEA_BTN.y - 34 + Math.abs(pulse) * -3.5;

      ctx.fillStyle = '#fff5e6';
      traceSketchRect(ctx, tagX, tagY, tagW, tagH, this.boilFrame + 58, 0.9);
      ctx.fill();
      ctx.strokeStyle = '#c62828';
      ctx.lineWidth = 2;
      ctx.stroke();

      ctx.font = '12px Yomogi, sans-serif';
      ctx.fillStyle = '#c62828';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('詰まったよ！', btnCx, tagY + tagH * 0.5 + 1);
      ctx.textBaseline = 'alphabetic';
    }

    // Vertical Moisture ("水分 / タプタプ") Gauge
    const gx = MOISTURE_GAUGE.x;
    const gy = MOISTURE_GAUGE.y;
    const gw = MOISTURE_GAUGE.w;
    const gh = MOISTURE_GAUGE.h;

    ctx.fillStyle = '#ffffff';
    traceSketchRect(ctx, gx, gy, gw, gh, this.boilFrame + 70, 1.0);
    ctx.fill();

    const fillH = (this.stats.moisture / 100) * (gh - 4);
    if (fillH > 0) {
      ctx.fillStyle = this.stats.moisture > 75 ? '#d9534f' : '#6cb85b';
      ctx.fillRect(gx + 2, gy + gh - 2 - fillH, gw - 4, fillH);
    }

    ctx.strokeStyle = '#1a1816';
    ctx.lineWidth = 2.2;
    traceSketchRect(ctx, gx, gy, gw, gh, this.boilFrame + 70, 1.0);
    ctx.stroke();

    ctx.fillStyle = this.stats.moisture > 75 ? '#c62828' : '#1a1816';
    ctx.font = '11px Yomogi, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('水分', gx + gw / 2, gy - 5);

    ctx.restore();
  }

  private drawHeaderHUD(ctx: CanvasRenderingContext2D): void {
    const y0 = this.headerTopY;
    ctx.save();

    // Slightly opaque paper strip at top with sketchy bottom rule
    ctx.fillStyle = 'rgba(253, 251, 247, 0.94)';
    ctx.fillRect(0, y0, VIRTUAL_WIDTH, 66);
    ctx.strokeStyle = '#1a1816';
    ctx.lineWidth = 2;
    sketchLine(ctx, 6, y0 + 64, VIRTUAL_WIDTH - 6, y0 + 64, this.boilFrame + 80, 1.1, 10);

    // 1. Time left (top-left)
    ctx.textAlign = 'left';
    if (this.phase === 'overtime') {
      ctx.fillStyle = '#c62828';
      ctx.font = '17px Yomogi, sans-serif';
      ctx.fillText('ロスタイム!', 10, y0 + 25);
    } else {
      ctx.fillStyle = this.stats.timeLeft <= 5 ? '#c62828' : '#1a1816';
      ctx.font = '21px Yomogi, sans-serif';
      ctx.fillText(`${this.stats.timeLeft.toFixed(1)}s`, 10, y0 + 26);
    }

    // 2. Calories (center-top)
    ctx.textAlign = 'center';
    ctx.fillStyle = '#1a1816';
    ctx.font = '20px Yomogi, sans-serif';
    ctx.fillText(`${Math.round(this.stats.eatenKcal)} kcal`, 164, y0 + 26);

    // 3. Waste count (right-top, shakes briefly on フードロス！)
    const wasteShake =
      this.wasteShakeTimer > 0 ? Math.sin(this.elapsedTime * 65) * 3 : 0;
    ctx.textAlign = 'right';
    ctx.fillStyle =
      this.wasteShakeTimer > 0
        ? '#d62828'
        : this.stats.wasteCount > 0
          ? '#a84422'
          : '#444';
    ctx.font = '15px Yomogi, sans-serif';
    ctx.fillText(`廃棄:${this.stats.wasteCount}`, 314 + wasteShake, y0 + 25);

    // Mute toggle icon button (far top-right)
    const mx = MUTE_BTN.x;
    const my = y0 + MUTE_BTN.y;
    ctx.strokeStyle = '#1a1816';
    ctx.lineWidth = 1.6;
    traceSketchRect(ctx, mx, my, MUTE_BTN.w, MUTE_BTN.h, 88, 0.7);
    ctx.stroke();
    ctx.textAlign = 'center';
    ctx.font = '13px sans-serif';
    ctx.fillStyle = '#1a1816';
    ctx.fillText(this.sfx.muted ? '🔇' : '🔊', mx + MUTE_BTN.w / 2, my + 18);

    // 4. Suffocation gauge ("息苦しさゲージ %") along bottom of header
    const barX = 76;
    const barY = y0 + 38;
    const barW = 226;
    const barH = 16;
    const shake =
      this.stats.suffocation > 65
        ? Math.sin(this.elapsedTime * 45) * 2.2
        : 0;

    ctx.textAlign = 'left';
    ctx.font = '13px Yomogi, sans-serif';
    ctx.fillStyle = this.stats.suffocation > 60 ? '#c62828' : '#1a1816';
    ctx.fillText('息苦しさ', 10, barY + 13);

    ctx.fillStyle = '#ffffff';
    traceSketchRect(ctx, barX + shake, barY, barW, barH, this.boilFrame + 91, 0.9);
    ctx.fill();

    const pct = this.stats.suffocation / 100;
    if (pct > 0) {
      ctx.fillStyle =
        pct < 0.45 ? '#f5b041' : pct < 0.75 ? '#e74c3c' : '#8e44ad';
      ctx.fillRect(barX + shake + 2, barY + 2, (barW - 4) * pct, barH - 4);
    }

    ctx.strokeStyle = '#1a1816';
    ctx.lineWidth = 2;
    traceSketchRect(ctx, barX + shake, barY, barW, barH, this.boilFrame + 91, 0.9);
    ctx.stroke();

    ctx.textAlign = 'right';
    ctx.font = '14px Yomogi, sans-serif';
    ctx.fillStyle = this.stats.suffocation > 60 ? '#8e44ad' : '#1a1816';
    ctx.fillText(`${Math.round(this.stats.suffocation)}%`, VIRTUAL_WIDTH - 10, barY + 13);

    ctx.restore();
  }

  private drawTitleOverlay(ctx: CanvasRenderingContext2D): void {
    ctx.save();

    // Hand-drawn title card sitting cleanly inside the artist's canvas above the boy!
    ctx.fillStyle = 'rgba(255, 253, 247, 0.92)';
    traceSketchRect(ctx, 28, 86, VIRTUAL_WIDTH - 56, 184, this.boilFrame + 101, 2.0);
    ctx.fill();
    ctx.strokeStyle = '#1a1816';
    ctx.lineWidth = 2.6;
    ctx.stroke();

    // Hand-drawn title (regular Yomogi)
    ctx.textAlign = 'center';
    ctx.fillStyle = '#1a1816';
    ctx.font = '36px Yomogi, sans-serif';
    ctx.fillText('絵に描いた餅', VIRTUAL_WIDTH / 2, 130);

    ctx.font = '13px Yomogi, sans-serif';
    ctx.fillStyle = '#555';
    ctx.fillText('ぐるぐる餅を描いて 30秒で食べまくれ！', VIRTUAL_WIDTH / 2, 154);
    ctx.fillText('詰まったら【お茶】長押し！（飲みすぎ注意）', VIRTUAL_WIDTH / 2, 174);

    // Big sketchy "はじめる！" button
    ctx.fillStyle = '#1a1816';
    traceSketchRect(
      ctx,
      START_BTN.x + 3,
      START_BTN.y + 4,
      START_BTN.w,
      START_BTN.h,
      this.boilFrame + 111,
      1.5
    );
    ctx.fill();

    ctx.fillStyle = '#ffd97d';
    traceSketchRect(
      ctx,
      START_BTN.x,
      START_BTN.y,
      START_BTN.w,
      START_BTN.h,
      this.boilFrame + 110,
      1.6
    );
    ctx.fill();
    ctx.strokeStyle = '#1a1816';
    ctx.lineWidth = 2.6;
    ctx.stroke();

    ctx.fillStyle = '#1a1816';
    ctx.font = '24px Yomogi, sans-serif';
    ctx.fillText('はじめる！', VIRTUAL_WIDTH / 2, START_BTN.y + 36);

    // Cute doodle speech bubble near the boy's open mouth (supports 1 or 2 lines!)
    this.drawSpeechBubble(ctx, this.titleBubbleText, 272, 488, this.boilFrame + 120);

    // Hand-drawn refresh icon button right below the speech bubble!
    const rx = BUBBLE_REFRESH_BTN.cx;
    const ry = BUBBLE_REFRESH_BTN.cy;
    const rr = BUBBLE_REFRESH_BTN.r;

    ctx.save();
    // Subtle sketchy drop shadow
    ctx.fillStyle = '#1a1816';
    traceSketchEllipse(ctx, rx + 1.5, ry + 2, rr, rr, this.boilFrame + 125, 0.8, 14);
    ctx.fill();

    // Circular button fill & border
    ctx.fillStyle = '#fffdf7';
    traceSketchEllipse(ctx, rx, ry, rr, rr, this.boilFrame + 124, 0.8, 14);
    ctx.fill();
    ctx.strokeStyle = '#1a1816';
    ctx.lineWidth = 2;
    ctx.stroke();

    // Hand-drawn circular refresh arrow (spins when tapped!)
    ctx.translate(rx, ry);
    ctx.rotate(-this.bubbleRefreshSpin);
    ctx.strokeStyle = '#1a1816';
    ctx.lineWidth = 2.1;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.arc(0, 0, 7.2, -Math.PI * 0.75, Math.PI * 0.85);
    ctx.stroke();

    // Arrowhead at the end of the arc (-0.75 * PI)
    const tipA = -Math.PI * 0.75;
    const tipX = Math.cos(tipA) * 7.2;
    const tipY = Math.sin(tipA) * 7.2;
    ctx.beginPath();
    ctx.moveTo(tipX - 0.5, tipY - 4.2);
    ctx.lineTo(tipX, tipY);
    ctx.lineTo(tipX + 4.4, tipY + 0.5);
    ctx.stroke();
    ctx.restore();

    ctx.restore();
  }

  /**
   * Reusable hand-drawn speech bubble supporting 1 or 2 lines (\n) with auto-sizing.
   */
  private drawSpeechBubble(
    ctx: CanvasRenderingContext2D,
    text: string,
    preferredCx: number,
    cy: number,
    seed: number
  ): void {
    const lines = text.split('\n');
    ctx.save();
    ctx.font = '14px Yomogi, sans-serif';
    const maxLineW = Math.max(...lines.map((line) => ctx.measureText(line).width));
    const bubbleRx = Math.max(56, Math.min(84, maxLineW * 0.5 + 18));
    const bubbleRy = lines.length > 1 ? 32 : 25;
    const bubbleCx = Math.min(VIRTUAL_WIDTH - bubbleRx - 8, preferredCx);

    ctx.fillStyle = '#ffffff';
    traceSketchEllipse(ctx, bubbleCx, cy, bubbleRx, bubbleRy, seed, 1.4, 20);
    ctx.fill();
    ctx.strokeStyle = '#1a1816';
    ctx.lineWidth = 2;
    ctx.stroke();

    ctx.fillStyle = '#1a1816';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const lineH = 18;
    const startY = cy - ((lines.length - 1) * lineH) * 0.5;
    lines.forEach((line, idx) => {
      ctx.fillText(line, bubbleCx, startY + idx * lineH);
    });
    ctx.restore();
  }

  private drawOvertimeBanner(ctx: CanvasRenderingContext2D): void {
    ctx.save();
    ctx.fillStyle = 'rgba(255, 244, 214, 0.94)';
    traceSketchRect(ctx, 48, 128, VIRTUAL_WIDTH - 96, 56, this.boilFrame + 130, 1.8);
    ctx.fill();
    ctx.strokeStyle = '#c62828';
    ctx.lineWidth = 2.6;
    ctx.stroke();

    ctx.textAlign = 'center';
    ctx.fillStyle = '#c62828';
    ctx.font = '20px Yomogi, sans-serif';
    ctx.fillText('飲み込みロスタイム！', VIRTUAL_WIDTH / 2, 154);
    ctx.font = '13px Yomogi, sans-serif';
    ctx.fillStyle = '#444';
    ctx.fillText('落ち切ればクリア！お茶で押し込め！', VIRTUAL_WIDTH / 2, 174);
    ctx.restore();
  }
}
