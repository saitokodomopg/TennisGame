import { describe, expect, it } from 'vitest';
import { RateCounter } from '../../src/core/debug';

describe('RateCounter', () => {
  it('1 秒間の回数を数える', () => {
    const counter = new RateCounter();
    for (let i = 0; i <= 120; i++) counter.tick((i * 1000) / 120);
    expect(counter.rate).toBeCloseTo(121, 0);
  });

  it('1 秒経つまでは 0', () => {
    const counter = new RateCounter();
    counter.tick(0);
    counter.tick(500);
    expect(counter.rate).toBe(0);
  });
});
