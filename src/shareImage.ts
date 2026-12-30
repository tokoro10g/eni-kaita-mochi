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
    'ニュースになっちゃう',
    'お茶って右下に\nあるらしいよ',
    '水分の大切さを\n学びました',
  ],
  waterlogged: [
    '茶柱たってるかも',
    'お茶いる？出せるよ？',
    'トイレ行ってくるね',
    'お茶漬けじゃないんだから',
    'カロリー不足です',
  ],
};

export function pickBoyEndComment(reason: EndReason): string {
  const list = END_COMMENTS[reason];
  return list[Math.floor(Math.random() * list.length)];
}

/**
 * Collects all characters that may appear on Canvas / Result Image so Google Fonts
 * unicode-range subsets for Yomogi can be preloaded and guaranteed ready before fillText().
 */
export const YOMOGI_RESULT_BASE_CHARS =
  '絵に描いた餅タイムアップ完食窒息しましたタプタプで強制終了息苦しさ水分ゲージ残り時間ロスタイム食べた餅個廃棄記録ただし絵なので実質本物の餅はよく噛んで食べましょう0123456789.%kcals()（）※：／…！？' +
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
  return `【絵に描いた餅】記録：${data.score} kcal（※絵なので実質0kcal） / フードロス：${data.wasteCount}個 / 結果：${shareMsg} #絵に描いた餅\n${PUBLIC_GAME_URL}`;
}

export async function dataUrlToPngBlob(dataUrl: string): Promise<Blob> {
  const res = await fetch(dataUrl);
  return res.blob();
}

/**
 * Draws a compact hand-drawn horizontal gauge for the redesigned result card.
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

  ctx.font = '20px Yomogi, sans-serif';
  ctx.fillStyle = '#1a1816';
  ctx.textAlign = 'left';
  ctx.fillText(label, x, y - 8);

  ctx.textAlign = 'right';
  ctx.fillStyle = valueColor;
  ctx.fillText(`${Math.round(clamped)}%`, x + w, y - 8);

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
 * Generates a single shareable PNG data URL featuring the clean boy+mochi+stomach scene
 * (without tea button or mute button) paired with a redesigned stats layout.
 */
export function generateResultImage(
  cleanSceneCanvas: HTMLCanvasElement,
  data: ResultShareData
): string {
  const W = 720;
  const H = 1040;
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

  const { title } = getEndReasonLabel(data.endReason);

  // Title & Result Header (no faux-bold on Yomogi!)
  ctx.fillStyle = '#1a1816';
  ctx.textAlign = 'center';
  ctx.font = '42px Yomogi, sans-serif';
  ctx.fillText('絵に描いた餅', W / 2, 74);

  ctx.font = '32px Yomogi, sans-serif';
  ctx.fillStyle = data.endReason === 'clear' ? '#2e7d32' : '#c62828';
  ctx.fillText(title, W / 2, 118);

  // Center HERO Scene: Boy + Mochi + Throat + Inflated Stomach (large & unobstructed!)
  const maxSnapH = 472;
  const aspect = cleanSceneCanvas.width / cleanSceneCanvas.height;
  const snapH = maxSnapH;
  const snapW = Math.round(snapH * aspect);
  const snapX = Math.round((W - snapW) / 2);
  const snapY = 134;

  ctx.save();
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(snapX - 6, snapY - 6, snapW + 12, snapH + 12);
  ctx.drawImage(cleanSceneCanvas, snapX, snapY, snapW, snapH);
  ctx.strokeStyle = '#1a1816';
  ctx.lineWidth = 4;
  traceSketchRect(ctx, snapX - 4, snapY - 4, snapW + 8, snapH + 8, 99, 1.8);
  ctx.stroke();

  // Small masking-tape strip at top of photo frame
  ctx.fillStyle = 'rgba(240, 220, 150, 0.82)';
  ctx.save();
  ctx.translate(W / 2, snapY - 5);
  ctx.rotate(-0.04);
  ctx.fillRect(-48, -11, 96, 22);
  ctx.strokeStyle = 'rgba(80, 65, 40, 0.35)';
  ctx.lineWidth = 1.5;
  ctx.strokeRect(-48, -11, 96, 22);
  ctx.restore();
  ctx.restore();

  // Redesigned Stats Section (Suffocation gauge + Moisture gauge + Vertical Time / Eaten / Waste)
  const gaugeY = snapY + snapH + 46;
  const suffColor =
    data.suffocation < 45
      ? '#f5b041'
      : data.suffocation < 75
        ? '#e74c3c'
        : '#8e44ad';
  const suffTextColor = data.suffocation >= 75 ? '#8e44ad' : '#333';
  const moistColor = '#6cb85b';
  const moistTextColor = '#2e6e24';

  drawResultGauge(ctx, 56, gaugeY, 286, 24, '息苦しさ', data.suffocation, suffColor, suffTextColor, 131);
  drawResultGauge(ctx, 378, gaugeY, 286, 24, '水分ゲージ', data.moisture, moistColor, moistTextColor, 137);

  // Vertical stat list (never overflows horizontally!)
  const listStartY = gaugeY + 62;
  const lineGap = 32;
  const timeText = data.wasOvertime
    ? '残り時間：0.0s（ロスタイム）'
    : `残り時間：${data.timeLeft.toFixed(1)}s`;

  ctx.textAlign = 'center';
  ctx.font = '23px Yomogi, sans-serif';
  ctx.fillStyle = '#3a3530';
  ctx.fillText(timeText, W / 2, listStartY);
  ctx.fillText(`食べた餅：${data.eatenCount}個`, W / 2, listStartY + lineGap);
  ctx.fillStyle = data.wasteCount > 0 ? '#a84422' : '#3a3530';
  ctx.fillText(`廃棄：${data.wasteCount}個`, W / 2, listStartY + lineGap * 2);

  // Score Box
  const boxY = listStartY + lineGap * 2 + 24;
  ctx.save();
  ctx.fillStyle = 'rgba(255, 255, 255, 0.82)';
  traceSketchRect(ctx, 56, boxY, W - 112, 128, 155, 1.6);
  ctx.fill();
  ctx.strokeStyle = '#1a1816';
  ctx.lineWidth = 2.6;
  ctx.setLineDash([8, 6]);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.restore();

  ctx.textAlign = 'center';
  ctx.fillStyle = '#1a1816';
  ctx.font = '48px Yomogi, sans-serif';
  ctx.fillText(`記録: ${data.score} kcal`, W / 2, boxY + 62);

  ctx.fillStyle = '#b84a14';
  ctx.font = '24px Yomogi, sans-serif';
  ctx.fillText('（※ただし絵なので、実質 0 kcal です）', W / 2, boxY + 104);

  // Bottom PSA line
  ctx.fillStyle = '#555';
  ctx.font = '22px Yomogi, sans-serif';
  ctx.fillText('※本物の餅はよく噛んで食べましょう', W / 2, H - 36);

  return out.toDataURL('image/png');
}
