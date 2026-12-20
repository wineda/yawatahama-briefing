# 八幡浜 SF風ブリーフィング映像（試作）

筋書き：腹ぺこで生意気なハッカーが、八幡浜港の周辺調査のブリーフィング中に、老舗ちゃんぽん屋「お食事処 ロンドン」へ寄り道してしまう。調べるほどお腹が空き、画面の警告が課長に告げ口して「ちゃんと仕事してる？」と連絡が来ても言い返し、最後は調査を放り出して店の行列に並びに行く。

愛媛県八幡浜市を舞台に、SF作品によく出てくる「作戦ブリーフィング」風の映像を作ります。
3D地形とHUD（照準・座標・テロップ）を three.js で描き、効果音・BGM付きの mp4 に書き出します（約42秒）。

流れ：宇和海から湾へ進入 → 港・道の駅みなっと → 新町へ降下 → **地上5mで新町アーケードを走り、八幡浜ちゃんぽんの名店（ロンドン → 丸山 → イーグル）を照合** → 上昇して向灘の段々畑を標高解析

参考：[【作り方解説】SFによくあるブリーフィング風動画の作り方（PLATEAU × three.js）](https://www.youtube.com/watch?v=IM9h3sDfwfA)
八幡浜市には PLATEAU（国交省3D都市モデル）がないため、**国土地理院のデータ**で代わりに作っています。

## 使い方

```bash
npm install
npm run fetch     # 国土地理院からデータ取得 → data/ （加工済みデータは同梱済み）
npm run preview   # http://127.0.0.1:5173/web/index.html?mode=play でブラウザ再生
npm run render    # out/yawatahama_briefing.mp4 を書き出し（ffmpeg が必要。音声も自動生成）
npm run audio     # 効果音・BGMだけ生成 → out/audio.wav
```

- 解像度などの指定：`npm run render -- --w 1920 --h 1080 --fps 30 --crf 20`
- 確認用の静止画だけ書き出す：`npm run render -- --stills 5,15.5,24`
- 確認用の下書き（640×360・15コマ/秒、区間指定）：`npm run render -- --draft --from 17 --to 25`（8秒分で約30秒。全体でも約2分）
- 冒頭に「つかみ」（警告の場面を一瞬→砂嵐→本編）を付ける：`node scripts/add-teaser.mjs out/本編.mp4 out/完成.mp4`
- ショート版（約30秒・冒頭はプロンプト入力・最後は砂嵐）：`node scripts/render.mjs --cut short --w 1080 --h 1920 --out out/short.mp4`。声は `node scripts/make-short-voice.mjs` で今の8本から切り出す
- 無音で書き出す：`npm run render -- --mute`
- Playwright（Chromium）が必要です。手元のPCで動かす場合は `npm i -D playwright && npx playwright install chromium` を実行してください。

## 構成

| ファイル | 役割 |
|---|---|
| `scripts/fetch-data.mjs` | 標高（5m→10mで補完）・建物・道路・航空写真のタイルを取得し、ローカル座標[m]に変換 |
| `web/geo.js` | 範囲・原点（八幡浜市役所）・地点やお店の座標、**主要な建物の高さ（`LANDMARKS`）、アーケードの寸法（`ARCADE`）** |
| `web/story.js` | **台本**（物語の時間で記述）：カメラの動き、テロップ、マーカー、強調範囲、写真の濃さ、実写に切り替わる瞬間 `REAL_FLASHES`（ここを編集すれば演出が変わります） |
| `scripts/make-audio.mjs` | 効果音・BGMをプログラムで合成（台本のきっかけに同期。素材のライセンス不要）。音量比は先頭の `MIX` で調整 |
| `web/main.js` | three.js のシーン（地形・海・建物・道路・発光）とHUDの更新 |
| `web/people.js` | サーモグラフィに映る人（体型・髪型・服・立ち方・歩き方） |
| `web/cast.html`・`scripts/cast.mjs` | 人の見本を並べて画像にする確認用ページ（映像には使わない） |
| `scripts/render.mjs` | ブラウザで1コマずつ描画し、ffmpeg で mp4 に変換 |

## お店の写真を使う

`data/spots/london_queue.jpg`（行列）と `data/spots/london_dish.jpg`（料理）が、ロンドンの場面で一瞬だけ画面いっぱいに出ます（無ければお店の真上の空中写真）。
表示する時刻・見出しは `web/story.js` の `RECONS` で変えられます。写真は権利の都合でリポジトリには入れていません（`.gitignore`）。

## ナレーション
- 声：Gemini TTS（Fenrir）。`data/voice/raw/` が生成したままの音声、`data/voice/1.wav〜8.wav` は長い間を詰めて 8% 速くしたものです。
- 以前の声（VOICEVOX:夜語トバリ）は `scripts/make-voice.mjs` で作れます。
- 動画の長さはナレーションに合わせて伸び縮みします：`web/timeline.js` の `WARP`（物語の秒 → 動画の秒）を調整します。
- セリフは `web/story.js` の `PHASES` の `line`（字幕）と `say`（読み方。字幕と違うときだけ）で決めます。
- セリフを変えたら、VOICEVOX エンジンを起動（http://127.0.0.1:50021）してから `node scripts/make-voice.mjs` で作り直します。
- 前のセリフが終わる前に次のフェーズが来たときは、自動で後ろにずらします（`voiceSchedule`）。字幕も声に合わせて出ます。
- 利用条件：クレジット「VOICEVOX:夜語トバリ」を表示すれば商用・非商用で利用可（動画の出典欄に表示済み）。

## データの出典・注意

- 出典：国土地理院（標高タイル dem5a / dem、地理院地図Vector experimental_bvmap、シームレス空中写真 seamlessphoto）を加工して作成
- 航空写真は全域 z16（約2m/画素）、港〜新町のみ z18（約0.5m/画素）
- 地点の座標：国土地理院 地名検索／住所検索
- お店の座標は住所から求めた値です。**イーグル（仲之町358-2）は番地まで求められなかったため、仲之町の代表点（概略位置）**です。正しい位置は `web/geo.js` で直せます
- 市役所・みなっとの高さは推定値です（`LANDMARKS` で修正可能）
- アーケードは国土地理院データの無壁舎（屋根の形）をもとに、アーチ屋根として描いています
- **建物の高さは、データにないため建物の種別から推定した値です**（普通建物 約7m、堅ろう建物 約14m など）
- テロップの「作戦名」などは演出上の架空の設定です
