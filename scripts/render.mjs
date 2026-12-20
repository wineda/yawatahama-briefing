// ブラウザ（Playwright）で1コマずつ描画し、ffmpeg で mp4 にする。
//   node scripts/render.mjs [--w 1920 --h 1080 --fps 30 --out out/yawatahama_briefing.mp4]
//   node scripts/render.mjs --stills 2,9,14,19   … 指定秒の静止画だけ書き出す（確認用）
//   node scripts/render.mjs --draft --from 17 --to 25   … 確認用の下書き（低画質・指定区間だけ。数十秒〜1分ほど）
//   --cut short   … ショート版（約30秒・最後が冒頭につながる。つかみは add-teaser.mjs で付ける）
//   --soft 3.0   … サーモグラフィで人をにじませる幅（試し用。既定値は web/main.js の HEAT_SOFT）
import { createRequire } from 'node:module';
import { spawn, execFileSync } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { startServer } from './serve.mjs';

// Playwright はグローバル導入済みのものも使えるよう require で読む
const { chromium } = createRequire(import.meta.url)('playwright');

const argv = process.argv.slice(2);
const args = Object.fromEntries(argv.flatMap((v, i) => (v.startsWith('--') ? [[v.slice(2), argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[i + 1] : true]] : [])));
// --draft：640×360・15コマ/秒・速い圧縮。縦長は --draft --w 360 --h 640
const DRAFT = !!args.draft;
const W = +(args.w || (DRAFT ? 640 : 1280)), H = +(args.h || (DRAFT ? 360 : 720)), FPS = +(args.fps || (DRAFT ? 15 : 30));
const OUT = args.out || (DRAFT ? 'out/draft.mp4' : 'out/yawatahama_briefing.mp4');
const PORT = 5173 + Math.floor(Math.random() * 1000);

const server = await startServer(PORT);
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: W, height: H } });
page.on('pageerror', (e) => console.error('[page]', e.message));
page.on('console', (m) => { if (m.type() === 'error') console.error('[console]', m.text()); });
await page.goto(`http://127.0.0.1:${PORT}/web/index.html?mode=render&w=${W}&h=${H}${args.soft ? `&soft=${args.soft}` : ''}${args.cut ? `&cut=${args.cut}` : ''}`);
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
  // --from / --to：書き出す区間（秒）。省略時は全体
  const T0 = Math.max(0, +(args.from || 0)), T1 = Math.min(duration, +(args.to || duration));
  const first = Math.round(T0 * FPS), total = Math.round(T1 * FPS);
  // 効果音・BGM（--mute で無音）
  const audio = args.mute ? null : path.join(path.dirname(OUT), 'audio.wav');
  if (audio) execFileSync('node', [path.join(path.dirname(new URL(import.meta.url).pathname), 'make-audio.mjs'), audio], { stdio: 'inherit', env: { ...process.env, ...(args.cut ? { CUT: args.cut } : {}) } });
  const ff = spawn('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'image2pipe', '-framerate', String(FPS), '-c:v', 'mjpeg', '-i', '-',
    ...(audio ? ['-ss', String(first / FPS), '-i', audio, '-c:a', 'aac', '-b:a', '192k', '-shortest'] : []),
    '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', String(args.crf || (DRAFT ? 28 : 23)), '-preset', DRAFT ? 'veryfast' : 'medium', '-movflags', '+faststart', OUT], { stdio: ['pipe', 'inherit', 'inherit'] });
  const started = Date.now();
  for (let f = first; f < total; f++) {
    const buf = await shot(f / FPS);
    if (!ff.stdin.write(buf)) await new Promise((r) => ff.stdin.once('drain', r));
    if (f % FPS === 0) {
      const el = (Date.now() - started) / 1000;
      const done = f - first + 1;
      console.log(`${done}/${total - first} コマ  経過 ${el.toFixed(0)}秒  残り約 ${((el / done) * (total - f - 1)).toFixed(0)}秒`);
    }
  }
  ff.stdin.end();
  await new Promise((r) => ff.on('close', r));
  console.log('完成:', OUT);
}
await browser.close();
server.close();
