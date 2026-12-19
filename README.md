# 八幡浜 SF風ブリーフィング映像（試作）

愛媛県八幡浜市を舞台に、SF作品によく出てくる「作戦ブリーフィング」風の映像を作ります。
3D地形とHUD（照準・座標・テロップ）を three.js で描き、効果音・BGM付きの mp4 に書き出します（約30秒）。

流れ：宇和海から湾へ進入 → 港・道の駅みなっと → 新町へ降下し、**通りを高度5mで北上** → 上昇して向灘の段々畑を標高解析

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
- 無音で書き出す：`npm run render -- --mute`
- Playwright（Chromium）が必要です。手元のPCで動かす場合は `npm i -D playwright && npx playwright install chromium` を実行してください。

## 構成

| ファイル | 役割 |
|---|---|
| `scripts/fetch-data.mjs` | 標高（5m→10mで補完）・建物・道路・航空写真のタイルを取得し、ローカル座標[m]に変換 |
| `web/geo.js` | 範囲・原点（八幡浜市役所）・地点の座標 |
| `web/timeline.js` | **台本**：カメラの動き、テロップ、マーカー、強調範囲、写真の濃さ、実写に切り替わる瞬間 `REAL_FLASHES`（ここを編集すれば演出が変わります） |
| `scripts/make-audio.mjs` | 効果音・BGMをプログラムで合成（台本のきっかけに同期。素材のライセンス不要）。音量比は先頭の `MIX` で調整 |
| `web/main.js` | three.js のシーン（地形・海・建物・道路・発光）とHUDの更新 |
| `scripts/render.mjs` | ブラウザで1コマずつ描画し、ffmpeg で mp4 に変換 |

## データの出典・注意

- 出典：国土地理院（標高タイル dem5a / dem、地理院地図Vector experimental_bvmap、シームレス空中写真 seamlessphoto）を加工して作成
- 航空写真は全域 z16（約2m/画素）、港〜新町のみ z18（約0.5m/画素）
- 地点の座標：国土地理院 地名検索
- **建物の高さは、データにないため建物の種別から推定した値です**（普通建物 約7m、堅ろう建物 約14m など）
- テロップの「作戦名」などは演出上の架空の設定です
