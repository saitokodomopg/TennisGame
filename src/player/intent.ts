import type { InputState } from '../core/input';

/** 自分から見た移動の方向。各 -1〜1。キーボードと CPU が同じ形で渡す */
export interface MoveIntent {
  right: number;
  forward: number;
}

/** 反対の 2 方向を同時に押すと打ち消し合って 0 になる */
export function intentFromKeys(input: InputState): MoveIntent {
  return {
    right: Number(input.isDown('D')) - Number(input.isDown('A')),
    forward: Number(input.isDown('W')) - Number(input.isDown('S')),
  };
}
