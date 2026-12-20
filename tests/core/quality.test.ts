import { describe, expect, it } from 'vitest';
import { QualityGovernor } from '../../src/core/quality';

const feed = (q: QualityGovernor, frames: number, delta: (i: number) => number): number => {
  let changes = 0;
  for (let i = 0; i < frames; i++) if (q.feed(delta(i))) changes++;
  return changes;
};

describe('QualityGovernor', () => {
  it('なめらかに動いていれば細かさを変えない', () => {
    const q = new QualityGovernor();
    expect(feed(q, 3000, (i) => (i % 100 === 0 ? 0.03 : 0.0167))).toBe(0);
    expect(q.cap).toBe(1.5);
  });

  it('コマ落ちが続くと段階的に下げ、下限で止まる', () => {
    const q = new QualityGovernor();
    expect(feed(q, 240, (i) => (i % 8 === 0 ? 0.033 : 0.0167))).toBe(1);
    expect(q.cap).toBe(1.25);
    expect(feed(q, 3000, () => 0.033)).toBe(1);
    expect(q.cap).toBe(1);
  });

  it('一時的な重さや、タブを離れていた時間では下げない', () => {
    const q = new QualityGovernor();
    expect(feed(q, 120, () => 0.033)).toBe(0);
    expect(feed(q, 240, () => 0.0167)).toBe(0);
    expect(feed(q, 500, () => 5)).toBe(0);
    expect(q.cap).toBe(1.5);
  });
});
