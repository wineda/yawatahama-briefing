// ファミコン風の音源：矩形波×2・三角波・ノイズ・DPCM（声）。本体と同じく 1/60 秒ごとに音程と音量を書きかえる
//   node fc/apu.mjs out/fc_audio.wav     （ONLY=bgm / sfx / voice で一部だけ）
import fs from 'node:fs';
import { pathToFileURL } from 'node:url';
import { T, LINES, MSGS, MOVES, JUMPS, MIKANS, SHOPS, popTime, HITS, MEOW, DURATION } from './cues.mjs';

const SR = 48000, OS = 4, CPU = 1789773, NF = Math.ceil(DURATION * 60) + 1;
const ONLY = process.env.ONLY;
const MIX = { chip: 1.0, voice: 0.62, duck: 0.42 };       // 声の大きさ／話している間の曲の下げ幅
const NOISE = [4, 8, 16, 32, 64, 96, 128, 160, 202, 254, 380, 508, 762, 1016, 2034, 4068];

// 1/60 秒ごとの状態。p=[周波数, 音量0-15, 波形0-3]、tri=[周波数, オン]、noi=[周期0-15, 音量, 短周期]
const mk = () => ({ p1: new Array(NF), p2: new Array(NF), tri: new Array(NF), noi: new Array(NF) });
const BGM = mk(), SFX = mk();

// ---------- 曲（MML：t=速さ l=長さ o=オクターブ v=音量 @=波形 q=音の長さ/8 i=音の消え方 [ ]n=くり返し） ----------
const SEMI = { c: 0, d: 2, e: 4, f: 5, g: 7, a: 9, b: 11 };
const expand = (s) => { while (/\[[^[\]]*\]\d+/.test(s)) s = s.replace(/\[([^[\]]*)\](\d+)/g, (_, b, n) => (b + ' ').repeat(+n)); return s; };
function play(ch, mml, t0, t1) {
  let t = t0, bpm = 120, L = 8, o = 4, v = 10, d = 2, q = 7, env = 1;
  const re = /\s*(?:([a-gr])([+-]?)(\d*)(\.?)|t(\d+)|l(\d+)|o(\d)|v(\d+)|@(\d)|q(\d)|i(\d)|([<>])|([ksh])(\d*)(\.?))/y, s = expand(mml).trim();
  while (re.lastIndex < s.length) {
    const at = re.lastIndex, m = re.exec(s); if (!m) throw new Error('MML: ' + s.slice(at, at + 20));
    if (m[5]) bpm = +m[5]; else if (m[6]) L = +m[6]; else if (m[7]) o = +m[7]; else if (m[8]) v = +m[8]; else if (m[9]) d = +m[9]; else if (m[10]) q = +m[10]; else if (m[11]) env = +m[11];
    else if (m[12]) o += m[12] === '>' ? 1 : -1;
    else {
      const len = +(m[3] || m[14] || L), sec = (240 / bpm / len) * (m[4] || m[15] ? 1.5 : 1), f0 = Math.round(t * 60), f1 = Math.round((t + sec) * 60), stop = Math.min(f1, Math.round(t1 * 60));
      if (m[13]) { // 太鼓：k=バス s=スネア h=ハイハット
        const D = { k: [[13, 12], [14, 9], [14, 5]], s: [[7, 12], [8, 9], [8, 6], [9, 4], [9, 2]], h: [[3, 5], [3, 2]] }[m[13]];
        D.forEach(([a, b], i) => { if (f0 + i < stop) BGM.noi[f0 + i] = [a, b, 0]; });
      } else if (m[1] !== 'r') {
        const n = SEMI[m[1]] + (m[2] === '+' ? 1 : m[2] === '-' ? -1 : 0) + (o - 4) * 12, F = 261.626 * 2 ** (n / 12), g = Math.max(1, Math.round(((f1 - f0) * q) / 8));
        for (let i = 0; i < g && f0 + i < stop; i++) {
          const vib = env === 2 && i > 12 ? 1 + 0.006 * Math.sin(i * 0.75) : 1;
          if (ch === 'tri') BGM.tri[f0 + i] = [F * vib, 1];
          else BGM[ch][f0 + i] = [F * vib, Math.max(1, Math.round(env === 0 ? v : env === 1 ? v * Math.max(0.35, 1 - i * 0.045) : v * Math.max(0.6, 1 - i * 0.012))), d];
        }
      }
      t += sec;
    }
  }
  if (process.env.CHECK) console.log(ch, `${t0}〜${t1}秒`, '曲の終わり', t.toFixed(3));
}
const song = (t0, t1, parts) => Object.entries(parts).forEach(([ch, m]) => play(ch, m, t0, t1));

song(0.92, T.field, { // タイトル
  p1: 't176 @2 v12 i2 o4 l8 g16g16g >c. <g16 >c e g2', p2: 't176 @1 v9 i2 o4 l8 e16e16e g. e16 g >c e2', tri: 't176 o3 l8 c16c16c c. c16 e g >c2', noi: 't176 l8 s16s16s k. s16 k s k4 h4',
});
song(T.field, T.town - 0.2, { // 船出（ハ長調・4小節）
  p1: 't135 @2 v12 i2 o4 l8 c4 e g >c4. <b | a g e g a4 g4 | f a >c <a g4 e4 | d e f d g2'.replaceAll('|', ''),
  p2: 't135 @1 v7 i1 o4 l16 [c e g e]4 < [a >c e c<]2 > [c e g e]2 [c f a f]2 [c e g e]2 [d f a f]2 [< b >d g d]2',
  tri: 't135 o3 q5 l8 [c g]4 [<a >e]2 [c g]2 [<f >c]2 [c g]2 [d a]2 [<g >d]2',
  noi: 't135 l16 [k r h r s r h h]7 k s s s k s s s',
});
song(T.town, T.street - 0.15, { // 店さがし（イ短調・2小節）
  p1: 't130 @0 v12 i1 q5 o4 l8 a >c e d+ e4 c <a g+ b >d c+ d4 e16 f16 g+', p2: 't130 @1 v7 i1 q4 o4 l8 r c r c r e r c r <b r b r >d r d',
  tri: 't130 o2 q4 l8 a >e< a >e< a >e< a >e< e b e b e g+ b >e', noi: 't130 l8 [h h16h16 s h]4',
});
song(T.street, T.arcade - 0.1, { // 町（ヘ長調・2小節）
  p1: 't120 @2 v11 i2 o4 l8 a. a+16 >c <a f4 a4 g. a16 a+ g >c4 <g4', p2: 't120 @1 v7 i1 o4 l16 [f a >c <a]4 [g a+ >c <a+]2 [e g >c <g]2', tri: 't120 o3 l4 q6 f c <a >c <g >d c <g', noi: 't120 l8 [k h s h]4',
});
const ARCADE = {
  p1: 't160 @2 v12 i1 q7 o4 l8 [g b16 >d16 r d <b g a b >c c16 <a16 r a >c4 <b a b >d16 g16 r f+ e d c <b a b >c d <b4 g4]2',
  p2: 't160 @1 v8 i1 q5 o4 l8 [r d r d r d r d r e r e r f+ r f+ r g r g r e r e r f+ r f+ d4 <b4>]2',
  tri: 't160 o2 q5 l8 [g >d <g >d <g >d <g >d< a >e< a >e< >d <a >d <a e b e b >c g c g< a >e d <a g >d <g r]2',
  noi: 't160 l16 [k r h h s r h h]10 k r h h s r h h [k r h h s r h h]8',
};
song(T.arcade, T.enc, ARCADE);
song(T.champ, T.growl - 0.05, { // 戦い（ホ短調・6小節）
  p1: 't176 @1 v13 i1 o4 l8 e16e16 r e16g16 b a+ a g f+ e b r b >d c <b4 c16c16 r c16e16 g f+ g a b a+4. b >d+4 <b4 e16e16 r e16g16 b a+ a g f+ >e d <b g f+ a b4',
  p2: 't176 @0 v8 i1 o3 l16 [e b >e <b]8 [c g >c <g]4 [<b >f+ b f+]4 [e b >e <b]8',
  tri: 't176 o2 q6 l8 [e >e<]8 [c >c<]4 [<b >b]4 [e >e<]8', noi: 't176 l16 [k h h h s h k h]12',
});
song(T.boss + 0.35, T.flee - 0.15, { // 課長（半音で動く低音・6小節）
  p1: 't140 @2 v12 i1 o3 l8 [c c+ c c+ d+ d c+ c]1 >g4. f+ r4 <c+ d [c c+ c c+ d+ d c+ c]1 >g+4. g r f+ f e [< c c+ c c+ d+ d c+ c >]1 f+4. f e d+ d c+',
  p2: 't140 @1 v9 i1 o3 l8 [f+ g f+ g a g+ g f+]1 >c+4. c r4 <g g+ [f+ g f+ g a g+ g f+]1 >d4. c+ r c <b a+ [f+ g f+ g a g+ g f+]1 >c4. <b a+ a g+ g',
  tri: 't140 o2 q6 l8 [c c >c< c c c >c+< d]6', noi: 't140 l8 [k h s k k h s s16s16]6',
});
song(T.flee, T.result, ARCADE);
song(T.result + 0.05, T.glitch, { p1: 't138 @2 v12 i2 o4 l16 g e g >c e8 c8 <a+8 a8 >c8 <b8 >c2', p2: 't138 @1 v9 i2 o4 l16 e c e g >c8 <g8 g8 f8 a8 g8 e2', tri: 't138 o3 l8 c g c g <a+ >c <f g >c2', noi: 't138 l8 k h s h k h s s k2' });

// ---------- 効果音（曲の音を一時的に押しのける。これも本体と同じ） ----------
const F = (t) => Math.round(t * 60);
const seq = (ch, t, arr) => arr.forEach((v, i) => { if (v && F(t) + i < NF) SFX[ch][F(t) + i] = v; });
const pulse = (t, n, fn, ch = 'p2') => seq(ch, t, Array.from({ length: n }, (_, i) => fn(i)));
const hitS = (t, big = 1) => { seq('noi', t, Array.from({ length: 14 * big }, (_, i) => [Math.min(15, 5 + (i >> 1)), Math.max(0, 15 - Math.round(i / big)), 0])); pulse(t, 12, (i) => [700 * 0.86 ** i, 14 - i, 2]); };
const thud = (t) => { seq('noi', t, [12, 13, 13, 14, 14, 14, 15, 15].map((p, i) => [p, 15 - i * 2, 0])); seq('tri', t, Array.from({ length: 10 }, (_, i) => [220 * 0.8 ** i, 1])); };
[0.38, 0.63, 0.88].forEach(thud);                                                          // ロゴが着地
pulse(T.press, 24, (i) => [[784, 988, 1175, 1568][(i >> 1) % 4], 13 - (i >> 1), 2]);         // スタート
for (const m of Object.values(MSGS)) { const sil = new Set([...' 　\n']); [...m.s].forEach((c, i) => { if (!sil.has(c) && i % 2 === 0) pulse(m.t + i / m.cps, 2, (k) => [m === MSGS.bossTalk ? 330 : 1320, 6 - k * 2, m === MSGS.bossTalk ? 2 : 1]); }); } // 文字送り
MOVES.forEach((t) => pulse(t, 4, (i) => [i < 2 ? 880 : 1320, 11 - i, 1]));
pulse(T.pick, 16, (i) => [i < 5 ? 1047 : 1568, 13 - (i >> 1), 2]);
for (let i = 0; i < SHOPS; i++) pulse(popTime(i), 3, (k) => [440 * 2 ** (([0, 2, 4, 7, 9][i % 5] + 12 * Math.floor(i / 5)) / 12 / 1.6), 11 - k * 3, 2]); // 店がポンポン出る（だんだん高く）
pulse(12.62, 14, (i) => [i % 6 < 3 ? 1976 : 1480, 11 - (i >> 1), 1]);                        // ロンドンに照準
JUMPS.forEach(([t]) => pulse(t, 14, (i) => [260 * 1.075 ** i, 11 - (i >> 1), 2]));
MIKANS.forEach((t) => pulse(t, 9, (i) => [[1319, 1568, 2093][Math.min(2, i >> 1)], 12 - i, 1]));
pulse(24.0, 10, (i) => [i < 4 ? 1175 : 1760, 13 - i, 2]);                                    // 「！」
pulse(T.enc, 40, (i) => [300 + ((i * 97) % 11) * 130, 13 - (i >> 3), 1], 'p1'); pulse(T.enc, 40, (i) => [1600 * 0.95 ** i, 13 - (i >> 3), 2]); seq('noi', T.enc, Array.from({ length: 40 }, (_, i) => [(i >> 1) % 12, 9, 0]));
HITS.forEach((t) => hitS(t, 1.5));
pulse(T.growl, 58, (i) => [(82 + 26 * Math.sin(i * 0.33) + 12 * Math.sin(i * 1.1)) * (1 - i * 0.004), i % 5 === 4 ? 4 : 14 - (i >> 3), 2], 'p1'); seq('tri', T.growl, Array.from({ length: 58 }, (_, i) => [(62 + 20 * Math.sin(i * 0.33)) * (1 - i * 0.004), 1])); seq('noi', T.growl, Array.from({ length: 58 }, (_, i) => [14, i % 4 < 2 ? 7 : 2, 0])); // ぐぅ〜
for (let i = 0; i < F(T.boss) - F(T.warn); i++) { const k = (i % 24) / 24, f = 520 + 520 * k; seq('p1', T.warn + i / 60, [[f, 13, 2]]); if (i % 60 > 30) seq('p2', T.warn + i / 60, [[f * 1.01, 8, 1]]); if (i % 24 < 5) seq('noi', T.warn + i / 60, [[12, 12 - (i % 24) * 2, 0]]); }
thud(T.boss + 0.3); hitS(T.boss + 0.32, 2);
pulse(T.peer, 10, (i) => [i < 4 ? 880 : 1175, 11 - i, 1]);
hitS(41.8, 2); hitS(42.75, 1.5);
pulse(T.confuse, 40, (i) => [700 + 220 * Math.sin(i * 0.7) - i * 6, 12 - (i >> 2), 1]);
pulse(T.flee, 26, (i) => [i % 4 < 2 ? 400 + i * 45 : 300 + i * 45, 12 - (i >> 2), 2]);
for (let k = 0; k < 7; k++) seq('noi', T.flee + 0.1 + k * 0.12, [[6, 9, 0], [7, 5, 0], [8, 2, 0]]);
// バグ：同じ音が鳴りっぱなしになり、めちゃくちゃな音が混ざる
for (let i = 0, n = F(T.off) - F(T.glitch); i < n; i++) { const h = Math.abs(Math.sin((i >> 2) * 127.1) * 43758.5) % 1; seq('p1', T.glitch + i / 60, [[523 * (i > 14 ? [1, 1.06, 0.5, 2.1][(h * 4) | 0] : 1), 13, 2]]); seq('p2', T.glitch + i / 60, [[i > 14 ? 90 + h * 2600 : 659, 11, (h * 4) | 0]]); seq('tri', T.glitch + i / 60, [[131, 1]]); if (i > 14) seq('noi', T.glitch + i / 60, [[(h * 16) | 0, 9, 1]]); }

// ---------- 波形を作る ----------
export function synth({ cat = false } = {}) {
  if (cat) pulse(MEOW, 30, (i) => [i < 8 ? 620 + i * 45 : 980 - (i - 8) * 17, i < 24 ? 12 : 12 - (i - 23) * 2, i % 4 < 2 ? 1 : 2], 'p1'); // にゃー
  const N = Math.ceil(DURATION * SR), chip = new Float64Array(N);
  const DUTY = [[0, 1, 0, 0, 0, 0, 0, 0], [0, 1, 1, 0, 0, 0, 0, 0], [0, 1, 1, 1, 1, 0, 0, 0], [1, 0, 0, 1, 1, 1, 1, 1]];
  const quant = (f, div) => CPU / (div * (Math.min(2047, Math.max(8, Math.round(CPU / (div * f)) - 1)) + 1)); // 本体の音程の刻みに丸める
  let a = 0, b = 0, c = 0, n = 0, lfsr = 1, hp = 0, prev = 0, lp = 0, triV = 7;
  const pick = (ch, f) => (ONLY === 'bgm' ? BGM[ch][f] : ONLY === 'sfx' ? SFX[ch][f] : ONLY === 'voice' ? null : SFX[ch][f] || BGM[ch][f]);
  let s1, s2, s3, s4, last = -1;
  for (let i = 0; i < N; i++) {
    const f = Math.floor((i / SR) * 60);
    if (f !== last) { last = f; const fix = (s) => s && [quant(s[0], 16), Math.max(0, Math.min(15, Math.round(s[1]))), s[2]]; s1 = fix(pick('p1', f)); s2 = fix(pick('p2', f)); const q = pick('tri', f); s3 = q && quant(q[0], 32); s4 = pick('noi', f); }
    let sum = 0;
    for (let k = 0; k < OS; k++) {
      const dt = 1 / (SR * OS); let v1 = 0, v2 = 0, nv = 0;
      if (s1) { a = (a + s1[0] * dt) % 1; v1 = DUTY[s1[2]][(a * 8) | 0] * s1[1]; }
      if (s2) { b = (b + s2[0] * dt) % 1; v2 = DUTY[s2[2]][(b * 8) | 0] * s2[1]; }
      if (s3) { c = (c + s3 * dt) % 1; const w = (c * 32) | 0; triV = w < 16 ? 15 - w : w - 16; }
      if (s4) { n += (CPU / NOISE[Math.max(0, Math.min(15, s4[0] | 0))]) * dt; while (n >= 1) { n--; const bit = (lfsr ^ (lfsr >> (s4[2] ? 6 : 1))) & 1; lfsr = (lfsr >> 1) | (bit << 14); } nv = lfsr & 1 ? 0 : Math.max(0, Math.min(15, s4[1])); }
      const P = v1 + v2 ? 95.88 / (8128 / (v1 + v2) + 100) : 0, q = triV / 8227 + nv / 12241; // 本体のミキサーの式
      sum += P + (q ? 159.79 / (1 / q + 100) : 0);
    }
    const x = sum / OS; hp = 0.9975 * (hp + x - prev); prev = x; lp += 0.75 * (hp - lp); chip[i] = lp;
  }
  // 声：33kHz・1ビットの差分（DPCM）に変換する。聞き取れるように、元の声を少し混ぜる
  const voice = new Float64Array(N), duck = new Float64Array(N).fill(1), DR = 33143.9;
  if (ONLY !== 'bgm' && ONLY !== 'sfx') for (const l of LINES) {
    const buf = fs.readFileSync(new URL(`../data/voice/${l.file}.wav`, import.meta.url)); let o = 12; while (buf.toString('ascii', o, o + 4) !== 'data') o += 8 + buf.readUInt32LE(o + 4);
    const M = Math.min((buf.length - o - 8) >> 1, buf.readUInt32LE(o + 4) >> 1), x = new Float64Array(M); let pk = 0, h = 0, pv = 0;
    for (let i = 0; i < M; i++) { const v = buf.readInt16LE(o + 8 + i * 2) / 32768; h = 0.985 * (h + v - pv); pv = v; x[i] = Math.tanh(h * 5); pk = Math.max(pk, Math.abs(x[i])); } // 低音を切り、音圧をそろえる
    const D = Math.floor((M / SR) * DR), d = new Float64Array(D + 2); let cnt = 64;
    for (let i = 0; i < D; i++) { const want = 64 + (x[Math.min(M - 1, Math.floor((i / DR) * SR))] / pk) * 44; cnt += want > cnt ? (cnt <= 125 ? 2 : 0) : cnt >= 2 ? -2 : 0; d[i] = (cnt - 64) / 44; }
    const s0 = Math.round(l.t * SR); let l1 = 0, l2 = 0;
    for (let i = 0; i < M && s0 + i < N; i++) { const v = 0.72 * d[Math.floor((i / SR) * DR)] + 0.28 * (x[i] / pk); l1 += 0.62 * (v - l1); l2 += 0.62 * (l1 - l2); voice[s0 + i] += l2 * Math.min(1, i / 200, (M - i) / 600); }
    for (let i = Math.max(0, s0 - 0.12 * SR) | 0; i < Math.min(N, s0 + M + 0.25 * SR); i++) { const k = i < s0 ? (i - s0 + 0.12 * SR) / (0.12 * SR) : i < s0 + M ? 1 : 1 - (i - s0 - M) / (0.25 * SR); duck[i] = Math.min(duck[i], 1 - (1 - MIX.duck) * k); }
  }
  const cut = Math.floor(T.off * SR), out = new Float64Array(N); let pk = 0;
  for (let i = 0; i < N; i++) { out[i] = i >= cut && i < cut + 0.3 * SR ? (i < cut + 90 ? 0.4 * (1 - (i - cut) / 90) : 0) : chip[i] * 1.35 * MIX.chip * duck[i] + voice[i] * MIX.voice; pk = Math.max(pk, Math.abs(out[i])); }
  console.log(`音声：最大値 ${pk.toFixed(2)}`);
  return out.map((v) => Math.tanh(v * 1.5) * 0.93);
}
export function writeWav(file, opt) {
  const x = synth(opt), b = Buffer.alloc(44 + x.length * 2);
  b.write('RIFF', 0); b.writeUInt32LE(36 + x.length * 2, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(SR, 24); b.writeUInt32LE(SR * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(x.length * 2, 40);
  x.forEach((v, i) => b.writeInt16LE(Math.round(Math.max(-1, Math.min(1, v)) * 32767), 44 + i * 2));
  fs.writeFileSync(file, b);
}
if (import.meta.url === pathToFileURL(process.argv[1]).href) writeWav(process.argv[2] || 'out/fc_audio.wav');
