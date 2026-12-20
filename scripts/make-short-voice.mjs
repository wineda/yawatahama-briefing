// ショート版の声：今のナレーション（data/voice/1〜8.wav）から、使う部分だけを切り出して data/voice/short/ に置く
// 録り直しをしないので、声のトーンは本編とそろったまま。区切り位置は無音の位置（ffmpeg silencedetect）から決めた
//   node scripts/make-short-voice.mjs
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';

// セリフ番号: [元のファイル番号, 開始秒, 終了秒（null＝最後まで）]
const CLIPS = {
  // 1番は新しく録った「ちゃんぽん？　へー、そうなんだ。」（data/voice/extra/1.wav。無ければ声なし）
  1: ['extra/1', 0, null],
  2: [2, 2.5, null],   // っていうか、ちゃんぽん屋多くない？
  3: [3, 0, null],     // ちょっと寄り道。ちゃんぽん屋なのに、ロンドン。
  4: [4, 0, null],     // アーケード、入るよ。……いい匂いしそう。
  5: [5, 1.38, null],  // うわ、もう並んでる。
  6: [6, 3.2, null],   // ……反則でしょ。
  7: [7, 0, null],     // ……はあ？　してるし。ちゃんぽんの調査。
  8: [8, 0, null],     // 続きは食べてから。並んでくる。
};
const src = JSON.parse(fs.readFileSync('data/voice/index.json', 'utf8'));
fs.mkdirSync('data/voice/short', { recursive: true });
const lines = {};
for (const [no, [from, a, b]] of Object.entries(CLIPS)) {
  if (!fs.existsSync(`data/voice/${from}.wav`)) { console.log(no, `data/voice/${from}.wav が無いので声なし`); continue; }
  const out = `data/voice/short/${no}.wav`;
  const trim = `atrim=start=${a}${b ? `:end=${b}` : ''},asetpts=PTS-STARTPTS`;
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', `data/voice/${from}.wav`, '-af', `${trim},afade=t=in:d=0.015,areverse,afade=t=in:d=0.03,areverse`, out]);
  const dur = +execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', out]).toString().trim();
  lines[no] = { dur: +dur.toFixed(3) };
  console.log(no, dur.toFixed(2) + '秒');
}
fs.writeFileSync('data/voice/short/index.json', JSON.stringify({ speaker: src.speaker, lines }, null, 1));
