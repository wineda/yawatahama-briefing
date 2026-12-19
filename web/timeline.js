// 演出の台本（カメラ・テロップ・マーカー・効果音のきっかけ）。時間はすべて秒。
// Node（効果音生成）からも読み込むため、three.js 以外に依存しないこと。
import * as THREE from 'three';

export const DURATION = 30;

// テロップ。{B} は建物の棟数に置き換わる
export const PHASES = [
  { t: 0, no: 0, code: 'INIT', title: '', body: '' },
  { t: 3.5, no: 1, code: 'APPROACH', title: '宇和海より八幡浜湾へ進入', body: '西方海上から港湾区域へ接近。地形：国土地理院 5mメッシュ標高' },
  { t: 7.5, no: 2, code: 'PORT', title: '八幡浜港・道の駅 八幡浜みなっと', body: '港湾エリアを捕捉。九州へのフェリー航路を持つ海の玄関口' },
  { t: 11.6, no: 3, code: 'CITY', title: '市街地 新町へ降下', body: '中心市街地を走査。解析範囲内の建物 {B} 棟' },
  { t: 14.6, no: 4, code: 'GROUND', title: '地上走査 ― 新町の通りを北上', body: '高度 5m。通り沿いの建物を近接スキャン' },
  { t: 21.5, no: 5, code: 'TERRAIN', title: '向灘 段々畑エリア 標高解析', body: '湾に面した急斜面の段々畑。南北の断面を計測' },
  { t: 27, no: 6, code: 'COMPLETE', title: 'ブリーフィング終了', body: '作戦区域の把握を完了。以上' },
];

// 新町の南北の通り（建物データから求めた中心線 x≈-32m、幅 8〜10m）
const STREET_X = -32;

// カメラのキーフレーム [時刻, 位置(x,y,z), 注視点(x,y,z), 画角]
const KEYS = [
  [0,    [-2800, 650, 1400], [-600, 0, 300], 42],
  [3.5,  [-2500, 500, 1250], [-900, 0, 500], 42],
  [7.5,  [-1900, 260, 1050], [-900, 10, 700], 40],
  [10,   [-1150, 170, 900],  [-474, 10, 513], 38],
  [12.6, [-260, 110, 1000],  [STREET_X, 5, 520], 44],
  [14.0, [-40, 22, 740],     [STREET_X, 7, 450], 56],   // 川の上で通りの入口に合わせる
  [15.0, [STREET_X + 1, 6, 625], [STREET_X, 6, 420], 62], // 通りへ進入
  [17.8, [STREET_X + 1, 5.5, 405], [STREET_X, 6, 180], 64],
  [19.6, [STREET_X - 1, 7, 245], [STREET_X, 12, 0], 62],  // 通りの北端
  [20.6, [-45, 45, 160],     [-320, 40, -40], 50],     // 上昇
  [22.0, [-160, 230, 380],   [-900, 80, -100], 42],
  [24.0, [-450, 340, 700],   [-1142, 90, -150], 40],
  [27.2, [-550, 650, 1300],  [-1000, 60, -100], 42],
  [30,   [-500, 900, 1800],  [-900, 0, 0], 44],
];
const posCurve = new THREE.CatmullRomCurve3(KEYS.map((k) => new THREE.Vector3(...k[1])), false, 'centripetal');
const tgtCurve = new THREE.CatmullRomCurve3(KEYS.map((k) => new THREE.Vector3(...k[2])), false, 'centripetal');

const clamp01 = (x) => Math.min(1, Math.max(0, x));
const smooth = (x) => { x = clamp01(x); return x * x * (3 - 2 * x); };
const ramp = (t, a, b) => smooth((t - a) / (b - a));
const window_ = (t, a, b, fade = 0.4) => Math.min(ramp(t, a, a + fade), 1 - ramp(t, b - fade, b));

function keyU(t) {
  for (let i = 0; i < KEYS.length - 1; i++) {
    const [t0] = KEYS[i], [t1] = KEYS[i + 1];
    if (t <= t1) return { u: (i + clamp01((t - t0) / (t1 - t0))) / (KEYS.length - 1), i, f: clamp01((t - t0) / (t1 - t0)) };
  }
  return { u: 1, i: KEYS.length - 2, f: 1 };
}

// 地上走査の度合い（0=上空, 1=地上）
export const groundAt = (t) => window_(t, 14.4, 20.0, 0.6);

export function cameraAt(t) {
  const { u, i, f } = keyU(t);
  const fov = KEYS[i][3] + (KEYS[i + 1][3] - KEYS[i][3]) * smooth(f);
  // わずかな手ぶれ（監視映像らしさ）。地上では小さく
  const k = 1 - 0.85 * groundAt(t);
  const shake = new THREE.Vector3(Math.sin(t * 1.7) * 1.5, Math.sin(t * 2.3) * 1.0, Math.cos(t * 1.3) * 1.5).multiplyScalar(k);
  return { pos: posCurve.getPoint(u).add(shake), target: tgtCurve.getPoint(u), fov };
}

// 航空写真の濃さ
export const photoAt = (t) => 0.3 + 0.25 * ramp(t, 6, 9) + 0.3 * window_(t, 11, 21, 1.2) - 0.15 * ramp(t, 26, 29);

// 橙色で強調する範囲
const FOCUS = [
  { a: 7.8, b: 11.6, poi: 'minatto', r: 380 },
  { a: 11.6, b: 20.6, poi: 'shinmachi', r: 260 },
  { a: 21.7, b: 28.6, poi: 'mukainada', r: 420 },
];
export function focusAt(t, P) {
  for (const f of FOCUS) if (t >= f.a - 0.5 && t <= f.b) {
    const p = P[f.poi];
    return { x: p.x, z: p.z, r: f.r * (0.4 + 0.6 * ramp(t, f.a, f.a + 1.0)), a: window_(t, f.a, f.b, 0.6) };
  }
  return { x: 0, z: 0, r: 1, a: 0 };
}

// 走査リング（地点から広がる）[開始時刻, 地点, 広がる速さ m/s]
export const SCANS = [[3.6, 'cityhall', 420], [7.6, 'minatto', 420], [11.7, 'shinmachi', 420], [15.2, 'street', 120], [21.6, 'mukainada', 420], [27.1, 'cityhall', 420]];
export function scanAt(t, P) {
  for (const [t0, k, speed] of SCANS) if (t >= t0 && t < t0 + 3) {
    const lt = t - t0, p = k === 'street' ? { x: STREET_X, z: 520 } : P[k];
    return { x: p.x, z: p.z, r: lt * speed, a: 1 - smooth(lt / 3) };
  }
  return { x: 0, z: 0, r: 0, a: 0 };
}

export const MARKERS = { minatto: [8.5, 11.8], shinmachi: [12.0, 14.4], cityhall: [12.6, 14.4], mukainada: [22.2, 28.6] };
export function markersAt(t) {
  const out = {};
  for (const [k, [a, b]] of Object.entries(MARKERS)) out[k] = { a: window_(t, a, b, 0.3), lock: ramp(t, a, a + 0.9) };
  return out;
}

export const introAt = (t) => window_(t, 0.3, 3.4, 0.6);
export const profileAt = (t) => ({ a: window_(t, 22.3, 29.8, 0.5), prog: ramp(t, 22.5, 25) });

// テロップの文字送りの速さ（文字/秒）。効果音のタイプ音もこれに合わせる
export const TYPE_RATE = { title: 22, body: 30, bodyDelay: 0.4 };

// 一瞬だけ「本物の航空写真」に切り替わる演出 [開始時刻, 長さ]
export const REAL_FLASHES = [[9.2, 0.75], [12.9, 0.6], [23.3, 0.8]];
// 写真の見え方（0〜1）。入りはチラつき、出はすっと消える
export function realAt(t) {
  for (const [t0, d] of REAL_FLASHES) if (t >= t0 && t < t0 + d) {
    const lt = t - t0;
    if (lt < 0.12) return Math.floor(lt * 50) % 2 ? 0.25 : 0.9;
    return 1 - smooth((lt - (d - 0.15)) / 0.15);
  }
  return 0;
}
// 画面の乱れ（切替の瞬間に強く）
export function glitchAt(t) {
  let g = 0;
  for (const [t0, d] of REAL_FLASHES) g += Math.exp(-Math.abs(t - t0) * 18) + 0.7 * Math.exp(-Math.abs(t - (t0 + d)) * 22);
  return Math.min(1, g);
}
