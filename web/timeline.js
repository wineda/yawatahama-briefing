// 動画の時間軸。story.js（物語の時間で書いた台本）を、ナレーションの長さに合わせて伸び縮みさせる。
// ほかのファイルはすべてここから読み込む（時間はすべて動画の秒）。
import * as S from './story.js';
import { SHORT } from './cut.js';
export { CUT, SHORT } from './cut.js';

// 伸び縮みの基準点 [物語の秒, 動画の秒]。セリフが長くなったら、ここの動画の秒をずらす
// （各セリフは「フェーズの頭＋0.1秒」から始まるので、前のセリフが終わってから次のフェーズが来るようにする）
const WARP_FULL = [
  [0, 0], [3.5, 3.5],      // 1 上空から湾へ
  [7.5, 8.8],              // 2 港
  [11.6, 14.0],            // 3 市街地へ降下
  [14.6, 18.0],            // 4 アーケード
  [19.2, 21.3],            // 5 ロンドン店先・サーモグラフィ・行列の写真
  [23.6, 24.6],            // 6 料理の写真
  [27.8, 29.4],            // お腹が鳴る（セリフなし）
  [28.9, 31.7],            // 7 警告 → 課長に通知 → 課長から連絡（読む時間をとる）→ 言い返す
  [33.3, 36.5],            // 8 中断
  [37, 42.3],
];
// ショート版：港〜料理を詰める（冒頭のプロンプトの分は OFFSET で後ろへずらす）
const WARP_SHORT = [
  [0, 0], [3.5, 1.4],      // 1 湾へ。美味しいものの候補が出る（「ちゃんぽん？　へー、そうなんだ。」）
  [7.5, 3.8],              // 2 港・町中のちゃんぽん（「ちゃんぽん屋多くない？」）
  [11.6, 6.7],             // 3 市役所へ降下
  [14.6, 10.7],            // 4 アーケード（3番「ちょっと寄り道。ちゃんぽん屋なのに、ロンドン。」の分を空ける）
  [19.2, 14.1],            // 5 店先（サーモグラフィで行列）
  [23.6, 16.7],            // 6 料理の写真
  [27.8, 19.5],
  [28.9, 21.3],            // 7 警告 → 課長と同僚のチャット → 言い返す
  [30.655, 23.2],          //   払いのける（「してるし」）
  [33.3, 25.9],            // 8 中断（「続きは食べてから。並んでくる。」）
  [36.6, 29.2],
];
export const WARP = SHORT ? WARP_SHORT : WARP_FULL;
export const OFFSET = SHORT ? S.PROMPT.len : 0; // 冒頭のプロンプトの長さ（動画の秒）
export const PROMPT = S.PROMPT, CANDS = S.CANDS;

// 基準点のあいだを滑らかにつなぐ（単調な3次補間。速さが急に変わらないように）
const xs = WARP.map((p) => p[0]), ys = WARP.map((p) => p[1]);
const n = WARP.length, dk = [], m = [];
for (let i = 0; i < n - 1; i++) dk.push((ys[i + 1] - ys[i]) / (xs[i + 1] - xs[i]));
for (let i = 0; i < n; i++) {
  if (i === 0) m.push(dk[0]); else if (i === n - 1) m.push(dk[n - 2]);
  else m.push(dk[i - 1] * dk[i] <= 0 ? 0 : (2 * dk[i - 1] * dk[i]) / (dk[i - 1] + dk[i]));
}
// 物語の秒 → 動画の秒
export function videoT(s) { return OFFSET + videoT0(s); }
function videoT0(s) {
  if (s <= 0) return s;
  if (s >= xs[n - 1]) return ys[n - 1] + (s - xs[n - 1]) * dk[n - 2];
  let i = 0; while (s > xs[i + 1]) i++;
  const h = xs[i + 1] - xs[i], u = (s - xs[i]) / h, u2 = u * u, u3 = u2 * u;
  return (2 * u3 - 3 * u2 + 1) * ys[i] + (u3 - 2 * u2 + u) * h * m[i] + (-2 * u3 + 3 * u2) * ys[i + 1] + (u3 - u2) * h * m[i + 1];
}
// 動画の秒 → 物語の秒（二分探索で逆算）
export function storyT(v) {
  v -= OFFSET;
  if (OFFSET && v <= 0) return 0; // プロンプトを打っている間は物語の時間を止める
  if (v <= 0) return v;
  if (v >= ys[n - 1]) return xs[n - 1] + (v - ys[n - 1]) / dk[n - 2];
  let lo = 0, hi = xs[n - 1];
  for (let k = 0; k < 40; k++) { const mid = (lo + hi) / 2; if (videoT0(mid) < v) lo = mid; else hi = mid; }
  return (lo + hi) / 2;
}
const V = (s) => +videoT(s).toFixed(4);
const D = (t0, d) => V(t0 + d) - V(t0); // 長さの変換
const at = (f) => (t, ...a) => f(storyT(t), ...a);

// 終わり方：最後のセリフ（「並んでくる。」）の直後に砂嵐を入れて、ブチッと切る
export const STATIC = 0.35;                         // 砂嵐の長さ（秒）
export const END_CUT = SHORT ? 31.15 : 38.95;       // 砂嵐に切り替わる時刻（動画の秒）。セリフを変えたらここも合わせる
export const DURATION = END_CUT + STATIC;
export const staticAt = (t) => t >= END_CUT;
export const PHASES = S.PHASES.map((p) => ({ ...p, t: V(p.t) }));
export const { ROUTE, QUEUE, STEAM, TYPE_RATE } = S;
export const GROUND_T1 = V(S.GROUND_T1), GROUND_END = V(S.GROUND_END);
export const SCANS = S.SCANS.map(([t, ...r]) => [V(t), ...r]);
export const MARKERS = Object.fromEntries(Object.entries(S.MARKERS).map(([k, [a, b]]) => [k, [V(a), V(b)]]));
export const REAL_FLASHES = S.REAL_FLASHES.map(([t, d]) => [V(t), D(t, d)]);
export const RECONS = S.RECONS.map(([t, d, ...r]) => [V(t), D(t, d), ...r]);
export const IRRITATE = S.IRRITATE.map(V);
export const INTEL = S.INTEL.map(([a, b, ...r]) => [V(a), V(b), ...r]);
export const THERMAL = S.THERMAL.map(([a, b]) => [V(a), V(b)]);
export const NUC = S.NUC.map(V);
export const SHOP_FOCUS = S.SHOP_FOCUS.map(V);
export const ALERT = S.ALERT.map(V);
export const CUES = Object.fromEntries(Object.entries(S.CUES).map(([k, v]) => [k, Array.isArray(v) ? v.map(V) : V(v)]));

export const cameraAt = at(S.cameraAt), focusAt = at(S.focusAt), scanAt = at(S.scanAt), markersAt = at(S.markersAt);
export const photoAt = at(S.photoAt), groundAt = at(S.groundAt), realAt = at(S.realAt), reconAt = at(S.reconAt);
export const shopFocusAt = at(S.shopFocusAt);
export const glitchAt = at(S.glitchAt), rageAt = at(S.rageAt), hungerAt = at(S.hungerAt), introAt = at(S.introAt);
export const profileAt = at(S.profileAt), routeLineAt = at(S.routeLineAt), thermalAt = at(S.thermalAt);
// 警告画面：p（出てからの秒）は動画の秒で返す
export const alertAt = (t) => { const r = S.alertAt(storyT(t)); return { ...r, p: r.a ? t - ALERT[0] : 0 }; };
// 課長からの連絡：p（届いてからの秒）は動画の秒で返す
export const BOSS = { ...S.BOSS, notify: V(S.BOSS.notify), msg: V(S.BOSS.msg), more: S.BOSS.more.map(([s, text, who, key]) => [V(s), text, who, !!key]) };
export const bossAt = (t) => { const r = S.bossAt(storyT(t)); return { ...r, p: r.on ? t - BOSS.msg : 0 }; };
// 行列の人を出している時間（物語の秒で 17.0〜32.0）
export const peopleAt = (t) => { const s = storyT(t); return Math.min(1, Math.max(0, (s - 17.0) / 0.8)) * (1 - Math.min(1, Math.max(0, (s - 31.0) / 1.0))); };

// ナレーションの開始時刻：各フェーズの頭から。前のセリフが終わっていなければ、その後に続ける
// lines = data/voice/index.json の lines（{ フェーズ番号: { dur } }）
export function voiceSchedule(lines) {
  const out = {};
  let prevEnd = 0;
  for (const p of PHASES) {
    const v = lines && lines[p.no];
    if (!v) continue;
    const start = Math.max(p.t + 0.1, prevEnd + 0.15);
    out[p.no] = { start, dur: v.dur };
    prevEnd = start + v.dur;
  }
  return out;
}
