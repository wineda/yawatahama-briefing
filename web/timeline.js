// 演出の台本（カメラ・テロップ・マーカー）。時間はすべて秒。
import * as THREE from 'three';

export const DURATION = 24;

// テロップ。{B} は建物の棟数に置き換わる
export const PHASES = [
  { t: 0, no: 0, code: 'INIT', title: '', body: '' },
  { t: 3.5, no: 1, code: 'APPROACH', title: '宇和海より八幡浜湾へ進入', body: '西方海上から港湾区域へ接近。地形：国土地理院 5mメッシュ標高' },
  { t: 7.5, no: 2, code: 'PORT', title: '八幡浜港・道の駅 八幡浜みなっと', body: '港湾エリアを捕捉。九州へのフェリー航路を持つ海の玄関口' },
  { t: 12, no: 3, code: 'CITY', title: '市街地 新町', body: '中心市街地を走査。解析範囲内の建物 {B} 棟' },
  { t: 17, no: 4, code: 'TERRAIN', title: '向灘 段々畑エリア 標高解析', body: '湾に面した急斜面の段々畑。南北の断面を計測' },
  { t: 21.5, no: 5, code: 'COMPLETE', title: 'ブリーフィング終了', body: '作戦区域の把握を完了。以上' },
];

// カメラのキーフレーム [時刻, 位置(x,y,z), 注視点(x,y,z), 画角]
const KEYS = [
  [0,    [-2800, 650, 1400], [-600, 0, 300], 42],
  [3.5,  [-2500, 500, 1250], [-900, 0, 500], 42],
  [7.5,  [-1900, 260, 1050], [-900, 10, 700], 40],
  [10,   [-1150, 170, 900],  [-474, 10, 513], 38],
  [13,   [-300, 190, 980],   [86, 5, 523], 38],
  [16,   [350, 260, 700],    [-250, 30, 200], 42],
  [19,   [-450, 340, 700],   [-1142, 90, -150], 40],
  [22,   [-550, 650, 1300],  [-1000, 60, -100], 42],
  [24,   [-500, 900, 1800],  [-900, 0, 0], 44],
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

export function cameraAt(t) {
  const { u, i, f } = keyU(t);
  const fov = KEYS[i][3] + (KEYS[i + 1][3] - KEYS[i][3]) * smooth(f);
  // わずかな手ぶれ（監視映像らしさ）
  const shake = new THREE.Vector3(Math.sin(t * 1.7) * 1.5, Math.sin(t * 2.3) * 1.0, Math.cos(t * 1.3) * 1.5);
  return { pos: posCurve.getPoint(u).add(shake), target: tgtCurve.getPoint(u), fov };
}

// 橙色で強調する範囲
const FOCUS = [
  { a: 7.8, b: 12.2, poi: 'minatto', r: 380 },
  { a: 12.2, b: 16.8, poi: 'shinmachi', r: 260 },
  { a: 17.2, b: 23.2, poi: 'mukainada', r: 420 },
];
export function focusAt(t, P) {
  for (const f of FOCUS) if (t >= f.a - 0.5 && t <= f.b) {
    const p = P[f.poi];
    return { x: p.x, z: p.z, r: f.r * (0.4 + 0.6 * ramp(t, f.a, f.a + 1.0)), a: window_(t, f.a, f.b, 0.6) };
  }
  return { x: 0, z: 0, r: 1, a: 0 };
}

// 走査リング（各フェーズ開始時に地点から広がる）
const SCANS = [[3.6, 'cityhall'], [7.6, 'minatto'], [12.1, 'shinmachi'], [17.1, 'mukainada'], [21.6, 'cityhall']];
export function scanAt(t, P) {
  for (const [t0, k] of SCANS) if (t >= t0 && t < t0 + 3) {
    const lt = t - t0;
    return { x: P[k].x, z: P[k].z, r: lt * 420, a: 1 - smooth(lt / 3) };
  }
  return { x: 0, z: 0, r: 0, a: 0 };
}

// 八幡浜港の地名点は海上にあるため、港はみなっと側のマーカーで示す
const MARKERS = { minatto: [8.5, 12], shinmachi: [12.5, 16.6], cityhall: [13.3, 16.6], mukainada: [17.4, 23.6] };
export function markersAt(t) {
  const out = {};
  for (const [k, [a, b]] of Object.entries(MARKERS)) out[k] = { a: window_(t, a, b, 0.3), lock: ramp(t, a, a + 0.9) };
  return out;
}

export const introAt = (t) => window_(t, 0.3, 3.4, 0.6);
export const profileAt = (t) => ({ a: window_(t, 17.8, 23.8, 0.5), prog: ramp(t, 18.0, 20.5) });
