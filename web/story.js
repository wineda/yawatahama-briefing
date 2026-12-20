// 演出の台本（物語の時間で書く）。実際の動画の時間への変換は timeline.js が行う。
// Node（効果音生成）からも読み込むため、three.js 以外に依存しないこと。
import * as THREE from 'three';

export const DURATION = 37;

// テロップ。{B} は建物の棟数に置き換わる
export const PHASES = [
  { t: 0, no: 0, code: 'INIT', title: '', body: '', line: '' },
  { t: 3.5, no: 1, code: 'APPROACH', title: '宇和海より八幡浜湾へ進入', body: '西方海上から港湾区域へ接近。地形：国土地理院 5mメッシュ標高', line: '……お腹すいた。八幡浜の情報、全部出して。', say: 'おなかすいた。やわたはまのじょうほう、ぜんぶだして。' },
  { t: 7.5, no: 2, code: 'PORT', title: '八幡浜港・道の駅 八幡浜みなっと', body: '港町。市内には八幡浜ちゃんぽんの店が多い', line: '港町ね。ちゃんぽんの店だらけじゃん。', say: 'みなとまちね。ちゃんぽんのみせだらけじゃん。' },
  { t: 11.6, no: 3, code: 'CITY', title: '市街地 新町へ降下', body: '中心市街地を走査。解析範囲内の建物 {B} 棟', line: '狙いは一軒。新町の老舗、ロンドン。', say: 'ねらいはいっけん。しんまちのしにせ、ロンドン。' },
  { t: 14.6, no: 4, code: 'GROUND', title: '地上走査 ― 新町アーケードへ', body: '高度 5m。商店街のアーケードを進む', line: 'アーケードに入るよ。……いい匂いしそう。', say: 'アーケードにはいるよ。いいにおいしそう。' },
  { t: 19.2, no: 5, code: 'TARGET', title: '目標照合 ― お食事処 ロンドン', body: '新町の老舗。SNS 投稿画像と照合', line: 'お食事処ロンドン。……うわ、行列できてるし。', say: 'おしょくじどころ、ロンドン。うわ、ぎょうれつできてるし。' },
  { t: 23.6, no: 6, code: 'MENU', title: 'メニュー解析', body: 'ちゃんぽん＋焼き飯　野菜たっぷり・透き通ったスープ', line: '野菜たっぷりのちゃんぽんに、焼き飯つき。……ずるくない？', say: 'やさいたっぷりのちゃんぽんに、やきめしつき。ずるくない？' },
  { t: 28.9, no: 7, code: 'OVERLOAD', title: '警告：空腹度 限界', body: 'オペレーターの集中力が低下しています', line: '……はあ？　なんでこれ調べてんの。お腹へった。', say: 'はあ？　なんでこれ、しらべてんの。おなかへった。' },
  { t: 33.3, no: 8, code: 'ABORT', title: 'ブリーフィング強制終了', body: 'オペレーター離席', line: 'もういい、終わり。ロンドン行く。', say: 'もういい、おわり。ロンドンいく。' },
];

const clamp01 = (x) => Math.min(1, Math.max(0, x));
const smooth = (x) => { x = clamp01(x); return x * x * (3 - 2 * x); };
const ramp = (t, a, b) => smooth((t - a) / (b - a));
const window_ = (t, a, b, fade = 0.4) => Math.min(ramp(t, a, a + fade), 1 - ramp(t, b - fade, b));

// ---------- 地上ルート ----------
// 建物データから計測した通りの中心線（南の川 → 南北の通り → 東西アーケードを東へ → 南北アーケードを北へ）
export const ROUTE = [
  [-31, 640], [-31, 600], [-29, 584], [-22, 575], [-10, 573.6],
  [80, 573.4], [86, 571], [88.8, 562], [88.5, 552],
];
// ロンドン（新町1丁目、南北アーケードの東側）の店先
const LONDON = [102, 518];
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
const [LX, LZ] = LONDON;
KEYS.push(
  [GROUND_T1 + 0.8, [87.5, 7.2, 546], [LX - 3, 6.0, LZ + 3], 58],   // 店先へ向きを変えて止まる
  [23.0, [86.5, 7.0, 541], [LX - 2, 6.5, LZ + 1], 54],
  [27.6, [86, 6.8, 536], [LX - 1, 7.0, LZ], 46],                     // ゆっくり寄る
  [29.6, [70, 48, 566], [LX, 3, LZ], 56],                            // いらついて上昇
  [31.8, [10, 150, 680], [LX, 0, LZ], 48],
  [33.8, [-170, 360, 880], [LX, 0, LZ], 44],
  [37,   [-330, 640, 1130], [LX, 0, LZ], 44],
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
export const GROUND_END = 28.2; // 地上から上昇し始める時刻
export const groundAt = (t) => window_(t, 14.4, GROUND_END, 0.6);

export function cameraAt(t) {
  const { u, i, f } = keyU(t);
  const fov = KEYS[i][3] + (KEYS[i + 1][3] - KEYS[i][3]) * smooth(f);
  // わずかな手ぶれ（監視映像らしさ）。地上では小さく
  const k = 1 - 0.85 * groundAt(t);
  const shake = new THREE.Vector3(Math.sin(t * 1.7) * 1.5, Math.sin(t * 2.3) * 1.0, Math.cos(t * 1.3) * 1.5).multiplyScalar(k);
  // いらだちの揺れ（空腹が限界の場面）
  const r = rageAt(t);
  if (r > 0) shake.add(new THREE.Vector3(Math.sin(t * 31) * 2.2, Math.sin(t * 27 + 1) * 1.6, Math.cos(t * 23) * 2.2).multiplyScalar(r));
  return { pos: posCurve.getPoint(u).add(shake), target: tgtCurve.getPoint(u), fov };
}

// 航空写真の濃さ
export const photoAt = (t) => 0.3 + 0.25 * ramp(t, 6, 9) + 0.3 * window_(t, 11, 29.5, 1.2) - 0.15 * ramp(t, 32.5, 35.5);

// 強調する範囲
const FOCUS = [
  { a: 7.8, b: 11.6, poi: 'minatto', r: 380 },
  { a: 11.6, b: 14.8, poi: 'shinmachi', r: 220 },
  { a: 29.0, b: 37, poi: 'london', r: 45 },
];
export function focusAt(t, P) {
  for (const f of FOCUS) if (t >= f.a - 0.5 && t <= f.b) {
    const p = P[f.poi];
    return { x: p.x, z: p.z, r: f.r * (0.4 + 0.6 * ramp(t, f.a, f.a + 1.0)), a: window_(t, f.a, f.b, 0.6) };
  }
  return { x: 0, z: 0, r: 1, a: 0 };
}

// 走査リング（地点から広がる）[開始時刻, 地点, 広がる速さ m/s]
export const SCANS = [[3.6, 'cityhall', 420], [7.6, 'minatto', 420], [11.7, 'shinmachi', 420], [29.3, 'london', 260]];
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
  london: [19.3, 37],
};
export function markersAt(t) {
  const out = {};
  for (const [k, [a, b]] of Object.entries(MARKERS)) out[k] = { a: window_(t, a, b, 0.3), lock: ramp(t, a, a + 0.9) };
  return out;
}

// 一瞬だけ「本物の航空写真」に切り替わる（上空の場面）[開始時刻, 長さ]
export const REAL_FLASHES = [[9.2, 0.75], [12.9, 0.6]];
// 写真（data/spots/<img>.jpg）へ一瞬だけ画面全体を切り替える [開始時刻, 長さ, 地点, 画像名, 見出し, 補足]
export const RECONS = [
  [21.3, 1.1, 'london', 'london_queue', 'お食事処 ロンドン', '新町アーケード ／ SNS 投稿画像'],
  [24.5, 1.2, 'london', 'london_dish', 'ちゃんぽん ＋ 焼き飯', 'MENU MATCH ／ SNS 投稿画像'],
];
// いらだちで画面が乱れる瞬間
export const IRRITATE = [28.4, 29.1, 30.6, 32.0];

const flicker = (t, t0, d) => {
  if (t < t0 || t >= t0 + d) return 0;
  const lt = t - t0;
  if (lt < 0.12) return Math.floor(lt * 50) % 2 ? 0.25 : 0.9; // 入りはチラつく
  return 1 - smooth((lt - (d - 0.15)) / 0.15);
};
export function realAt(t) { let v = 0; for (const [t0, d] of REAL_FLASHES) v = Math.max(v, flicker(t, t0, d)); return v; }
export function reconAt(t) {
  for (const [t0, d, poi, img, name, sub] of RECONS) if (t >= t0 && t < t0 + d) return { a: flicker(t, t0, d), p: (t - t0) / d, poi, img, name, sub };
  return { a: 0, p: 0, poi: null };
}
// 画面の乱れ（切替の瞬間に強く）
export function glitchAt(t) {
  let g = 0;
  for (const [t0, d] of [...REAL_FLASHES, ...RECONS]) g += Math.exp(-Math.abs(t - t0) * 18) + 0.7 * Math.exp(-Math.abs(t - (t0 + d)) * 22);
  for (const t0 of IRRITATE) g += 0.8 * Math.exp(-Math.abs(t - t0) * 14);
  return Math.min(1, g);
}
// 空腹のいらだち（0〜1）
export const rageAt = (t) => window_(t, 28.0, 33.3, 0.4);
// 空腹度（%）：写真を見るたびに上がり、限界の場面で 100%
export function hungerAt(t) {
  let h = 58 + 14 * ramp(t, 3.5, 19);
  h += 12 * ramp(t, RECONS[0][0], RECONS[0][0] + 0.6) + 14 * ramp(t, RECONS[1][0], RECONS[1][0] + 0.6);
  return Math.min(100, Math.max(h, 100 * ramp(t, 27.8, 28.3)));
}

export const introAt = (t) => window_(t, 0.3, 3.4, 0.6);
export const profileAt = () => ({ a: 0, prog: 0 }); // 断面図は今回使わない

// テロップの文字送りの速さ（文字/秒）。効果音のタイプ音もこれに合わせる
export const TYPE_RATE = { title: 22, body: 30, bodyDelay: 0.4, line: 14, lineDelay: 0.2 };
// 地上ルートの点線（オレンジ）を見せる時間
export const routeLineAt = (t) => window_(t, 11.8, 20.5, 0.6);

// 効果音のきっかけ
export const CUES = { descend: 12.4, groundStart: GROUND_T0, groundEnd: GROUND_T1, rise: GROUND_END, growls: [27.8, 36.25], end: 33.3, kickEnd: 33.3 };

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

// 左下の情報収集ログ [取得開始, 取得完了, 見出し]
export const INTEL = [
  [3.6, 4.6, 'GSI DEM5A', '標高 5m メッシュ'],
  [4.8, 6.2, 'GSI BVMAP', '建物・道路'],
  [8.0, 9.2, 'GSI PHOTO', '空中写真'],
  [11.8, 13.4, 'WEB', '八幡浜ちゃんぽん'],
  [15.5, 19.3, 'WEB', 'お食事処 ロンドン'],
  [20.4, 21.3, 'SNS', '行列の写真'],
  [23.7, 24.5, 'SNS', '料理の写真'],
];

// サーモグラフィ表示に切り替える時間 [開始, 終了]（行列の人の熱、店から立ちのぼる湯気）
export const THERMAL = [[19.9, 21.3], [22.3, 24.5]];
export function thermalAt(t) {
  let v = 0;
  for (const [a, b] of THERMAL) if (t >= a - 0.05 && t <= b) {
    const lt = t - a;
    const on = lt < 0.15 ? (Math.floor(lt * 40) % 2 ? 0.3 : 1) : 1; // 切り替えの瞬間はチラつく
    v = Math.max(v, on * (1 - smooth((t - (b - 0.12)) / 0.12)));
  }
  return v;
}
// ロンドンの前の行列（人の位置 [x, z]）と、店先の湯気の出どころ
export const QUEUE = [
  [89.7, 521.6], [89.5, 523.2], [89.8, 524.9], [90.3, 526.8], [90.6, 528.6], [90.4, 530.4], [90.8, 532.1], [90.6, 533.9],
];
export const STEAM = [90.8, 520.4];
