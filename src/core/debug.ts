import { GAME_KEYS, type InputState } from './input';

/** シーンがデバッグ表示に情報と開発用キーを登録するための窓口 */
export interface DebugApi {
  /** 表示する行を追加する（毎フレーム呼ばれる） */
  addInfo(fn: () => string): void;
  /** 開発用のキーを登録する。code は KeyboardEvent.code */
  addHotkey(code: string, label: string, fn: () => void): void;
}

/** 1 秒ごとに回数を数え直すカウンター */
export class RateCounter {
  private count = 0;
  private windowStart: number | null = null;
  private current = 0;

  /** now はミリ秒 */
  tick(now: number): void {
    if (this.windowStart === null) this.windowStart = now;
    this.count++;
    const elapsed = now - this.windowStart;
    if (elapsed >= 1000) {
      this.current = (this.count * 1000) / elapsed;
      this.count = 0;
      this.windowStart = now;
    }
  }

  get rate(): number {
    return this.current;
  }
}

interface Hotkey {
  label: string;
  fn: () => void;
}

/**
 * デバッグ表示（foundation 要件 6）。開発サーバーでのみ使う。
 * F3 で FPS / UPS / 押下中のキー / マウス座標と、シーンが登録した情報の表示を切り替える。
 */
export class DebugOverlay implements DebugApi {
  private visible = false;
  private readonly fps = new RateCounter();
  private readonly ups = new RateCounter();
  private readonly input: InputState;
  private readonly infos: (() => string)[] = [];
  private readonly hotkeys = new Map<string, Hotkey>();

  constructor(input: InputState, toggleKey: string) {
    this.input = input;
    window.addEventListener('keydown', (e) => {
      if (e.code === toggleKey) {
        e.preventDefault(); // ブラウザの「検索」を開かない
        if (!e.repeat) this.visible = !this.visible;
        return;
      }
      const hotkey = this.hotkeys.get(e.code);
      if (hotkey) {
        e.preventDefault();
        if (!e.repeat) hotkey.fn();
      }
    });
  }

  addInfo(fn: () => string): void {
    this.infos.push(fn);
  }

  addHotkey(code: string, label: string, fn: () => void): void {
    this.hotkeys.set(code, { label, fn });
  }

  /** update ごとに呼ぶ */
  onUpdate(): void {
    this.ups.tick(performance.now());
  }

  /** シーンの描画の後に呼ぶ */
  render(ctx: CanvasRenderingContext2D): void {
    this.fps.tick(performance.now());
    if (!this.visible) return;

    const keys = GAME_KEYS.filter((k) => this.input.isDown(k));
    const { x, y } = this.input.mouse;
    const lines = [
      `FPS ${this.fps.rate.toFixed(0)}`,
      `UPS ${this.ups.rate.toFixed(0)}`,
      `Keys ${keys.length > 0 ? keys.join(' ') : '-'}`,
      `Mouse ${x.toFixed(0)}, ${y.toFixed(0)}`,
      ...this.infos.map((fn) => fn()),
      ...[...this.hotkeys].map(([code, h]) => `[${code}] ${h.label}`),
    ];

    ctx.save();
    ctx.font = '16px monospace';
    const width = Math.max(220, ...lines.map((l) => ctx.measureText(l).width + 20));
    ctx.fillStyle = 'rgba(0, 0, 0, 0.6)';
    ctx.fillRect(8, 8, width, 16 + lines.length * 22);
    ctx.fillStyle = '#fff';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    lines.forEach((line, i) => ctx.fillText(line, 18, 18 + i * 22));
    ctx.restore();
  }
}
