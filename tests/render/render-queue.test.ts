import { describe, expect, it } from 'vitest';
import { RenderQueue } from '../../src/render/render-queue';

const ctx = {} as CanvasRenderingContext2D;

function record(queue: RenderQueue, log: string[], name: string, depth: number): void {
  queue.push({ depth, draw: () => log.push(name) });
}

describe('RenderQueue', () => {
  it('遠い順（depth の大きい順）に描く', () => {
    const queue = new RenderQueue();
    const log: string[] = [];
    record(queue, log, 'near', 1);
    record(queue, log, 'far', 10);
    record(queue, log, 'mid', 5);
    queue.flush(ctx);
    expect(log).toEqual(['far', 'mid', 'near']);
  });

  it('同じ depth は追加順', () => {
    const queue = new RenderQueue();
    const log: string[] = [];
    record(queue, log, 'a', 3);
    record(queue, log, 'b', 3);
    record(queue, log, 'c', 3);
    queue.flush(ctx);
    expect(log).toEqual(['a', 'b', 'c']);
  });

  it('flush の後は空になる', () => {
    const queue = new RenderQueue();
    const log: string[] = [];
    record(queue, log, 'a', 1);
    queue.flush(ctx);
    expect(queue.size).toBe(0);
    queue.flush(ctx);
    expect(log).toEqual(['a']);
  });
});
