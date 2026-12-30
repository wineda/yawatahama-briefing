// ファミコン風の画面：本体の色だけ（パレット番号で描く）
import fs from 'node:fs';

const HEX = `7C7C7C 0000FC 0000BC 4428BC 940084 A80020 A81000 881400 503000 007800 006800 005800 004058 000000 000000 000000
BCBCBC 0078F8 0058F8 6844FC D800CC E40058 F83800 E45C10 AC7C00 00B800 00A800 00A844 008888 000000 000000 000000
F8F8F8 3CBCFC 6888FC 9878F8 F878F8 F85898 F87858 FCA044 F8B800 B8F818 58D854 58F898 00E8D8 787878 000000 000000
FCFCFC A4E4FC B8B8F8 D8B8F8 F8B8F8 F8A4C0 F0D0B0 FCE0A8 F8D878 D8F878 B8F8B8 B8F8D8 00FCFC F8D8F8 000000 000000`;
export const RGB = HEX.split(/\s+/).map((h) => [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16)));
export const K = 0x0f; // 黒
const FONT = JSON.parse(fs.readFileSync(new URL('./font.json', import.meta.url)));
export const BIG = FONT.big;

const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];

// 絵（画面・部品のどちらも同じもの）。d の -1 は透明
export class Art {
  constructor(w, h, fill = -1) { this.w = w; this.h = h; this.d = new Int8Array(w * h).fill(fill); }
  fill(c) { this.d.fill(c); return this; }
  px(x, y, c) { x |= 0; y |= 0; if (x >= 0 && y >= 0 && x < this.w && y < this.h) this.d[y * this.w + x] = c; return this; }
  get(x, y) { return x >= 0 && y >= 0 && x < this.w && y < this.h ? this.d[y * this.w + x] : -1; }
  rect(x, y, w, h, c) { for (let j = Math.max(0, y | 0); j < Math.min(this.h, (y | 0) + h); j++) for (let i = Math.max(0, x | 0); i < Math.min(this.w, (x | 0) + w); i++) this.d[j * this.w + i] = c; return this; }
  // 網かけ（level 0〜16）
  dither(x, y, w, h, c, level) { for (let j = y | 0; j < (y | 0) + h; j++) for (let i = x | 0; i < (x | 0) + w; i++) if (BAYER[(j & 3) * 4 + (i & 3)] < level) this.px(i, j, c); return this; }
  ell(cx, cy, rx, ry, c, test) { for (let y = Math.floor(cy - ry); y <= cy + ry; y++) for (let x = Math.floor(cx - rx); x <= cx + rx; x++) if (((x + 0.5 - cx) / rx) ** 2 + ((y + 0.5 - cy) / ry) ** 2 <= 1 && (!test || test(x, y))) this.px(x, y, c); return this; }
  line(x0, y0, x1, y1, c, t = 1) { const n = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0), 1); for (let i = 0; i <= n; i++) { const x = Math.round(x0 + ((x1 - x0) * i) / n), y = Math.round(y0 + ((y1 - y0) * i) / n); this.rect(x - (t >> 1), y - (t >> 1), t, t, c); } return this; }
  poly(pts, c) {
    const ys = pts.map((p) => p[1]);
    for (let y = Math.floor(Math.min(...ys)); y <= Math.max(...ys); y++) {
      const xs = [];
      pts.forEach((a, i) => { const b = pts[(i + 1) % pts.length]; if (a[1] <= y + 0.5 !== b[1] <= y + 0.5) xs.push(a[0] + ((y + 0.5 - a[1]) / (b[1] - a[1])) * (b[0] - a[0])); });
      xs.sort((a, b) => a - b);
      for (let i = 0; i + 1 < xs.length; i += 2) for (let x = Math.round(xs[i]); x < Math.round(xs[i + 1]); x++) this.px(x, y, c);
    }
    return this;
  }
  // 透明でないところの外側に縁取り
  outline(c) { const s = this.d.slice(), g = (x, y) => (x >= 0 && y >= 0 && x < this.w && y < this.h ? s[y * this.w + x] : -1); for (let y = 0; y < this.h; y++) for (let x = 0; x < this.w; x++) if (g(x, y) < 0 && (g(x - 1, y) >= 0 || g(x + 1, y) >= 0 || g(x, y - 1) >= 0 || g(x, y + 1) >= 0)) this.d[y * this.w + x] = c; return this; }
  draw(a, x, y, o = {}) {
    x = Math.round(x); y = Math.round(y);
    for (let j = 0; j < a.h; j++) {
      const Y = y + (o.vflip ? a.h - 1 - j : j); if (Y < 0 || Y >= this.h) continue;
      for (let i = 0; i < a.w; i++) {
        const X = x + (o.flip ? a.w - 1 - i : i); if (X < 0 || X >= this.w) continue;
        const v = a.d[j * a.w + i]; if (v >= 0) this.d[Y * this.w + X] = o.mono ?? v;
      }
    }
    return this;
  }
  // 1文字 8×8。sp=字送り
  text(s, x, y, c = 0x30, { sp = 8, scale = 1, shadow, lh = 16 } = {}) {
    if (shadow !== undefined) this.text(s, x + scale, y + scale, shadow, { sp, scale, lh });
    let X = x | 0;
    for (const ch of s) {
      if (ch === '\n') { X = x | 0; y += lh; continue; }
      const g = FONT.g[ch];
      if (g) for (let j = 0; j < 8; j++) { const b = parseInt(g.slice(j * 2, j * 2 + 2), 16); for (let i = 0; i < 8; i++) if (b & (128 >> i)) this.rect(X + i * scale, (y | 0) + j * scale, scale, scale, c); }
      else if (ch !== ' ' && ch !== '　') throw new Error('フォントに無い文字: ' + ch);
      X += sp * scale;
    }
    return this;
  }
  // 1文字 12×12（セリフ・選択肢）。空白は半分の幅
  text12(s, x, y, c = 0x30, { scale = 1, lh = 18 } = {}) {
    let X = x | 0;
    for (const ch of s) {
      if (ch === '\n') { X = x | 0; y += lh; continue; }
      if (ch === ' ') { X += 6 * scale; continue; }
      const g = FONT.g12[ch]; if (!g) throw new Error('12ドットのフォントに無い文字: ' + ch);
      for (let j = 0; j < 13; j++) { const b = parseInt(g.slice(j * 4, j * 4 + 4), 16); for (let i = 0; i < 16; i++) if (b & (0x8000 >> i)) this.rect(X + i * scale, (y | 0) + j * scale, scale, scale, c); }
      X += 12 * scale;
    }
    return this;
  }
  // ロゴ：行ごとに色を変える（cols = 上から順）
  big(rows, x, y, cols, clip = 1e9) { rows.forEach((r, j) => { const c = Array.isArray(cols) ? cols[Math.min(cols.length - 1, Math.floor((j * cols.length) / rows.length))] : cols; for (let i = 0; i < Math.min(r.length, clip); i++) if (r[i] === '1') this.px(x + i, y + j, c); }); return this; }
  bigOut(rows, x, y, c, r = 1) { for (let b = -r; b <= r; b++) for (let a = -r; a <= r; a++) if (a * a + b * b <= r * r + 1) this.big(rows, x + a, y + b, c); return this; }
  // ウィンドウ（黒地に白い枠）
  win(x, y, w, h, title, c = 0x30) {
    this.rect(x, y, w, h, K);
    this.rect(x + 3, y + 2, w - 6, 2, c).rect(x + 3, y + h - 4, w - 6, 2, c).rect(x + 2, y + 3, 2, h - 6, c).rect(x + w - 4, y + 3, 2, h - 6, c);
    if (title) { const n = [...title].length * 8; this.rect(x + 10, y, n + 4, 8, K).text(title, x + 12, y, c); }
    return this;
  }
}

// 文字で描いたドット絵 → Art。pal は '1','2','3'… に対応する色
export function sprite(rows, pal) {
  rows = rows.trim().split('\n').map((r) => r.trim());
  const w = Math.max(...rows.map((r) => r.length)), a = new Art(w, rows.length);
  rows.forEach((r, y) => [...r].forEach((ch, x) => { if (ch !== '.') a.d[y * w + x] = pal[parseInt(ch, 16) - 1]; }));
  return a;
}
