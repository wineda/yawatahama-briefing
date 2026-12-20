// 別のツールで作ったナレーション（1〜8 の音声ファイル）を取り込む。
//   node scripts/import-voice.mjs <フォルダ> [--credit "表示するクレジット"]
// フォルダ内の 1.wav / 1.mp3 / 1.m4a … を 48kHz モノラルに変換し、前後の無音を切って data/voice/ に置く。
// 長さを測って data/voice/index.json を書き直すので、字幕と BGM の下げ幅は自動で合う。
import fs from 'node:fs/promises';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { PHASES } from '../web/timeline.js';

const dir = process.argv[2];
if (!dir) { console.error('使い方: node scripts/import-voice.mjs <フォルダ> [--credit "..."]'); process.exit(1); }
const ci = process.argv.indexOf('--credit');
const credit = ci > 0 ? process.argv[ci + 1] : '';
const files = await fs.readdir(dir);
const OUT = 'data/voice';
const old = await fs.readFile(`${OUT}/index.json`, 'utf8').then(JSON.parse).catch(() => ({}));
const lines = {};
for (const p of PHASES) {
  if (!p.line) continue;
  const f = files.find((n) => new RegExp(`^0?${p.no}\\.(wav|mp3|m4a|ogg|flac)$`, 'i').test(n));
  if (!f) { console.warn(`${p.no}: ファイルがありません（スキップ）`); continue; }
  const out = `${OUT}/${p.no}.wav`;
  // 前後の無音を切る（-50dB 未満）→ 48kHz モノラル 16bit
  const trim = 'silenceremove=start_periods=1:start_threshold=-50dB,areverse,silenceremove=start_periods=1:start_threshold=-50dB,areverse';
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', path.join(dir, f), '-af', trim, '-ac', '1', '-ar', '48000', '-sample_fmt', 's16', out]);
  const wav = await fs.readFile(out);
  let off = 12;
  while (wav.toString('ascii', off, off + 4) !== 'data') off += 8 + wav.readUInt32LE(off + 4);
  const dur = wav.readUInt32LE(off + 4) / 2 / 48000;
  lines[p.no] = { dur: +dur.toFixed(3), src: f };
  console.log(`${p.no} ${dur.toFixed(2)}秒  ${p.line}`);
}
await fs.writeFile(`${OUT}/index.json`, JSON.stringify({ speaker: credit || old.speaker || '', lines }, null, 1));
console.log(`取り込み完了。クレジット: ${credit || old.speaker || '（未設定）'}`);
