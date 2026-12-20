import { describe, expect, it } from 'vitest';
import { InputState, codeToGameKey } from '../../src/core/input';

describe('InputState', () => {
  it('押した瞬間は 1 回の update だけ有効で、押している間は isDown が true', () => {
    const input = new InputState();
    input.keyDown('W');

    input.beginStep();
    expect(input.wasPressed('W')).toBe(true);
    expect(input.isDown('W')).toBe(true);

    input.beginStep();
    expect(input.wasPressed('W')).toBe(false);
    expect(input.isDown('W')).toBe(true);
  });

  it('離した瞬間は 1 回の update だけ有効', () => {
    const input = new InputState();
    input.keyDown('A');
    input.beginStep();
    input.keyUp('A');

    input.beginStep();
    expect(input.wasReleased('A')).toBe(true);
    expect(input.isDown('A')).toBe(false);

    input.beginStep();
    expect(input.wasReleased('A')).toBe(false);
  });

  it('update の間に押して離しても、押した瞬間と離した瞬間の両方を取得できる', () => {
    const input = new InputState();
    input.keyDown('Space');
    input.keyUp('Space');

    input.beginStep();
    expect(input.wasPressed('Space')).toBe(true);
    expect(input.wasReleased('Space')).toBe(true);
    expect(input.isDown('Space')).toBe(false);
  });

  it('押しっぱなしの自動リピートでは、押した瞬間が繰り返されない', () => {
    const input = new InputState();
    input.keyDown('D');
    input.beginStep();
    input.keyDown('D'); // リピート
    input.beginStep();
    expect(input.wasPressed('D')).toBe(false);
    expect(input.isDown('D')).toBe(true);
  });

  it('releaseAll ですべてのキーが離した状態になる', () => {
    const input = new InputState();
    input.keyDown('W');
    input.keyDown('Shift');
    input.beginStep();

    input.releaseAll();
    input.beginStep();
    expect(input.isDown('W')).toBe(false);
    expect(input.isDown('Shift')).toBe(false);
    expect(input.wasReleased('W')).toBe(true);
    expect(input.wasReleased('Shift')).toBe(true);
  });

  it('クリックは 1 回の update だけ現れ、座標と Shift / Space の状態を記録する', () => {
    const input = new InputState();
    input.click(10, 20, false);
    input.keyDown('Space');
    input.click(30, 40, true);

    input.beginStep();
    expect(input.clicks).toEqual([
      { x: 10, y: 20, shift: false, space: false, right: false },
      { x: 30, y: 40, shift: true, space: true, right: false },
    ]);
    expect(input.mouse).toEqual({ x: 30, y: 40 });

    input.beginStep();
    expect(input.clicks).toEqual([]);
  });

  it('Space を離した後のクリックは space: false になる', () => {
    const input = new InputState();
    input.keyDown('Space');
    input.keyUp('Space');
    input.click(0, 0, false);
    input.beginStep();
    expect(input.clicks[0]?.space).toBe(false);
  });

  it('マウス位置は即時に反映される', () => {
    const input = new InputState();
    input.mouseMove(100, 200);
    expect(input.mouse).toEqual({ x: 100, y: 200 });
  });
});

describe('codeToGameKey', () => {
  it('キーの位置コードをゲームのキーに変換する', () => {
    expect(codeToGameKey('KeyW')).toBe('W');
    expect(codeToGameKey('KeyA')).toBe('A');
    expect(codeToGameKey('KeyS')).toBe('S');
    expect(codeToGameKey('KeyD')).toBe('D');
    expect(codeToGameKey('Space')).toBe('Space');
    expect(codeToGameKey('ShiftLeft')).toBe('Shift');
    expect(codeToGameKey('ShiftRight')).toBe('Shift');
  });

  it('対象外のキーは null', () => {
    expect(codeToGameKey('KeyQ')).toBeNull();
    expect(codeToGameKey('Enter')).toBeNull();
  });
});
