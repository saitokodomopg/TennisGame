# Design: player-movement

## 概要

[requirements.md](requirements.md) の要件 1〜7 を実現する。
移動は **純粋な関数 `stepPlayer(state, intent, dt) → state`**、届く範囲は **純粋な関数 `reachContact(player, from, to)`** にし、描画と切り離してテストする。キー入力は「移動の指示（`MoveIntent`）」に変換してから渡すので、CPU も同じ関数を使える。

## ファイル構成

```
src/
├── config.ts                  # player / reach / playerRender を追加、courtSandbox を削除
├── player/
│   ├── player.ts              # PlayerState、stepPlayer、構え、エンドの変更
│   ├── intent.ts              # MoveIntent、キー入力 → MoveIntent
│   └── reach.ts               # 届く範囲の判定
├── render/
│   ├── player-pose.ts         # 走りと構えの姿勢（関節の位置）の計算
│   └── player-renderer.ts     # プレイヤー・影・届く範囲の描画
└── scenes/
    ├── court-scene.ts         # 目印をプレイヤーに置き換え、開発用キーを追加
    └── sandbox-feed.ts        # 動作確認用の仮の球出し（後続 spec で削除）
tests/
├── player/player.test.ts
├── player/intent.test.ts
├── player/reach.test.ts
├── render/player-pose.test.ts
├── scenes/sandbox-feed.test.ts
└── scenes/court-scene.test.ts # プレイヤーのテストを追加
```

## 設定 `config.ts`

```ts
player: {
  maxSpeed: 6,          // m/s
  acceleration: 30,     // m/s²（最高速度まで 0.2 秒）
  deceleration: 40,     // m/s²（停止まで 0.15 秒）
  boundaryMargin: 0.3,  // ネットとアウトエリアの端から離す距離（m）
  handedness: 'right',
  startBehindBaseline: 1, // 最初の立ち位置（ベースラインの後ろ、m）
},
reach: {
  forehand: 1.5,        // フォア側（m）
  backhand: 1.3,        // バック側（m）
  offSide: 0.5,         // 構えと逆側（m）
  depth: 0.8,           // 前後それぞれ（m）
  height: 2.6,          // 高さの上限（m）
},
playerRender: {
  height: 1.8,          // 身長（m）
  strideLength: 2.2,    // 脚が 1 周期動く間に進む距離（m）
  stanceBlendSeconds: 0.12, // 構えの切り替えにかける時間（見た目だけ）
  // 服・肌・髪・ラケットの色
},
```

`handedness` は左利きの値も型として受け付ける（`'right' | 'left'`）。選ぶ画面は作らない。

## 自分から見た座標

プレイヤーの処理は「自分から見た右 `right`・前 `forward`」で考え、ワールド座標とは `sideSign(end)`（手前 = +1、奥 = −1）で変換する。

- `world.x = right × sign`、`world.z = forward × sign`
- 自分側のコートは、どちらのエンドでも `z × sign < 0` になる

カメラは常に人間のプレイヤーの後ろに置くので、自分から見た方向と画面上の方向は一致する（要件 1.1, 5.3）。

## プレイヤーの状態と移動 `player/player.ts`（要件 1〜3, 5）

```ts
export type BodySide = 'right' | 'left'; // 自分から見た側
export type Stroke = 'forehand' | 'backhand';

export interface PlayerState {
  end: CourtSide;
  pos: Vec3; // 足元の中心（y = 0）
  vel: Vec3; // m/s（y = 0）
  side: BodySide; // 構えている側
  handedness: BodySide;
}

export function createPlayer(end: CourtSide): PlayerState; // ベースラインの後ろ中央、フォアハンド
export function stepPlayer(s: PlayerState, intent: MoveIntent, dt: number): PlayerState;
export function strokeOf(s: PlayerState): Stroke; // side === handedness ならフォア
export function changeEnd(s: PlayerState, end: CourtSide): PlayerState;
```

`stepPlayer` は元の状態を変えず、次の順に計算する。

1. **構え**: `intent.right > 0` なら右、`< 0` なら左、`0` なら直前のまま（要件 3.1〜3.3）。速度は見ない（要件 3.6）
2. **目標の速度**: `intent` の長さが 1 を超えたら 1 に縮め、`maxSpeed` をかけてワールド座標に変換する（斜めも同じ最高速度。要件 1.2）
3. **速度の変化**: 今の速度を目標の速度へ、1 回に `率 × dt` まで近づける（要件 1.4）
   - 指示がない、または今の速度と目標が逆向き（内積 < 0）なら `deceleration`
   - それ以外は `acceleration`
   - 切り返しでは、速度が 0 を通ってから逆へ加速する（要件 1.5）。逆向きの最高速度まで約 0.35 秒
4. **位置**: `pos + vel × dt`
5. **範囲の制限**: x と z を別々に範囲へ収め、止められた軸の速度だけを 0 にする。もう一方の軸は動き続けるので、端に沿って滑る（要件 2.3, 2.4）

動ける範囲は、端から `boundaryMargin` だけ内側。

- x: `±(ダブルス半幅 + runoffSide − boundaryMargin)`
- 自分から見た z: `−(コート半長 + runoffBack − boundaryMargin)` 〜 `−boundaryMargin`（ネットの手前）

`changeEnd` は、エンドが変わるときだけ位置を `(−x, 0, −z)` に移し、速度を 0 にする（要件 5.4）。構えは自分から見た側なので変えない。

## 移動の指示 `player/intent.ts`（要件 1.3, 5.2）

```ts
/** 自分から見た移動の方向。各 -1〜1 */
export interface MoveIntent {
  right: number;
  forward: number;
}
export function intentFromKeys(input: InputState): MoveIntent;
```

`right = D − A`、`forward = W − S`。反対の 2 方向を同時に押すと 0 になる。CPU は 1 未満の値を渡して、ゆっくり動くこともできる。

## 届く範囲 `player/reach.ts`（要件 4）

プレイヤーの足元を基準にした箱で表す。

| 方向（自分から見て） | 範囲                                        |
| -------------------- | ------------------------------------------- |
| 構えている側         | `forehand`（1.5m）または `backhand`（1.3m） |
| 構えと逆側           | `offSide`（0.5m）                           |
| 前後                 | それぞれ `depth`（0.8m）                    |
| 高さ                 | 地面 〜 `height`（2.6m）                    |

前方向は **ネットの面まで** に切り詰める。ネット際に立っても、相手側にあるボールには届かない。

```ts
export interface ReachBox {
  minRight: number;
  maxRight: number;
  minForward: number;
  maxForward: number;
  maxHeight: number;
}
export function reachBox(player: PlayerState): ReachBox;
/** その瞬間に届くか */
export function canReach(player: PlayerState, ballPos: Vec3): boolean;
/** from から to へ動く間に届く範囲へ入る最初の点。t は 0〜1。入らなければ null */
export function reachContact(
  player: PlayerState,
  from: Vec3,
  to: Vec3,
): { t: number; pos: Vec3 } | null;
```

- `reachContact` は、線分と箱の交差を軸ごとの区間の重なりで求める。1 回の更新でボールが箱を飛び越えても見つかる（要件 4.6）
- 判定はボールの中心で行う。ボールの半径（3cm）は範囲の調整幅に比べて小さいので無視する
- どの関数も引数を変更しない（要件 4.7）
- 画面に出ていないボール（`mode === 'dead'`）は、呼び出す側で除く

## 描画（要件 6）

### 姿勢 `render/player-pose.ts`

```ts
/** 見た目だけの状態。移動や判定には影響しない */
export interface PoseState {
  phase: number; // 脚の動きの位相（ラジアン）
  stance: number; // 構え。-1（左）〜 +1（右）
}
export function createPose(player: PlayerState): PoseState;
export function stepPose(pose: PoseState, player: PlayerState, dt: number): PoseState;
/** 関節の位置（ワールド座標） */
export function joints(player: PlayerState, pose: PoseState): Joints;
```

- 位相は **進んだ距離** に応じて進める（`速さ × dt / strideLength × 2π`）。速いほど脚が速く動く（要件 6.5）
- 足は進む方向に沿って前後に振り、振り幅は速さに比例させる。速さ 0 では、膝を軽く曲げて足を肩幅に開いた構えになる
- `stance` は `stanceBlendSeconds` かけて構えの側へ動かす。判定に使う `side` はすぐに切り替わる
- フォア: 利き手でラケットを構え、反対の腕は前に出す。バック: 両手でラケットを持つ
- 手とラケットの前への突き出しは 0.3m 未満にし、ネット際でもネットを突き抜けないようにする

### 描画 `render/player-renderer.ts`

```ts
export function playerDrawables(camera: Camera, player: PlayerState, pose: PoseState): Drawable[]; // 影と体
export function reachDrawable(camera: Camera, player: PlayerState, active: boolean): Drawable;
```

- 関節を 3D の点として投影し、太さのある線（丸い端）で胴体・腕・脚を、円で頭を、楕円の枠でラケットを描く。太さは `Projected.scale` で決まるので、遠近法に合う（要件 6.1）
- 部位はカメラから遠い順に描く。腕とラケットが体の前後どちらにあっても正しく重なる
- **後ろ姿と正面**（要件 6.6）: `player.end === camera.end` なら後ろ姿（頭全体を髪の色）、違えば正面（顔を描く）
- 影は足元の地面の円（半径 約 0.35m）（要件 6.2）
- 体全体を 1 つの `Drawable` にし、depth は足元の位置で決める。影を先に入れて、体が影の上に描かれるようにする（要件 6.3）

## 動作確認用の画面（要件 7）

### `court-scene.ts` の変更

`update` の順序:

1. F6 中なら `dt` に 0.25 をかけ、プレイヤー・姿勢・ボール・バウンドマークのすべてに同じ値を使う（要件 7.7）
2. `intentFromKeys` → `stepPlayer` → `stepPose`
3. カメラの追従、狙いの地点の更新
4. クリックがあれば、プレイヤーの位置（高さ 1m）からボールを打ち出す（要件 7.2）
5. ボールを更新し、更新前後の位置で `reachContact` を調べる

`CONFIG.ball.timeScale` は、これまでどおりボールだけに効く。値を下げると、プレイヤーの速さはそのままで球に追いつきやすくなる。

デバッグ表示: `Player 位置 / 速さ / フォア・バック` と `Reach 届く・届かない`。今の `Marker` の行と置き換える（要件 7.5）。

| キー | 動作                                                         |
| ---- | ------------------------------------------------------------ |
| F4   | カメラとプレイヤーのエンドを切り替える（`changeEnd` を使う） |
| F6   | スローモーション（プレイヤーにも効くようにする）             |
| F8   | 球出し（新規）                                               |
| F9   | 届く範囲の表示（新規）                                       |

届く範囲は箱の枠と地面の面で描き、届く間は色を変える。1 回の更新だけの通過も見えるように、色は最後に届いてから 0.15 秒間残す（要件 7.4）。

### 仮の球出し `scenes/sandbox-feed.ts`（要件 7.3）

```ts
/** n 回目の球出し。同じ n と同じプレイヤーの位置からは同じ球になる */
export function solveFeed(player: PlayerState, n: number): { from: Vec3; vel: Vec3; spin: Vec3 };
```

- 相手側のベースライン中央・高さ 1m から、`solveSandboxLaunch` の通常ショットで打つ
- バウンドさせる地点（自分から見た座標）
  - 左右: プレイヤーの位置から `+1, −2.5, +4, −1, +2.5, −4` m と順にずらし、シングルスの内側 0.3m に収める。乱数は使わない
  - 前後: プレイヤーの 4m 前。ただしネットから 7〜11m の間に収める（ネットにかからず、コートに入る範囲）
- 今の物理で試算した結果: プレイヤーがネットから 3 / 8 / 11 / 13m、左右のずれが 0.8 / 2 / 3.5m の 12 通りすべてで、ネットに触れずにコート内でバウンドした。ベースラインの後ろ（13m）では、打ってから約 1.07 秒後に高さ約 0.76m で届く

## エラー・境界ケース

| ケース                               | 対応                                                                                   |
| ------------------------------------ | -------------------------------------------------------------------------------------- |
| フォーカスを失った                   | `InputState` が全キーを離すので、減速して止まる                                        |
| コートの角に向かって走り続ける       | 両方の軸の速度が 0 になる                                                              |
| 1 回の更新で速度が 0 を通り過ぎる    | 目標の速度を超えないように近づけるので、振動しない                                     |
| 構えを切り替えた瞬間にボールが来る   | 判定は `side` ですぐに切り替わる。見た目は最大 0.12 秒遅れる                           |
| ボールが範囲の中から始まる           | `reachContact` は `t = 0` を返す                                                       |
| ボールが動いていない（線分の長さ 0） | 点が箱の中にあるかどうかで判定する                                                     |
| ネット際のボール                     | 届く範囲をネットの面で切り詰める                                                       |
| プレイヤーも同じ更新の中で動く       | 移動後の位置で判定する。1 回の移動は最大 5cm で、範囲に比べて小さい                    |
| 1 回の更新の途中でバウンドする       | 更新前後の位置を直線で結ぶので軌道は数 cm ずれるが、範囲は地面まであるので影響は小さい |

## テスト方針

- `player.test.ts`
  - 約 0.2 秒で最高速度になり、それを超えない。斜めでも同じ最高速度になる
  - キーを離すと約 0.15 秒で止まる。切り返しでは速度が 0 を通ってから逆向きになる
  - 範囲の四方の端で止まり、端に沿って滑る。止められた軸の速度は 0 になる
  - 右 / 左で構えが変わり、前後だけ・入力なしでは変わらない。減速中も入力の向きに従う
  - 右利き・左利きのフォア / バック
  - 奥のエンドでは、同じ指示で手前とちょうど点対称に動く
  - `changeEnd` の位置・速度・構え。同じエンドを指定したら何も変わらない
  - 元の状態が変わらず、同じ入力から同じ結果になる
- `intent.test.ts`: 各キー、斜め、反対の 2 方向の同時押し
- `reach.test.ts`
  - フォア側・バック側・逆側・前後・高さの、境界のすぐ内と外。奥のエンドでも同じ
  - 1 回の更新で箱を飛び越える速い球を見つける。横や上を通り過ぎる球は `null`
  - ネットの向こうのボールには届かない
- `player-pose.test.ts`
  - 止まっていれば位相が進まず、速いほど速く進む
  - 構えと同じ側にラケットがある。ネット際でもラケットがネットを越えない
- `sandbox-feed.test.ts`: 6 通りのずれと複数の立ち位置（両エンド）で、ネットに触れずに自分側のコートへバウンドする
- `court-scene.test.ts`
  - 球出しの球が届く範囲に入ると `Reach` の表示が変わる
  - F4 でプレイヤーが反対のエンドへ移る。F6 でプレイヤーの動きも遅くなる
- 見た目（体型、走り、後ろ姿と正面、前後関係、60fps）はブラウザで目視確認する

## 要件との対応

| 要件               | 設計箇所                                                |
| ------------------ | ------------------------------------------------------- |
| 1 移動             | `stepPlayer` の 2〜4、`intentFromKeys`、`config.player` |
| 2 動ける範囲       | `stepPlayer` の 5                                       |
| 3 構え             | `stepPlayer` の 1、`strokeOf`、`createPlayer`           |
| 4 ボールが届く範囲 | `reach.ts`、`config.reach`                              |
| 5 手前と奥の両方   | `sideSign` による変換、`MoveIntent`、`changeEnd`        |
| 6 描画             | `player-pose.ts`、`player-renderer.ts`                  |
| 7 動作確認用の画面 | `court-scene.ts`、`sandbox-feed.ts`                     |
