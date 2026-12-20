# 引き継ぎ：ナレーションの声のトーンを8本でそろえる

ブランチ：`claude/adoring-thompson-mvgi2z`

## 困っていること
Gemini TTS で作ったナレーション8本（`data/voice/1.wav〜8.wav`）の声のトーンがそろっていない。
セリフごとに別人が話しているように聞こえる。

## 今の作り方（原因と思われる点）
- `scripts/make-voice-gemini.mjs` は、**1セリフにつき1回ずつ** API を呼んでいる。
  そのため呼ぶたびに声の高さ・年齢感・距離感がばらつく。
- 現在の音声は `gemini-3.8-flash-tts`、声は `Fenrir`。
  このモデルは文の指示を読み上げてしまうため、`TAGGED` の英語タグ（`[sighs]` `[annoyed]` など）で演技をつけている。
  セリフごとにタグがまったく違うことも、ばらつきを大きくしていると思われる。
- 生成直後の音声は `data/voice/raw/` にある。
  `data/voice/N.wav` は、そこから0.3秒を超える間を約0.3秒に詰め、`atempo=1.08` で8%速くしたもの。
  この加工は Python で一度だけ手作業で行っており、スクリプトには入っていない。

## やってほしいこと（案。順に試し、良いものを採用）
1. **8本を1回の API 呼び出しで作る。**
   全セリフを1つの台本としてまとめて渡し、1本の音声として生成する。
   その後、セリフ間の無音で8つに切り分ける。
   - 切り分けが確実になるよう、セリフ間に長めの間（`[long pause]` など）を入れる。
   - 切れ目が8つにならないときは、無音の長い順に7か所で切るなどの予備の方法を用意する。
2. **全セリフ共通の声の指定を必ず付ける。**
   例：`[young androgynous voice, low-key, bored hacker, close mic]`。
   感情タグは控えめにする（大きく変えるのは7番の「はあ？」だけ）。
3. **後処理をスクリプトにまとめる。**
   無音のトリム、長い間の圧縮、速さの調整、セリフごとの音量そろえ（loudnorm で同じ LUFS に）を行う。
   `raw/` に生成そのまま、`data/voice/` に加工後を保存する。
4. 必要なら、同じ設定で数回生成し、聞き比べ用に `out/voice_takes/` に出す。
5. スクリプトの整理（リファクタリング）。
   - モデルごとのプロンプト分岐、聞き比べ、本番生成、後処理を分ける。
   - セリフ本文は `web/story.js` の `PHASES[].line` を唯一の元にする（`TAGGED` との二重管理をやめる）。

## 守ること
- キーは環境変数 `GEMINI_API_KEY`。
  Node の fetch をプロキシ経由にするため、実行時は `NODE_USE_ENV_PROXY=1` を付ける。
- 無料枠では Pro の TTS は 429 になる（前回のセッションで確認済み）。
- 声を作り直したら `data/voice/index.json` の `dur` を更新する。
  `speaker` は動画の出典表示に出るので、正しい名前にする。

## 声を差し替えたあと（映像との合わせ方）
- 映像の時間は `web/timeline.js` の `WARP`（物語の秒 → 動画の秒）で、セリフの長さに合わせて伸び縮みする。
- 各セリフは「フェーズの頭＋0.1秒」から始まり、前のセリフが終わっていなければ後ろにずれる。
  セリフの長さが変わったら、次の手順で確認する。

  ```sh
  node -e "import('./web/timeline.js').then(m=>{const ix=JSON.parse(require('fs').readFileSync('data/voice/index.json'));const s=m.voiceSchedule(ix.lines);for(const[k,v]of Object.entries(s))console.log(k,v.start.toFixed(2),(v.start+v.dur).toFixed(2),'次のフェーズ',(m.PHASES.find(p=>p.no==+k+1)||{}).t)})"
  ```

  セリフの終わりが次のフェーズの頭に食い込んでいたら、`WARP` の動画の秒を後ろにずらす。
- 効果音とBGM：`node scripts/make-audio.mjs`
- 動画：`node scripts/render.mjs`（720p。約11分）
  静止画だけ確認するとき：`node scripts/render.mjs --stills 20,22.6 --mute --out out/test.mp4`
- ロンドンの写真2枚（`data/spots/london_queue.jpg`, `london_dish.jpg`）は権利の都合で git に入れていない。
  新しいセッションで動画を書き出すときは、ユーザーに写真を送ってもらう。
  声だけ作ってプッシュし、書き出しは元のセッションで行う形でもよい。

## 結果（対応済み）
- `scripts/make-voice-gemini.mjs` を作り直した。
  - 8本を1回の API 呼び出しで読ませる（全体に共通の声タグ、感情タグは1番 `[sighs]` と7番 `[annoyed]` だけ）。
  - セリフ本文は `web/story.js` の `say`（なければ `line`）だけを使う。1・2・4番にも `say` を足した。
  - 切り分け：セリフ間の間と「……」の間は長さが重なり、無音の長さだけでは切れなかった。
    Gemini（gemini-3.5-flash-lite）に各セリフの読み始めを聞いて近くの無音で切り、
    だめなら文字数からの見積もりで切る。切った8本はセリフを見せずにひらがなで書き起こさせ、
    読みと長さ・一致度を比べて合格したものだけ使う（どちらも不合格ならエラー）。
  - 後処理（前後の無音削り、0.3秒超の間を0.3秒に、atempo=1.08、-18 LUFS にそろえる）をスクリプトに入れた。
  - `--takes N`（聞き比べ用に out/voice_takes/）、`--resplit <フォルダ>`、`--process` を追加。
- 5回生成し、4回は自動で正しく切れた（1回は切り分け不合格で自動的に失敗扱い）。
- 声の高さ（基本周波数の中央値）の8本のばらつき：作り直し前 4.3半音（110〜236Hz）→ 採用版 1.4半音（134〜175Hz）。
- 1番が長くなったので `WARP` の 2〜6番の動画の秒を後ろにずらした（全体の長さ 44.5秒は同じ）。
- `data/voice/raw/full.wav` は生成そのままの1本。`--resplit data/voice` で切り分けからやり直せる。
