# Structure — 構成方針

## ディレクトリ

| パス               | 用途                                            |
| ------------------ | ----------------------------------------------- |
| `specs/<feature>/` | 機能ごとの仕様（requirements / design / tasks） |
| `docs/steering/`   | プロダクト全体の方針                            |
| `docs/decisions/`  | ADR（`NNNN-title.md`）                          |
| `src/`             | ゲームのソースコード                            |
| `public/assets/`   | 画像・音声などの静的アセット                    |
| `tests/`           | テスト                                          |

## 命名規則

- spec フォルダ: kebab-case（例: `specs/rally-physics/`）
- ADR: 4 桁連番 + kebab-case（例: `0001-choose-rendering-engine.md`）

## src/ の内部構成

- 技術スタック決定後に記載する
