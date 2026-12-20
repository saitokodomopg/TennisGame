# TennisGame

ブラウザで遊べるテニスゲーム「BASELINE」。遊び方は [説明書](docs/manual.md) を参照。

## 実行方法

Node.js 24 以上が必要。

```
npm install      # 初回のみ
npm run dev      # 開発サーバーを起動（変更は即時反映）
```

| 用途                     | コマンド                            | URL                                         |
| ------------------------ | ----------------------------------- | ------------------------------------------- |
| 開発・動作テスト         | `npm run dev`                       | http://localhost:5173/                      |
| 公開前の確認（ビルド版） | `npm run build` → `npm run preview` | http://localhost:4173/                      |
| 公開版                   | `main` への push で自動公開         | https://saitokodomopg.github.io/TennisGame/ |

ローカルのポートが使用中の場合は番号が変わるため、ターミナルに表示された URL を開く。

### 自動テスト

```
npm test             # 全テストを 1 回実行
npm run test:watch   # 変更を監視して繰り返し実行
```

自動テストはターミナル上で完結し、ブラウザや URL は使わない。

### 公開

`main` に push すると GitHub Actions が lint・テスト・ビルドを行い、すべて成功した場合だけ GitHub Pages に公開する。

## 開発の進め方（仕様駆動開発）

> 2026-12-20 から一時停止中。当面は仕様書を作らずに進め、文書は [説明書](docs/manual.md) だけを更新する。

1. **Steering**（[docs/steering/](docs/steering/)）— プロダクト全体の方針・技術・構成を決める
2. **Spec**（[specs/](specs/)）— 機能ごとに `requirements → design → tasks` の順で仕様を書き、各段階でレビュー・承認する
3. **Implement** — 承認済みの `tasks.md` に沿って実装し、タスクをチェックしていく

詳細は [specs/README.md](specs/README.md) を参照。

## ディレクトリ構成

```
TennisGame/
├── CLAUDE.md            # AI エージェント向けの作業ルール
├── docs/
│   ├── steering/        # プロダクト全体の方針（product / tech / structure）
│   └── decisions/       # 設計判断の記録（ADR）
├── specs/
│   ├── _template/       # 仕様書テンプレート
│   └── <feature>/       # 機能ごとの仕様（requirements / design / tasks）
├── src/                 # ゲームのソースコード
├── public/assets/       # 画像・音声などの静的アセット
└── tests/               # テスト
```
