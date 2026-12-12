import { CONFIG } from '../config';
import type { Click, InputState } from '../core/input';
import type { Scene } from './scene';

/** クリックの種類を表示用の名前にする */
export function clickLabel(click: Click): string {
  if (click.shift && click.space) return 'Shift+Space';
  if (click.shift) return 'Shift';
  if (click.space) return 'Space';
  return '通常';
}

/**
 * 動作確認用の仮画面（foundation 要件 8）。
 * WASD で動く四角形・マウス位置の十字・クリックの種類を表示する。後続 spec で削除する。
 */
export class SandboxScene implements Scene {
  private readonly width: number;
  private readonly height: number;
  private x: number;
  private y: number;
  private mouse = { x: 0, y: 0 };
  private clickCount = 0;
  private lastClick = '';

  constructor(width: number, height: number) {
    this.width = width;
    this.height = height;
    this.x = width / 2;
    this.y = height / 2;
  }

  update(dt: number, input: InputState): void {
    const { moveSpeed, boxSize } = CONFIG.sandbox;
    let dx = 0;
    let dy = 0;
    if (input.isDown('A')) dx -= 1;
    if (input.isDown('D')) dx += 1;
    if (input.isDown('W')) dy -= 1;
    if (input.isDown('S')) dy += 1;
    // 斜め移動が速くならないようにする
    const len = Math.hypot(dx, dy);
    if (len > 0) {
      this.x += (dx / len) * moveSpeed * dt;
      this.y += (dy / len) * moveSpeed * dt;
    }
    const half = boxSize / 2;
    this.x = Math.min(Math.max(this.x, half), this.width - half);
    this.y = Math.min(Math.max(this.y, half), this.height - half);

    this.mouse = { ...input.mouse };
    for (const click of input.clicks) {
      this.clickCount++;
      this.lastClick = clickLabel(click);
    }
  }

  render(ctx: CanvasRenderingContext2D): void {
    const { boxSize } = CONFIG.sandbox;

    ctx.fillStyle = '#1d3b2a';
    ctx.fillRect(0, 0, this.width, this.height);
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = 4;
    ctx.strokeRect(2, 2, this.width - 4, this.height - 4);

    // WASD で動く四角形
    ctx.fillStyle = '#4ade80';
    ctx.fillRect(this.x - boxSize / 2, this.y - boxSize / 2, boxSize, boxSize);

    // マウス位置の十字
    const { x, y } = this.mouse;
    ctx.strokeStyle = '#facc15';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(x - 12, y);
    ctx.lineTo(x + 12, y);
    ctx.moveTo(x, y - 12);
    ctx.lineTo(x, y + 12);
    ctx.stroke();

    // クリックの種類
    ctx.fillStyle = '#fff';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.font = '28px sans-serif';
    const text =
      this.clickCount === 0
        ? 'WASD で移動 / クリックしてみてください'
        : `クリック: ${this.lastClick}（${this.clickCount} 回目）`;
    ctx.fillText(text, this.width / 2, 40);
  }
}
