import { describe, expect, it } from 'vitest';
import {
  classifyPoint,
  courtRects,
  halfDoublesWidth,
  halfLength,
  halfSinglesWidth,
  netHeightAt,
  postX,
  sideOf,
} from '../../src/world/court';

const EPS = 0.001;

describe('コートの寸法', () => {
  it('ITF 規格の実寸', () => {
    expect(halfLength).toBeCloseTo(11.885);
    expect(halfSinglesWidth).toBeCloseTo(4.115);
    expect(halfDoublesWidth).toBeCloseTo(5.485);
    expect(postX).toBeCloseTo(6.399);
  });

  it('描く長方形はアウトエリア → コート面 → ラインの順', () => {
    const kinds = courtRects().map((r) => r.kind);
    expect(kinds[0]).toBe('runoff');
    expect(kinds[1]).toBe('surface');
    expect(kinds.slice(2).every((k) => k === 'line')).toBe(true);
  });

  it('ラインはコートの寸法の内側に引かれる', () => {
    for (const r of courtRects().filter((r) => r.kind === 'line')) {
      expect(Math.max(Math.abs(r.x0), Math.abs(r.x1))).toBeLessThanOrEqual(halfDoublesWidth + EPS);
      expect(Math.max(Math.abs(r.z0), Math.abs(r.z1))).toBeLessThanOrEqual(halfLength + EPS);
    }
  });
});

describe('sideOf', () => {
  it('z < 0 が手前、z > 0 が奥', () => {
    expect(sideOf(-1)).toBe('near');
    expect(sideOf(1)).toBe('far');
  });
});

describe('classifyPoint', () => {
  it('ベースライン寄りのコート内はサービスボックスなし', () => {
    expect(classifyPoint(0, -10)).toEqual({ kind: 'court', side: 'near', serviceBox: null });
    expect(classifyPoint(0, 10)).toEqual({ kind: 'court', side: 'far', serviceBox: null });
  });

  it('手前側は x > 0 がデュース、x < 0 がアド', () => {
    expect(classifyPoint(2, -3)).toEqual({ kind: 'court', side: 'near', serviceBox: 'deuce' });
    expect(classifyPoint(-2, -3)).toEqual({ kind: 'court', side: 'near', serviceBox: 'ad' });
  });

  it('奥側は左右が逆（x < 0 がデュース）', () => {
    expect(classifyPoint(-2, 3)).toEqual({ kind: 'court', side: 'far', serviceBox: 'deuce' });
    expect(classifyPoint(2, 3)).toEqual({ kind: 'court', side: 'far', serviceBox: 'ad' });
  });

  it('ライン上はイン', () => {
    expect(classifyPoint(halfSinglesWidth, -5).kind).toBe('court');
    expect(classifyPoint(0, halfLength).kind).toBe('court');
    expect(classifyPoint(1, -6.4)).toEqual({ kind: 'court', side: 'near', serviceBox: 'deuce' });
  });

  it('ラインのわずかに外はアウト', () => {
    expect(classifyPoint(halfSinglesWidth + EPS, -5).kind).toBe('out');
    expect(classifyPoint(0, halfLength + EPS).kind).toBe('out');
    expect(classifyPoint(1, -6.4 - EPS)).toEqual({
      kind: 'court',
      side: 'near',
      serviceBox: null,
    });
  });

  it('ダブルスの通路はシングルスではアウト', () => {
    expect(classifyPoint(5, -5).kind).toBe('out');
  });

  it('ネット直下はアウト', () => {
    expect(classifyPoint(1, 0).kind).toBe('out');
  });
});

describe('netHeightAt', () => {
  it('中央 0.914m、ポスト 1.07m、ポストより外は 0', () => {
    expect(netHeightAt(0)).toBeCloseTo(0.914);
    expect(netHeightAt(postX)).toBeCloseTo(1.07);
    expect(netHeightAt(-postX)).toBeCloseTo(1.07);
    expect(netHeightAt(postX + 0.1)).toBe(0);
  });

  it('中央からポストへ単調に高くなる', () => {
    expect(netHeightAt(2)).toBeGreaterThan(netHeightAt(1));
    expect(netHeightAt(-2)).toBeCloseTo(netHeightAt(2));
  });
});

describe('classifyPoint の margin', () => {
  const r = 0.0335;
  it('境界を margin だけ外へ広げる（ラインに触れたらイン）', () => {
    expect(classifyPoint(halfSinglesWidth + 0.03, -5, r).kind).toBe('court');
    expect(classifyPoint(halfSinglesWidth + 0.04, -5, r).kind).toBe('out');
    expect(classifyPoint(0, halfLength + 0.03, r).kind).toBe('court');
    expect(classifyPoint(0, halfLength + 0.04, r).kind).toBe('out');
  });

  it('サービスラインも margin だけ広がる', () => {
    expect(classifyPoint(1, -6.42, r)).toEqual({
      kind: 'court',
      side: 'near',
      serviceBox: 'deuce',
    });
    expect(classifyPoint(1, -6.45, r)).toEqual({ kind: 'court', side: 'near', serviceBox: null });
  });
});
