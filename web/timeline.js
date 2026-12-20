// 演出の台本（カメラ・テロップ・マーカー・効果音のきっかけ）。時間はすべて秒。
// Node（効果音生成）からも読み込むため、three.js 以外に依存しないこと。
import * as THREE from 'three';

export const DURATION = 37;

// テロップ。{B} は建物の棟数に置き換わる
export const PHASES = [
  { t: 0, no: 0, code: 'INIT', title: '', body: '', line: '' },
  { t: 3.5, no: 1, code: 'APPROACH', title: '宇和海より八幡浜湾へ進入', body: '西方海上から港湾区域へ接近。地形：国土地理院 5mメッシュ標高', line: 'ほら、ついてきて。目標は八幡浜。' },
  { t: 7.5, no: 2, code: 'PORT', title: '八幡浜港・道の駅 八幡浜みなっと', body: '港湾エリアを捕捉。九州へのフェリー航路を持つ海の玄関口', line: '港はここ。九州行きのフェリーも出てるよ。', say: 'みなとはここ。きゅうしゅういきのフェリーもでてるよ。' },
  { t: 11.6, no: 3, code: 'CITY', title: '市街地 新町へ降下', body: '中心市街地を走査。解析範囲内の建物 {B} 棟', line: '降りるよ。建物、一万三千棟。', say: 'おりるよ。たてもの、いちまんさんぜんとう。' },
  { t: 14.6, no: 4, code: 'GROUND', title: '地上走査 ― 新町アーケードへ', body: '高度 5m。通りを北上し、商店街のアーケードへ進入', line: '高度5m。ぶつかっても知らないから。', say: 'こうど、ごメートル。ぶつかってもしらないから。' },
  { t: 19.2, no: 5, code: 'CHAMPON', title: '八幡浜ちゃんぽん 名店照合', body: 'ロンドン → 丸山 → イーグル の順に確認', line: '……え、ちゃんぽん食べに来ただけ？　まあ、いいけど。三軒、回るよ。' },
  { t: 28.0, no: 6, code: 'TERRAIN', title: '向灘 段々畑エリア 標高解析', body: '湾に面した急斜面の段々畑。南北の断面を計測', line: '最後は向灘。よくこんな斜面に畑つくったよね。', say: 'さいごはむかいなだ。よくこんなしゃめんに、はたけつくったよね。' },
  { t: 33.5, no: 7, code: 'COMPLETE', title: 'ブリーフィング終了', body: '作戦区域の把握を完了。以上', line: '以上。……次は、ちゃんと仕事して。' },
];

const clamp01 = (x) => Math.min(1, Math.max(0, x));
const smooth = (x) => { x = clamp01(x); return x * x * (3 - 2 * x); };
const ramp = (t, a, b) => smooth((t - a) / (b - a));
const window_ = (t, a, b, fade = 0.4) => Math.min(ramp(t, a, a + fade), 1 - ramp(t, b - fade, b));

// ---------- 地上ルート ----------
// 建物データから計測した通りの中心線（南の川 → 南北の通り → 東西アーケードを東へ → 南北アーケードを北へ）
export const ROUTE = [
  [-31, 640], [-31, 600], [-29, 584], [-22, 575], [-10, 573.6],
  [80, 573.4], [86, 571], [88.8, 562], [89, 550], [86.5, 520], [85, 505], [83.5, 490], [82, 475],
  [79.5, 455], [78, 430], [76.8, 400], [76.8, 340], [77, 300],
];
const ROUTE_Y = 7.5;        // カメラの高さ（地面は約2〜3m → 地上約5m）
const GROUND_T0 = 15.0;     // ルートに入る時刻
const GROUND_SPEED = 46;    // m/秒
const LOOK_AHEAD = 32;      // 何m先を見るか
const routeLen = [0];
for (let i = 1; i < ROUTE.length; i++) routeLen.push(routeLen[i - 1] + Math.hypot(ROUTE[i][0] - ROUTE[i - 1][0], ROUTE[i][1] - ROUTE[i - 1][1]));
const ROUTE_TOTAL = routeLen[routeLen.length - 1];
export const GROUND_T1 = GROUND_T0 + ROUTE_TOTAL / GROUND_SPEED; // ルートの終わり（約24.6秒）
function routeAt(s) {
  s = Math.max(0, s);
  for (let i = 1; i < ROUTE.length; i++) if (s <= routeLen[i]) {
    const f = (s - routeLen[i - 1]) / (routeLen[i] - routeLen[i - 1]);
    return [ROUTE[i - 1][0] + (ROUTE[i][0] - ROUTE[i - 1][0]) * f, ROUTE[i - 1][1] + (ROUTE[i][1] - ROUTE[i - 1][1]) * f];
  }
  const a = ROUTE[ROUTE.length - 2], b = ROUTE[ROUTE.length - 1], over = s - ROUTE_TOTAL, L = Math.hypot(b[0] - a[0], b[1] - a[1]);
  return [b[0] + ((b[0] - a[0]) / L) * over, b[1] + ((b[1] - a[1]) / L) * over];
}

// カメラのキーフレーム [時刻, 位置(x,y,z), 注視点(x,y,z), 画角]。地上部分はルートから自動で作る
const KEYS = [
  [0,    [-2800, 650, 1400], [-600, 0, 300], 42],
  [3.5,  [-2500, 500, 1250], [-900, 0, 500], 42],
  [7.5,  [-1900, 260, 1050], [-900, 10, 700], 40],
  [10,   [-1150, 170, 900],  [-474, 10, 513], 38],
  [12.6, [-260, 110, 1000],  [-32, 5, 520], 44],
  [14.0, [-40, 24, 745],     [-31, 7, 450], 56],
];
for (let t = GROUND_T0; t <= GROUND_T1 + 1e-6; t += 0.25) {
  const s = (t - GROUND_T0) * GROUND_SPEED, p = routeAt(s), q = routeAt(s + LOOK_AHEAD);
  KEYS.push([t, [p[0], ROUTE_Y, p[1]], [q[0], ROUTE_Y - 0.5, q[1]], 64]);
}
KEYS.push(
  [GROUND_T1 + 0.9, [74, 36, 262], [30, 6, 240], 52],     // 上昇しながらイーグルを捕捉
  [GROUND_T1 + 2.4, [60, 120, 330], [-200, 40, 120], 46],
  [28.4, [-160, 230, 380], [-900, 80, -100], 42],
  [30.5, [-450, 340, 700], [-1142, 90, -150], 40],
  [33.7, [-550, 650, 1300], [-1000, 60, -100], 42],
  [37,   [-500, 900, 1800], [-900, 0, 0], 44],
);
const posCurve = new THREE.CatmullRomCurve3(KEYS.map((k) => new THREE.Vector3(...k[1])), false, 'centripetal');
const tgtCurve = new THREE.CatmullRomCurve3(KEYS.map((k) => new THREE.Vector3(...k[2])), false, 'centripetal');

function keyU(t) {
  for (let i = 0; i < KEYS.length - 1; i++) {
    const [t0] = KEYS[i], [t1] = KEYS[i + 1];
    if (t <= t1) return { u: (i + clamp01((t - t0) / (t1 - t0))) / (KEYS.length - 1), i, f: clamp01((t - t0) / (t1 - t0)) };
  }
  return { u: 1, i: KEYS.length - 2, f: 1 };
}

// 地上走査の度合い（0=上空, 1=地上）
export const groundAt = (t) => window_(t, 14.4, GROUND_T1 + 0.6, 0.6);

export function cameraAt(t) {
  const { u, i, f } = keyU(t);
  const fov = KEYS[i][3] + (KEYS[i + 1][3] - KEYS[i][3]) * smooth(f);
  // わずかな手ぶれ（監視映像らしさ）。地上では小さく
  const k = 1 - 0.85 * groundAt(t);
  const shake = new THREE.Vector3(Math.sin(t * 1.7) * 1.5, Math.sin(t * 2.3) * 1.0, Math.cos(t * 1.3) * 1.5).multiplyScalar(k);
  return { pos: posCurve.getPoint(u).add(shake), target: tgtCurve.getPoint(u), fov };
}

// 航空写真の濃さ
export const photoAt = (t) => 0.3 + 0.25 * ramp(t, 6, 9) + 0.3 * window_(t, 11, 27, 1.2) - 0.15 * ramp(t, 33, 36);

// 強調する範囲
const FOCUS = [
  { a: 7.8, b: 11.6, poi: 'minatto', r: 380 },
  { a: 11.6, b: 14.8, poi: 'shinmachi', r: 220 },
  { a: 28.2, b: 35.1, poi: 'mukainada', r: 420 },
];
export function focusAt(t, P) {
  for (const f of FOCUS) if (t >= f.a - 0.5 && t <= f.b) {
    const p = P[f.poi];
    return { x: p.x, z: p.z, r: f.r * (0.4 + 0.6 * ramp(t, f.a, f.a + 1.0)), a: window_(t, f.a, f.b, 0.6) };
  }
  return { x: 0, z: 0, r: 1, a: 0 };
}

// 走査リング（地点から広がる）[開始時刻, 地点, 広がる速さ m/s]
export const SCANS = [[3.6, 'cityhall', 420], [7.6, 'minatto', 420], [11.7, 'shinmachi', 420], [28.1, 'mukainada', 420], [33.6, 'cityhall', 420]];
export function scanAt(t, P) {
  for (const [t0, k, speed] of SCANS) if (t >= t0 && t < t0 + 3) {
    const lt = t - t0, p = k === 'street' ? { x: -31, z: 560 } : P[k];
    return { x: p.x, z: p.z, r: lt * speed, a: 1 - smooth(lt / 3) };
  }
  return { x: 0, z: 0, r: 0, a: 0 };
}

// 地点マーカーの表示期間
export const MARKERS = {
  minatto: [8.5, 11.8], shinmachi: [12.0, 14.4], cityhall: [12.6, 14.4],
  london: [19.4, 21.6], maruyama: [21.9, 24.0], eagle: [24.6, 27.4],
  mukainada: [28.7, 35.1],
};
export function markersAt(t) {
  const out = {};
  for (const [k, [a, b]] of Object.entries(MARKERS)) out[k] = { a: window_(t, a, b, 0.3), lock: ramp(t, a, a + 0.9) };
  return out;
}

// 一瞬だけ「本物の航空写真」に切り替わる（上空の場面）[開始時刻, 長さ]
export const REAL_FLASHES = [[9.2, 0.75], [12.9, 0.6], [29.6, 0.8]];
// お店の真上の写真へ画面全体を切り替える（地上の場面）[開始時刻, 長さ, 地点]
export const RECONS = [[20.3, 0.85, 'london'], [22.9, 0.85, 'maruyama'], [25.7, 0.85, 'eagle']];

const flicker = (t, t0, d) => {
  if (t < t0 || t >= t0 + d) return 0;
  const lt = t - t0;
  if (lt < 0.12) return Math.floor(lt * 50) % 2 ? 0.25 : 0.9; // 入りはチラつく
  return 1 - smooth((lt - (d - 0.15)) / 0.15);
};
export function realAt(t) { let v = 0; for (const [t0, d] of REAL_FLASHES) v = Math.max(v, flicker(t, t0, d)); return v; }
export function reconAt(t) {
  for (const [t0, d, poi] of RECONS) if (t >= t0 && t < t0 + d) return { a: flicker(t, t0, d), p: (t - t0) / d, poi };
  return { a: 0, p: 0, poi: null };
}
// 画面の乱れ（切替の瞬間に強く）
export function glitchAt(t) {
  let g = 0;
  for (const [t0, d] of [...REAL_FLASHES, ...RECONS]) g += Math.exp(-Math.abs(t - t0) * 18) + 0.7 * Math.exp(-Math.abs(t - (t0 + d)) * 22);
  return Math.min(1, g);
}

export const introAt = (t) => window_(t, 0.3, 3.4, 0.6);
export const profileAt = (t) => ({ a: window_(t, 28.8, 36.3, 0.5), prog: ramp(t, 29.0, 31.5) });

// テロップの文字送りの速さ（文字/秒）。効果音のタイプ音もこれに合わせる
export const TYPE_RATE = { title: 22, body: 30, bodyDelay: 0.4, line: 14, lineDelay: 0.2 };
// 地上ルートの点線（オレンジ）を見せる時間
export const routeLineAt = (t) => window_(t, 11.8, 27.4, 0.6);

// 効果音のきっかけ
export const CUES = { descend: 12.4, groundStart: GROUND_T0, groundEnd: GROUND_T1, profile: [29.0, 31.5], end: 33.5, kickEnd: 33.5 };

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
