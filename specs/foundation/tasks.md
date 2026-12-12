# Tasks: foundation

> 1 タスク = 1 回のレビューで確認できる大きさ。各タスクの「確認」が通ったら `- [x]` にする。
> 設計: [design.md](design.md) / 要件: [requirements.md](requirements.md)

- [x] 1. プロジェクトの初期設定
  - 内容: `package.json`、TypeScript（strict）、Vite、Vitest を導入する。`index.html`・`src/main.ts`・`src/style.css` を置き、真っ黒な画面が出るところまで
  - 確認: `npm run dev` で画面が開く / `npm run build` が成功する / わざと型エラーを入れると `build` が失敗する / `npm test` が動く（テスト 0 件で可）
  - 要件: 1.1〜1.5, 2.4

- [x] 2. ESLint / Prettier の導入
  - 内容: `eslint.config.js`、`.prettierrc.json`、`.prettierignore` を作り、`lint` / `format` scripts を追加する
  - 確認: `npm run lint` がエラー 0 件 / `npm run format` で整形される / Prettier 整形後に lint エラーが出ない
  - 要件: 9.1〜9.3

- [x] 3. 設定ファイル
  - 内容: `src/config.ts` に `CONFIG` を作る（screen / loop / debug / sandbox）
  - 確認: 他のファイルから `CONFIG` を読み込んで型が効く
  - 要件: 5.1, 5.2

- [x] 4. ゲームループ
  - 内容: `src/core/loop.ts` に `advance()` と `GameLoop` を作る。タブ非表示中は止める
  - テスト: `tests/core/loop.test.ts`（通常時の更新回数 / 端数の持ち越し / `maxSteps` で打ち切り / `maxFrameDelta` で切り捨て）
  - 確認: テストが通る
  - 要件: 3.1〜3.4

- [x] 5. 画面（Canvas）
  - 内容: `src/core/viewport.ts`（`computeViewport` / `clientToLogical`）と `src/core/screen.ts`（Canvas の生成・リサイズ・DPR 対応）を作る。Canvas 2D が使えない場合のメッセージ表示も入れる
  - テスト: `tests/core/viewport.test.ts`（横長・縦長ウィンドウ / DPR 2 / クリック座標の変換 / 極小ウィンドウ）
  - 確認: テストが通る / ウィンドウサイズを変えても 16:9 のまま中央に表示され、スクロールバーが出ない
  - 要件: 2.1〜2.4

- [x] 6. 入力管理
  - 内容: `src/core/input.ts`（`InputState`）と `src/core/dom-input.ts`（`bindDomInput`）を作る
  - テスト: `tests/core/input.test.ts`（押した瞬間・離した瞬間が 1 回の update だけ有効 / update の間に押して離す / キーリピートの無視 / `releaseAll` / クリック時の Shift・Space の記録）
  - 確認: テストが通る
  - 要件: 4.1〜4.5

- [x] 7. 動作確認用シーンと起動処理
  - 内容: `src/scenes/scene.ts`（`Scene`）、`src/scenes/sandbox.ts`（動く四角形・十字の印・クリック種類の表示）を作り、`main.ts` で全部品を組み立てる
  - 確認（ブラウザで目視）:
    - WASD で四角形が動き、画面外に出ない
    - マウス位置に十字が出る（ウィンドウサイズを変えてもずれない）
    - クリックの種類（通常 / Shift / Space / Shift+Space）が正しく表示される
    - Space でページがスクロールしない / 右クリックメニューが出ない
    - キーを押したまま別ウィンドウへ切り替えても、四角形が動き続けない
    - 日本語入力モードでも WASD が効く
  - 要件: 3.2, 4.4, 4.5, 8.1〜8.3

- [x] 8. デバッグ表示
  - 内容: `src/core/debug.ts`（FPS / UPS / 押下中のキー / マウス座標）を作り、`main.ts` に組み込む
  - 確認: 開発サーバーで F3 を押すと表示が切り替わり、UPS が約 120 になる / ブラウザの検索窓が開かない / `npm run build` → `npm run preview` では F3 を押しても表示されない
  - 要件: 6.1, 6.2

- [x] 9. GitHub Actions による自動公開
  - 内容: `.github/workflows/deploy.yml` を作る（Lint → テスト → ビルド → Pages へ公開）。`vite.config.ts` の `base: './'` を確認する
  - 確認: `npm run build` → `npm run preview` で正しく表示される / ワークフローの書式が正しい（実際の公開はタスク 10 で確認）
  - 要件: 7.1〜7.3

- [ ] 10. GitHub リポジトリの作成と初回公開 **（ユーザーの確認が必要）**
  - 内容: リポジトリ名と公開範囲（public / private）をユーザーに確認する → 初回コミット → `gh` で GitHub にリポジトリを作成して push → Pages の公開元を「GitHub Actions」に設定する
  - 確認: Actions が成功する / 公開 URL で動作確認用の画面が表示され、WASD・クリックが効く / わざと失敗するテストで push すると公開されない（確認後に元に戻す）
  - 要件: 7.1〜7.3
