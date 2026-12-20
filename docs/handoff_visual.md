# 映像の調整の引き継ぎメモ

ブランチ：`claude/adoring-thompson-mvgi2z`（この続きもここにコミットする）

## 確認のしかた（速い順）
| 目的 | コマンド | 時間の目安 |
|---|---|---|
| 静止画（低解像度） | `node scripts/render.mjs --w 640 --h 360 --stills 22.5,24.8 --mute --out out/x.mp4` | 1枚 数秒 |
| 変えた区間だけ下書き | `npm run render -- --draft --from 21.5 --to 29.5` | 8秒分で約30秒 |
| 本番（横長） | `npm run render` | 約10分 |
| 本番（縦長） | `node scripts/render.mjs --w 720 --h 1280 --out out/yawatahama_briefing_vertical.mp4` | 約10分 |

- 秒数は**動画の時間**。台本は `web/story.js` に**台本の時間**で書いてあり、`web/timeline.js` の `WARP` で動画の時間に伸び縮みさせている（ナレーションの長さに合わせるため）。変換は `node -e "import('./web/timeline.js').then(m=>console.log(m.videoT(22.9)))"`。
- ロンドンの写真（`data/spots/*.jpg`）は権利の都合で Git に入れていない。新しいセッションには無いので、写真が出る場面（ちゃんぽん）は空になる。

## 主な場所
| 内容 | ファイル・目印 |
|---|---|
| カメラの動き・セリフ・各演出の時刻 | `web/story.js`（`KEYS`、`PHASES`、`THERMAL`、`ALERT`、`BOSS`、`RECONS`、`QUEUE`） |
| サーモグラフィの時間 | `web/story.js` の `THERMAL = [[20.1, 28.6]]`（台本の時間。警告 28.0 の後にグレーへ） |
| 歩く人の一覧（位置・向き・ポーズ・速さ） | `web/main.js` の `const WALKERS` |
| 歩き方の計算 | `web/main.js` の `function poseWalker` / `legAngles`（もも・ひざ・足首・骨盤・胴・腕の角度） |
| 行列・立ち止まる人の形 | `web/main.js` の `function person` |
| アーケード内の店・照明・旗 | `web/main.js` の「アーケードの中の作り込み」ブロック（`LINES` に屋根付きの通りも含む） |
| 手前の通りの低い屋根 | `web/main.js` の `isCanopy` |
| HUD・警告画面 | `web/index.html`、`web/hud.css`（縦長は `.portrait` の上書き） |
| BGM・効果音 | `scripts/make-audio.mjs`（先頭の `MIX` で音量比） |

## 決まりごと（ユーザーの希望）
- 看板などに**文字は入れない**（形だけ）。
- 人は**サーモグラフィのときだけ**見せる（グレーの画面は建物の構造だけ）。
- 配色は黒＋白い線が基本、オレンジはアクセントだけ。
- 説明は日本語で、簡潔に。確認はまず下書きで。

## 次の候補
1. 歩く人ごとの個性（大股・小股、腕の振り、ポケットに手を入れる など）
2. ちゃんぽんの写真の前後で、熱画像から写真へ溶けるように切り替える
3. 横長・縦長の最終版の書き出し
