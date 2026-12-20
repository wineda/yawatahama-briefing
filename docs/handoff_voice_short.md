# 引き継ぎ：ショート版の新しいセリフ1本を録る

## やること
ショート版（`--cut short`）の1番のセリフ **「ちゃんぽん？　へー、そうなんだ。」** を Gemini TTS で作り、
`data/voice/extra/1.wav` に置いてプッシュする。ほかのセリフは録り直さない。

## 場面と感情
- 主人公が AI に「愛媛県八幡浜市を調査して。ついでに、美味しいものも。」と打ち込む。
- 地図の上に八幡浜の名物の候補（ちゃんぽん・じゃこカツ・みかん・太刀魚の巻き焼き）が出て、ちゃんぽんが1位で選ばれる。
- それを見て、**ちょっと意外そうに、軽く感心する**。「ちゃんぽん？」は軽い疑問、「へー、そうなんだ。」は小さくうなずく感じ。
- 生意気でだるそうな、いつもの主人公（本編と同じ声・同じ距離感）。大げさに驚かない。

## 条件
- 声：本編と同じ **Fenrir**、モデルも本編と同じ（`scripts/make-voice-gemini.mjs` の既定）。
- 長さ：**1.6〜2.2秒**（動画では 4.3秒から 6.6秒の間に収める。2.3秒を超えると次のセリフに重なる）。
- 後処理は本編と同じ（前後の無音を削る、0.3秒を超える間は0.3秒に、atempo=1.08、-18 LUFS）。
- 読み：`say` は `ちゃんぽん？　へー、そうなんだ。`（web/story.js の SHORT ブロックで設定済み）。
- トーンが本編の2番「っていうか、ちゃんぽん屋多くない？」（`data/voice/2.wav`）と別人に聞こえないこと。
  可能なら2番と続けて1回で生成し、1番の部分だけ切り出すとそろいやすい（docs/handoff_voice_consistency.md）。

## 置いたあと
1. `node scripts/make-short-voice.mjs` を実行（`data/voice/short/1.wav` と index.json が更新される）。
2. `data/voice/extra/1.wav` と `data/voice/short/` をコミットしてブランチ `claude/adoring-thompson-mvgi2z` にプッシュ。
3. 確認するなら：`node scripts/render.mjs --cut short --draft --w 540 --h 960 --from 2.5 --to 9.5 --out out/draft_cands.mp4`
