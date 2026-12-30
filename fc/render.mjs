// ファミコン風の動画を書き出す
//   node fc/render.mjs            … 縦長 out/fc_short.mp4（1080×1920）と 横長 out/fc_wide.mp4（1440×1080）
//   node fc/render.mjs --only short|wide   … 片方だけ
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import { RGB } from './ppu.mjs';
import { frame, FPS, DURATION } from './scenes.mjs';
import { roomFrame, SIZE } from './room.mjs';
import { writeWav } from './apu.mjs';

const only = process.argv.includes('--only') ? process.argv[process.argv.indexOf('--only') + 1] : null;
fs.mkdirSync('out', { recursive: true });
const JOBS = {
  short: { size: SIZE, draw: roomFrame, vf: 'scale=1080:1920:flags=neighbor', wav: { cat: true } },
  wide: { size: [256, 240], draw: frame, vf: 'scale=1536:1440:flags=neighbor,scale=1440:1080:flags=area', wav: {} },
};
for (const [name, j] of Object.entries(JOBS)) {
  if (only && only !== name) continue;
  const wav = `out/fc_${name}.wav`, out = `out/fc_${name}.mp4`, N = Math.round(DURATION * FPS), [w, h] = j.size;
  writeWav(wav, j.wav);
  const ff = spawn('ffmpeg', ['-y', '-v', 'error', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-s', `${w}x${h}`, '-framerate', String(FPS), '-i', '-', '-i', wav,
    '-vf', `${j.vf},setsar=1,scale=out_color_matrix=bt709:out_range=tv,format=yuv420p`, '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709',
    '-c:v', 'libx264', '-preset', 'medium', '-tune', 'animation', '-crf', '16', '-c:a', 'aac', '-b:a', '192k', '-shortest', '-movflags', '+faststart', out], { stdio: ['pipe', 'inherit', 'inherit'] });
  const done = new Promise((ok, ng) => ff.on('close', (c) => (c ? ng(new Error('ffmpeg ' + c)) : ok())));
  for (let f = 0; f < N; f++) {
    const a = j.draw(f), b = Buffer.allocUnsafe(w * h * 3);
    for (let i = 0; i < a.d.length; i++) { const c = RGB[a.d[i]]; b[i * 3] = c[0]; b[i * 3 + 1] = c[1]; b[i * 3 + 2] = c[2]; }
    if (!ff.stdin.write(b)) await new Promise((r) => ff.stdin.once('drain', r));
    if (f % 600 === 0) console.log(`${name} ${f}/${N}`);
  }
  ff.stdin.end(); await done; console.log('完成:', out);
}
