# Design: court-and-camera

## 概要

[requirements.md](requirements.md) の要件 1〜8 を実現する。
方針は foundation と同じく「**計算（寸法・区画判定・投影）は純粋な関数・クラスにしてテストし、描画は薄くする**」。

## ファイル構成

```
src/
├── config.ts                 # court / camera / courtSandbox セクションを追加。sandbox は削除
├── world/
│   ├── vec3.ts               # 3D ベクトルの型と計算
│   └── court.ts              # コートの寸法・区画判定・ネットの高さ・描くラインの一覧
├── render/
│   ├── camera.ts             # 投影（3D → 画面）と逆変換（画面 → 地面）
│   ├── render-queue.ts       # 奥行き順に並べて描く仕組み
│   └── court-renderer.ts     # コート面・ライン・ネットの描画
├── core/debug.ts             # 開発用ホットキーと、シーンからの追加表示に対応
└── scenes/
    ├── court-scene.ts        # 動作確認用のコート画面（sandbox.ts を置き換え）
    └── sandbox.ts            # 削除
tests/
├── world/court.test.ts
├── render/camera.test.ts
└── render/render-queue.test.ts
```

## 座標系（要件 2）

- 単位はメートル。`x`: 横、`y`: 高さ（地面が 0）、`z`: 奥行き
- 原点: ネット中央の地面
- 手前側（プレイヤーの初期エンド）が `z < 0`、奥側が `z > 0`
- ワールド座標は固定で、コートチェンジしても変わらない。変わるのはカメラの位置（要件 7）

```ts
// world/vec3.ts
export interface Vec3 {
  x: number;
  y: number;
  z: number;
}
export const vec3 = (x: number, y: number, z: number): Vec3 => ({ x, y, z });
// sub, dot, cross, normalize, scale, add
```

## 設定 `config.ts`（要件 1.3, 3.5）

```ts
court: {
  length: 23.77,            // ベースライン間
  singlesWidth: 8.23,
  doublesWidth: 10.97,
  serviceLineFromNet: 6.4,
  centerMarkLength: 0.1,
  lineWidth: 0.05,
  baselineWidth: 0.1,
  netHeightCenter: 0.914,
  netHeightPost: 1.07,
  postOutsideDoubles: 0.914, // ポストはダブルスのサイドラインから 0.914m 外側
  runoffBack: 6.4,          // ベースラインの後ろの余白
  runoffSide: 3.66,         // ダブルスのサイドラインの外の余白
},
camera: {
  height: 8,                // カメラの高さ
  behindBaseline: 14,       // 自分側ベースラインから後ろへの距離
  targetZ: -6,              // 注視点（自分側から見た z。ネットより手前）
  fovYDeg: 30,              // 縦の画角
  followX: 0.3,             // 追従する対象の x にどれだけついていくか
  near: 0.1,                // これより手前は描かない
},
courtSandbox: { markerSpeed: 6 },  // 仮の目印の速さ（m/秒）。後続 spec で削除
colors: {
  sky: '#0b1420',  surround: '#1e3d2f',  runoff: '#2f6b4f',
  court: '#2b5c8f', line: '#f5f5f5', net: 'rgba(20,20,20,0.75)', netTape: '#f5f5f5', post: '#d0d0d0',
},
```

カメラの初期値は試算で決めた（1280×720 の画面で、奥の余白の端が y≒83、奥のベースラインが y≒124、ネットが y≒249、手前のベースラインが y≒545、手前ベースラインの 3m 後ろが y≒698）。画面上部の余白はロブとスコア表示に使う。

## コート `world/court.ts`（要件 1, 2.3）

```ts
export type CourtSide = 'near' | 'far'; // z < 0 / z > 0
export type ServiceBox = 'deuce' | 'ad';
export type Zone =
  { kind: 'out' } | { kind: 'court'; side: CourtSide; serviceBox: ServiceBox | null };

export function classifyPoint(x: number, z: number): Zone;
export function netHeightAt(x: number): number; // ネット上端の高さ（ball-physics で使う）
export function sideOf(z: number): CourtSide;
export const halfLength: number; // 11.885
export const halfSinglesWidth: number; // 4.115
// 描画用：地面に描く長方形（ライン・コート面）の一覧
export function courtRects(): {
  kind: 'surface' | 'line';
  x0: number;
  z0: number;
  x1: number;
  z1: number;
}[];
```

- **区画判定**: ラインはコートに含む（ラインの外側の端までがイン）。シングルスの範囲 `|x| ≤ 4.115`、`|z| ≤ 11.885`
  - サービスボックス: `0 < |z| ≤ 6.40` で、中央線で左右に分ける
  - デュース / アド: そのエンドで構えた人から見て右がデュース
    - 手前側（+z を向く）: `x > 0` がデュース
    - 奥側（-z を向く）: `x < 0` がデュース
  - ネット直下（`z = 0`）と中央線上（`x = 0`）の扱い: `z = 0` はどちらのサイドにもせず `out`（ボールがネット下で弾むことは起きない）。`x = 0` はデュース側に含める（ラインはインの原則。中央線は両ボックスに属するが、判定側で「どちらのボックスか」を指定して使う。`ball-physics` / `serve` で `isInServiceBox(x, z, side, box)` を足す）
- **ライン**: 実寸の長方形で持つ。ラインは寸法の内側に引く（外側の端がコートの境界）
- **ネットの高さ**: 中央 0.914m からポスト 1.07m へ直線で上がる（実際はたるみの曲線だが、差は小さい）

## カメラ `render/camera.ts`（要件 3, 4, 7）

```ts
export interface Projected {
  x: number;
  y: number;
  scale: number;
  depth: number;
}

export class Camera {
  constructor(screenW: number, screenH: number);
  setEnd(end: CourtSide): void; // カメラをどちらのエンドの後ろに置くか
  get end(): CourtSide;
  follow(targetX: number): void; // 左右の追従（x = targetX * followX）
  project(p: Vec3): Projected | null; // カメラより後ろなら null
  groundAt(screenX: number, screenY: number): Vec3 | null; // 地面に対応しなければ null
  depthOf(p: Vec3): number; // 前後関係の比較用（大きいほど遠い）
  /** カメラから見た「前・右」方向（地面上）。WASD をカメラ基準にするのに使う */
  get groundForward(): Vec3;
  get groundRight(): Vec3;
}
```

- **位置**: エンドの向き `s`（手前 = +1, 奥 = -1）として
  - 位置 `(followX × 対象の x, height, -s × (halfLength + behindBaseline))`
  - 注視点 `(カメラの x, 0, s × targetZ)`（注視点も同じだけ横にずらし、向きは常にまっすぐ奥）
- **基底**: `forward = normalize(注視点 - 位置)`、`right = normalize(cross(up, forward))`、`up' = cross(forward, right)`
  - 奥側のエンドでは `forward` が -z を向くので、`right` が自動的に -x になる（画面の左右も正しく反転する）
- **投影**: カメラ空間 `(cx, cy, cz)` を求め、`f = (H/2) / tan(fovY/2)` として
  - `x = W/2 + f·cx/cz`、`y = H/2 − f·cy/cz`、`scale = f/cz`（1m が何 px か）、`depth = cz`
  - `cz < near` なら `null`
- **逆変換（地面）**: 画面の点を通る光線 `dir = forward + right·(x−W/2)/f − up'·(y−H/2)/f` を作り、`y = 0` との交点を求める。`dir.y ≥ 0`（地平線より上）なら `null`
- **地面の長方形の描画**: 長方形の 4 隅を投影して四角形として塗る（遠近法でも直線は直線のまま写るので、4 隅だけで正確に描ける）。カメラより手前側にはみ出す形は今回のカメラ位置では発生しない（アウトエリアの端より後ろにカメラがある）ので、クリップ処理は入れない

## 描画の前後関係 `render/render-queue.ts`（要件 6）

```ts
export interface Drawable {
  depth: number;
  draw(ctx: CanvasRenderingContext2D): void;
}
export class RenderQueue {
  push(item: Drawable): void;
  flush(ctx: CanvasRenderingContext2D): void; // depth の大きい順（遠い順）に描いて空にする。同じ depth は追加順
}
```

- 地面（コート面・ライン）は常に最初に、キューとは別に描く
- ネット・目印・後続のボール・影・プレイヤーはキューに入れる
- **ネットの depth**: ネットは横に長い板なので、物体ごとに「その物体の x でのネット」との比較になるよう、depth を **カメラの前方向に沿った z の距離** で統一する
  - `depthOf(p) = (p.z − カメラの z) × s`（カメラのエンドから見た奥行き。高さに左右されない）
  - ネットは `depthOf(z = 0)`。ネットより奥（相手側）の物体は depth が大きくなり、先に描かれてネットに隠れる

## コートの描画 `render/court-renderer.ts`（要件 5）

描く順:

1. 背景: 画面全体を `sky` で塗る → 遠くの地面の帯として、アウトエリアの外側の広い範囲を `surround` で塗る
2. アウトエリア（ダブルスの外側 3.66m・ベースラインの後ろ 6.4m）を `runoff` で塗る
3. コート面（ダブルスの範囲）を `court` で塗る
4. ライン（ベースライン 10cm、その他 5cm、センターマーク 10cm）を `line` で塗る。実寸の長方形を投影するので、遠いほど自然に細くなる（要件 5.3）
5. ネット（キューに入れる）: ポスト間をいくつかの区間に分け、地面〜上端の帯を `net` で半透明に塗る → 上端に白いテープ（5cm）→ 両端にポスト（縦の棒）

- コート面とラインは、カメラが変わったとき（エンド切り替え・追従）だけ投影し直すのではなく、**毎フレーム投影する**。点は数十個なので負荷は小さい（要件 5.4）

## 開発用の追加機能 `core/debug.ts`（要件 8.3, 8.4）

デバッグ表示に、シーンから情報とホットキーを登録できるようにする。

```ts
export interface DebugApi {
  addInfo(fn: () => string): void; // 表示する行を追加
  addHotkey(code: string, label: string, fn: () => void): void; // 開発用キー
}
```

- `Scene` にオプションの `attachDebug?(debug: DebugApi): void` を追加する。`main.ts` は開発時だけ呼ぶ
- 公開ビルドでは `debug.ts` 自体が読み込まれないので、ホットキーも存在しない
- 登録したホットキーは、デバッグ表示の中に一覧表示する

## 動作確認用シーン `scenes/court-scene.ts`（要件 8）

- 仮の目印: 地面の円（半径 0.3m）と高さ 1.8m の棒。WASD で **カメラ基準** に動く（W = カメラから見て奥）。速さは `courtSandbox.markerSpeed`
  - 動ける範囲はアウトエリアの中。ネットは越えられない（自分側のエンドの中だけ）
- カメラは目印の x に追従する
- マウスで指した地面の点に、黄色の円（半径 0.15m）を描く
- デバッグ表示に追加: 目印の座標、マウスが指す地点の座標（m、小数 2 桁）と区画名（例: `手前・デュースサービスボックス` / `奥・コート内` / `アウト`）
- 開発用キー **F4**: カメラのエンドを切り替える。目印も反対側のエンドの同じ位置（`x` と `z` を反転）へ移す
- `sandbox.ts` とそのテストは削除する（foundation 要件 8.3）

## エラー・境界ケース

| ケース                                    | 対応                                                        |
| ----------------------------------------- | ----------------------------------------------------------- |
| マウスが地平線より上                      | `groundAt` が `null`。印を描かず、区画名は `-`              |
| 点がカメラより後ろ                        | `project` が `null`。その点は描かない                       |
| ネットのポストより外の x でのネットの高さ | `netHeightAt` はポストより外では `0` を返す（ネットがない） |
| 区画判定でちょうどラインの上              | イン扱い（ラインの外側の端までコート）                      |

## テスト方針

- `court.test.ts`
  - 寸法: `halfLength = 11.885`、`halfSinglesWidth = 4.115`
  - 区画判定: コート中央付近・各サービスボックス・ライン上（イン）・ラインのわずかに外（アウト）・ダブルスの通路（シングルスではアウト）
  - デュース / アドが手前と奥で左右逆になる
  - ネットの高さ: 中央 0.914、ポストで 1.07、ポストより外で 0
- `camera.test.ts`
  - 注視点が画面中央に写る
  - 往復変換（地面の点 → 画面 → `groundAt`）で 1cm 以内に戻る（コート内の格子点で確認、両エンド）
  - 奥の余白の端・手前ベースラインの 3m 後ろが画面内に入る（要件 3.2）
  - 遠い点ほど `scale` が小さい
  - 奥側エンドでは画面の左右が反転する（`x > 0` の点が画面の左に写る）
  - 地平線より上の画面座標で `groundAt` が `null`
  - `depthOf`: ネットより相手側の点が、ネットより大きい depth になる（両エンド）
- `render-queue.test.ts`: 遠い順に描かれる / 同じ depth は追加順 / `flush` 後は空
- 描画の見た目は、ブラウザで目視確認する

## 要件との対応

| 要件               | 設計箇所                                   |
| ------------------ | ------------------------------------------ |
| 1 コートの寸法     | `config.ts` の `court`、`court.ts`         |
| 2 座標系           | 座標系の節、`vec3.ts`、`court.ts`          |
| 3 投影             | `camera.ts`、`config.ts` の `camera`       |
| 4 マウス → 地点    | `Camera.groundAt`                          |
| 5 コートの描画     | `court-renderer.ts`                        |
| 6 描画の前後関係   | `render-queue.ts`、`Camera.depthOf`        |
| 7 コートチェンジ   | `Camera.setEnd`                            |
| 8 動作確認用の画面 | `court-scene.ts`、`debug.ts` の `DebugApi` |
