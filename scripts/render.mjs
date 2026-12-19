// ブラウザ（Playwright）で1コマずつ描画し、ffmpeg で mp4 にする。
//   node scripts/render.mjs [--w 1920 --h 1080 --fps 30 --out out/yawatahama_briefing.mp4]
//   node scripts/render.mjs --stills 2,9,14,19   … 指定秒の静止画だけ書き出す（確認用）
import { createRequire } from 'node:module';
import { spawn, execFileSync } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { startServer } from './serve.mjs';

// Playwright はグローバル導入済みのものも使えるよう require で読む
const { chromium } = createRequire(import.meta.url)('playwright');

const argv = process.argv.slice(2);
const args = Object.fromEntries(argv.flatMap((v, i) => (v.startsWith('--') ? [[v.slice(2), argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[i + 1] : true]] : [])));
const W = +(args.w || 1280), H = +(args.h || 720), FPS = +(args.fps || 30);
const OUT = args.out || 'out/yawatahama_briefing.mp4';
const PORT = 5173 + Math.floor(Math.random() * 1000);

const server = await startServer(PORT);
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: W, height: H } });
page.on('pageerror', (e) => console.error('[page]', e.message));
page.on('console', (m) => { if (m.type() === 'error') console.error('[console]', m.text()); });
await page.goto(`http://127.0.0.1:${PORT}/web/index.html?mode=render&w=${W}&h=${H}`);
await page.waitForFunction(() => window.__ready === true, null, { timeout: 180000 });
const duration = await page.evaluate(() => window.DURATION);
await fs.mkdir(path.dirname(OUT), { recursive: true });

const shot = async (t) => {
  await page.evaluate((t) => window.renderAt(t), t);
  return page.screenshot({ type: 'jpeg', quality: 95 });
};

if (args.stills) {
  for (const t of args.stills.split(',').map(Number)) {
    const file = path.join(path.dirname(OUT), `still_${String(t).replace('.', '_')}s.jpg`);
    await fs.writeFile(file, await shot(t));
    console.log('書き出し', file);
  }
} else {
  const total = Math.round(duration * FPS);
  // 効果音・BGM（--mute で無音）
  const audio = args.mute ? null : path.join(path.dirname(OUT), 'audio.wav');
  if (audio) execFileSync('node', [path.join(path.dirname(new URL(import.meta.url).pathname), 'make-audio.mjs'), audio], { stdio: 'inherit' });
  const ff = spawn('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'image2pipe', '-framerate', String(FPS), '-c:v', 'mjpeg', '-i', '-',
    ...(audio ? ['-i', audio, '-c:a', 'aac', '-b:a', '192k', '-shortest'] : []),
    '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', String(args.crf || 23), '-preset', 'medium', '-movflags', '+faststart', OUT], { stdio: ['pipe', 'inherit', 'inherit'] });
  const started = Date.now();
  for (let f = 0; f < total; f++) {
    const buf = await shot(f / FPS);
    if (!ff.stdin.write(buf)) await new Promise((r) => ff.stdin.once('drain', r));
    if (f % FPS === 0) {
      const el = (Date.now() - started) / 1000;
      console.log(`${f}/${total} コマ  経過 ${el.toFixed(0)}秒  残り約 ${((el / (f + 1)) * (total - f - 1)).toFixed(0)}秒`);
    }
  }
  ff.stdin.end();
  await new Promise((r) => ff.on('close', r));
  console.log('完成:', OUT);
}
await browser.close();
server.close();
