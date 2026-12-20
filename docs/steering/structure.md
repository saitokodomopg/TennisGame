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

| フォルダ       | 役割                                                  |
| -------------- | ----------------------------------------------------- |
| `src/core/`    | 入力・ループ・画面サイズ                              |
| `src/world/`   | コートの寸法とベクトル                                |
| `src/physics/` | ボールの物理                                          |
| `src/player/`  | 移動と届く範囲                                        |
| `src/game/`    | 打球・判定・得点・CPU・試合の進行（DOM に依存しない） |
| `src/render/`  | Canvas への描画                                       |
| `src/scenes/`  | 試合と練習の画面                                      |
| `src/ui/`      | メニューとスコア表示（DOM）                           |
| `src/audio/`   | 効果音の合成                                          |
| `src/app.ts`   | 画面の切り替えと全体の流れ                            |
