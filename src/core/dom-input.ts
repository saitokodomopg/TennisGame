import { codeToGameKey, type InputState } from './input';
import type { Screen } from './screen';

/** ブラウザ既定の動作（スクロールなど）を止めるキー */
const BLOCKED_CODES = new Set(['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight']);

/** DOM のイベントを InputState に渡す。戻り値の関数で接続を解除できる */
export function bindDomInput(screen: Screen, state: InputState): () => void {
  const canvas = screen.canvas;

  const onKeyDown = (e: KeyboardEvent): void => {
    if (BLOCKED_CODES.has(e.code)) e.preventDefault();
    const key = codeToGameKey(e.code);
    if (key && !e.repeat) state.keyDown(key);
  };
  const onKeyUp = (e: KeyboardEvent): void => {
    const key = codeToGameKey(e.code);
    if (key) state.keyUp(key);
  };
  const onPointerMove = (e: PointerEvent): void => {
    const p = screen.toLogical(e.clientX, e.clientY);
    state.mouseMove(p.x, p.y);
  };
  const onPointerDown = (e: PointerEvent): void => {
    if (e.button !== 0 && e.button !== 2) return;
    e.preventDefault();
    const p = screen.toLogical(e.clientX, e.clientY);
    state.click(p.x, p.y, e.shiftKey, e.button === 2);
  };
  const onContextMenu = (e: Event): void => e.preventDefault();
  const onBlur = (): void => state.releaseAll();
  const onVisibilityChange = (): void => {
    if (document.hidden) state.releaseAll();
  };

  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('keyup', onKeyUp);
  window.addEventListener('blur', onBlur);
  document.addEventListener('visibilitychange', onVisibilityChange);
  canvas.addEventListener('pointermove', onPointerMove);
  canvas.addEventListener('pointerdown', onPointerDown);
  canvas.addEventListener('contextmenu', onContextMenu);

  return () => {
    window.removeEventListener('keydown', onKeyDown);
    window.removeEventListener('keyup', onKeyUp);
    window.removeEventListener('blur', onBlur);
    document.removeEventListener('visibilitychange', onVisibilityChange);
    canvas.removeEventListener('pointermove', onPointerMove);
    canvas.removeEventListener('pointerdown', onPointerDown);
    canvas.removeEventListener('contextmenu', onContextMenu);
  };
}
