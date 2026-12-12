# Design: foundation

## 概要

[requirements.md](requirements.md) の要件 1〜9 を実現する。
方針は「**DOM に触る部分を薄くし、ロジックは純粋な関数・クラスに分けてテストする**」。

## 環境

- Node.js 24（ローカル: v24.13.0 / CI も 24）
- npm

## ファイル構成

```
TennisGame/
├── index.html                  # <canvas id="game"> を 1 つ置くだけ
├── package.json
├── tsconfig.json               # strict
├── vite.config.ts              # base: './'、Vitest 設定
├── eslint.config.js            # flat config + typescript-eslint + eslint-config-prettier
├── .prettierrc.json
├── .prettierignore
├── .github/workflows/deploy.yml
├── src/
│   ├── main.ts                 # 起動処理：各部品を組み立てて開始
│   ├── config.ts               # 調整用パラメーター（要件 5）
│   ├── style.css               # 余白なし・スクロールなし・黒背景
│   ├── core/
│   │   ├── loop.ts             # 固定タイムステップのゲームループ（要件 3）
│   │   ├── viewport.ts         # 論理解像度 ↔ 画面サイズの計算（要件 2）
│   │   ├── screen.ts           # Canvas の生成・リサイズ・DPR 対応（要件 2）
│   │   ├── input.ts            # 入力状態の管理（DOM 非依存）（要件 4）
│   │   ├── dom-input.ts        # DOM イベントを input.ts へ渡す（要件 4）
│   │   └── debug.ts            # デバッグ表示（要件 6）
│   └── scenes/
│       ├── scene.ts            # Scene インターフェース
│       └── sandbox.ts          # 動作確認用の仮画面（要件 8）
└── tests/core/
    ├── loop.test.ts
    ├── viewport.test.ts
    └── input.test.ts
```

## npm scripts（要件 1, 9）

| script       | 内容                               |
| ------------ | ---------------------------------- |
| `dev`        | `vite`                             |
| `build`      | `tsc --noEmit && vite build`       |
| `preview`    | `vite preview`（ビルド結果の確認） |
| `test`       | `vitest run`                       |
| `test:watch` | `vitest`                           |
| `lint`       | `eslint .`                         |
| `format`     | `prettier --write .`               |

## 設定ファイル `config.ts`（要件 5）

```ts
export const CONFIG = {
  screen: { width: 1280, height: 720 },
  loop: {
    stepSeconds: 1 / 120, // 更新間隔
    maxStepsPerFrame: 10, // 1 フレームの更新回数の上限
    maxFrameDeltaSeconds: 0.25, // これを超える経過時間は切り捨て
  },
  debug: { toggleKey: 'F3' },
  sandbox: { moveSpeed: 400 }, // 論理 px / 秒（後続 spec で削除）
} as const;
```

後続の spec は、このオブジェクトにセクション（`ball`, `player` など）を追加する。

## 各部品の設計

### 1. ゲームループ `loop.ts`（要件 3）

計算部分を純粋関数に分ける。

```ts
// 経過時間から、今回のフレームで何回更新するかを決める
export function advance(
  accumulator: number,
  frameDelta: number,
  step: number,
  maxSteps: number,
  maxFrameDelta: number,
): { steps: number; accumulator: number; alpha: number };
```

- `frameDelta` は `maxFrameDelta` で切り捨てる（タブ復帰などの対策）
- `accumulator += frameDelta` から `step` ずつ引き、`steps` を数える
- `steps` が `maxSteps` に達したら、残りの `accumulator` を捨てる（早送り防止）
- `alpha = accumulator / step`（描画の補間用。今は使わないが返しておく）

`GameLoop` クラスは `requestAnimationFrame` で `advance` を呼び、`update(step)` を `steps` 回、`render(alpha)` を 1 回呼ぶ。

**タブ非表示（要件 3.4）**: `visibilitychange` で非表示になったら rAF を止める。表示に戻ったら前回時刻をリセットしてから再開する（溜まった時間を一気に進めない）。

### 2. 画面 `viewport.ts` / `screen.ts`（要件 2）

```ts
export interface Viewport {
  scale: number; // 論理 px → CSS px の倍率
  cssWidth: number;
  cssHeight: number;
  offsetX: number;
  offsetY: number; // 中央寄せの余白
  pixelWidth: number;
  pixelHeight: number; // canvas の実ピクセル数（DPR 込み）
}
export function computeViewport(
  winW: number,
  winH: number,
  dpr: number,
  logicalW: number,
  logicalH: number,
): Viewport;
export function clientToLogical(
  clientX: number,
  clientY: number,
  rect: { left: number; top: number },
  scale: number,
): { x: number; y: number };
```

- `scale = min(winW / logicalW, winH / logicalH)`
- canvas の CSS サイズは `logical × scale`、実ピクセルは `CSS サイズ × dpr`（整数に丸める）
- 描画前に `ctx.setTransform(scale*dpr, 0, 0, scale*dpr, 0, 0)` を設定する。各シーンは常に 1280×720 の座標で描けばよい
- `Screen` クラスは `resize` イベントで再計算する。canvas は CSS で画面中央に置く
- スクロールバー対策（要件 2.4）: `html, body { margin:0; height:100%; overflow:hidden; background:#000 }`

### 3. 入力 `input.ts` / `dom-input.ts`（要件 4）

DOM に依存しない `InputState` と、DOM イベントを渡す `bindDomInput` に分ける。

```ts
export type GameKey = 'W' | 'A' | 'S' | 'D' | 'Space' | 'Shift';
export interface Click {
  x: number;
  y: number; // 論理座標
  shift: boolean;
  space: boolean;
}
export class InputState {
  // DOM 側から呼ぶ
  keyDown(key: GameKey): void;
  keyUp(key: GameKey): void;
  mouseMove(x: number, y: number): void;
  click(x: number, y: number, shift: boolean): void; // space は内部の押下状態から決める
  releaseAll(): void;

  // ゲームループから、毎回の update の最初に呼ぶ
  beginStep(): void;

  // ゲーム側から読む
  isDown(key: GameKey): boolean;
  wasPressed(key: GameKey): boolean; // この update で押された
  wasReleased(key: GameKey): boolean; // この update で離された
  readonly mouse: { x: number; y: number };
  readonly clicks: readonly Click[]; // この update で発生したクリック
}
```

- **イベントはキューに溜め、`beginStep()` で 1 回分の update に反映する**
  - 1 つのフレーム内に update が複数回あっても、押した瞬間・クリックは最初の 1 回にだけ現れる（二重に処理しない）
  - update の間に「押して離した」場合も、押した瞬間・離した瞬間の両方を取りこぼさない
- キーは `KeyboardEvent.code` で判定する（日本語配列・入力モードの影響を受けない）
  - `KeyW/KeyA/KeyS/KeyD` → `W/A/S/D`、`Space` → `Space`、`ShiftLeft/ShiftRight` → `Shift`
  - キーの押しっぱなしによる自動リピート（`event.repeat`）は無視する
- クリック時の Shift は `MouseEvent.shiftKey`、Space は `InputState` 内の押下状態を使う（要件 4.3）
- `bindDomInput(canvas, state, screen)`:
  - `keydown`/`keyup` は `window` で受ける。Space と矢印キーは `preventDefault()`（要件 4.4）
  - `pointermove`/`pointerdown`（左ボタンのみ）は canvas で受け、`clientToLogical` で変換する
  - `contextmenu` は canvas で `preventDefault()`（要件 4.4）
  - `window` の `blur` と、タブが非表示になったときに `releaseAll()`（要件 4.5）

### 4. シーン `scene.ts`

```ts
export interface Scene {
  update(dt: number, input: InputState): void;
  render(ctx: CanvasRenderingContext2D, alpha: number): void;
}
```

後続の spec で、試合画面やタイトル画面をこのインターフェースで作る。シーン切り替えは `game-flow-ui` で設計する。

### 5. デバッグ表示 `debug.ts`（要件 6）

- `import.meta.env.DEV` が true のときだけ有効にする。公開ビルドでは処理ごと取り除かれる（要件 6.2）
- F3 で表示を切り替える（ブラウザ既定の「検索」を `preventDefault()` で止める）
- 表示内容: FPS（1 秒あたりの描画回数）、UPS（1 秒あたりの更新回数）、押下中のキー、マウス座標
- 画面左上に半透明の背景つきで、シーンの描画の後に重ねる

### 6. 動作確認用シーン `sandbox.ts`（要件 8）

- 緑の四角形（40×40）を WASD で `CONFIG.sandbox.moveSpeed` の速さで動かす。画面の外には出さない
- マウス位置に十字の印を描く
- クリックするたびに、種類（`通常` / `Shift` / `Space` / `Shift+Space`）と回数を画面中央上に表示する
- 後続 spec で試合画面に置き換えたら削除する（要件 8.3）

### 7. 起動処理 `main.ts`

1. `Screen` を作り canvas を準備する
2. `InputState` を作り `bindDomInput` で接続する
3. `SandboxScene` と `DebugOverlay` を作る
4. `GameLoop` を開始する
   - update: `input.beginStep()` → `scene.update(step, input)` → `debug.update(...)`
   - render: 画面を消す → `scene.render(ctx, alpha)` → `debug.render(ctx)`

## Web 公開（要件 7）

- `vite.config.ts` で `base: './'`（相対パス）。リポジトリ名に関係なく、サブパスでもファイルを読み込める（要件 7.3）
  - 将来 URL でページを切り替える仕組み（ルーター）を入れる場合は見直す
- `.github/workflows/deploy.yml`
  - トリガー: `main` への push、手動実行
  - `build` ジョブ: checkout → setup-node（24、npm キャッシュ）→ `npm ci` → `npm run lint` → `npm test` → `npm run build` → `actions/upload-pages-artifact`（`dist/`）
  - `deploy` ジョブ: `build` 成功時のみ `actions/deploy-pages`（要件 7.2）
  - 権限: `pages: write`, `id-token: write`
- GitHub 側で Pages の公開元を「GitHub Actions」にする（リポジトリ作成時の手作業）

## コード品質（要件 9）

- ESLint: `@eslint/js` の recommended + `typescript-eslint` の recommended + `eslint-config-prettier`（Prettier と競合するルールを無効化、要件 9.3）
- 対象外: `dist/`, `node_modules/`
- Prettier: `singleQuote: true`, `printWidth: 100`、他は既定値

## エラー・境界ケース

| ケース                         | 対応                                                                 |
| ------------------------------ | -------------------------------------------------------------------- |
| 処理落ち・長時間のタブ非表示   | `maxFrameDelta` で切り捨て、`maxSteps` を超えた分は捨てる            |
| キーを押したままウィンドウ外へ | `blur` で `releaseAll()`                                             |
| update の間に押して離す        | イベントキューで両方を反映する                                       |
| 極端に小さいウィンドウ         | `scale` が小さくなるだけで崩れない。0 以下にならないよう下限を設ける |
| Canvas 2D が使えない           | 画面に「お使いのブラウザは対応していません」と表示する               |

## テスト方針

Vitest（環境: node）で、DOM を使わない部分を単体テストする。

- `loop.test.ts`: 通常時の更新回数、端数の持ち越し、`maxSteps` で打ち切り、`maxFrameDelta` での切り捨て
- `viewport.test.ts`: 横長・縦長ウィンドウでの倍率と余白、DPR 2 の実ピクセル数、クリック座標の変換
- `input.test.ts`: 押した瞬間・離した瞬間が 1 回の update だけ有効、update の間の押して離す、`releaseAll`、クリック時の Space/Shift の記録
- DOM との接続・描画は、`npm run dev` で動作確認用の画面を見て確認する

## 要件との対応

| 要件                 | 設計箇所                                |
| -------------------- | --------------------------------------- |
| 1 開発環境           | npm scripts、tsconfig                   |
| 2 画面               | `viewport.ts`, `screen.ts`, `style.css` |
| 3 ゲームループ       | `loop.ts`                               |
| 4 入力管理           | `input.ts`, `dom-input.ts`              |
| 5 調整用パラメーター | `config.ts`                             |
| 6 デバッグ表示       | `debug.ts`                              |
| 7 Web 公開           | `vite.config.ts`, `deploy.yml`          |
| 8 動作確認用の画面   | `sandbox.ts`                            |
| 9 コード品質         | `eslint.config.js`, `.prettierrc.json`  |
