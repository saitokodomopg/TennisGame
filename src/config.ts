/**
 * ゲームの調整用パラメーター。
 * 手触りに関わる数値はすべてここに集める。後続の spec はセクション（ball, player など）を追加する。
 */
export const CONFIG = {
  /** 論理解像度。各シーンは常にこの座標系で描画する */
  screen: { width: 1280, height: 720 },
  loop: {
    /** 1 回の更新で進める時間（秒） */
    stepSeconds: 1 / 120,
    /** 1 フレームあたりの更新回数の上限（早送り防止） */
    maxStepsPerFrame: 10,
    /** 1 フレームの経過時間がこれを超えたら切り捨てる（秒） */
    maxFrameDeltaSeconds: 0.25,
  },
  debug: { toggleKey: 'F3' },
  /** 動作確認用シーン（後続 spec で削除する） */
  sandbox: { moveSpeed: 400, boxSize: 40 },
} as const;
