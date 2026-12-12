# Tasks: court-and-camera

> 1 タスク = 1 回のレビューで確認できる大きさ。各タスクの「確認」が通ったら `- [x]` にする。
> 設計: [design.md](design.md) / 要件: [requirements.md](requirements.md)

- [x] 1. 設定とベクトル計算
  - 内容: `config.ts` に `court` / `camera` / `courtSandbox` / `colors` を追加する。`src/world/vec3.ts` を作る
  - 確認: 型チェックが通る
  - 要件: 1.1, 1.3, 3.5

- [x] 2. コートの寸法と区画判定
  - 内容: `src/world/court.ts`（`classifyPoint` / `sideOf` / `netHeightAt` / `courtRects`）を作る
  - テスト: `tests/world/court.test.ts`（寸法 / 各区画 / ライン上はイン / ラインのわずかに外はアウト / ダブルスの通路はアウト / デュース・アドが手前と奥で逆 / ネットの高さ）
  - 確認: テストが通る
  - 要件: 1.1, 1.2, 2.1〜2.3

- [x] 3. カメラ（投影と逆変換）
  - 内容: `src/render/camera.ts`（`setEnd` / `follow` / `project` / `groundAt` / `depthOf` / `groundForward` / `groundRight`）を作る
  - テスト: `tests/render/camera.test.ts`（注視点が画面中央 / 往復変換の誤差 1cm 以内・両エンド / 奥の余白と手前ベースラインの 3m 後ろが画面内 / 遠いほど scale が小さい / 奥側エンドで左右反転 / 地平線より上は null / ネットとの depth の大小・両エンド）
  - 確認: テストが通る
  - 要件: 3.1〜3.5, 4.1〜4.3, 6.2, 7.1

- [x] 4. 描画の前後関係
  - 内容: `src/render/render-queue.ts`（`RenderQueue`）を作る
  - テスト: `tests/render/render-queue.test.ts`（遠い順 / 同じ depth は追加順 / flush 後は空）
  - 確認: テストが通る
  - 要件: 6.1

- [x] 5. コートの描画
  - 内容: `src/render/court-renderer.ts`（背景・アウトエリア・コート面・ライン・ネット・ポスト）を作る
  - 確認: タスク 7 の画面で目視
  - 要件: 5.1〜5.4

- [x] 6. デバッグ表示の拡張
  - 内容: `debug.ts` に `DebugApi`（`addInfo` / `addHotkey`、ホットキーの一覧表示）を追加し、`Scene` に `attachDebug?` を追加する。`main.ts` で開発時だけ呼ぶ
  - 確認: 型チェックが通る / 公開ビルドにデバッグのコードが含まれない
  - 要件: 8.3, 8.4

- [x] 7. 動作確認用のコート画面
  - 内容: `src/scenes/court-scene.ts` を作り、`main.ts` のシーンを置き換える。`sandbox.ts` とそのテスト、`CONFIG.sandbox` を削除する
  - 確認（ブラウザで目視）:
    - コート・ライン・ネット・ポストが描かれ、遠くのラインほど細い
    - 奥のベースラインの後ろの余白と、手前のベースラインの後ろが画面に入る
    - WASD で目印がカメラ基準に動き（W で奥へ）、ネットを越えない / アウトエリアの外に出ない
    - カメラが目印の左右の動きに少しついていく
    - マウスで指した地点に黄色の円が出る。F3 の表示で座標と区画名が正しい（ライン付近・サービスボックスで確認）
    - F4 でカメラが反対のエンドに移り、画面の左右も反転する。目印も反対側に移る
    - 目印がネットの向こう側にあるとき（F4 の前後で確認）、ネットとの前後関係が正しい
    - F3 で UPS が約 120、FPS が画面の更新回数と同程度（処理落ちしていない）
  - 要件: 5.1〜5.4, 6.2, 7.2, 8.1〜8.4

- [x] 8. 仕上げ
  - 内容: Lint・テスト・ビルドを通し、コミットして push する。公開 URL で動作を確認する
  - 確認: GitHub Actions が成功する / 公開 URL でコート画面が表示される（F3・F4 は公開版では効かない）
  - 要件: foundation 要件 7
