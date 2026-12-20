// 効果音とBGMをプログラムで合成する（素材のライセンス問題が起きないように）。
// 台本（web/timeline.js）のきっかけに合わせて音を置く。
//   node scripts/make-audio.mjs [出力先.wav]
import fs from 'node:fs/promises';
import { DURATION, PHASES, SCANS, MARKERS, TYPE_RATE, REAL_FLASHES, RECONS, CUES, groundAt, voiceSchedule, IRRITATE, SHORT, PROMPT, END_CUT } from '../web/timeline.js';
// ショート版（CUT=short）の声は data/voice/short から
const VOICE_DIR = SHORT ? 'data/voice/short' : 'data/voice';

// ===== 音量バランス（ここを変えれば全体の比率が変わる）=====
const MIX = { bgm: 2.2, sfx: 0.45, scan: 0.56, type: 0.84, voice: 0.95, duck: 0.35, pico: 1.6, alarm: 1.6 };
// voice: ナレーションの大きさ（最大値に対して）／duck: 話している間 BGM と効果音を何倍に下げるか
// pico: 場面が変わるときの「ピコッ」／alarm: 警告の「ピンポンピンポン」（どちらも sfx に対する倍率）
// 確認用：ONLY=bgm / ONLY=sfx でどちらかだけ書き出す
const ONLY = process.env.ONLY;

const SR = 48000;
const N = Math.ceil(DURATION * SR);
const TAU = Math.PI * 2;

// 乱数（毎回同じ音になるよう固定シード）
let seed = 20261219;
const rand = () => { seed |= 0; seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };

// バス：dry（そのまま）と fx（残響をかける）
const bus = { L: new Float32Array(N), R: new Float32Array(N), fxL: new Float32Array(N), fxR: new Float32Array(N) };
let G = 1; // いま鳴らしている音の種類の音量（BGM か 効果音か）
function put(i, v, pan = 0, fx = 0) {
  if (i < 0 || i >= N || G === 0) return;
  v *= G;
  const l = v * Math.min(1, 1 - pan), r = v * Math.min(1, 1 + pan);
  bus.L[i] += l; bus.R[i] += r; bus.fxL[i] += l * fx; bus.fxR[i] += r * fx;
}

// ---------- 音の部品 ----------
// 短い電子音（周波数 f, 長さ d 秒）
function beep(t, f, d = 0.08, amp = 0.18, pan = 0, fx = 0.5) {
  const s = Math.floor(t * SR), n = Math.floor(d * SR);
  for (let i = 0; i < n; i++) {
    const tt = i / SR, env = Math.min(1, tt / 0.003) * Math.exp(-tt / (d * 0.45));
    const v = Math.sin(TAU * f * tt) * 0.8 + Math.sign(Math.sin(TAU * f * tt)) * 0.12;
    put(s + i, v * env * amp, pan, fx);
  }
}
// タイプ音（高域のクリック）
function tick(t, amp = 0.05) {
  const s = Math.floor(t * SR), n = Math.floor(0.012 * SR);
  let prev = 0;
  for (let i = 0; i < n; i++) {
    const w = rand() * 2 - 1, hp = w - prev; prev = w;
    put(s + i, hp * Math.exp(-i / (0.002 * SR)) * amp, (rand() - 0.5) * 0.4, 0.15);
  }
}
// 状態変数フィルタ（帯域通過）でノイズを掃引する「シュッ」という音
function whoosh(t, d, f0, f1, amp = 0.25, q = 0.35) {
  const s = Math.floor(t * SR), n = Math.floor(d * SR);
  let low = 0, band = 0;
  for (let i = 0; i < n; i++) {
    const p = i / n, f = f0 * Math.pow(f1 / f0, p);
    const F = 2 * Math.sin((Math.PI * Math.min(f, 12000)) / SR);
    const x = rand() * 2 - 1;
    low += F * band; const high = x - low - q * band; band += F * high;
    const env = Math.sin(Math.PI * p) ** 1.5;
    put(s + i, band * env * amp, Math.sin(p * Math.PI * 2) * 0.5, 0.3);
  }
}
// 低い衝撃音（ピッチが落ちる正弦波＋ノイズ）
function boom(t, amp = 0.8, d = 2.2) {
  const s = Math.floor(t * SR), n = Math.floor(d * SR);
  let ph = 0, lp = 0;
  for (let i = 0; i < n; i++) {
    const tt = i / SR, f = 32 + 90 * Math.exp(-tt / 0.12);
    ph += (TAU * f) / SR;
    lp += 0.02 * (rand() * 2 - 1 - lp);
    const v = Math.sin(ph) * Math.exp(-tt / 0.9) + lp * 2.5 * Math.exp(-tt / 0.25);
    put(s + i, v * amp, 0, 0.25);
  }
}
// キック（BGMの鼓動）
function kick(t, amp = 0.45) {
  const s = Math.floor(t * SR), n = Math.floor(0.35 * SR);
  let ph = 0;
  for (let i = 0; i < n; i++) {
    const tt = i / SR, f = 42 + 80 * Math.exp(-tt / 0.03);
    ph += (TAU * f) / SR;
    put(s + i, Math.sin(ph) * Math.exp(-tt / 0.16) * amp, 0, 0);
  }
}
// ハイハット風
function hat(t, amp = 0.05) {
  const s = Math.floor(t * SR), n = Math.floor(0.04 * SR);
  let prev = 0;
  for (let i = 0; i < n; i++) {
    const w = rand() * 2 - 1, hp = w - prev; prev = w * 0.6;
    put(s + i, hp * Math.exp(-i / (0.008 * SR)) * amp, 0.25, 0.05);
  }
}
// 走査音（上昇するチャープ＋余韻）
function scanSweep(t, amp = 0.16) {
  const s = Math.floor(t * SR), n = Math.floor(1.4 * SR);
  let ph = 0;
  for (let i = 0; i < n; i++) {
    const tt = i / SR, f = 300 + 1500 * (1 - Math.exp(-tt / 0.35));
    ph += (TAU * f) / SR;
    put(s + i, Math.sin(ph) * Math.exp(-tt / 0.45) * Math.min(1, tt / 0.01) * amp, Math.sin(tt * 6) * 0.6, 0.7);
  }
  whoosh(t, 1.2, 400, 4000, 0.12, 0.25);
}

// ---------- BGM：低いパッド（Am）と鼓動 ----------
G = ONLY === 'sfx' ? 0 : MIX.bgm;
{
  const chord = [55, 82.41, 110, 130.81, 164.81]; // A1 E2 A2 C3 E3
  const phases = chord.map(() => [0, 0, 0]);
  let lpL = 0, lpR = 0;
  for (let i = 0; i < N; i++) {
    const t = i / SR;
    const vol = Math.min(1, t / 2.5) * 1 /* 終わりは絞らずに砂嵐で切る */ * (0.55 + 0.25 * groundAt(t));
    let vL = 0, vR = 0;
    chord.forEach((f, k) => {
      const det = [0.997, 1, 1.004];
      det.forEach((d, j) => {
        phases[k][j] = (phases[k][j] + (f * d) / SR) % 1;
        const saw = phases[k][j] * 2 - 1;
        if (j === 0) vL += saw; else if (j === 2) vR += saw; else { vL += saw * 0.5; vR += saw * 0.5; }
      });
    });
    // ゆっくり開閉するローパス
    const cut = 0.012 + 0.010 * (0.5 + 0.5 * Math.sin(t * 0.5)) + 0.02 * groundAt(t);
    lpL += cut * (vL - lpL); lpR += cut * (vR - lpR);
    bus.L[i] += lpL * 0.05 * vol * G; bus.R[i] += lpR * 0.05 * vol * G;
  }
  // 鼓動：100BPM。進入から終了まで。地上走査中はハイハットを細かく
  const beat = 60 / 100;
  for (let t = 3.5; t < CUES.kickEnd; t += beat) {
    kick(t, 0.4);
    for (let k = 0; k < 4; k++) {
      const ht = t + (k * beat) / 4;
      if (ht < 7.5) continue;
      if (k % 2 === 1 || groundAt(ht) > 0.5) hat(ht, k % 2 ? 0.05 : 0.03);
    }
  }
}

// ---------- 効果音（台本のきっかけ） ----------
G = ONLY === 'bgm' ? 0 : MIX.sfx;
boom(0.3, 0.7);
whoosh(0.0, 3.0, 120, 1800, 0.18, 0.5);
for (const p of PHASES) {
  if (p.no === 0) continue;
  beep(p.t, 1318.5, 0.09, 0.14 * MIX.pico, -0.2); beep(p.t + 0.1, 1975.5, 0.14, 0.14 * MIX.pico, 0.2);
}
{ const g0 = G; G *= MIX.scan; for (const [t0] of SCANS) scanSweep(t0); G = g0; }
// 本物の写真に切り替わる瞬間：短いノイズ（電波の乱れ）
function staticBurst(t, d = 0.14, amp = 0.16) {
  const s = Math.floor(t * SR), n = Math.floor(d * SR);
  let low = 0, band = 0;
  for (let i = 0; i < n; i++) {
    const F = 2 * Math.sin((Math.PI * 3500) / SR), x = rand() * 2 - 1;
    low += F * band; const high = x - low - 0.5 * band; band += F * high;
    const gate = rand() < 0.7 ? 1 : 0.2; // ザラついた途切れ
    put(s + i, band * gate * amp * Math.min(1, i / 100) * (1 - i / n), (rand() - 0.5) * 0.6, 0.1);
  }
}
for (const [t0, d] of [...REAL_FLASHES, ...RECONS]) { staticBurst(t0); staticBurst(t0 + d - 0.05, 0.12, 0.12); beep(t0 + 0.12, 523.25, 0.25, 0.06, 0, 0.6); }
for (const [a] of Object.values(MARKERS)) {
  [0, 0.15, 0.3, 0.45].forEach((d, k) => beep(a + d, 880 * (1 + k * 0.12), 0.05, 0.08, 0.3));
  beep(a + 0.9, 2093, 0.06, 0.12, 0.3); beep(a + 0.98, 2093, 0.12, 0.12, 0.3);
}
// 降下と地上走査：風切り音、建物の脇を抜ける音、上昇
whoosh(CUES.descend, 2.8, 150, 2500, 0.35, 0.4);
for (let t = CUES.groundStart - 0.2; t < CUES.groundEnd; t += 0.42 + rand() * 0.25) whoosh(t, 0.45, 300 + rand() * 300, 1500 + rand() * 1500, 0.22, 0.3);
whoosh(CUES.rise, 2.2, 200, 3500, 0.3, 0.4);
{
  let low = 0, band = 0;
  for (let i = Math.floor((CUES.groundStart - 0.8) * SR); i < Math.floor((CUES.groundEnd + 0.8) * SR); i++) {
    const t = i / SR, g = groundAt(t), F = 2 * Math.sin((Math.PI * 700) / SR);
    low += F * band; const high = rand() * 2 - 1 - low - 0.6 * band; band += F * high;
    put(i, band * 0.12 * g, 0, 0);
  }
}
// 断面図の計測音
// お腹の鳴る音：低い唸り（音程がうねる）＋ゴロゴロした揺らぎ
const growlBus = new Float32Array(N);
function growl(t, d = 1.3, amp = 0.55) {
  const s = Math.floor(t * SR), n = Math.floor(d * SR);
  let ph = 0, low = 0, band = 0;
  for (let i = 0; i < n; i++) {
    const p = i / n, tt = i / SR;
    const f = 95 + 40 * Math.sin(TAU * 1.3 * tt) + 25 * Math.sin(TAU * 4.7 * tt) - 30 * p;
    ph += (TAU * f) / SR;
    const gurgle = 0.55 + 0.45 * Math.sin(TAU * (9 + 6 * Math.sin(TAU * 0.8 * tt)) * tt);
    const F = 2 * Math.sin((Math.PI * 260) / SR), x = rand() * 2 - 1;
    low += F * band; const high = x - low - 1.2 * band; band += F * high;
    const env = Math.min(1, p / 0.12) * Math.pow(1 - p, 1.3);
    if (s + i < N) growlBus[s + i] += (Math.sin(ph) * 0.7 + Math.sin(ph * 2.01) * 0.25 + band * 0.9) * gurgle * env * amp; // 声で下げない
  }
}
for (const t of CUES.growls) growl(t, t === CUES.growls[0] ? 1.1 : 0.7, t === CUES.growls[0] ? 0.55 : 0.4);
// いらだちの瞬間：短いノイズ
for (const t of IRRITATE) staticBurst(t, 0.1, 0.12);
// 「業務外検索を検知」の警告：2音のアラームを繰り返し、払いのける瞬間にノイズ
for (let k = 0; k < 8; k++) beep(CUES.alert + k * 0.3, k % 2 ? 660 : 880, 0.22, 0.12 * MIX.alarm * (CUES.alert + k * 0.3 < CUES.boss ? 1 : 0.5), 0, 0.35); // 課長の連絡が来たらアラームは控えめに
staticBurst(CUES.dismiss, 0.3, 0.2);
// 赤外線カメラの校正：シャッターが閉じて開く「カチッ…カチッ」
for (const t of CUES.nuc) { staticBurst(t, 0.018, 0.3); staticBurst(t + 0.34, 0.014, 0.22); }
// 課長に通知（短い送信音）→ 課長から着信（アラームより高い2音のチャイム）
beep(CUES.notify, 1318.5, 0.07, 0.1, 0.2, 0.3);
beep(CUES.boss, 1568, 0.12, 0.2, 0, 0.5); beep(CUES.boss + 0.13, 2093, 0.3, 0.2, 0, 0.7);
// 続けざまに届く連絡：1通ごとに「ポーン」。課長は高い2音（少しずつ音を上げる）、同僚は低めの「ポコッ」
CUES.bossMore.forEach((t, i) => { const up = 2 ** (i / 12); beep(t, 1568 * up, 0.05, 0.15, 0, 0.5); beep(t + 0.05, 2093 * up, 0.24, 0.17, 0, 0.7); });
CUES.peerMore.forEach((t) => { beep(t, 880, 0.04, 0.15, 0, 0.4); beep(t + 0.045, 1175, 0.16, 0.15, 0, 0.6); });
// ショート版の冒頭：プロンプトを打つキーの音と、送信（Enter）
if (SHORT) {
  for (const [s, a, b] of PROMPT.lines) for (let k = 0; k < s.length; k++) tick(a + ((b - a) * k) / s.length + (rand() - 0.5) * 0.02, 0.07);
  tick(PROMPT.enter, 0.16); beep(PROMPT.enter + 0.03, 1318.5, 0.05, 0.12, 0, 0.4); beep(PROMPT.enter + 0.09, 1760, 0.18, 0.12, 0, 0.6);
}
// 終了
boom(CUES.end, 0.5, 2.5);
beep(CUES.end + 0.2, 1760, 0.5, 0.1, 0, 0.9);

// ---------- 残響（簡易：交差フィードバックの遅延） ----------
{
  const dL = Math.floor(0.113 * SR), dR = Math.floor(0.157 * SR), fb = 0.42;
  const eL = new Float32Array(N), eR = new Float32Array(N);
  for (let i = 0; i < N; i++) {
    eL[i] = bus.fxL[i] + (i >= dR ? eR[i - dR] * fb : 0);
    eR[i] = bus.fxR[i] + (i >= dL ? eL[i - dL] * fb : 0);
    bus.L[i] += eL[i] * 0.35; bus.R[i] += eR[i] * 0.35;
  }
}

// ---------- 正規化して WAV 書き出し ----------
let peak = 0;
for (let i = 0; i < N; i++) peak = Math.max(peak, Math.abs(bus.L[i]), Math.abs(bus.R[i]));
const g = process.env.FIXED_GAIN ? +process.env.FIXED_GAIN : 0.89 / peak;
if (!process.env.FIXED_GAIN) console.log(`正規化ゲイン ${g.toFixed(3)}`);
const out = Buffer.alloc(44 + N * 4);
out.write('RIFF', 0); out.writeUInt32LE(36 + N * 4, 4); out.write('WAVE', 8);
out.write('fmt ', 12); out.writeUInt32LE(16, 16); out.writeUInt16LE(1, 20); out.writeUInt16LE(2, 22);
out.writeUInt32LE(SR, 24); out.writeUInt32LE(SR * 4, 28); out.writeUInt16LE(4, 32); out.writeUInt16LE(16, 34);
out.write('data', 36); out.writeUInt32LE(N * 4, 40);
// ---------- ナレーション（data/voice/ があれば重ねる） ----------
const voice = new Float32Array(N), duck = new Float32Array(N).fill(1);
const vIndex = await fs.readFile(`${VOICE_DIR}/index.json`, 'utf8').then(JSON.parse).catch(() => null);
if (vIndex && ONLY !== 'bgm' && ONLY !== 'sfx') {
  const sched = voiceSchedule(vIndex.lines);
  for (const [no, { start }] of Object.entries(sched)) {
    const wav = await fs.readFile(`${VOICE_DIR}/${no}.wav`);
    let off = 12; // "data" チャンクを探す
    while (wav.toString('ascii', off, off + 4) !== 'data') off += 8 + wav.readUInt32LE(off + 4);
    const n = wav.readUInt32LE(off + 4) / 2, s0 = Math.floor(start * SR);
    let pk = 1e-6;
    for (let i = 0; i < n; i++) pk = Math.max(pk, Math.abs(wav.readInt16LE(off + 8 + i * 2)));
    let hp = 0, prev = 0; // 低域の雑音を軽く切る
    for (let i = 0; i < n && s0 + i < N; i++) {
      const x = wav.readInt16LE(off + 8 + i * 2) / pk;
      hp = 0.995 * (hp + x - prev); prev = x;
      voice[s0 + i] += hp * MIX.voice;
    }
    // 話している間は BGM・効果音を下げる（前後はなめらかに）
    const a0 = s0 - 0.2 * SR, a1 = s0, r0 = s0 + n, r1 = s0 + n + 0.5 * SR;
    for (let i = Math.max(0, Math.floor(a0)); i < Math.min(N, Math.ceil(r1)); i++) {
      const k = i < a1 ? (i - a0) / (a1 - a0) : i < r0 ? 1 : 1 - (i - r0) / (r1 - r0);
      duck[i] = Math.min(duck[i], 1 - (1 - MIX.duck) * Math.max(0, Math.min(1, k)));
    }
  }
  console.log(`ナレーション ${Object.keys(sched).length} 本（${vIndex.speaker}）`);
}

const sat = (x) => Math.max(-1, Math.min(1, Math.tanh(x * 1.1) / Math.tanh(1.1))); // 軽いサチュレーション（はみ出しは切る）
// 最後：砂嵐に切り替わった瞬間にほかの音を全部止め、「ザーッ」というノイズだけにして終わる
const cutI = Math.floor(END_CUT * SR);
let nz = 0;
for (let i = 0; i < N; i++) {
  if (i >= cutI) {
    nz = 0.6 * nz + 0.4 * (rand() * 2 - 1);
    const v = Math.round(sat(nz * 0.55) * 32767);
    out.writeInt16LE(v, 44 + i * 4); out.writeInt16LE(Math.round(sat((rand() * 2 - 1) * 0.3) * 32767), 46 + i * 4);
    continue;
  }
  out.writeInt16LE(Math.round(sat(bus.L[i] * g * duck[i] + voice[i] + growlBus[i] * g * MIX.sfx * 2.2) * 32767), 44 + i * 4);
  out.writeInt16LE(Math.round(sat(bus.R[i] * g * duck[i] + voice[i] + growlBus[i] * g * MIX.sfx * 2.2) * 32767), 46 + i * 4);
}
const file = process.argv[2] || 'out/audio.wav';
await fs.mkdir(file.split('/').slice(0, -1).join('/') || '.', { recursive: true });
await fs.writeFile(file, out);
console.log(`音声: ${file}（${DURATION}秒, ${SR}Hz）`);
