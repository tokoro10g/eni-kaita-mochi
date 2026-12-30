import type { EndReason } from './types';
import { drawNotebookPaper, traceSketchRect } from './sketchDraw';

export interface ResultShareData {
  score: number;
  eatenKcal: number;
  eatenCount: number;
  wasteCount: number;
  suffocation: number;
  moisture: number;
  timeLeft: number;
  wasOvertime: boolean;
  endReason: EndReason;
  boyComment: string;
}

const END_COMMENTS: Record<EndReason, string[]> = {
  clear: [
    'まだ食べられるよ',
    'これで冬を越せるよ',
    '本物だったらなー',
    'おかわり！',
    '餅は飲み物\n※違います',
  ],
  suffocation: [
    'かめばよかったかも',
    '背中たたいて',
    'ニュースに\nなっちゃう',
    'お茶って右下に\nあるらしいよ',
    '水分の大切さを\n学びました',
  ],
  waterlogged: [
    '茶柱たってるかも',
    'お茶いる？\n出せるよ？',
    'トイレ行ってくるね',
    'お茶漬けじゃ\nないんだから',
    'カロリー不足です',
  ],
};

export function pickBoyEndComment(reason: EndReason): string {
  const list = END_COMMENTS[reason];
  return list[Math.floor(Math.random() * list.length)];
}

const OFFICIAL_PSA_LINES = [
  '【食品による窒息事故防止に関するお願い】',
  '本物の餅はあらかじめ小さく切り、お茶や汁物等で喉を潤してから',
  'ゆっくりとよく噛んでお召し上がりください。吸引・丸呑みは大変危険です。',
  '万一喉に詰まった際は速やかに119番通報および背部叩打法等の応急処置を。',
];

/**
 * Collects all characters that may appear on Canvas / Result Image so Google Fonts
 * unicode-range subsets for Yomogi can be preloaded and guaranteed ready before fillText().
 */
export const YOMOGI_RESULT_BASE_CHARS =
  '絵に描いた餅タイムアップ完食窒息しましたタプタプで強制終了息苦しさ水分ゲージ残り時間ロスタイム食べた餅個廃棄記録ただし絵なので実質0123456789.%kcals()（）※：／…！？' +
  OFFICIAL_PSA_LINES.join('') +
  Object.values(END_COMMENTS).flat().join('');

/**
 * Ensures every Google Fonts unicode-range subset of Yomogi needed for `text`
 * is fully loaded before drawing onto an offscreen/main Canvas.
 */
export async function ensureYomogiLoaded(text: string, timeoutMs = 1500): Promise<void> {
  if (typeof document === 'undefined' || !('fonts' in document)) return;
  try {
    const loadPromise = (async () => {
      // Wait for external Google Fonts stylesheet @font-face rules to register first
      await document.fonts.ready;
      await document.fonts.load('24px "Yomogi"', text);
    })();
    const timeoutPromise = new Promise<void>((resolve) => {
      window.setTimeout(resolve, timeoutMs);
    });
    await Promise.race([loadPromise, timeoutPromise]);
  } catch {
    // Ignore font loading failures when offline
  }
}

export function getEndReasonLabel(reason: EndReason): {
  title: string;
  shareMsg: string;
} {
  switch (reason) {
    case 'clear':
      return {
        title: 'タイムアップ！完食！',
        shareMsg: '完食クリア！',
      };
    case 'suffocation':
      return {
        title: '窒息しました…',
        shareMsg: '餅を詰まらせて窒息…',
      };
    case 'waterlogged':
      return {
        title: 'タプタプで強制終了！',
        shareMsg: 'お茶の飲みすぎでタプタプ終了…',
      };
  }
}

const PUBLIC_GAME_URL = 'https://tokoro10g.github.io/eni-kaita-mochi/';

export function buildShareText(data: ResultShareData): string {
  const { shareMsg } = getEndReasonLabel(data.endReason);
  return `【絵に描いた餅】記録：${data.score} kcal / 食べた餅：${data.eatenCount}個 / フードロス：${data.wasteCount}個 / 結果：${shareMsg} #絵に描いた餅\n${PUBLIC_GAME_URL}`;
}

export async function dataUrlToPngBlob(dataUrl: string): Promise<Blob> {
  const res = await fetch(dataUrl);
  return res.blob();
}

/**
 * Draws a compact hand-drawn horizontal gauge for the landscape result card.
 */
function drawResultGauge(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  label: string,
  value: number,
  fillColor: string,
  valueColor: string,
  seed: number
): void {
  const clamped = Math.max(0, Math.min(100, value));
  ctx.save();

  ctx.font = '21px Yomogi, sans-serif';
  ctx.fillStyle = '#1a1816';
  ctx.textAlign = 'left';
  ctx.fillText(label, x, y - 9);

  ctx.textAlign = 'right';
  ctx.fillStyle = valueColor;
  ctx.fillText(`${Math.round(clamped)}%`, x + w, y - 9);

  ctx.fillStyle = '#ffffff';
  traceSketchRect(ctx, x, y, w, h, seed, 1.3);
  ctx.fill();

  const innerW = ((w - 6) * clamped) / 100;
  if (innerW > 0) {
    ctx.fillStyle = fillColor;
    ctx.fillRect(x + 3, y + 3, innerW, h - 6);
  }

  ctx.strokeStyle = '#1a1816';
  ctx.lineWidth = 2.8;
  traceSketchRect(ctx, x, y, w, h, seed, 1.3);
  ctx.stroke();

  ctx.restore();
}

/**
 * Draws a tidy hand-drawn mini stat card (label on top, big value below).
 */
function drawMiniStatBox(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  label: string,
  value: string,
  subValue: string | null,
  valueColor: string,
  seed: number
): void {
  ctx.save();
  ctx.fillStyle = 'rgba(255, 255, 255, 0.84)';
  traceSketchRect(ctx, x, y, w, h, seed, 1.3);
  ctx.fill();
  ctx.strokeStyle = '#1a1816';
  ctx.lineWidth = 2.2;
  ctx.stroke();

  const cx = x + w * 0.5;
  ctx.textAlign = 'center';
  ctx.fillStyle = '#555';
  ctx.font = '18px Yomogi, sans-serif';
  ctx.fillText(label, cx, y + 28);

  ctx.fillStyle = valueColor;
  ctx.font = '30px Yomogi, sans-serif';
  ctx.fillText(value, cx, subValue ? y + 64 : y + 70);

  if (subValue) {
    ctx.fillStyle = '#c62828';
    ctx.font = '14px Yomogi, sans-serif';
    ctx.fillText(subValue, cx, y + 84);
  }
  ctx.restore();
}

/**
 * Generates a 16:9 landscape (1200x675) shareable PNG ideal for SNS timelines (X, Bluesky, LINE, etc.):
 * - Left: Large clean visual of the boy + mochi + throat + stomach + speech bubble
 * - Right: Title, score & punchline, suffocation & green moisture gauges, 3 stat boxes, and PSA
 */
export function generateResultImage(
  cleanSceneCanvas: HTMLCanvasElement,
  data: ResultShareData
): string {
  const W = 1200;
  const H = 675;
  const out = document.createElement('canvas');
  out.width = W;
  out.height = H;
  const ctx = out.getContext('2d')!;

  // Background sketchbook paper
  drawNotebookPaper(ctx, W, 0, H);

  // Outer sketchy frame
  ctx.strokeStyle = '#1a1816';
  ctx.lineWidth = 5;
  traceSketchRect(ctx, 18, 18, W - 36, H - 36, 42, 2.5);
  ctx.stroke();

  // --- LEFT COLUMN: HERO VISUAL (Boy + Mochi + Throat + Stomach + Speech Bubble) ---
  const snapH = 548;
  const aspect = cleanSceneCanvas.width / cleanSceneCanvas.height;
  const snapW = Math.round(snapH * aspect); // ~474px
  const snapX = 48;
  const snapY = Math.round((H - snapH) * 0.5); // 63

  ctx.save();
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(snapX - 6, snapY - 6, snapW + 12, snapH + 12);
  ctx.drawImage(cleanSceneCanvas, snapX, snapY, snapW, snapH);
  ctx.strokeStyle = '#1a1816';
  ctx.lineWidth = 4;
  traceSketchRect(ctx, snapX - 4, snapY - 4, snapW + 8, snapH + 8, 99, 1.8);
  ctx.stroke();

  // Masking-tape strip at top of photo frame
  ctx.fillStyle = 'rgba(240, 220, 150, 0.84)';
  ctx.save();
  ctx.translate(snapX + snapW * 0.5, snapY - 5);
  ctx.rotate(-0.035);
  ctx.fillRect(-52, -11, 104, 22);
  ctx.strokeStyle = 'rgba(80, 65, 40, 0.35)';
  ctx.lineWidth = 1.5;
  ctx.strokeRect(-52, -11, 104, 22);
  ctx.restore();
  ctx.restore();

  // --- RIGHT COLUMN: TITLE, SCORE, GAUGES, STATS & PSA ---
  const rightX = snapX + snapW + 38; // ~560
  const rightW = W - 46 - rightX; // ~594
  const rightCx = rightX + rightW * 0.5;

  const { title } = getEndReasonLabel(data.endReason);

  // Subtle game title header + HUGE dramatic outcome headline!
  ctx.textAlign = 'center';
  ctx.fillStyle = '#5a5248';
  ctx.font = '24px Yomogi, sans-serif';
  ctx.fillText('― 絵に描いた餅 ―', rightCx, 62);

  // Soft sketchy highlighter strip behind the big outcome punchline
  const badgeColor =
    data.endReason === 'clear'
      ? 'rgba(218, 245, 210, 0.85)'
      : data.endReason === 'waterlogged'
        ? 'rgba(216, 242, 214, 0.85)'
        : 'rgba(255, 224, 224, 0.88)';
  ctx.save();
  ctx.fillStyle = badgeColor;
  traceSketchRect(ctx, rightX + 12, 82, rightW - 24, 58, 148, 1.5);
  ctx.fill();
  ctx.restore();

  const titleFontSize = title.length <= 8 ? 54 : 46;
  const titleColor = data.endReason === 'clear' ? '#236e28' : '#c62828';
  ctx.save();
  ctx.font = `${titleFontSize}px Yomogi, sans-serif`;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  // Outer white paper halo
  ctx.lineWidth = 8;
  ctx.strokeStyle = 'rgba(255, 253, 247, 0.94)';
  ctx.strokeText(title, rightCx, 127);
  // Same-color rounded stroke for clean felt-tip marker boldness (no ugly faux-bold!)
  ctx.lineWidth = 2.6;
  ctx.strokeStyle = titleColor;
  ctx.strokeText(title, rightCx, 127);
  ctx.fillStyle = titleColor;
  ctx.fillText(title, rightCx, 127);
  ctx.restore();

  // Score Dashed Box
  const boxY = 152;
  const boxH = 128;
  ctx.save();
  ctx.fillStyle = 'rgba(255, 255, 255, 0.86)';
  traceSketchRect(ctx, rightX, boxY, rightW, boxH, 155, 1.6);
  ctx.fill();
  ctx.strokeStyle = '#1a1816';
  ctx.lineWidth = 2.6;
  ctx.setLineDash([8, 6]);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.restore();

  ctx.save();
  ctx.textAlign = 'center';
  ctx.font = '48px Yomogi, sans-serif';
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.lineWidth = 2.0;
  ctx.strokeStyle = '#1a1816';
  ctx.strokeText(`記録: ${data.score} kcal`, rightCx, boxY + 60);
  ctx.fillStyle = '#1a1816';
  ctx.fillText(`記録: ${data.score} kcal`, rightCx, boxY + 60);
  ctx.restore();

  ctx.textAlign = 'center';
  ctx.fillStyle = '#b84a14';
  ctx.font = '22px Yomogi, sans-serif';
  ctx.fillText('（※ただし絵なので、実質 0 kcal です）', rightCx, boxY + 104);

  // Side-by-side Horizontal Gauges (Suffocation + Green Moisture)
  const gaugeY = 326;
  const gaugeGap = 24;
  const gaugeW = Math.floor((rightW - gaugeGap) * 0.5);
  const suffColor =
    data.suffocation < 45
      ? '#f5b041'
      : data.suffocation < 75
        ? '#e74c3c'
        : '#8e44ad';
  const suffTextColor = data.suffocation >= 75 ? '#8e44ad' : '#333';
  const moistColor = '#6cb85b';
  const moistTextColor = '#2e6e24';

  drawResultGauge(
    ctx,
    rightX,
    gaugeY,
    gaugeW,
    24,
    '息苦しさ',
    data.suffocation,
    suffColor,
    suffTextColor,
    131
  );
  drawResultGauge(
    ctx,
    rightX + gaugeW + gaugeGap,
    gaugeY,
    gaugeW,
    24,
    '水分ゲージ',
    data.moisture,
    moistColor,
    moistTextColor,
    137
  );

  // 3 Mini Stat Boxes: Remaining Time / Eaten / Waste
  const statY = 374;
  const statH = 92;
  const statGap = 16;
  const statW = Math.floor((rightW - statGap * 2) / 3);

  drawMiniStatBox(
    ctx,
    rightX,
    statY,
    statW,
    statH,
    '残り時間',
    data.wasOvertime ? '0.0s' : `${data.timeLeft.toFixed(1)}s`,
    data.wasOvertime ? 'ロスタイム' : null,
    data.timeLeft <= 0 ? '#c62828' : '#1a1816',
    161
  );
  drawMiniStatBox(
    ctx,
    rightX + statW + statGap,
    statY,
    statW,
    statH,
    '食べた餅',
    `${data.eatenCount}個`,
    null,
    '#1a1816',
    162
  );
  drawMiniStatBox(
    ctx,
    rightX + (statW + statGap) * 2,
    statY,
    statW,
    statH,
    '廃棄',
    `${data.wasteCount}個`,
    null,
    data.wasteCount > 0 ? '#a84422' : '#1a1816',
    163
  );

  // Deadpan ultra-serious official-style choking prevention notice box!
  const psaY = 486;
  const psaH = 136;
  ctx.save();
  ctx.fillStyle = 'rgba(255, 250, 242, 0.92)';
  traceSketchRect(ctx, rightX, psaY, rightW, psaH, 175, 1.3);
  ctx.fill();
  ctx.strokeStyle = 'rgba(130, 52, 42, 0.72)';
  ctx.lineWidth = 2;
  ctx.stroke();

  ctx.textAlign = 'center';
  ctx.fillStyle = '#8a2b22';
  ctx.font = '18px Yomogi, sans-serif';
  ctx.fillText(OFFICIAL_PSA_LINES[0], rightCx, psaY + 30);

  ctx.fillStyle = '#443e38';
  ctx.font = '15px Yomogi, sans-serif';
  ctx.fillText(OFFICIAL_PSA_LINES[1], rightCx, psaY + 62);
  ctx.fillText(OFFICIAL_PSA_LINES[2], rightCx, psaY + 88);
  ctx.fillText(OFFICIAL_PSA_LINES[3], rightCx, psaY + 114);
  ctx.restore();

  return out.toDataURL('image/png');
}
