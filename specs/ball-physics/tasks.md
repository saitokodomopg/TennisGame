# Tasks: ball-physics

> 1 タスク = 1 回のレビューで確認できる大きさ。各タスクの「確認」が通ったら `- [x]` にする。
> 設計: [design.md](design.md) / 要件: [requirements.md](requirements.md)

- [x] 1. 設定と回転の変換
  - 内容: `config.ts` に `ball` / `surface` / `net` / `ballRender` を追加する。`src/physics/spin.ts`（`topspinVector` / `rpmOf`）を作る
  - テスト: `tests/physics/spin.test.ts`（+z / -z 方向のトップスピンの軸、バックスピンは逆向き、rpm の換算）
  - 確認: テストが通る
  - 要件: 1.1, 1.2

- [x] 2. イン/アウト判定の余白
  - 内容: `court.ts` の `classifyPoint` に `margin` 引数（既定 0）を追加する
  - テスト: `tests/world/court.test.ts` に追加（中心がラインの外側の端から 3cm 外ならイン、4cm 外ならアウト）
  - 確認: 既存を含むテストが通る
  - 要件: 5.2

- [x] 3. 飛行
  - 内容: `src/physics/ball.ts` に `BallState` / `stepBall` の飛行部分（小ステップ分割・重力・空気抵抗・マグヌス効果・回転の減衰）を作る
  - テスト: `tests/physics/ball.test.ts`（真空での自由落下が理論値と一致 / 空気抵抗で飛距離が短くなる / 同じ初速でトップスピンは手前・バックスピンは奥に落ちる / 2 回計算して完全に一致）
  - 確認: テストが通る
  - 要件: 2.1〜2.4

- [x] 4. バウンド・転がり・場外
  - 内容: `stepBall` に接地点の補間・反発・摩擦と回転の変化・`bounce` イベント・転がり・停止・`dead` を追加する
  - テスト: `ball.test.ts` に追加（ITF のバウンド試験 1.30〜1.50m / バウンド後の前向き速度 トップ ＞ 無回転 ＞ バック / 跳ねる高さ トップ ＞ バック / `bounce` イベントの地点と区画 / 転がって止まる / アウトエリアの外で `dead`）
  - 確認: テストが通る
  - 要件: 3.1〜3.4, 5.1, 5.2, 5.4

- [x] 5. ネットとの衝突
  - 内容: `stepBall` にネットとの衝突（板と白帯）・`net` イベントを追加する。`Ball` クラス（`launch` / `update` / `events`、`timeScale`）を作る
  - テスト: `ball.test.ts` に追加（低い位置に当たると打った側に落ちて `net` イベント / 十分上を通るとイベントなし / ポストの外は当たらない / 70 m/s でもすり抜けない / 白帯をかすめると勢いが落ちる / 1 回の通過でイベントは 1 回）
  - 確認: テストが通る
  - 要件: 4.1〜4.4, 5.3, 8.1

- [x] 6. 弾道の予測
  - 内容: `src/physics/predict.ts`（`predict` / `firstBounce` / `crossingHeight`）を作る
  - テスト: `tests/physics/predict.test.ts`（予測のバウンド地点が `Ball` の実際の更新と一致 / 元の状態が変わらない / `crossingHeight` の上り・下り）
  - 確認: テストが通る
  - 要件: 6.1〜6.3

- [x] 7. 描画
  - 内容: `src/render/ball-renderer.ts`（`ballDrawables` / `drawOffscreenIndicator` / `BounceMarks`）を作る
  - 確認: タスク 9 の画面で目視
  - 要件: 7.1〜7.5

- [x] 8. 仮の打ち出し
  - 内容: `src/scenes/sandbox-shots.ts`（クリックの種類ごとの角度と回転、二分探索で速さを求める）を作る
  - テスト: `tests/scenes/sandbox-shots.test.ts`（届く範囲の狙いでは、最初のバウンドが狙った地点から 30cm 以内 / 遠すぎる狙いでは reachable が false で、場外に出ずに奥へ落ちる）
  - 確認: テストが通る
  - 要件: 9.1

- [x] 9. 動作確認用画面への組み込み
  - 内容: `court-scene.ts` にボールの打ち出し・描画・デバッグ表示・F6（スロー）・F7（予測線）を追加する
  - 確認（ブラウザで目視）:
    - クリックで目印からマウスの方向へボールが飛び、狙った地点付近で最初のバウンドをする
    - 4 種類のクリックで弾道が変わる（Shift / Shift+Space は高く、Space は低く速い）
    - ボールの大きさが遠近で変わり、影が高さに応じて薄く・大きくなる
    - 奥のコートのボールと影がネットの後ろに描かれる
    - 大ロブで画面上端に印が出る
    - バウンドした所に跡が出て 1.5 秒で消える
    - ネットに当たると手前に落ち、デバッグ表示に `NET` が出る
    - デバッグ表示の速度・回転数・高さ・区画・IN/OUT がそれらしい値
    - F6 でスローになり、F7 で予測線が出て実際の弾道と重なる
    - F4 でエンドを切り替えても同じように動く
  - 要件: 7.1〜7.5, 9.1〜9.4

- [ ] 10. 仕上げ
  - 内容: Lint・テスト・ビルドを通し、コミットして push する。公開 URL で動作を確認する
  - 確認: GitHub Actions が成功する / 公開 URL でボールを打てる
  - 要件: foundation 要件 7
