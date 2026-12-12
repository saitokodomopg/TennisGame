# TennisGame

ブラウザで遊べるテニスゲーム。Web 上での公開を前提とする。

## 開発の進め方（仕様駆動開発）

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
