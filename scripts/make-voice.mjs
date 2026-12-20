// ナレーションを VOICEVOX で作り、data/voice/ に保存する。
//   1) VOICEVOX エンジンを起動しておく（http://127.0.0.1:50021）
//   2) node scripts/make-voice.mjs
// 声：VOICEVOX:夜語トバリ（呆れ）。使う場合はクレジット「VOICEVOX:夜語トバリ」が必要。
import fs from 'node:fs/promises';
import http from 'node:http';
import { PHASES } from '../web/timeline.js';

const HOST = '127.0.0.1', PORT = 50021;
const SPEAKER = 121;    // 夜語トバリ（呆れ）
const SPEED = 1.2;      // 話す速さ
const OUT = 'data/voice';

// 社内プロキシを通さないよう http モジュールで直接つなぐ
function post(path, body) {
  return new Promise((resolve, reject) => {
    const data = body ? Buffer.from(JSON.stringify(body)) : Buffer.alloc(0);
    const req = http.request({ host: HOST, port: PORT, path, method: 'POST', headers: { 'Content-Type': 'application/json', 'Content-Length': data.length } }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => (res.statusCode === 200 ? resolve(Buffer.concat(chunks)) : reject(new Error(`${path} ${res.statusCode} ${Buffer.concat(chunks)}`))));
    });
    req.on('error', reject);
    req.end(data);
  });
}

await fs.mkdir(OUT, { recursive: true });
const index = {};
for (const p of PHASES) {
  if (!p.line) continue;
  const text = p.say || p.line;
  const q = JSON.parse(await post(`/audio_query?speaker=${SPEAKER}&text=${encodeURIComponent(text)}`));
  Object.assign(q, { speedScale: SPEED, prePhonemeLength: 0.05, postPhonemeLength: 0.15, outputSamplingRate: 48000, outputStereo: false });
  const wav = await post(`/synthesis?speaker=${SPEAKER}`, q);
  const file = `${OUT}/${p.no}.wav`;
  await fs.writeFile(file, wav);
  const dur = wav.readUInt32LE(40) / 2 / 48000; // 16bit モノラル
  index[p.no] = { dur: +dur.toFixed(3), kana: q.kana };
  console.log(`${p.no} ${dur.toFixed(2)}秒  ${q.kana}`);
}
await fs.writeFile(`${OUT}/index.json`, JSON.stringify({ speaker: 'VOICEVOX:夜語トバリ', lines: index }, null, 1));
