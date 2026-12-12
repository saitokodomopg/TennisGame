import { describe, expect, it } from 'vitest';
import { advance } from '../../src/core/loop';

const STEP = 1 / 120;
const MAX_STEPS = 10;
const MAX_DELTA = 0.25;

describe('advance', () => {
  it('60fps のフレームでは 2 回更新する', () => {
    const r = advance(0, 1 / 60, STEP, MAX_STEPS, MAX_DELTA);
    expect(r.steps).toBe(2);
    expect(r.accumulator).toBeCloseTo(0);
  });

  it('1 秒分を 60 フレームに分けると合計 120 回更新する', () => {
    let acc = 0;
    let total = 0;
    for (let i = 0; i < 60; i++) {
      const r = advance(acc, 1 / 60, STEP, MAX_STEPS, MAX_DELTA);
      acc = r.accumulator;
      total += r.steps;
    }
    expect(total).toBe(120);
  });

  it('更新 1 回分に満たない時間は次のフレームへ持ち越す', () => {
    const first = advance(0, STEP * 0.6, STEP, MAX_STEPS, MAX_DELTA);
    expect(first.steps).toBe(0);
    expect(first.alpha).toBeCloseTo(0.6);

    const second = advance(first.accumulator, STEP * 0.6, STEP, MAX_STEPS, MAX_DELTA);
    expect(second.steps).toBe(1);
    expect(second.accumulator).toBeCloseTo(STEP * 0.2);
  });

  it('更新回数が上限に達したら残りの時間を捨てる', () => {
    const r = advance(0, 0.2, STEP, MAX_STEPS, MAX_DELTA); // 本来は 24 回分
    expect(r.steps).toBe(MAX_STEPS);
    expect(r.accumulator).toBe(0);
  });

  it('大きすぎる経過時間は maxFrameDelta で切り捨てる', () => {
    const r = advance(0, 10, STEP, 1000, MAX_DELTA);
    expect(r.steps).toBe(30); // 0.25 秒 = 30 回分
  });

  it('負の経過時間は 0 として扱う', () => {
    const r = advance(0, -1, STEP, MAX_STEPS, MAX_DELTA);
    expect(r.steps).toBe(0);
    expect(r.accumulator).toBe(0);
  });
});
