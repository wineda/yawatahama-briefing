// 場面：frame(f) が 256×240 の1コマを返す（f は 60コマ/秒の番号。同じ番号なら必ず同じ絵）
import fs from 'node:fs';
import { Art, BIG, K } from './ppu.mjs';
import * as A from './art.mjs';
import { T, LINES, MSGS, MOVES, JUMPS, MIKANS, SHOPS, popTime, HITS, FPS, DURATION } from './cues.mjs';

const W = 256, H = 240;
const rd = (p) => fs.readFileSync(new URL('../data/' + p, import.meta.url));
const J = (p) => JSON.parse(rd(p));
const hash = (x, y = 0) => { let h = Math.imul(x * 374761393 + y * 668265263, 1274126177); h ^= h >>> 13; h = Math.imul(h, 1103515245); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));

// ---------- 実際の地形・建物・道路から地図を作る ----------
const TER = J('terrain.json'), TB = rd('terrain.bin'), TA = new Int16Array(TB.buffer.slice(TB.byteOffset, TB.byteOffset + TB.length));
const alt = (x, z) => { const i = Math.round((x - TER.x0) / TER.res), j = Math.round((z - TER.z0) / TER.res); return i < 0 || j < 0 || i >= TER.w || j >= TER.h ? 0 : TA[j * TER.w + i] * TER.scale; };
const LON0 = 132.42337, LAT0 = 33.46288, MLAT = 110574, MLON = 111320 * Math.cos((LAT0 * Math.PI) / 180);
const loc = (s) => [(s.lon - LON0) * MLON, -(s.lat - LAT0) * MLAT];
const blds = J('buildings.json').map((b) => [b.p.reduce((s, p) => s + p[0], 0) / b.p.length, b.p.reduce((s, p) => s + p[1], 0) / b.p.length]);
function classify(x0, z0, step, nx, nz) { // 1マスごとの種類
  const cnt = new Uint16Array(nx * nz);
  for (const [x, z] of blds) { const i = Math.floor((x - x0) / step), j = Math.floor((z - z0) / step); if (i >= 0 && j >= 0 && i < nx && j < nz) cnt[j * nx + i]++; }
  const out = [];
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
    let sea = 0, sum = 0; for (let b = 0; b < 4; b++) for (let a = 0; a < 4; a++) { const h = alt(x0 + (i + (a + 0.5) / 4) * step, z0 + (j + (b + 0.5) / 4) * step); if (h <= 0.05) sea++; sum += h; }
    out.push({ sea: sea >= 9, h: sum / 16, b: cnt[j * nx + i] });
  }
  return (i, j) => out[clamp(j, 0, nz - 1) * nx + clamp(i, 0, nx - 1)];
}
// 広い地図（1マス 100m）
const FX0 = -2900, FZ0 = -1890, FN = 46, FM = 44, fc = classify(FX0, FZ0, 100, FN, FM);
function fieldMap(k) {
  const m = new Art(FN * 16, FM * 16);
  for (let j = 0; j < FM; j++) for (let i = 0; i < FN; i++) {
    const c = fc(i, j), south = fc(i, j - 1).h - fc(i, j + 1).h > 25;
    const t = c.sea ? A.TILE.sea[k] : c.b >= 10 ? A.TILE.town : c.h > 170 ? A.TILE.mountain : c.h > 25 ? (south ? A.TILE.mikan : A.TILE.forest) : A.TILE.plain;
    m.draw(t, i * 16, j * 16);
    if (c.sea) { // 海岸線の砂
      if (j && !fc(i, j - 1).sea) m.rect(i * 16, j * 16, 16, 2, 0x37).rect(i * 16, j * 16 + 2, 16, 1, 0x31);
      if (j < FM - 1 && !fc(i, j + 1).sea) m.rect(i * 16, j * 16 + 14, 16, 2, 0x37).rect(i * 16, j * 16 + 13, 16, 1, 0x31);
      if (i && !fc(i - 1, j).sea) m.rect(i * 16, j * 16, 2, 16, 0x37).rect(i * 16 + 2, j * 16, 1, 16, 0x31);
      if (i < FN - 1 && !fc(i + 1, j).sea) m.rect(i * 16 + 14, j * 16, 2, 16, 0x37).rect(i * 16 + 13, j * 16, 1, 16, 0x31);
    }
  }
  return m;
}
const FIELD = [fieldMap(0), fieldMap(1)];
// 町の地図（1ドット 5.3m、1マス 8ドット）
const TS = 5.3, TX0 = -575, TZ0 = -60, TOP = 24, TH = 160;
const TOWN = [0, 1].map((k) => {
  const m = new Art(W, TH), nx = 32, nz = 20, c = classify(TX0, TZ0, TS * 8, nx, nz);
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
    const q = c(i, j), x = i * 8, y = j * 8;
    if (q.sea) { m.rect(x, y, 8, 8, 0x11); if ((i + j * 3 + k) % 3 === 0) m.rect(x + 2, y + 3, 4, 1, 0x21); }
    else if (q.h > 22) m.rect(x, y, 8, 8, 0x29).ell(x + 4, y + 4, 3.8, 3.8, 0x1a).px(x + 2, y + 2, 0x29);
    else { m.rect(x, y, 8, 8, 0x37); if (q.b >= 2) { const r = hash(i, j) < 0.5 ? 0x10 : 0x00; m.rect(x + 1, y + 3, 6, 4, 0x30).rect(x + 1, y + 1, 6, 2, r).rect(x + 3, y + 5, 1, 2, 0x00).px(x + 5, y + 4, 0x00); } }
  }
  for (const r of J('roads.json')) if (r.w >= 1) for (let i = 0; i + 1 < r.p.length; i++) {
    const [a, b] = [r.p[i], r.p[i + 1]].map(([x, z]) => [(x - TX0) / TS, (z - TZ0) / TS]);
    if ([a, b].some(([x, y]) => x < -40 || y < -40 || x > 300 || y > 220)) continue;
    m.line(a[0], a[1], b[0], b[1], r.w >= 2 ? 0x28 : 0x38, r.w >= 2 ? 2 : 1);
  }
  return m;
});
const SPOTS = J('champon_shops.json').shops.map((s) => { const [x, z] = loc(s); return { name: s.name, x: (x - TX0) / TS, y: (z - TZ0) / TS }; });
{ // 重なる店は少しずらす。保内町（地図の外・北西）は左上にまとめる
  let n = 0; const used = [];
  SPOTS.forEach((s) => {
    if (s.y < -5) { s.x = 16 + (n % 4) * 13; s.y = 19; s.far = true; n++; return; }
    for (let k = 0; k < 60; k++) { const a = k * 2.4, r = k * 0.9, x = s.x + r * Math.cos(a), y = s.y + r * Math.sin(a); if (!used.some(([u, v]) => Math.abs(u - x) < 9 && Math.abs(v - y) < 7)) { s.x = x; s.y = y; break; } }
    used.push([s.x, s.y]);
  });
  // 出てくる順：ロンドンを最後に
  SPOTS.sort((a, b) => (a.name === 'ロンドン') - (b.name === 'ロンドン') || a.x - b.x);
}
if (SPOTS.length !== SHOPS) throw new Error('店の数が cues.mjs と違います: ' + SPOTS.length);

// ---------- 文字の窓 ----------
const typed = (m, t) => m.s.slice(0, Math.max(0, Math.floor((t - m.t) * m.cps)));
function msgWin(s, m, t, y = 184, h = 56) {
  s.win(8, y, 240, h);
  const three = m.s.split('\n').length > 2;
  s.text(typed(m, t), 20, y + (three ? 9 : 13), 0x30, { lh: three ? 14 : 16 });
  if ((t - m.t) * m.cps > m.s.length && Math.floor(t * 4) % 2) s.text('▼', 228, y + h - 13);
}
const VOL = {}; // 声の大きさ（口の動き）
for (const l of LINES) { const b = rd(`voice/${l.file}.wav`), n = b.length; let o = 12; while (b.toString('ascii', o, o + 4) !== 'data') o += 8 + b.readUInt32LE(o + 4); const e = []; for (let p = o + 8; p + 1600 < n; p += 1600) { let v = 0; for (let k = 0; k < 1600; k += 8) v += Math.abs(b.readInt16LE(p + k)); e.push(v / 200); } const mx = Math.max(...e); VOL[l.no] = e.map((v) => v / mx); }
function speech(s, t, no, y = 184) {
  const l = LINES.find((q) => q.no === no); if (t < l.t - 0.1) return false;
  let out = '', nl = l.parts.length;
  l.parts.forEach(([a, str], i) => { const p = t - l.t - a; if (p > 0) out += str.slice(0, Math.floor(p * 22) + 1); });
  const v = VOL[no][Math.floor((t - l.t) * FPS)] || 0, talk = v > 0.45 ? 2 : v > 0.12 ? 1 : 0;
  s.win(8, y, 240, 56);
  s.draw(A.face(l.mood, talk, Math.floor(t * 60) % 170 < 6), 16, y + 8);
  const rows = l.parts.map((p) => p[1]).join('').split('\n').length;
  s.text(out, 64, y + (rows > 2 ? 9 : 13), 0x30, { lh: rows > 2 ? 14 : 16 });
  return true;
}
// 画面を暗くする／明るくする（本体のやり方：色番号の段をずらす）
function fade(s, n) { if (n <= 0) return s; for (let i = 0; i < s.d.length; i++) { const c = s.d[i], r = (c >> 4) - n; s.d[i] = r < 0 || (c & 15) > 12 ? K : (r << 4) | (c & 15); } return s; }
const fadeIn = (s, t, t0) => fade(s, 4 - Math.floor((t - t0) / 0.05));
const fadeOut = (s, t, t1) => fade(s, 4 - Math.floor((t1 - t) / 0.05));

// ---------- 0 タイトル ----------
function title(s, t) {
  s.fill(0x21);
  s.rect(0, 0, W, 24, 0x11).dither(0, 24, W, 8, 0x11, 8).dither(0, 100, W, 30, 0x31, 6).rect(0, 130, W, 40, 0x31);
  s.ell(214, 116, 18, 18, 0x37).ell(214, 116, 15, 15, 0x30);
  // 段々畑の山
  for (let x = 0; x < W; x++) {
    const far = 128 - 16 * Math.sin(x * 0.021 + 2) - 7 * Math.sin(x * 0.06); s.rect(x, far, 1, 60, 0x1c);
    const h = Math.round(146 - 26 * Math.sin(x * 0.0135 + 0.35) - 5 * Math.sin(x * 0.05));
    for (let y = h; y < 184; y++) { const d = y - h; s.px(x, y, d < 1 ? K : d % 9 === 0 ? 0x37 : d % 9 < 2 ? 0x17 : hash((x / 3) | 0, (y / 3) | 0) < 0.13 ? 0x27 : (x + y) % 5 === 0 ? 0x2a : 0x1a); }
  }
  // 海
  s.rect(0, 184, W, 56, 0x11); for (let k = 0; k < 46; k++) { const x = (hash(k) * W + (Math.floor(t * 6) * (k % 2 ? 1 : -1))) & 255, y = 186 + Math.floor(hash(k, 9) * 52); s.rect(x, y, 5 + (k % 4) * 2, 1, k % 3 ? 0x21 : 0x31); }
  s.draw(A.ship[Math.floor(t * 3) % 2], 28 + t * 9, 178);
  // ロゴ：上から落ちてくる
  const drop = (t0) => { const p = (t - t0) / 0.28; return p < 0 ? -200 : p < 1 ? -120 * (1 - p) : [0, -3, -2, 0][Math.min(3, Math.floor((p - 1) * 6))] || 0; };
  const logo = (rows, x, y, cols, o = 3) => { s.bigOut(rows, x, y + 2, K, o).bigOut(rows, x, y, K, o).bigOut(rows, x, y, 0x30, 1); s.big(rows, x, y, cols); };
  const shine = Math.floor((t - 1.35) * 260);
  logo(BIG.title1, 72, 14 + drop(0.1), [0x31, 0x21, 0x11], 2);
  logo(BIG.title2, 28, 38 + drop(0.35), [0x38, 0x28, 0x27, 0x17, 0x16]);
  logo(BIG.title3, 60, 86 + drop(0.6), [0x35, 0x25, 0x16, 0x06]);
  if (shine > -20 && shine < 300) BIG.title2.forEach((r, j) => { for (let i = 0; i < r.length; i++) if (r[i] === '1' && i + j - shine > 0 && i + j - shine < 9) s.px(28 + i, 38 + j, 0x30); });
  if (t > 1.0) {
    const on = t < T.press ? Math.floor(t * 3) % 3 !== 2 : Math.floor(t * 15) % 2;
    if (on) s.text('PUSH START', 88, 190, 0x30, { shadow: K });
    s.text('TOP 001466', 88, 206, 0x30, { shadow: K }).text('2026 CHAMPON SOFT', 60, 222, 0x30, { shadow: K });
  }
}
// ---------- 1 船で湾へ ＋ メニュー ----------
const SHIP = [[-2650, 1080], [-1700, 960], [-1000, 800], [-690, 610]];
function shipPos(t) { const p = clamp((t - T.field) / (T.menu - T.field)) * 3, i = Math.min(2, Math.floor(p)), u = p - i; return [0, 1].map((k) => SHIP[i][k] + (SHIP[i + 1][k] - SHIP[i][k]) * u); }
function field(s, t) {
  const [x, z] = shipPos(t), px = ((x - FX0) / 100) * 16, py = ((z - FZ0) / 100) * 16;
  const cx = Math.round(clamp(px - 120, 0, FN * 16 - W)), cy = Math.round(clamp(py - 88, 0, FM * 16 - H));
  s.draw(FIELD[Math.floor(t * 2) % 2], -cx, -cy);
  s.draw(A.ship[Math.floor(t * 4) % 2], px - cx - 8, py - cy - 10);
  if (t < T.menu) msgWin(s, MSGS.quest, t);
}
const ITEMS = [['みかん', A.mikan], ['じゃこカツ', A.jako], ['たちうおの まきやき', A.tachi], ['ちゃんぽん', A.bowlIcon]];
function menu(s, t) {
  field(s, T.menu - 0.001 + (t - T.menu) * 1e-6);
  const p = t - T.menu;
  s.win(8, 8, 136, 24).text('なにを しらべる？', 20, 15, 0x30);
  const h = Math.min(104, 16 + Math.floor(p * 700));
  s.win(32, 40, 208, h, h > 100 ? 'おいしいもの' : '');
  if (h < 104) return;
  const cur = MOVES.filter((m) => t >= m).length, chosen = t >= T.pick;
  ITEMS.forEach(([n, ic], i) => { const y = 56 + i * 21, dim = chosen && i !== 3; s.draw(ic, 62, y - 4, dim ? { mono: 0x00 } : {}); s.text(n, 86, y, dim ? 0x00 : chosen && Math.floor(t * 12) % 2 && t < T.pick + 0.6 ? 0x28 : 0x30); });
  if (!chosen || Math.floor(t * 12) % 2 || t > T.pick + 0.6) s.draw(A.cursor, 46, 56 + cur * 21);
  if (t > T.pick) speech(s, t, 1);
}
// ---------- 2 町の地図にちゃんぽん屋が次々 ----------
function town(s, t) {
  s.fill(K).draw(TOWN[Math.floor(t * 2) % 2], 0, TOP);
  s.rect(0, TOP, 78, 30, K).rect(2, TOP + 2, 74, 26, 0x30).rect(3, TOP + 3, 72, 24, 0x1a).text('ほない', 6, TOP + 5, 0x30).text('↑', 58, TOP + 5, 0x30);
  let n = 0;
  SPOTS.forEach((p, i) => {
    const q = t - popTime(i); if (q < 0) return; n++;
    const x = p.x - 4, y = TOP + p.y - 3 - (q < 0.16 ? Math.round(9 * Math.sin((q / 0.16) * Math.PI)) : 0), lon = p.name === 'ロンドン';
    if (q < 0.05) s.ell(x + 4, y + 3, 7, 7, 0x30); else if (!(lon && t > 12.6 && Math.floor(t * 8) % 2)) s.draw(A.miniBowl, x, y).draw(A.miniBowl, x, y);
    if (lon && t > 12.6) { const r = 9 + (Math.floor(t * 8) % 2) * 2; for (const [a, b] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) s.rect(x + 4 + a * r - (a > 0 ? 4 : 0), y + 3 + b * r, 5, 2, 0x16).rect(x + 4 + a * r, y + 3 + b * r - (b > 0 ? 4 : 0), 2, 5, 0x16); }
  });
  s.rect(0, 0, W, 24, K).text('ちゃんぽんやを さがせ！', 8, 8, 0x30).draw(A.miniBowl, 188, 9).text('×' + String(n).padStart(2, '0') + 'けん', 200, 8, n === SHOPS && Math.floor(t * 8) % 2 ? 0x28 : 0x30);
  s.rect(0, 184, W, 56, K);
  speech(s, t, 2);
}
// ---------- 3 町を歩く（見下ろし） ----------
const ROWS = 46, STREET = (() => {
  const m = new Art(W, ROWS * 16, 0x37);
  const bigHouse = (x, y, r, wall, sign) => { m.rect(x + 1, y + 18, 38, 14, wall).rect(x, y + 4, 40, 14, r).rect(x + 2, y + 2, 36, 2, r); for (let k = 0; k < 5; k++) m.rect(x + 1 + k * 8, y + 4, 1, 14, K); m.rect(x, y + 17, 40, 1, K).rect(x + 16, y + 22, 8, 10, 0x07).rect(x + 5, y + 22, 7, 5, 0x21).rect(x + 28, y + 22, 7, 5, 0x21); m.rect(x + 1, y + 31, 38, 1, K); if (sign) m.rect(x + 4, y + 9, 32, 9, 0x30).text(sign, x + 4 + (32 - sign.length * 8) / 2, y + 10, K); };
  const tree = (x, y) => m.ell(x + 8, y + 7, 7.5, 7, K).ell(x + 8, y + 6, 6.5, 5.6, 0x1a).ell(x + 6, y + 4, 2.5, 2, 0x29).rect(x + 6, y + 13, 4, 3, 0x07);
  m.rect(0, 0, W, ROWS * 16, 0x29); for (let k = 0; k < 420; k++) m.px(hash(k) * W, hash(k, 3) * ROWS * 16, 0x1a);
  m.rect(96, 88, 64, ROWS * 16, 0x10); // まっすぐ南へ延びる通り
  m.rect(94, 88, 2, ROWS * 16, 0x30).rect(160, 88, 2, ROWS * 16, 0x30);
  for (let y = 96; y < ROWS * 16; y += 16) m.rect(127, y, 2, 8, 0x30);
  for (const y of [176, 368]) { m.rect(0, y, W, 40, 0x10).rect(0, y - 2, 94, 2, 0x30).rect(162, y - 2, 94, 2, 0x30).rect(0, y + 40, 94, 2, 0x30).rect(162, y + 40, 94, 2, 0x30); for (let x = 98; x < 160; x += 10) m.rect(x, y - 14, 6, 10, 0x30).rect(x, y + 44, 6, 10, 0x30); }
  // 市役所
  m.rect(56, 12, 144, 74, K).rect(58, 14, 140, 70, 0x30).rect(58, 14, 140, 6, 0x10); for (let r = 0; r < 3; r++) for (let c = 0; c < 10; c++) if (r < 2 || c < 3 || c > 6) m.rect(63 + c * 13.4, 36 + r * 15, 9, 8, 0x21).rect(63 + c * 13.4, 36 + r * 15, 9, 1, 0x11);
  m.rect(108, 66, 40, 18, 0x11).rect(127, 66, 2, 18, 0x30).rect(100, 62, 56, 4, 0x16).rect(96, 20, 64, 12, 0x02).text('しやくしょ', 108, 22, 0x30);
  const R = [0x16, 0x12, 0x17, 0x1a, 0x06], Wl = [0x30, 0x37, 0x36];
  let k = 0;
  for (const y of [100, 136, 228, 264, 300, 332, 420, 456, 492]) for (const x of [4, 50, 166, 212]) { k++; if (y === 100 && (x === 50 || x === 166)) { tree(x + 4, y + 12); tree(x + 22, y + 4); continue; } bigHouse(x, y, R[k % 5], Wl[k % 3], { 11: 'さかな', 14: 'パン', 22: 'ほんや', 27: 'くすり', 30: 'みかん', 33: 'とけい' }[k]); }
  // 道しるべ
  m.rect(30, 158, 50, 14, K).rect(31, 159, 48, 12, 0x37).text('←みなと', 34, 161, K).rect(53, 172, 4, 6, 0x07);
  // アーケードの入口
  const gy = 536; m.rect(0, gy, W, 220, 0x00); m.rect(40, gy, 176, 220, 0x10).rect(96, gy, 64, 220, 0x37); for (let y = gy; y < gy + 200; y += 8) m.rect(96, y, 64, 1, 0x27); for (let y = gy; y < ROWS * 16; y += 16) m.rect(40, y, 56, 2, 0x21).rect(160, y, 56, 2, 0x21);
  m.rect(76, gy - 26, 104, 30, K).rect(78, gy - 24, 100, 26, 0x16).rect(80, gy - 22, 96, 22, 0x30).text('しんまち', 96, gy - 20, 0x16, { scale: 2 }).rect(80, gy - 1, 96, 2, 0x28).rect(84, gy + 4, 8, 30, 0x12).rect(164, gy + 4, 8, 30, 0x12);
  return m;
})();
function street(s, t) {
  const p = t - T.street, y = 92 + Math.min(p, 3.95) * 112, cam = Math.round(clamp(y - 96, 0, ROWS * 16 - H));
  s.draw(STREET, 0, -cam);
  // 通行人
  [[104, 250, 0, 14], [146, 330, 1, -10], [104, 396, 2, 10], [40, 372, 3, 0], [212, 190, 5, 0]].forEach(([x, q, k, v], i) => s.draw(A.PEOPLE[k], x + (v ? 0 : p * (i % 2 ? -16 : 16)), q + v * p - cam, { flip: i % 2 }));
  s.draw(A.heroF[Math.floor(t * 8) % 2], 120, y - cam);
  if (p > 0.05) speech(s, t, 3);
}
// ---------- 4・5 アーケード（横スクロール）とロンドンの行列 ----------
const FLOOR = 168, LX = 640, LEVEL_W = 900;
const SH = [['さかな', 0x12, 'fish'], ['くすり', 0x1a, 'drug'], ['パン', 0x17, 'bread'], ['', 0x00, 'shut'], ['ほんや', 0x16, 'book'], ['みかん', 0x27, 'mikan'], ['', 0x00, 'shut'], ['とけい', 0x13, 'clock'], ['ようふく', 0x15, 'cloth']];
const ARC = (() => {
  const m = new Art(LEVEL_W, 184, 0x31);
  // 屋根（空が透ける骨組み）
  m.rect(0, 0, LEVEL_W, 60, 0x21); m.dither(0, 40, LEVEL_W, 20, 0x31, 8);
  for (let x = 0; x < LEVEL_W; x += 32) m.rect(x, 20, 3, 44, 0x30).rect(x + 3, 20, 1, 44, 0x10);
  for (const y of [28, 44, 60]) m.rect(0, y, LEVEL_W, 2, 0x30).rect(0, y + 2, LEVEL_W, 1, 0x10);
  // 店
  m.rect(0, 64, LEVEL_W, FLOOR - 64, 0x36);
  for (let i = 0; i < 14; i++) {
    const x = i * 66 - 4; if (x + 66 > LX - 6 && x < LX + 150) continue;
    const [n, c, kind] = SH[i % SH.length];
    m.rect(x, 64, 66, FLOOR - 64, i % 2 ? 0x37 : 0x36).rect(x, 64, 1, FLOOR - 64, K);
    m.rect(x + 8, 70, 18, 12, 0x21).rect(x + 38, 70, 18, 12, 0x21).rect(x + 16, 70, 2, 12, 0x30).rect(x + 46, 70, 2, 12, 0x30); // 2階の窓
    m.rect(x + 3, 88, 60, 14, K).rect(x + 4, 89, 58, 12, c || 0x10); if (n) m.text(n, x + 4 + (58 - n.length * 8) / 2, 91, 0x30);
    if (kind === 'shut') { m.rect(x + 5, 104, 56, FLOOR - 104, 0x10); for (let y = 106; y < FLOOR; y += 4) m.rect(x + 5, y, 56, 1, 0x00); continue; }
    for (let k = 0; k < 7; k++) m.rect(x + 4 + k * 8.3, 102, 9, 7, k % 2 ? 0x30 : c).ell(x + 8 + k * 8.3, 109, 4, 3, k % 2 ? 0x30 : c); // 日よけ
    m.rect(x + 6, 114, 54, FLOOR - 114, 0x07).rect(x + 6, 114, 54, 2, 0x38);
    m.rect(x + 8, 146, 34, 22, 0x17).rect(x + 8, 146, 34, 2, 0x27).rect(x + 44, 118, 14, 50, 0x21).rect(x + 50, 118, 1, 50, 0x30).rect(x + 53, 140, 2, 6, K);
    for (let k = 0; k < 4; k++) {
      const gx = x + 9 + k * 8, gy = 138;
      if (kind === 'mikan') m.ell(gx + 4, gy + 4, 3.5, 3.5, 0x27).ell(gx + 4, gy - 2, 3.5, 3.5, 0x27).px(gx + 4, gy + 1, 0x1a).px(gx + 4, gy - 5, 0x1a);
      else if (kind === 'fish') m.ell(gx + 3, gy + 5, 3.5, 2, 0x21).rect(gx + 6, gy + 3, 2, 4, 0x21).px(gx + 1, gy + 4, K);
      else if (kind === 'bread') m.ell(gx + 4, gy + 4, 3.8, 3, 0x27).ell(gx + 4, gy + 3, 2, 1.2, 0x37);
      else if (kind === 'clock') m.ell(gx + 4, gy + 2, 3.8, 3.8, 0x30).line(gx + 4, gy + 2, gx + 4, gy, K).line(gx + 4, gy + 2, gx + 5, gy + 2, K);
      else m.rect(gx + 1, gy - 2, 6, 10, [c, 0x28, 0x21, 0x15][k]).rect(gx + 2, gy, 4, 1, 0x30);
    }
  }
  // ロンドン
  const x = LX; m.rect(x - 6, 64, 156, FLOOR - 64, 0x17); for (let y = 64; y < FLOOR; y += 6) for (let i = 0; i < 20; i++) m.rect(x - 6 + i * 8 + (y % 12 ? 4 : 0), y, 1, 6, 0x07); for (let y = 69; y < FLOOR; y += 6) m.rect(x - 6, y, 156, 1, 0x07); // れんが
  m.rect(x - 6, 64, 1, FLOOR - 64, K).rect(x + 149, 64, 1, FLOOR - 64, K);
  m.rect(x, 66, 144, 30, K).rect(x + 2, 68, 140, 26, 0x02).rect(x + 4, 70, 136, 22, 0x16).rect(x + 5, 71, 134, 20, 0x02); m.bigOut(BIG.london, x + 33, 74, K, 1).big(BIG.london, x + 33, 74, [0x30, 0x38, 0x28]);
  m.rect(x + 8, 108, 62, 40, K).rect(x + 10, 110, 58, 36, 0x38).rect(x + 38, 110, 2, 36, K).rect(x + 10, 126, 58, 2, K); m.draw(A.bowlIcon, x + 16, 113).draw(A.bowlIcon, x + 46, 113); // 窓
  m.rect(x + 86, 104, 48, FLOOR - 104, K).rect(x + 88, 112, 44, FLOOR - 112, 0x28).rect(x + 109, 112, 2, FLOOR - 112, 0x07);
  m.rect(x + 82, 102, 56, 4, 0x07); for (let k = 0; k < 4; k++) m.rect(x + 85 + k * 13, 105, 12, 20, 0x16); // のれん
  m.big(BIG.champon, x + 78, 109, 0x30);
  // 床
  m.rect(0, FLOOR, LEVEL_W, 16, 0x27); for (let i = 0; i < LEVEL_W / 16; i++) m.rect(i * 16, FLOOR, 1, 8, 0x17).rect(i * 16 + 8, FLOOR + 8, 1, 8, 0x17); m.rect(0, FLOOR, LEVEL_W, 1, 0x37).rect(0, FLOOR + 7, LEVEL_W, 1, 0x17);
  return m;
})();
const RUN0 = 96, RUNV = 112, STOPX = 578, QCAM = LX - 106; // 主人公の横位置（レベルの座標）
const runX = (t) => Math.min(STOPX, RUN0 + (t - T.arcade) * RUNV);
const jumpY = (t) => { for (const [a, d, h] of JUMPS) if (t >= a && t < a + d) { const p = (t - a) / d; return 4 * h * p * (1 - p); } return 0; };
const camX = (x) => Math.round(clamp(x - 72, 0, LEVEL_W - W));
function crowd(s, cam, t, n = 8) { for (let i = n - 1; i >= 0; i--) { const bob = (Math.floor(t * 2.5) + i * 3) % 7 === 0 ? 1 : 0; s.draw(A.PEOPLE[i], LX - 38 + (7 - i) * 15 - cam, FLOOR - 24 - bob); } }
function hud(s, t, n, hun) { s.rect(0, 0, W, 24, K).text('SCORE', 8, 2, 0x28).text(String(n * 100 + Math.floor(clamp(t - T.arcade, 0, 9) * 60)).padStart(6, '0'), 8, 12, 0x30).draw(A.mikan, 84, 8).text('×' + String(n).padStart(2, '0'), 98, 12, 0x30).text('STAGE', 136, 2, 0x28).text('1-1', 144, 12, 0x30).text('くうふく', 196, 2, 0x28).text(hun + '％', 200, 12, hun > 90 ? 0x16 : 0x30); }
function arcade(s, t) {
  const x = runX(t), stop = T.arcade + (STOPX - RUN0) / RUNV, cam = Math.round(camX(x) + clamp((t - stop + 0.25) / 0.6) * (QCAM - camX(STOPX))), y = jumpY(t);
  s.fill(K).draw(ARC, -cam, 0);
  let got = 0;
  MIKANS.forEach((m, i) => { const mx = runX(m) + 3 - cam, my = FLOOR - 26 - jumpY(m) + Math.round(Math.sin(t * 6 + i)); if (t < m) s.draw(A.mikan, mx, my); else { got++; const q = t - m; if (q < 0.45) s.text('100', mx - 6, my - 16 - q * 40, 0x30, { shadow: K }); } });
  crowd(s, cam, t);
  const moving = x < STOPX;
  s.draw(y > 0 ? A.heroJump : moving ? A.heroRun[Math.floor(t * 11) % 2] : A.heroStand, x - cam, FLOOR - 24 - y);
  if (y === 0 && moving && Math.floor(t * 11) % 2) s.rect(x - cam - 3, FLOOR - 3, 3, 2, 0x30);
  if (t > T.queue + 0.1) { A.steam(s, LX + 92 - cam, 63, 44, Math.floor(t * 60), 0x30); }
  if (t > 24.0 && t < 25.2) s.text('！', x - cam + 4, FLOOR - 36, 0x16, { shadow: 0x30 });
  hud(s, t, got, 72 + Math.floor(clamp((t - T.arcade) / 7) * 16));
  s.rect(0, 184, W, 56, K);
  if (t >= T.queue + 0.3) speech(s, t, 5); else speech(s, t, 4);
}
// ---------- 6 ちゃんぽん戦 ----------
const CHAMP = A.champon(), MESHI = A.yakimeshi();
function status(s, hun, x = 8) { s.win(x, 8, 88, 40, 'ハッカー').text('くうふく', x + 10, 20, hun >= 100 ? 0x16 : 0x30).text(String(hun).padStart(3, ' ') + '％', x + 38, 32, hun >= 100 ? 0x16 : 0x30); }
function battle(s, t) {
  s.fill(K);
  const f = Math.floor(t * 60), p = t - T.champ, hit = HITS.find((h) => t >= h && t < h + 0.35), sh = hit ? (Math.floor(t * 30) % 2 ? 4 : -4) : 0;
  // 後ろの光
  if (t > T.attack) for (let k = 0; k < 24; k += 2) { const a = ((k + t * 1.5) / 24) * Math.PI * 2, b = a + 0.13, R = 190; s.poly([[128, 112], [128 + R * Math.cos(a), 112 + R * Math.sin(a)], [128 + R * Math.cos(b), 112 + R * Math.sin(b)]], hit ? 0x16 : t > 31.8 ? 0x17 : 0x01); }
  if (p > 0) {
    const ap = clamp(p / 0.35), lunge = t >= 27.3 && t < 27.6 ? Math.sin(((t - 27.3) / 0.3) * Math.PI) * 12 : 0;
    const x = t < T.meshi ? 60 : Math.max(18, 60 - (t - T.meshi) * 260), y = 72 + lunge + sh;
    if (ap < 1) { for (let j = 0; j < CHAMP.h; j++) if ((j * 7) % 8 < ap * 8) for (let i = 0; i < CHAMP.w; i++) { const c = CHAMP.get(i, j); if (c >= 0) s.px(x + i, y + j, c); } }
    else { if (!hit || Math.floor(t * 30) % 2) s.draw(CHAMP, x, y); A.steam(s, x + 34, y - 1, 70, f, 0x10); }
    if (t > T.meshi) { const q = clamp((t - T.meshi) / 0.25); s.draw(MESHI, 256 - 98 * q, 114 + sh); if (q === 1) A.steam(s, 178, 116, 32, f + 9, 0x10); }
    if (t > 31.85 && Math.floor(t * 10) % 2) [[30, 66], [150, 78], [222, 104], [96, 160]].forEach(([a, b]) => s.rect(a, b - 4, 1, 9, 0x30).rect(a - 4, b, 9, 1, 0x30));
  }
  if (hit && t < hit + 0.05) s.fill(0x30);
  const hun = t < 27.45 ? 88 : t < 28.05 ? 91 : t < 31.9 ? 95 : t < T.growl + 0.6 ? 99 : 100;
  status(s, hun);
  s.win(160, 8, 88, 40, 'めいれい').text('たべる', 182, 20, 0x30).text('がまん', 182, 33, 0x30).draw(A.cursor, 170, Math.floor(t * 3) % 4 < 3 ? 20 : 33);
  if (t >= T.growl) { msgWin(s, MSGS.growl, t); const q = Math.floor((t - T.growl) * 8); const gx = 72 + (q % 2) * 2; s.win(gx, 156, 112, 28).text('ぐぅ' + '～'.repeat(Math.min(4, q)), gx + 8, 162, 0x28, { scale: 2 }); }
  else if (t < T.attack) msgWin(s, MSGS.champ, t); else if (!speech(s, t, 6)) msgWin(s, MSGS.attack, t);
}
// 敵に出会ったときの切り替え：外から渦巻きに黒く塗る
const SPIRAL = (() => { const o = [], seen = new Set(); let x = 0, y = 0, dx = 1, dy = 0; for (let n = 0; n < 16 * 15; n++) { o.push([x, y]); seen.add(x + ',' + y); const a = x + dx, b = y + dy; if (a < 0 || b < 0 || a > 15 || b > 14 || seen.has(a + ',' + b)) { [dx, dy] = [-dy, dx]; } x += dx; y += dy; } return o; })();
function encounter(s, t) { arcade(s, T.enc - 0.02); const p = t - T.enc; if (p < 0.2) { if (Math.floor(p * 30) % 2) for (let i = 0; i < s.d.length; i++) s.d[i] = s.d[i] === K ? 0x30 : s.d[i] ^ 0x10; return; } const n = clamp((p - 0.2) / 0.45) * SPIRAL.length; for (let i = 0; i < n; i++) s.rect(SPIRAL[i][0] * 16, SPIRAL[i][1] * 16, 16, 16, K); }
// ---------- 7 警告 → 課長 ----------
function warn(s, t) {
  const p = t - T.warn, on = Math.floor(p * 4) % 2 === 0;
  s.fill(on ? 0x06 : K);
  for (const y of [56, 128]) { s.rect(0, y, W, 16, 0x28); for (let x = -32; x < 288; x += 16) { const o = (Math.floor(p * 40) * (y < 100 ? 1 : -1)) % 16; for (let j = 0; j < 16; j++) s.rect(x + o + j, y + j, 8, 1, K); } s.rect(0, y - 1, W, 1, 0x30).rect(0, y + 16, W, 1, 0x30); }
  s.rect(0, 73, W, 55, K); if (on || p > 1.2) s.bigOut(BIG.warn, 18, 87, 0x06, 2).big(BIG.warn, 18, 87, [0x30, 0x26, 0x16]);
  status(s, 100);
  msgWin(s, MSGS.warn, t);
}
const KA = {}; const kacho = (o) => (KA[JSON.stringify(o)] ??= A.kacho(o));
const DO = [A.doryo(0), A.doryo(1)];
function boss(s, t) {
  s.fill(K);
  const p = t - T.boss, sc = Math.floor(t * 50), rep = t > 41.8, conf = t >= T.confuse;
  for (let y = 0; y < 184; y += 2) { const v = (y + sc) % 32; s.rect(0, y, W, 1, v < 8 ? 0x06 : v < 16 ? 0x05 : K); }
  const hit = (t > 42.75 && t < 43.1) || (t > T.confuse && t < T.confuse + 0.4);
  const y = 72 + Math.round(Math.max(0, 0.5 - p) * 260) + (hit ? (Math.floor(t * 30) % 2 ? 3 : -3) : 0), bob = conf ? Math.round(3 * Math.sin(t * 9)) : Math.round(Math.sin(t * 3));
  const talk = t > MSGS.bossTalk.t && t < MSGS.bossTalk.t + 1.3 && Math.floor(t * 9) % 2;
  const x = t < T.peer ? 64 : Math.max(20, 64 - (t - T.peer) * 300);
  if (!(hit && Math.floor(t * 30) % 2)) s.draw(kacho({ talk: talk ? 1 : 0, glint: !conf && Math.floor(t * 60) % 130 < 14 ? 1 : 0, dizzy: conf ? 1 : 0 }), x + (conf ? bob : 0), y + bob);
  if (t > T.peer) { const q = clamp((t - T.peer) / 0.25); s.rect(256 - 92 * q, 92, 72, 72, 0x30).rect(258 - 92 * q, 94, 68, 68, 0x11).draw(DO[t < 40.8 ? Math.floor(t * 9) % 2 : 0], 264 - 92 * q, 106); }
  if (conf) for (let k = 0; k < 4; k++) { const a = t * 5 + k * 1.57; s.text('★', x + 60 + 44 * Math.cos(a), y - 2 + 8 * Math.sin(a), 0x28); }
  s.rect(0, 184, W, 56, K);
  status(s, 100);
  s.win(160, 8, 88, 40, 'めいれい').text('いいわけ', 182, 20, 0x30).text('にげる', 182, 33, 0x30).draw(A.cursor, 170, conf ? 33 : 20);
  if (conf) msgWin(s, MSGS.confuse, t); else if (rep || t >= T.reply) { if (!speech(s, t, 7)) msgWin(s, MSGS.peer, t); }
  else if (t >= T.peer) msgWin(s, MSGS.peer, t); else if (t >= T.bossTalk) msgWin(s, MSGS.bossTalk, t); else msgWin(s, MSGS.boss, t);
  if (t > 41.8 && t < 41.86) for (let i = 0; i < 184 * W; i++) s.d[i] = 0x30;
}
// ---------- 8 逃げて行列へ ----------
function flee(s, t) { // 画面を右へ走り抜ける
  const p = t - T.flee, x = -20 + p * 330, cam = 180 + Math.round(p * 60);
  s.fill(K).draw(ARC, -cam, 0);
  s.draw(A.heroRun[Math.floor(t * 16) % 2], x, FLOOR - 24); for (let k = 0; k < 3; k++) s.rect(x - 8 - k * 9, FLOOR - 4 - (k % 2) * 3, 4, 2, 0x30);
  const kx = x - 110 - p * 30; s.draw(kacho({ talk: Math.floor(t * 9) % 2 }), kx - 30, 73); // 追いかける課長
  hud(s, t, 9, 100); msgWin(s, MSGS.flee, t);
}
function join(s, t) {
  const p = t - T.join, cam = QCAM, x = Math.min(LX - 58, cam - 16 + p * 130), moving = x < LX - 58;
  s.fill(K).draw(ARC, -cam, 0); A.steam(s, LX + 92 - cam, 63, 44, Math.floor(t * 60), 0x30);
  crowd(s, cam, t);
  s.draw(moving ? A.heroRun[Math.floor(t * 14) % 2] : A.heroStand, x - cam, FLOOR - 24 - (!moving && Math.floor(t * 4) % 6 === 0 ? 1 : 0));
  if (!moving) { const b = Math.floor(t * 2) % 2; s.draw(A.bowlIcon, x - cam - 1, FLOOR - 56 - b).px(x - cam + 7, FLOOR - 40, 0x30).rect(x - cam + 6, FLOOR - 36, 2, 2, 0x30); }
  hud(s, t, 9, 100);
  s.rect(0, 184, W, 56, K);
  if (t >= T.result) {
    msgWin(s, MSGS.result, t);
    s.win(44, 26, 168, 38).text('TO BE CONTINUED', 68, 34, 0x28); if (Math.floor(t * 3) % 2) s.text('ならんでいます…', 96, 48, 0x30);
  } else speech(s, t, 8);
}
// ---------- 9 バグって切れる ----------
function glitch(s, t) {
  join(s, T.glitch - 0.02); const src = new Art(W, H); src.d.set(s.d); const n = Math.floor((t - T.glitch) * 12), r = clamp((t - T.glitch) / 0.35);
  for (let j = 0; j < 30; j++) for (let i = 0; i < 32; i++) {
    if (hash(i + n * 31, j) > r * 0.9) continue;
    const a = Math.floor(hash(i + (n >> 1), j + 5) * 32), b = Math.floor(hash(i + 7, j + (n >> 1)) * 30), pal = Math.floor(hash(i >> 1, (j >> 1) + n) * 4) * 3;
    for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) { const c = src.d[(b * 8 + y) * W + a * 8 + x]; s.d[(j * 8 + y) * W + i * 8 + x] = c === K || c === 0x30 ? c : (c & 0x30) | (((c & 15) + pal) % 13); }
  }
  for (let j = 0; j < 240; j += 8) { const o = Math.floor((hash(j, n) - 0.5) * 24 * r) * 8; if (o) { const row = s.d.slice(j * W, (j + 8) * W); for (let y = 0; y < 8; y++) for (let x = 0; x < W; x++) s.d[(j + y) * W + x] = row[y * W + ((x + o + 512) & 255)]; } }
}

export function frame(f) {
  const t = (f + 0.5) / FPS, s = new Art(W, H, K);
  if (t < T.field) { if (t < T.field - 0.1) title(s, t); if (t > T.field - 0.35) fadeOut(s, t, T.field - 0.1); }
  else if (t < T.menu) { field(s, t); fadeIn(s, t, T.field); }
  else if (t < T.town) { menu(s, t); if (t > T.town - 0.2) fadeOut(s, t, T.town); }
  else if (t < T.street) { town(s, t); fadeIn(s, t, T.town); if (t > T.street - 0.2) fadeOut(s, t, T.street); }
  else if (t < T.arcade) { street(s, t); fadeIn(s, t, T.street); if (t > T.arcade - 0.2) fadeOut(s, t, T.arcade); }
  else if (t < T.enc) { arcade(s, t); fadeIn(s, t, T.arcade); }
  else if (t < T.champ) encounter(s, t);
  else if (t < T.warn) battle(s, t);
  else if (t < T.boss) warn(s, t);
  else if (t < T.flee) { boss(s, t); if (t > T.flee - 0.2) fadeOut(s, t, T.flee); }
  else if (t < T.join) { flee(s, t); }
  else if (t < T.glitch) join(s, t);
  else if (t < T.off) glitch(s, t);
  else { const q = Math.floor((t - T.off) * 60); if (q < 4) s.rect(0, 118 - (3 - q) * 6, W, 4 + (3 - q) * 12, 0x30); else if (q < 12) s.rect((q - 4) * 16, 119, W - (q - 4) * 32, 2, 0x30); } // 電源が切れて線になって消える
  return s;
}
export { DURATION, FPS };
