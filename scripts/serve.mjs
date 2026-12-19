// リポジトリ直下を配信する小さな静的サーバ（プレビュー・録画用）
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.bin': 'application/octet-stream', '.woff2': 'font/woff2', '.woff': 'font/woff', '.png': 'image/png' };

export function startServer(port = 5173) {
  const server = http.createServer((req, res) => {
    const url = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    // data/spots/ に置いたお店の写真の一覧（置いたファイルを自動で使うため）
    if (url === '/data/spots/index.json') {
      const list = fs.existsSync(path.join(ROOT, 'data/spots')) ? fs.readdirSync(path.join(ROOT, 'data/spots')).filter((f) => /\.jpe?g$/i.test(f)) : [];
      res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(list));
      return;
    }
    const file = path.join(ROOT, url === '/' ? '/web/index.html' : url);
    if (!file.startsWith(ROOT)) { res.writeHead(403).end(); return; }
    fs.readFile(file, (err, buf) => {
      if (err) { res.writeHead(404).end('not found'); return; }
      res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream' }).end(buf);
    });
  });
  return new Promise((resolve) => server.listen(port, '127.0.0.1', () => resolve(server)));
}

if (import.meta.url === `file://${process.argv[1]}`) {
  await startServer();
  console.log('プレビュー: http://127.0.0.1:5173/web/index.html?mode=play');
}
