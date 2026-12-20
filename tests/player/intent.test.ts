import { describe, expect, it } from 'vitest';
import { InputState, type GameKey } from '../../src/core/input';
import { intentFromKeys, type MoveIntent } from '../../src/player/intent';

function intentOf(...keys: GameKey[]): MoveIntent {
  const input = new InputState();
  for (const k of keys) input.keyDown(k);
  input.beginStep();
  return intentFromKeys(input);
}

describe('intentFromKeys', () => {
  it('各キーが自分から見た方向になる', () => {
    expect(intentOf()).toEqual({ right: 0, forward: 0 });
    expect(intentOf('W')).toEqual({ right: 0, forward: 1 });
    expect(intentOf('S')).toEqual({ right: 0, forward: -1 });
    expect(intentOf('D')).toEqual({ right: 1, forward: 0 });
    expect(intentOf('A')).toEqual({ right: -1, forward: 0 });
    expect(intentOf('W', 'A')).toEqual({ right: -1, forward: 1 });
  });

  it('反対の 2 方向は打ち消し合い、もう一方の軸は残る', () => {
    expect(intentOf('A', 'D')).toEqual({ right: 0, forward: 0 });
    expect(intentOf('W', 'S')).toEqual({ right: 0, forward: 0 });
    expect(intentOf('A', 'D', 'W')).toEqual({ right: 0, forward: 1 });
  });
});
