export interface Viewport {
  /** 論理 px → CSS px の倍率 */
  scale: number;
  cssWidth: number;
  cssHeight: number;
  /** 中央寄せの余白（CSS px） */
  offsetX: number;
  offsetY: number;
  /** canvas の実ピクセル数（DPR 込み、上限あり） */
  pixelWidth: number;
  pixelHeight: number;
  /** 描画時に使う倍率（論理 px → 実ピクセル） */
  pixelScale: number;
}

/** ウィンドウがどれだけ小さくても倍率がこれを下回らないようにする */
export const MIN_SCALE = 0.05;

/**
 * 描画の細かさの上限（論理 px → 実ピクセル）。1.5 で 1920x1080。
 * 内蔵 GPU の PC では、これより細かく描くとコマ落ちする。足りない分は表示時に引き伸ばす
 */
export const MAX_PIXEL_SCALE = 1.5;

/** 縦横比を保ったまま、ウィンドウ内に最大化して表示するための寸法を求める */
export function computeViewport(
  winW: number,
  winH: number,
  dpr: number,
  logicalW: number,
  logicalH: number,
  maxPixelScale = MAX_PIXEL_SCALE,
): Viewport {
  const scale = Math.max(Math.min(winW / logicalW, winH / logicalH), MIN_SCALE);
  const cssWidth = logicalW * scale;
  const cssHeight = logicalH * scale;
  const pixels = Math.min(scale * (dpr > 0 ? dpr : 1), maxPixelScale);
  const pixelWidth = Math.max(1, Math.round(logicalW * pixels));
  const pixelHeight = Math.max(1, Math.round(logicalH * pixels));
  return {
    scale,
    cssWidth,
    cssHeight,
    offsetX: Math.max(0, (winW - cssWidth) / 2),
    offsetY: Math.max(0, (winH - cssHeight) / 2),
    pixelWidth,
    pixelHeight,
    // 実ピクセル数は丸めているので、横幅から倍率を逆算して隙間を出さない
    pixelScale: pixelWidth / logicalW,
  };
}

/** ブラウザの座標（clientX/Y）を論理座標に変換する */
export function clientToLogical(
  clientX: number,
  clientY: number,
  rect: { left: number; top: number },
  scale: number,
): { x: number; y: number } {
  return { x: (clientX - rect.left) / scale, y: (clientY - rect.top) / scale };
}
