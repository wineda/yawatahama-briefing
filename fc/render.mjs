// ファミコン風のショート動画（縦長 1080×1920・60コマ/秒）を書き出す
//   node fc/render.mjs [出力先.mp4]     … 省略時は out/fc_short.mp4
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { RGB } from './ppu.mjs';
import { frame, FPS, DURATION } from './scenes.mjs';
import { writeWav } from './apu.mjs';

const out = process.argv[2] || 'out/fc_short.mp4', wav = out.replace(/\.mp4$/, '') + '.wav', w = 216, h = 384, N = Math.round(DURATION * FPS);
fs.mkdirSync(path.dirname(out), { recursive: true });
writeWav(wav);
const ff = spawn('ffmpeg', ['-y', '-v', 'error', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-s', `${w}x${h}`, '-framerate', String(FPS), '-i', '-', '-i', wav,
  '-vf', 'scale=1080:1920:flags=neighbor,setsar=1,scale=out_color_matrix=bt709:out_range=tv,format=yuv420p', '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709',
  '-c:v', 'libx264', '-preset', 'medium', '-tune', 'animation', '-crf', '15', '-c:a', 'aac', '-b:a', '192k', '-shortest', '-movflags', '+faststart', out], { stdio: ['pipe', 'inherit', 'inherit'] });
const done = new Promise((ok, ng) => ff.on('close', (c) => (c ? ng(new Error('ffmpeg ' + c)) : ok())));
for (let f = 0; f < N; f++) {
  const a = frame(f), b = Buffer.allocUnsafe(w * h * 3);
  for (let i = 0; i < a.d.length; i++) { const c = RGB[a.d[i]]; b[i * 3] = c[0]; b[i * 3 + 1] = c[1]; b[i * 3 + 2] = c[2]; }
  if (!ff.stdin.write(b)) await new Promise((r) => ff.stdin.once('drain', r));
  if (f % 600 === 0) console.log(`${f}/${N} コマ`);
}
ff.stdin.end(); await done; console.log('完成:', out);
