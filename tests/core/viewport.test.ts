import { describe, expect, it } from 'vitest';
import { MAX_PIXEL_SCALE, MIN_SCALE, clientToLogical, computeViewport } from '../../src/core/viewport';

describe('computeViewport', () => {
  it('同じ縦横比のウィンドウでは余白なしで拡大する', () => {
    const vp = computeViewport(1920, 1080, 1, 1280, 720);
    expect(vp.scale).toBe(1.5);
    expect(vp.cssWidth).toBe(1920);
    expect(vp.cssHeight).toBe(1080);
    expect(vp.offsetX).toBe(0);
    expect(vp.offsetY).toBe(0);
  });

  it('横長のウィンドウでは高さに合わせ、左右に余白を作る', () => {
    const vp = computeViewport(2000, 720, 1, 1280, 720);
    expect(vp.scale).toBe(1);
    expect(vp.offsetX).toBe(360);
    expect(vp.offsetY).toBe(0);
  });

  it('縦長のウィンドウでは幅に合わせ、上下に余白を作る', () => {
    const vp = computeViewport(640, 1000, 1, 1280, 720);
    expect(vp.scale).toBe(0.5);
    expect(vp.cssHeight).toBe(360);
    expect(vp.offsetX).toBe(0);
    expect(vp.offsetY).toBe(320);
  });

  it('DPR 2 では実ピクセル数が CSS サイズの 2 倍になる', () => {
    const vp = computeViewport(640, 360, 2, 1280, 720);
    expect(vp.pixelWidth).toBe(1280);
    expect(vp.pixelHeight).toBe(720);
    expect(vp.pixelScale).toBe(1);
  });

  it('大きな画面では、表示の大きさはそのままで描画の細かさだけを抑える', () => {
    const vp = computeViewport(2560, 1440, 2, 1280, 720);
    expect(vp.cssWidth).toBe(2560);
    expect(vp.scale).toBe(2);
    expect(vp.pixelWidth).toBe(1920);
    expect(vp.pixelHeight).toBe(1080);
    expect(vp.pixelScale).toBe(MAX_PIXEL_SCALE);
  });

  it('DPR が不正な値なら 1 として扱う', () => {
    const vp = computeViewport(1280, 720, 0, 1280, 720);
    expect(vp.pixelWidth).toBe(1280);
  });

  it('極端に小さいウィンドウでも倍率は下限を下回らない', () => {
    const vp = computeViewport(0, 0, 1, 1280, 720);
    expect(vp.scale).toBe(MIN_SCALE);
    expect(vp.pixelWidth).toBeGreaterThanOrEqual(1);
    expect(vp.pixelHeight).toBeGreaterThanOrEqual(1);
  });
});

describe('clientToLogical', () => {
  it('Canvas の位置と倍率を考慮して論理座標に変換する', () => {
    // 1.5 倍で表示され、左に 100px の余白がある
    const p = clientToLogical(100 + 960, 540, { left: 100, top: 0 }, 1.5);
    expect(p.x).toBe(640);
    expect(p.y).toBe(360);
  });
});
