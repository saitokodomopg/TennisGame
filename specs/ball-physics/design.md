# Design: ball-physics

## 概要

[requirements.md](requirements.md) の要件 1〜9 を実現する。
物理は **純粋な関数 `stepBall(state, dt) → { state, events }`** を中心にし、実際の更新も予測も同じ関数を使う（要件 2.4, 6.1）。描画とは完全に切り離してテストする。

## ファイル構成

```
src/
├── config.ts                  # ball / surface / net / ballRender を追加
├── world/court.ts             # classifyPoint に margin（ボール半径）引数を追加
├── physics/
│   ├── ball.ts                # BallState、stepBall（飛行・バウンド・ネット）、Ball クラス
│   ├── spin.ts                # 「トップスピン ◯ rpm」→ 回転ベクトル の変換など
│   └── predict.ts             # 弾道の予測
├── render/
│   └── ball-renderer.ts       # ボール・影・画面外の印・バウンドマーク
└── scenes/
    ├── court-scene.ts         # ボールの打ち出し・表示・開発用キーを追加
    └── sandbox-shots.ts       # 動作確認用の仮の打ち出し（shot-system で置き換え）
tests/
├── physics/ball.test.ts
├── physics/spin.test.ts
├── physics/predict.test.ts
└── world/court.test.ts        # margin のテストを追加
```

## 設定 `config.ts`

```ts
ball: {
  radius: 0.0335,          // m（直径 6.7cm）
  mass: 0.0577,            // kg
  dragCoefficient: 0.55,
  airDensity: 1.21,        // kg/m³
  gravity: 9.81,
  spinDecayPerSecond: 0.05, // 回転は 1 秒で約 5% 弱まる
  maxSubstepDistance: 0.0167, // 1 回の小ステップで進む最大距離（半径の半分）
  rollingBounceSpeed: 0.3, // 跳ね返りの上向き速度がこれ未満なら転がりに移る（m/s）
  rollingDeceleration: 0.6, // 転がり中の減速（m/s²）
  stopSpeed: 0.05,         // これ未満で停止（m/s）
  timeScale: 1.0,          // 時間の倍率（要件 8）
},
surface: {                 // ハードコート
  restitution: 0.75,       // 反発係数（2.54m → 約 1.4m）
  friction: 0.6,           // 動摩擦係数
},
net: {
  restitution: 0.15,       // ネットに当たったときの反発
  tangentialDamping: 0.6,  // ネットに沿った方向の速度を残す割合
},
ballRender: {
  visualScale: 2.0,        // 見やすさのため実寸より大きく描く倍率
  minRadiusPx: 2.5,
  color: '#e4f542',
  shadowColor: '0, 0, 0',  // rgba の rgb 部分
  bounceMarkSeconds: 1.5,
},
```

## ボールの状態 `physics/ball.ts`

```ts
export type BallMode = 'flying' | 'rolling' | 'stopped' | 'dead';
export interface BallState {
  pos: Vec3; // 中心の位置（m）。地面に接しているとき y = radius
  vel: Vec3; // m/s
  spin: Vec3; // 角速度ベクトル（rad/s）
  mode: BallMode;
}
export type BallEvent =
  | { type: 'bounce'; pos: Vec3; zone: Zone; inCourt: boolean }
  | { type: 'net'; pos: Vec3 }
  | { type: 'dead' }; // アウトエリアの外に出た

export function stepBall(state: BallState, dt: number): { state: BallState; events: BallEvent[] };
```

### 小ステップ分割（すり抜け防止）

1 回の更新で進む距離が大きい（50 m/s なら 1/120 秒で約 42cm）と、ネットをすり抜けたり、バウンド地点がずれたりする。
そこで `stepBall` の中で **1 回の小ステップの移動が `maxSubstepDistance` 以下になるよう分割** する（50 m/s で約 25 分割）。ボールは 1 つなので負荷は小さい。

### 飛行（要件 2）

各小ステップで加速度を求め、半陰的オイラー法（速度 → 位置の順に更新）で進める。

- 重力: `(0, −g, 0)`
- 空気抵抗: `−k_d · |v| · v`、`k_d = ½ ρ A C_d / m`（`A = π r²`）
- マグヌス効果: `k_l · |v|² · normalize(ω × v)`、`k_l = ½ ρ A C_L / m`
  - 揚力係数 `C_L = 1 / (2 + |v| / (r |ω|))`（テニスボールの実験式。回転が速いほど大きい）
  - 向きの確認: +z に飛ぶボールのトップスピンは `ω = (+, 0, 0)`、`ω × v` は下向き → 沈む
- 回転の減衰: `ω ← ω · exp(−spinDecayPerSecond · dt)`

### バウンド（要件 3）

小ステップの後に `pos.y < r` になったら:

1. 前の位置と今の位置を直線で結び、`y = r` になる点を **接地点** とする（判定の精度のため）
2. 鉛直方向: `vy ← −e · vy`
3. 横方向（地面との摩擦、薄い球殻の慣性モーメント `I = ⅔ m r²` を使う）
   - 接地点の滑り速度 `u = v_横 + ω × (0, −r, 0)`
   - 摩擦で与える速度変化の大きさ `J = min(μ (1 + e) |vy_前|, |u| / 2.5)`
     - 左の値 = 接地中ずっと滑る場合、右の値 = 途中で滑りが止まり転がる（グリップする）場合
   - `Δv = −J · normalize(u)`、`Δω = ((0, −r, 0) × Δv) / (⅔ r²)`
   - トップスピンは `u` が小さくなる（地面との滑りが少ない）ので勢いが残り、強ければ前へ加速する。バックスピンは `u` が大きくなり勢いを失う（要件 3.2）
4. `bounce` イベントを出す（接地点の `x, z`、区画、イン/アウト）
5. 跳ね返りの上向き速度が `rollingBounceSpeed` 未満なら `rolling` に移る（`y = r`、`vy = 0`）

接地した小ステップの残り時間は捨てる（最大でも 1.7cm 分なので影響は小さい）。

### 転がり・停止・場外（要件 3.4、決定事項 2）

- `rolling`: 横方向の速度を `rollingDeceleration` で減速。`stopSpeed` 未満で `stopped`
- アウトエリアの外（`|x| > ダブルス半幅 + 余白`、`|z| > 半長 + 余白`）に出たら `dead` にして `dead` イベントを出し、以後は計算しない

### ネットとの衝突（要件 4）

ネットを「`z = 0` の面で、高さ 0〜`netHeightAt(x)` の板」として扱う。`|x| > postX`（ポストの外）では判定しない（要件 4.3）。

ボールの中心からネットまでの距離（y-z 平面で測る）:

- `y ≤ h`（上端より下）: 距離 = `|z|`、押し返す向き `n = (0, 0, sign(z))`
- `y > h`（上端より上）: 距離 = 上端からの距離 `hypot(y − h, z)`、`n = normalize((0, y − h, z))`

距離が `r` 未満で、ネットに近づく向き（`v · n < 0`）なら衝突:

- `v ← v − (1 + e_net)(v · n) n`、ネットに沿った成分に `tangentialDamping` をかける
- ボールを距離 `r` の位置まで押し戻す
- `net` イベントを出す（ラリー中に 1 回の通過で 1 回だけ）

この 1 つの式で、**ネットの板に当たる（手前に落ちる）** と **白帯をかすめる（上向きの `n` で、越えるか落ちるかが当たり方で決まる）** の両方を表せる（要件 4.1, 4.2）。小ステップの移動は半径の半分以下なので、すり抜けない。

### イン/アウトの判定（要件 5.2）

`classifyPoint(x, z, margin)` に `margin` 引数を足し、境界を `margin` だけ外へ広げて判定する。バウンドでは `margin = ボールの半径` を渡す（ボールの中心がラインの外側の端から半径以内ならイン）。
`inCourt` は「シングルスコート内か」。サービスボックスかどうかは `zone.serviceBox` で見る（サーブの判定は `serve` で行う）。

### `Ball` クラス

```ts
export class Ball {
  state: BallState;
  /** 直前の update で発生したイベント */
  readonly events: readonly BallEvent[];
  launch(pos: Vec3, vel: Vec3, spin: Vec3): void; // 打球（イベントとネット通過の記録をリセット）
  update(dt: number): void; // dt × timeScale で stepBall を呼ぶ
}
```

イベントは update ごとに入れ替える（要件 5.4）。

## 回転 `physics/spin.ts`

```ts
/** 進行方向に対するトップスピン（rpm、負ならバックスピン）を回転ベクトルにする */
export function topspinVector(vel: Vec3, rpm: number): Vec3; // 軸 = normalize(cross(上, 横方向の速度))
export function rpmOf(spin: Vec3): number; // 回転の大きさ（rpm）
```

## 弾道の予測 `physics/predict.ts`（要件 6）

```ts
export interface TrajectoryPoint {
  t: number;
  pos: Vec3;
}
export interface Trajectory {
  points: TrajectoryPoint[]; // update 1 回ごとの位置
  events: (BallEvent & { t: number })[];
}
export function predict(state: BallState, maxTime: number, dt?: number): Trajectory;
export function firstBounce(
  traj: Trajectory,
): { t: number; pos: Vec3; zone: Zone; inCourt: boolean } | null;
export function crossingHeight(
  traj: Trajectory,
  height: number,
  descending?: boolean,
): TrajectoryPoint | null;
```

- `stepBall` を `dt`（既定は更新間隔）で繰り返すだけなので、実際の動きと一致する（要件 6.1）
- 状態はコピーして使い、元の状態を変えない（要件 6.3）
- `dead` / `stopped` になったら打ち切る

## 描画 `render/ball-renderer.ts`（要件 7）

```ts
export function ballDrawables(camera: Camera, state: BallState): Drawable[]; // 影とボール
export function drawOffscreenIndicator(ctx, camera, state): void; // 画面上端の印
export class BounceMarks {
  add(pos: Vec3): void;
  update(dt: number): void;
  drawables(camera: Camera): Drawable[];
}
```

- **ボール**: 投影した位置に円。半径 = `max(r × scale × visualScale, minRadiusPx)`（要件 7.1）
- **影**: 真下の地面に楕円（地面の円を投影）。高さ `y` に応じて、半径 = `r × visualScale × (1 + 0.15 y)`、不透明度 = `0.45 / (1 + 0.4 y)`（要件 7.2）
- **前後関係**: 影・ボールとも `camera.depthOf` を depth にして `RenderQueue` に入れる。同じ depth なら影を先に入れて、ボールが上に描かれるようにする（要件 7.3）
- **画面外の印**: ボールの投影位置の `y < 0` なら、画面上端の `x`（画面内に収める）に上向きの三角形を描き、その横に高さ（m）を出す（要件 7.4）
- **バウンドマーク**: 楕円の跡を `bounceMarkSeconds` かけて薄くしながら消す（要件 7.5、決定事項 1）

## 動作確認用画面（要件 9）

### 仮の打ち出し `scenes/sandbox-shots.ts`

クリックの種類ごとに仮の **打ち出し角** と **回転** を決め、狙った地点に最初のバウンドが来る **速さ** を二分探索で求める（5〜70 m/s、18 回）。速さごとの飛距離は `stepBall` を最初のバウンドまで回して求める（バウンドせずに場外へ出たら「遠すぎる」）。最終的なバウンド地点が狙いから 30cm 以内なら `reachable`。遠すぎる狙いでは、場外に出ずに落とせる最も遠い速さで打つ。1 回の計算は約 30ms（クリック時だけ）。

| クリック    | 打ち出し角 | 回転            |
| ----------- | ---------- | --------------- |
| 通常        | 8°         | トップ 1800 rpm |
| Shift       | 28°        | トップ 600 rpm  |
| Space       | 5°         | トップ 2500 rpm |
| Shift+Space | 45°        | トップ 300 rpm  |

正式な打ち出しの計算は `shot-system` で設計し、このファイルは置き換える。

### `court-scene.ts` の追加

- クリックで、目印の位置（高さ 1m）からマウスで指した地点へボールを打ち出す（指していなければ打たない）
- ボール・影・バウンドマーク・画面外の印を描く
- デバッグ表示に追加: 速度（km/h）・回転数（rpm）・高さ（m）・状態（`flying` など）・最後のバウンドの区画と `IN` / `OUT`、ネットに当たったら `NET`
- 開発用キー
  - **F6**: スローモーション（時間の倍率 × 0.25）の切り替え
  - **F7**: 予測した弾道の線の表示切り替え（打ち出し時に `predict` で 3 秒分を求め、点線で描く）
  - F5 はブラウザの再読み込みと重なるので使わない

## エラー・境界ケース

| ケース                               | 対応                                               |
| ------------------------------------ | -------------------------------------------------- |
| 高速でネットをすり抜ける             | 小ステップ分割（移動 ≤ 半径の半分）                |
| 1 回の更新でネットに何度も当たる     | 押し戻しで離れる。イベントは 1 回の通過につき 1 回 |
| ネットの真上でほぼ止まる             | 上向きの `n` で跳ね、重力でどちらかに落ちる        |
| 回転 0                               | `C_L` の計算で 0 除算しない（`                     | ω   | = 0` なら揚力なし） |
| 速度 0（停止中）                     | 空気抵抗・揚力の向きを計算しない                   |
| 狙った地点に届かない（仮の打ち出し） | 場外に出ずに落とせる最も遠い速さで打つ             |

## テスト方針

- `ball.test.ts`
  - 真空（空気抵抗 0）での自由落下が理論値と一致する
  - 空気抵抗があると、同じ初速で飛距離が短くなる
  - ITF のバウンド試験: 2.54m から落とすと 1.30〜1.50m 跳ねる
  - 同じ初速で、トップスピンは手前に、バックスピンは奥に落ちる
  - バウンド後の前向き速度: トップスピン ＞ 無回転 ＞ バックスピン、跳ねる高さ: トップスピン ＞ バックスピン
  - ネットの低い位置に当たると打った側に落ち、`net` イベントが出る
  - ネットの十分上を通ると `net` イベントは出ない
  - ポストの外を通るとネットに当たらない
  - 高速（70 m/s）でもネットをすり抜けない
  - ライン判定: 中心がラインの外側の端から 3cm 外ならイン、4cm 外ならアウト（半径 3.35cm）
  - 同じ初期状態から 2 回計算すると完全に一致する
  - 転がって止まる / アウトエリアの外で `dead`
- `spin.test.ts`: トップスピンの軸の向き（+z と -z の両方向）、`rpmOf` の換算
- `predict.test.ts`: 予測のバウンド地点が実際の `Ball` の更新と一致する / 予測しても元の状態が変わらない / `crossingHeight`
- `court.test.ts`: `margin` ありの区画判定
- 見た目（ボール・影・印・バウンドマーク）はブラウザで目視確認する

## 要件との対応

| 要件               | 設計箇所                                        |
| ------------------ | ----------------------------------------------- |
| 1 ボールの性質     | `config.ts` の `ball`                           |
| 2 飛行             | `stepBall` の飛行、`spin.ts`                    |
| 3 バウンド         | `stepBall` のバウンド・転がり、`config.surface` |
| 4 ネット           | `stepBall` のネットとの衝突、`config.net`       |
| 5 判定とイベント   | `BallEvent`、`classifyPoint(margin)`            |
| 6 弾道の予測       | `predict.ts`                                    |
| 7 描画             | `ball-renderer.ts`                              |
| 8 時間の速さ       | `config.ball.timeScale`、`Ball.update`          |
| 9 動作確認用の画面 | `sandbox-shots.ts`、`court-scene.ts`            |
