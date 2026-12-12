import { describe, expect, it } from 'vitest';
import { clickLabel } from '../../src/scenes/sandbox';

describe('clickLabel', () => {
  it('Shift / Space の組み合わせでクリックの種類を返す', () => {
    expect(clickLabel({ x: 0, y: 0, shift: false, space: false })).toBe('通常');
    expect(clickLabel({ x: 0, y: 0, shift: true, space: false })).toBe('Shift');
    expect(clickLabel({ x: 0, y: 0, shift: false, space: true })).toBe('Space');
    expect(clickLabel({ x: 0, y: 0, shift: true, space: true })).toBe('Shift+Space');
  });
});
