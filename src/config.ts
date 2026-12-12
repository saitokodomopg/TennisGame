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
  /** コートの寸法（m、ITF 規格） */
  court: {
    /** ベースライン間の長さ */
    length: 23.77,
    singlesWidth: 8.23,
    doublesWidth: 10.97,
    serviceLineFromNet: 6.4,
    centerMarkLength: 0.1,
    lineWidth: 0.05,
    baselineWidth: 0.1,
    netHeightCenter: 0.914,
    netHeightPost: 1.07,
    /** ポストはダブルスのサイドラインからこの距離だけ外側 */
    postOutsideDoubles: 0.914,
    /** ベースラインの後ろの余白 */
    runoffBack: 6.4,
    /** ダブルスのサイドラインの外の余白 */
    runoffSide: 3.66,
  },
  /** 斜め後ろ視点のカメラ */
  camera: {
    /** カメラの高さ（m） */
    height: 8,
    /** 自分側のベースラインから後ろへの距離（m） */
    behindBaseline: 14,
    /** 注視点の z（自分側から見た値。負ならネットより手前） */
    targetZ: -6,
    /** 縦の画角（度） */
    fovYDeg: 30,
    /** 追従する対象の x にどれだけついていくか（0〜1） */
    followX: 0.3,
    /** これよりカメラに近い点は描かない（m） */
    near: 0.1,
  },
  /** コートの動作確認用シーン（後続 spec で削除する） */
  courtSandbox: { markerSpeed: 6 },
  colors: {
    sky: '#0b1420',
    surround: '#1e3d2f',
    runoff: '#2f6b4f',
    court: '#2b5c8f',
    line: '#f5f5f5',
    net: 'rgba(20, 20, 20, 0.75)',
    netTape: '#f5f5f5',
    post: '#d0d0d0',
  },
} as const;
