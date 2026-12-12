import type { DebugApi } from '../core/debug';
import type { InputState } from '../core/input';

/** 画面（タイトル・試合など）の共通インターフェース */
export interface Scene {
  /** 固定間隔で呼ばれる。dt は秒 */
  update(dt: number, input: InputState): void;
  /** 論理解像度の座標で描画する。alpha は描画の補間係数 */
  render(ctx: CanvasRenderingContext2D, alpha: number): void;
  /** 開発時だけ呼ばれる。デバッグ表示に情報や開発用キーを登録する */
  attachDebug?(debug: DebugApi): void;
}
