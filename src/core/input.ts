export const GAME_KEYS = ['W', 'A', 'S', 'D', 'Space', 'Shift'] as const;
export type GameKey = (typeof GAME_KEYS)[number];

export interface Click {
  /** 論理座標 */
  x: number;
  y: number;
  /** クリックした時点で Shift / Space が押されていたか */
  shift: boolean;
  space: boolean;
  /** 右クリックか */
  right: boolean;
}

type InputEvent =
  { type: 'down'; key: GameKey } | { type: 'up'; key: GameKey } | { type: 'click'; click: Click };

/**
 * 入力状態。DOM には依存しない（DOM との接続は dom-input.ts）。
 *
 * イベントはキューに溜め、beginStep() で 1 回分の update に反映する。
 * そのため、押した瞬間・クリックは 1 回の update にだけ現れ、
 * update の間に押して離した場合も両方を取りこぼさない。
 */
export class InputState {
  private readonly queue: InputEvent[] = [];
  /** イベント受信時点の押下状態（クリック時の Space 判定に使う） */
  private readonly rawDown = new Set<GameKey>();

  private readonly down = new Set<GameKey>();
  private readonly pressed = new Set<GameKey>();
  private readonly released = new Set<GameKey>();
  private currentClicks: Click[] = [];
  private readonly mousePos = { x: 0, y: 0 };

  // ---- DOM 側から呼ぶ ----

  keyDown(key: GameKey): void {
    if (this.rawDown.has(key)) return; // 押しっぱなしによる自動リピートは無視
    this.rawDown.add(key);
    this.queue.push({ type: 'down', key });
  }

  keyUp(key: GameKey): void {
    if (!this.rawDown.has(key)) return;
    this.rawDown.delete(key);
    this.queue.push({ type: 'up', key });
  }

  mouseMove(x: number, y: number): void {
    this.mousePos.x = x;
    this.mousePos.y = y;
  }

  click(x: number, y: number, shift: boolean, right = false): void {
    this.mouseMove(x, y);
    this.queue.push({
      type: 'click',
      click: { x, y, shift, space: this.rawDown.has('Space'), right },
    });
  }

  /** すべてのキーを離した状態にする（フォーカスを失ったときなど） */
  releaseAll(): void {
    for (const key of [...this.rawDown]) this.keyUp(key);
  }

  // ---- ゲームループから呼ぶ ----

  /** 毎回の update の最初に呼び、溜まったイベントを反映する */
  beginStep(): void {
    this.pressed.clear();
    this.released.clear();
    this.currentClicks = [];
    for (const event of this.queue) {
      switch (event.type) {
        case 'down':
          this.down.add(event.key);
          this.pressed.add(event.key);
          break;
        case 'up':
          this.down.delete(event.key);
          this.released.add(event.key);
          break;
        case 'click':
          this.currentClicks.push(event.click);
          break;
      }
    }
    this.queue.length = 0;
  }

  // ---- ゲーム側から読む ----

  /** 押している間 true */
  isDown(key: GameKey): boolean {
    return this.down.has(key);
  }

  /** この update で押された */
  wasPressed(key: GameKey): boolean {
    return this.pressed.has(key);
  }

  /** この update で離された */
  wasReleased(key: GameKey): boolean {
    return this.released.has(key);
  }

  /** マウスカーソルの位置（論理座標） */
  get mouse(): Readonly<{ x: number; y: number }> {
    return this.mousePos;
  }

  /** この update で発生したクリック */
  get clicks(): readonly Click[] {
    return this.currentClicks;
  }
}

/** KeyboardEvent.code をゲームのキーに変換する。対象外のキーは null */
export function codeToGameKey(code: string): GameKey | null {
  switch (code) {
    case 'KeyW':
    case 'ArrowUp':
      return 'W';
    case 'KeyA':
    case 'ArrowLeft':
      return 'A';
    case 'KeyS':
    case 'ArrowDown':
      return 'S';
    case 'KeyD':
    case 'ArrowRight':
      return 'D';
    case 'Space':
      return 'Space';
    case 'ShiftLeft':
    case 'ShiftRight':
      return 'Shift';
    default:
      return null;
  }
}
