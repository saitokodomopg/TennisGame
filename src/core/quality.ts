import { MAX_PIXEL_SCALE } from './viewport';

/** 描画の細かさの段階（論理 px → 実ピクセルの上限） */
const LEVELS = [MAX_PIXEL_SCALE, 1.25, 1] as const;

/** これより長いフレームをコマ落ちと数える（秒）。60fps の 1 コマは約 0.0167 秒 */
const SLOW_FRAME = 0.022;
/** 何フレームごとに判断するか */
const WINDOW = 120;
/** コマ落ちがこの割合を超えたら重いとみなす */
const SLOW_SHARE = 0.05;
/** 何回続けて重ければ下げるか。読み込み直後の一時的な重さでは下げない */
const PATIENCE = 2;

/** コマ落ちが続く PC では、描画の細かさを自動で下げる */
export class QualityGovernor {
  private level = 0;
  private frames = 0;
  private slow = 0;
  private heavy = 0;

  get cap(): number {
    return LEVELS[this.level]!;
  }

  /** 1 フレームの経過時間（秒）を渡す。細かさを変えるべきなら true */
  feed(delta: number): boolean {
    // 別のタブを見ていた間などは数えない
    if (delta > 0.25) return false;
    this.frames++;
    if (delta > SLOW_FRAME) this.slow++;
    if (this.frames < WINDOW) return false;
    this.heavy = this.slow > WINDOW * SLOW_SHARE ? this.heavy + 1 : 0;
    this.frames = 0;
    this.slow = 0;
    if (this.heavy < PATIENCE || this.level >= LEVELS.length - 1) return false;
    this.heavy = 0;
    this.level++;
    return true;
  }
}
