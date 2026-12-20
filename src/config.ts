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
  player: {
    /** 最高速度（m/s） */
    maxSpeed: 6,
    /** 加速（m/s²）。最高速度まで約 0.2 秒 */
    acceleration: 30,
    /** 減速（m/s²）。停止まで約 0.15 秒。切り返しの減速にも使う */
    deceleration: 40,
    /** ネットとアウトエリアの端から離す距離（m） */
    boundaryMargin: 0.3,
    /** 利き手（'right' | 'left'） */
    handedness: 'right',
    /** 最初の立ち位置（ベースラインの後ろ、m） */
    startBehindBaseline: 1,
  },
  /** ボールが届く範囲（体の中心からの距離、m） */
  reach: {
    forehand: 1.5,
    backhand: 1.3,
    /** 構えと逆側 */
    offSide: 0.5,
    /** 前後それぞれ */
    depth: 0.8,
    /** 高さの上限 */
    height: 2.6,
  },
  playerRender: {
    /** 身長（m） */
    height: 1.8,
    /** 脚が 1 周期動く間に進む距離（m） */
    strideLength: 2.2,
    /** 構えの切り替えにかける時間（秒、見た目だけ） */
    stanceBlendSeconds: 0.12,
    shadowRadius: 0.35,
    shirtColor: '#f8fafc',
    shortsColor: '#1e293b',
    skinColor: '#e0ac86',
    hairColor: '#3b2a20',
    shoeColor: '#f8fafc',
    racketColor: '#dc2626',
    stringColor: 'rgba(255, 255, 255, 0.35)',
  },
  /** テニスボール（ITF 規格を基準） */
  ball: {
    /** 半径（m）。直径 6.7cm */
    radius: 0.0335,
    /** 重さ（kg） */
    mass: 0.0577,
    dragCoefficient: 0.55,
    /** 空気の密度（kg/m³） */
    airDensity: 1.21,
    gravity: 9.81,
    /** 回転が 1 秒でどれだけ弱まるか（指数減衰の係数） */
    spinDecayPerSecond: 0.05,
    /** 1 回の小ステップで進む最大距離（m）。半径の半分にしてすり抜けを防ぐ */
    maxSubstepDistance: 0.0167,
    /** 跳ね返りの上向き速度がこれ未満なら転がりに移る（m/s） */
    rollingBounceSpeed: 0.3,
    /** 転がり中の減速（m/s²） */
    rollingDeceleration: 0.6,
    /** これ未満の速さで停止する（m/s） */
    stopSpeed: 0.05,
    /** 時間の倍率（1.0 = 実時間） */
    timeScale: 1.0,
  },
  /** コート面（ハードコート） */
  surface: {
    /** 反発係数（2.54m から落とすと約 1.4m 跳ねる） */
    restitution: 0.75,
    /** 動摩擦係数 */
    friction: 0.6,
  },
  net: {
    /** ネットに当たったときの反発係数 */
    restitution: 0.15,
    /** ネットに沿った方向の速度を残す割合 */
    tangentialDamping: 0.6,
  },
  ballRender: {
    /** 見やすさのため実寸より大きく描く倍率 */
    visualScale: 2.0,
    minRadiusPx: 2.5,
    color: '#e4f542',
    /** 影の色（rgba の rgb 部分） */
    shadowRgb: '0, 0, 0',
    /** バウンドマークが消えるまでの秒数 */
    bounceMarkSeconds: 1.5,
  },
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
