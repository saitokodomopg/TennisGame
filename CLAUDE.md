# CLAUDE.md

> **現在は仕様駆動を一時停止中（2026-12-20〜、ユーザーの指示）。**
> 当面はバイブコーディングで進め、仕様書の作成と承認は省く。文書は [docs/manual.md](docs/manual.md)（ゲームの説明書）だけを、遊び方が変わったときに更新する。`specs/` は過去の記録として残す。
> 以下の「ルール」は、ユーザーが再開を指示するまで適用しない。

このプロジェクトは **仕様駆動開発（Spec-Driven Development）** で進める。

## ルール

- 実装の前に必ず仕様を書く。順序は `requirements.md → design.md → tasks.md`。
- 各フェーズの終わりでユーザーの承認を得てから次のフェーズへ進む。承認前に次の文書やコードを書かない。
- 実装は承認済み `tasks.md` のタスク単位で行い、完了したら `- [x]` にする。
- 実装中に仕様との食い違いが見つかったら、コードではなく先に仕様を更新し、ユーザーに確認する。
- 全体方針は [docs/steering/](docs/steering/) に従う。方針を変える判断は [docs/decisions/](docs/decisions/) に ADR として残す。

## 参照

- ゲームの説明書: [docs/manual.md](docs/manual.md)
- プロダクト方針: [docs/steering/product.md](docs/steering/product.md)
- 技術方針: [docs/steering/tech.md](docs/steering/tech.md)
- 構成方針: [docs/steering/structure.md](docs/steering/structure.md)
- 仕様の書き方: [specs/README.md](specs/README.md)
