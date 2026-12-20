# 映像の調整の引き継ぎメモ

ブランチ：`claude/practical-darwin-n0rizi`（`claude/adoring-thompson-mvgi2z` の続き。人物の作り直しはここにある）

## 確認のしかた（速い順）
| 目的 | コマンド | 時間の目安 |
|---|---|---|
| 静止画（低解像度） | `node scripts/render.mjs --w 640 --h 360 --stills 22.5,24.8 --mute --out out/x.mp4` | 1枚 数秒 |
| 変えた区間だけ下書き | `npm run render -- --draft --from 21.5 --to 29.5` | 8秒分で約30秒 |
| 人の見本（正面・斜め・横・後ろ） | `node scripts/cast.mjs --n mTee,fSkirt,mmPolo --rows 3 --w 1400 --h 1500 --out out/cast.png`（`--walk --t 0.3` で歩き姿、`--b f` で体型ごと） | 数秒 |
| 本番（横長） | `npm run render` | 約10分 |
| 本番（縦長） | `node scripts/render.mjs --w 720 --h 1280 --out out/yawatahama_briefing_vertical.mp4` | 約10分 |

- 秒数は**動画の時間**。台本は `web/story.js` に**台本の時間**で書いてあり、`web/timeline.js` の `WARP` で動画の時間に伸び縮みさせている（ナレーションの長さに合わせるため）。変換は `node -e "import('./web/timeline.js').then(m=>console.log(m.videoT(22.9)))"`。
- ロンドンの写真（`data/spots/*.jpg`）は権利の都合で Git に入れていない。新しいセッションには無いので、写真が出る場面（ちゃんぽん）は空になる。

## 主な場所
| 内容 | ファイル・目印 |
|---|---|
| カメラの動き・セリフ・各演出の時刻 | `web/story.js`（`KEYS`、`PHASES`、`THERMAL`、`ALERT`、`BOSS`、`RECONS`、`QUEUE`） |
| サーモグラフィの時間 | `web/story.js` の `THERMAL = [[20.1, 28.6]]`（台本の時間。警告 28.0 の後にグレーへ） |
| 誰がどこにいるか（行列・立ち止まる人・歩く人の配役、位置、向き、速さ） | `web/main.js` の `QUEUE_CAST` / `STANDERS` / `WALKERS`（行列の位置は `web/story.js` の `QUEUE`） |
| 配役の中身（体型・髪型・服・腕のポーズ・持ち物） | `web/people.js` の `CAST` |
| 体型の寸法（男性 m・女性 f・中年男性 mm） | `web/people.js` の `BODY`（肩幅・胸・胴・腰・首・手足の太さ・身長） |
| 服と温度 | `web/people.js` の `T`（肌・髪・靴など）、`TOPS`、`BOTTOMS` |
| 髪型（short / bald / cap / pony / bun / bob / long） | `web/people.js` の `headGeoms` |
| 歩き方・立ち方のくせ（体型ごと） | `web/people.js` の `GAIT`、`walkPose` / `standPose` / `legAngles` |
| 腕のポーズ（スマホ・腕組み・後ろ手・腰に手・ポケット・かばんのひも） | `web/people.js` の `setArm` |
| 人のぼんやり具合（熱のにじみ） | `web/main.js` の `HEAT_SOFT`（大きいほどぼんやり。`--soft 2.0` のように書き出し時に試せる） |
| アーケード内の店・照明・旗 | `web/main.js` の「アーケードの中の作り込み」ブロック（`LINES` に屋根付きの通りも含む） |
| 手前の通りの低い屋根 | `web/main.js` の `isCanopy` |
| HUD・警告画面 | `web/index.html`、`web/hud.css`（縦長は `.portrait` の上書き） |
| BGM・効果音 | `scripts/make-audio.mjs`（先頭の `MIX` で音量比） |

## 人の作り（2026-12 に作り直し）
- 体は「輪切りの断面をつないだ形」（`loft`）で、体型ごとの寸法から作る。男性は肩が広い逆三角形、女性はなで肩・くびれ・広い腰、中年男性は腹が出た樽型で首が短い。
- 立っている人も歩く人も同じ骨組み（関節つき）。立っている人は片脚に体重を乗せ、ゆっくり揺れて、ときどき首を振る。
- 温度は肌（顔・手・腕・脚）が一番高く、体に密着した服、ゆったりした服、靴・かばんの順に低い。眼鏡は暗い帯、はげた頭は熱く映る。
- 人はポリゴンの角が見えないよう、熱いところだけ広くにじませている（建物の線はにじませない）。
- 行列は店の入口（北＝カメラ側）を向いて並ぶ。手前の3人は中年男性・女性・男性の順。

## 決まりごと（ユーザーの希望）
- 看板などに**文字は入れない**（形だけ）。
- 人は**サーモグラフィのときだけ**見せる（グレーの画面は建物の構造だけ）。
- 配色は黒＋白い線が基本、オレンジはアクセントだけ。
- 人はくっきり描かず、**ぼんやりした熱のかたまり**に見せる（それでも男性・女性・中年男性はシルエットで分かること）。
- 説明は日本語で、簡潔に。確認はまず下書きで。

## 次の候補
1. 人の種類を増やす（お年寄り・子ども連れ・学生）。`BODY` に体型を足し、`CAST` に配役を足す
2. ちゃんぽんの写真の前後で、熱画像から写真へ溶けるように切り替える
3. 横長・縦長の最終版の書き出し
