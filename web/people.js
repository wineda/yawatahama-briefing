// サーモグラフィに映る人の体を作る。
// 体型（男性・女性・中年男性）ごとの寸法から、輪切りの断面をつないだ形で胴・手足・頭・髪・服を作り、
// 関節（骨盤・胴・頭・もも・すね・足・上腕・前腕）ごとの部品にして、立ち姿・歩き姿の角度をつける。
// 座標は身長 1.70m の人を基準にした値（前が +z、上が +y）。実際の身長は全体の拡大率で合わせる。
import * as THREE from 'three';

// 部位ごとの温度（0〜1。熱画像では明るさになる）。肌が一番熱く、体に密着した服、ゆったりした服、靴・かばんの順に低い
export const T = {
  face: 0.98, scalp: 0.95, nose: 0.82, ear: 0.86, neck: 0.95, hand: 0.93, arm: 0.89, leg: 0.84,
  hair: 0.70, hairLong: 0.56, shoe: 0.38, bag: 0.28, phone: 0.60, glass: 0.30, cap: 0.46, skirt: 0.47,
};

// 人の表面の温度を決める GLSL（映像と見本で共通）。服は布のむら（体に当たる所は温かく、浮いた所は冷たい）を足し、輪郭ほど冷たくする
export const PEOPLE_TEMP = /* glsl */`
  float peopleTemp(float kind, float seed, vec3 p, float rim) {
    float cloth = 1.0 - smoothstep(0.74, 0.82, kind);
    float n = sin(p.x * 29.0 + seed * 2.1) * sin(p.y * 19.0 + seed) * sin(p.z * 25.0 - seed * 1.3)
            + 0.6 * sin(p.x * 47.0 - seed) * sin(p.y * 41.0 + seed * 0.7) * sin(p.z * 53.0 + seed * 1.9);
    return kind + 0.028 * n * cloth - (0.14 + 0.06 * cloth) * rim;
  }`;

// 体型。chest / waist / hip は [横幅の半分, 前への厚み, 後ろへの厚み]、arm は [肩, 二の腕, ひじ, 手首] の太さ、leg は [ももの付け根, ひざ, ふくらはぎ, 足首] の太さ
const BODY = {
  // 男性：肩が広く腰が細い逆三角形。首が太く、脚はまっすぐ
  m: { h: 1.74, sh: 0.195, chest: [0.168, 0.110, 0.105], waist: [0.146, 0.100, 0.090], hip: [0.160, 0.100, 0.106], neck: 0.052, trap: 0.062, slope: 0.030,
    arm: [0.053, 0.046, 0.038, 0.029], leg: [0.082, 0.056, 0.055, 0.037], hx: 0.085, head: 1.0, hand: 1.0, foot: 1.0, neckY: 0.555, headZ: 0.005 },
  // 女性：肩が狭くなで肩、くびれた胴、広い腰。首と手足が細い
  f: { h: 1.59, sh: 0.160, chest: [0.136, 0.126, 0.090], waist: [0.112, 0.086, 0.080], hip: [0.176, 0.100, 0.126], neck: 0.041, trap: 0.032, slope: 0.050, bust: true,
    arm: [0.041, 0.036, 0.030, 0.023], leg: [0.086, 0.049, 0.047, 0.030], hx: 0.090, head: 1.03, hand: 0.86, foot: 0.84, neckY: 0.565, headZ: 0.004 },
  // 中年男性：腹が前に出て、胴が樽型。首が短く、少し猫背
  mm: { h: 1.67, sh: 0.194, chest: [0.186, 0.134, 0.122], waist: [0.204, 0.205, 0.106], hip: [0.188, 0.138, 0.112], neck: 0.066, trap: 0.074, slope: 0.046,
    arm: [0.056, 0.050, 0.041, 0.031], leg: [0.086, 0.057, 0.054, 0.038], hx: 0.095, head: 1.06, hand: 1.0, foot: 1.0, neckY: 0.535, headZ: 0.022 },
};
// 上に着るもの。pad：服の厚み、t：温度、sleeve：袖（short は腕が出る）、hem：すその高さ（腰より下に垂れる服）、open：前が開いて中のシャツが見える
const TOPS = {
  tee:    { pad: 0.004, t: 0.68, sleeve: 'short', hem: -0.09 },
  polo:   { pad: 0.004, t: 0.65, sleeve: 'short' },
  shirt:  { pad: 0.005, t: 0.63, sleeve: 'long' },
  blouse: { pad: 0.004, t: 0.66, sleeve: 'short', wideNeck: true },
  knit:   { pad: 0.010, t: 0.57, sleeve: 'long', hem: -0.07 },
  hoodie: { pad: 0.014, t: 0.54, sleeve: 'long', hem: -0.10, hood: true },
  jacket: { pad: 0.014, t: 0.49, sleeve: 'long', hem: -0.17, open: true },
};
// 下にはくもの。thigh / knee：ももとひざに足す太さ、hem：すその太さ（0 なら脚の形のまま）
const BOTTOMS = {
  pants: { t: 0.53, thigh: 0.006, knee: 0.009, hem: 0.054 },   // まっすぐなズボン
  slim:  { t: 0.59, thigh: 0.003, knee: 0.003, hem: 0 },       // 細いズボン（体に密着して温かい）
  wide:  { t: 0.49, thigh: 0.014, knee: 0.030, hem: 0.080 },   // 幅の広いズボン
  skirt: { t: T.leg, thigh: 0, knee: 0, hem: 0 },              // スカート（脚は素肌）
};
// 歩き方のくせ。stride：歩幅、hip：ももの振り、pelYaw / pelRoll：骨盤のひねり・左右の傾き、lean：胴の前傾、torYaw：胴のひねり、
// arm：腕の振り、armOut：腕の開き、sway：左右の揺れ、toe：つま先の開き、add：足を体の中心線へ寄せる度合い、stance：立つときの足の開き、tilt：立つときの腰の傾き
const GAIT = {
  m:  { stride: 1.00, hip: 1.00, pelYaw: 0.11, pelRoll: 0.045, lean: 0.06, torYaw: 0.17, arm: 0.36, armOut: 0.07, sway: 0.022, toe: 0.10, add: 0.00, stance: 0.055, tilt: 0.06, headPitch: -0.04 },
  f:  { stride: 0.86, hip: 0.92, pelYaw: 0.14, pelRoll: 0.085, lean: 0.03, torYaw: 0.11, arm: 0.25, armOut: 0.09, sway: 0.014, toe: 0.03, add: 0.055, stance: 0.005, tilt: 0.10, headPitch: -0.02 },
  mm: { stride: 0.88, hip: 0.84, pelYaw: 0.07, pelRoll: 0.030, lean: -0.02, torYaw: 0.09, arm: 0.22, armOut: 0.15, sway: 0.040, toe: 0.24, add: -0.03, stance: 0.085, tilt: 0.03, headPitch: 0.06 },
};

// 配役。b：体型（m 男性 / f 女性 / mm 中年男性）、hair：髪型、top・bottom：服、arms：[左, 右] の腕、acc：持ち物、dh：身長の加減
export const CAST = {
  mTee:    { b: 'm', hair: 'short', top: 'tee', bottom: 'pants' },
  mPhone:  { b: 'm', hair: 'short', top: 'tee', bottom: 'pants', arms: ['pocket', 'phone'] },
  mHood:   { b: 'm', hair: 'cap', top: 'hoodie', bottom: 'pants', arms: ['pocket', 'pocket'], acc: ['pack'] },
  mCross:  { b: 'm', hair: 'short', top: 'shirt', bottom: 'slim', arms: ['cross', 'cross'], dh: 0.04 },
  mPack:   { b: 'm', hair: 'short', top: 'tee', bottom: 'slim', acc: ['pack'], dh: 0.03 },
  fSkirt:  { b: 'f', hair: 'long', top: 'blouse', bottom: 'skirt', arms: ['down', 'strap'], acc: ['toteR'] },
  fBob:    { b: 'f', hair: 'bob', top: 'knit', bottom: 'slim', arms: ['down', 'phone'] },
  fPony:   { b: 'f', hair: 'pony', top: 'blouse', bottom: 'skirt', arms: ['bag', 'hip'], dh: 0.03 },
  fWide:   { b: 'f', hair: 'bob', top: 'blouse', bottom: 'wide', arms: ['strap', 'down'], acc: ['toteL'], dh: -0.03 },
  fMidi:   { b: 'f', hair: 'long', top: 'knit', bottom: 'skirt', midi: true, arms: ['bag', 'down'], dh: 0.02 },
  fPonyP:  { b: 'f', hair: 'pony', top: 'tee', bottom: 'slim', arms: ['bag', 'down'] },
  mmPolo:  { b: 'mm', hair: 'bald', top: 'polo', bottom: 'pants', arms: ['back', 'back'], glasses: true },
  mmSuit:  { b: 'mm', hair: 'bald', top: 'jacket', bottom: 'pants', arms: ['cross', 'cross'], dh: 0.03 },
  mmCase:  { b: 'mm', hair: 'short', top: 'jacket', bottom: 'pants', arms: ['case', 'down'], glasses: true },
  mmWalk:  { b: 'mm', hair: 'bald', top: 'polo', bottom: 'pants', dh: -0.02 },
};

const lerp = (a, b, t) => a + (b - a) * t;
const UP = new THREE.Vector3(0, 1, 0), DOWN = new THREE.Vector3(0, -1, 0);

// ---------- 形を作る部品 ----------
// 断面（だ円）を下から上、または上から下へつないだ立体。断面は [高さ y, 横幅の半分, 前への厚み, 後ろへの厚み, 温度, 中心 x, 中心 z]
function loft(rings, k, seg = 14) {
  const n = rings.length, pos = [], tm = [], idx = [];
  for (const [y, rx, zf, zb, t, cx = 0, cz = 0] of rings) for (let j = 0; j < seg; j++) {
    const a = (j / seg) * 2 * Math.PI, c = Math.cos(a), s = Math.sin(a);
    pos.push(cx + rx * c, y, cz + (s > 0 ? zf : zb) * s);
    tm.push(typeof t === 'function' ? t(c, s) : t);
  }
  const up = rings[n - 1][0] > rings[0][0];
  const tri = (a, b, c) => (up ? idx.push(a, b, c) : idx.push(a, c, b));
  for (let i = 0; i < n - 1; i++) for (let j = 0; j < seg; j++) {
    const a = i * seg + j, b = i * seg + ((j + 1) % seg);
    tri(a, a + seg, b); tri(b, a + seg, b + seg);
  }
  for (const [i, last] of [[0, false], [n - 1, true]]) {   // 両端のふた
    const [y, , , , t, cx = 0, cz = 0] = rings[i], ci = pos.length / 3;
    pos.push(cx, y, cz); tm.push(typeof t === 'function' ? t(0, 0) : t);
    for (let j = 0; j < seg; j++) { const a = i * seg + j, b = i * seg + ((j + 1) % seg); if (last) tri(ci, b, a); else tri(ci, a, b); }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pos), 3));
  geo.setAttribute('aKind', new THREE.BufferAttribute(new Float32Array(tm), 1));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return seed(geo.toNonIndexed(), k);
}
const seed = (g, k) => { g.setAttribute('aSeed', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count).fill(k), 1)); return g; };
const flat = (geo, temp, k) => { const g = geo.index ? geo.toNonIndexed() : geo; g.setAttribute('aKind', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count).fill(temp), 1)); return seed(g, k); };
const ellip = (c, r, temp, k) => flat(new THREE.SphereGeometry(1, 14, 10).scale(...r).translate(...c), temp, k);
const box = (c, s, temp, k, rx = 0) => flat(new THREE.BoxGeometry(...s).rotateX(rx).translate(...c), temp, k);
export function mergeGeoms(list) {
  const merged = new THREE.BufferGeometry();
  for (const name of ['position', 'normal', 'aKind', 'aSeed']) {
    const arrs = list.map((g) => g.attributes[name].array), size = list[0].attributes[name].itemSize;
    const all = new Float32Array(arrs.reduce((n, a) => n + a.length, 0));
    let o = 0; for (const a of arrs) { all.set(a, o); o += a.length; }
    merged.setAttribute(name, new THREE.BufferAttribute(all, size));
  }
  return merged;
}

// ---------- 頭と髪 ----------
// 頭の断面 [高さ, 横幅の半分, 前への厚み, 後ろへの厚み, 中心 z]（首の付け根が原点。あご → 頭のてっぺん）
const HEAD = [
  [-0.012, 0.030, 0.030, 0.030, 0.045],
  [0.020, 0.058, 0.050, 0.050, 0.025],
  [0.060, 0.070, 0.070, 0.070, 0.012],
  [0.100, 0.076, 0.085, 0.085, 0.000],
  [0.140, 0.077, 0.088, 0.092, -0.004],
  [0.180, 0.070, 0.080, 0.088, -0.008],
  [0.210, 0.048, 0.055, 0.060, -0.010],
  [0.228, 0.020, 0.022, 0.025, -0.010],
];
// 髪：頭の断面を d だけ外へ広げた殻。front に数値を入れた段は、顔が出るよう前をその z までで止める（null は前まで覆う）
function hairShell(rows, k, extra = []) {
  const rings = [...extra];
  for (const [i, d, front, t, dx = 0] of rows) {
    const [y, rx, zf, zb, cz] = HEAD[i];
    rings.push([y, rx + d + dx, front === null ? zf + d : Math.max(0.006, front - cz), zb + d, t, 0, cz]);
  }
  return loft(rings, k, 16);
}
function headGeoms(spec, k) {
  const out = [], skin = spec.hair === 'bald' ? T.scalp : T.face;
  const FT = [-0.07, -0.06, -0.045, -0.03, 0.0, 0.0, -0.01, -0.02];                            // あご → 額：額と目のあたりが一番熱い
  out.push(loft(HEAD.map(([y, rx, zf, zb, cz], i) => [y, rx, zf, zb, skin + FT[i], 0, cz]), k, 16));
  out.push(ellip([0, 0.092, 0.088], [0.012, 0.020, 0.015], T.nose, k));                        // 鼻（熱画像では冷たく映る）
  if (spec.hair === 'short' || spec.hair === 'bald' || spec.hair === 'cap' || spec.hair === 'pony' || spec.hair === 'bun')
    for (const sx of [-1, 1]) out.push(ellip([sx * 0.079, 0.100, 0.002], [0.010, 0.027, 0.017], T.ear, k)); // 耳
  if (spec.glasses) out.push(box([0, 0.118, 0.082], [0.132, 0.030, 0.014], T.glass, k));         // 眼鏡（赤外線を通さないので暗い帯になる）
  const h = T.hair, hl = T.hairLong;
  if (spec.hair === 'short' || spec.hair === 'cap') out.push(hairShell([[2, 0.008, 0.000, h], [3, 0.010, 0.020, h], [4, 0.011, 0.046, h], [5, 0.012, null, h], [6, 0.013, null, h], [7, 0.012, null, h]], k));
  if (spec.hair === 'bald') out.push(hairShell([[2, 0.005, -0.005, h - 0.04], [3, 0.006, 0.012, h - 0.04], [4, 0.006, 0.016, h - 0.04], [5, 0.004, -0.030, h - 0.04]], k)); // 横と後ろだけ残る。頭頂は素肌で熱い
  if (spec.hair === 'cap') {                                                                    // 帽子（つば付き）
    out.push(hairShell([[4, 0.016, null, T.cap], [5, 0.020, null, T.cap], [6, 0.022, null, T.cap], [7, 0.020, null, T.cap]], k));
    out.push(ellip([0, 0.150, 0.125], [0.074, 0.007, 0.062], T.cap, k));
  }
  if (spec.hair === 'pony' || spec.hair === 'bun') {
    out.push(hairShell([[2, 0.010, 0.004, h - 0.06], [3, 0.013, 0.026, h - 0.06], [4, 0.015, 0.050, h - 0.06], [5, 0.016, null, h - 0.06], [6, 0.017, null, h - 0.06], [7, 0.016, null, h - 0.06]], k));
    if (spec.hair === 'pony') { out.push(ellip([0, 0.165, -0.110], [0.032, 0.032, 0.030], hl, k)); out.push(ellip([0, 0.050, -0.132], [0.030, 0.120, 0.034], hl - 0.04, k)); } // 結び目と垂れた束
    else out.push(ellip([0, 0.175, -0.105], [0.046, 0.044, 0.044], hl, k));                     // おだんご
  }
  if (spec.hair === 'bob' || spec.hair === 'long') {
    const lower = spec.hair === 'long'                                                          // 背中へ垂れる長い髪（毛先ほど冷たい）
      ? [[-0.300, 0.050, 0.022, 0.030, hl - 0.10, 0, -0.105], [-0.210, 0.086, 0.030, 0.036, hl - 0.07, 0, -0.098], [-0.100, 0.092, 0.034, 0.042, hl - 0.03, 0, -0.072]]
      : [];
    out.push(hairShell([[1, 0.030, 0.030, hl], [2, 0.027, 0.036, hl], [3, 0.024, 0.042, hl + 0.03], [4, 0.022, null, hl + 0.05], [5, 0.022, null, hl + 0.06], [6, 0.024, null, hl + 0.06], [7, 0.022, null, hl + 0.06]], k,
      [...lower, [-0.040, 0.094, 0.022, 0.108, hl - 0.02, 0, 0.0]]));
  }
  return out;
}

// ---------- 1人分の骨組みを作る ----------
// spec = { b: 体型, hair: 髪型, top: 上着, bottom: 下, arms: [左, 右] の腕のポーズ, acc: 持ち物, glasses, dh: 身長の加減 }
export function buildRig(spec, k, mat) {
  const B = BODY[spec.b], top = TOPS[spec.top], bot = BOTTOMS[spec.bottom], pad = top.pad, acc = spec.acc || [];
  const [cx, cf, cb] = B.chest, [wx, wf, wb] = B.waist, [hx, hf, hb] = B.hip, sh = B.sh, nk = B.neck, tT = top.t;
  const mesh = (list) => { const m = new THREE.Mesh(mergeGeoms(list.flat()), mat); m.frustumCulled = false; return m; };
  const pivot = (parent, x, y, z) => { const o = new THREE.Object3D(); o.position.set(x, y, z); parent.add(o); return o; };
  const root = new THREE.Object3D(), sc = (B.h + (spec.dh || 0)) / 1.70;
  root.scale.setScalar(sc);

  // 骨盤（腰・尻）
  const pelvis = pivot(root, 0, 0.88, 0), tP = spec.bottom === 'skirt' ? T.skirt + 0.10 : bot.t + 0.03;
  // ベルトの高さ（胴の 0.06）まではズボンが外、そこから上はシャツが外。すそを出す服のときは、腰を服の内側に収める
  const belt = top.hem ? -0.004 : pad + 0.005;
  pelvis.add(mesh([loft([[-0.105, hx * 0.55, hf * 0.60, hb * 0.70, tP], [-0.075, hx * 0.93, hf * 0.95, hb, tP], [-0.010, hx, hf, hb, tP],
    [0.070, lerp(hx, wx, 0.80) + belt, lerp(hf, wf, 0.85) + belt, lerp(hb, wb, 0.80) + belt, tP], [0.100, lerp(hx, wx, 0.90) + belt, lerp(hf, wf, 0.92) + belt, lerp(hb, wb, 0.90) + belt, tP]], k)]));
  // スカート（腰からひざへ広がる。歩くときは前後に広げる）
  let skirt = null;
  if (spec.bottom === 'skirt') {
    const L = spec.midi ? -0.50 : -0.37;
    skirt = new THREE.Object3D(); pelvis.add(skirt);
    skirt.add(mesh([loft([[L, hx + 0.02 - L * 0.13, 0.12 - L * 0.17, 0.125 - L * 0.17, T.skirt - 0.06], [-0.20, hx + 0.045, 0.150, 0.158, T.skirt],
      [-0.010, hx + 0.014, hf + 0.016, hb + 0.012, T.skirt + 0.08], [0.130, wx + 0.006, wf + 0.006, wb + 0.006, T.skirt + 0.10]], k, 16)]));
  }

  // 胴（腹・胸・肩）。体に当たる肩と胸は温かく、すそは冷たい
  const torso = pivot(pelvis, 0, 0.04, 0), tLow = tT - 0.07;
  const tr = (y, rx, zf, zb, t) => [y, rx + pad, zf + pad, zb + pad, t];
  const rings = [];
  if (top.hem) rings.push(                                                       // すそを出す服：腰の外側を覆って垂れる
    tr(top.hem, hx + 0.020, Math.max(hf, wf * 0.92) + 0.018, hb + 0.016, tLow - 0.04),
    tr(-0.040, hx + 0.010, Math.max(hf, wf * 0.92) + 0.012, hb + 0.010, tLow - 0.02),
    tr(0.030, Math.max(wx, lerp(hx, wx, 0.80)) + 0.006, lerp(hf, wf, 0.85) + 0.006, lerp(hb, wb, 0.80) + 0.006, tLow));
  else rings.push(                                                              // すそを入れる服：ベルトの内側から始まる
    tr(0.000, lerp(hx, wx, 0.70) * 0.86, lerp(hf, wf, 0.75) * 0.86, lerp(hb, wb, 0.70) * 0.86, tLow),
    tr(0.030, lerp(hx, wx, 0.80), lerp(hf, wf, 0.85), lerp(hb, wb, 0.80), tLow));
  const neckT = top.wideNeck ? T.neck - 0.03 : tT + 0.02;                        // えりぐりの広い服は、首もとの肌が見える
  rings.push(
    tr(0.100, wx, wf, wb, tLow + 0.02),
    tr(0.200, lerp(wx, cx, 0.60), lerp(wf, cf, B.bust ? 0.45 : 0.60), lerp(wb, cb, 0.70), tT),
    tr(0.300, cx, cf, cb, tT),
    tr(0.375, sh - 0.012, cf * (B.bust ? 0.76 : 0.90), cb * 0.97, tT),
    tr(0.425, sh + 0.004, 0.078, 0.086, tT + 0.02),
    tr(0.455, sh - B.slope * 0.35, 0.068, 0.078, tT + 0.02),
    tr(0.482, nk + B.trap, nk + 0.014, nk + 0.026, neckT),
    [0.502, nk + 0.006, nk + 0.006, nk + 0.008, neckT]);
  const tg = [loft(rings, k, 16), loft([[0.455, nk + 0.004, nk + 0.004, nk + 0.004, T.neck], [0.50, nk, nk, nk, T.neck], [B.neckY + 0.012, nk * 0.95, nk * 0.95, nk * 0.95, T.neck, 0, B.headZ]], k, 10)];
  if (top.open) {                                                                // 上着の前の開き（中のシャツが温かい。上ほど広い V 字）
    const vz = (z) => z + pad - 0.003, vr = (y, rx, z) => [y, rx, 0.007, 0.004, 0.72, 0, vz(z)];
    tg.push(loft([vr(0.190, 0.004, lerp(wf, cf, 0.55)), vr(0.300, 0.024, cf), vr(0.375, 0.040, cf * 0.90), vr(0.440, 0.046, 0.074), vr(0.470, 0.040, nk + 0.030)], k, 8));
  }
  if (top.hood) tg.push(ellip([0, 0.465, -0.085], [0.105, 0.070, 0.052], tT - 0.06, k));       // フード
  if (acc.includes('pack')) tg.push(loft([[0.07, 0.10, 0.03, 0.06, T.bag, 0, -cb - 0.05], [0.14, 0.135, 0.04, 0.085, T.bag, 0, -cb - 0.05], [0.33, 0.135, 0.04, 0.080, T.bag, 0, -cb - 0.05], [0.42, 0.09, 0.03, 0.045, T.bag, 0, -cb - 0.05]], k, 10)); // リュック
  for (const sx of [-1, 1]) if (acc.includes(sx < 0 ? 'toteL' : 'toteR')) {                    // 肩にかけたかばん
    tg.push(box([sx * (cx + 0.085), 0.115, -0.020], [0.085, 0.230, 0.320], T.bag, k));
    tg.push(box([sx * (sh - 0.030), 0.345, -0.005], [0.022, 0.250, 0.045], T.bag, k));
  }
  torso.add(mesh(tg));

  // 頭
  const head = pivot(torso, 0, B.neckY, B.headZ), hm = mesh(headGeoms(spec, k));
  hm.scale.setScalar(B.head); head.add(hm);

  // 脚
  const [lt, lk, lc, la] = B.leg, tL = bot.t, bare = spec.bottom === 'skirt';
  const legs = [-1, 1].map((sx) => {
    const thigh = pivot(pelvis, sx * B.hx, 0, 0), rt = lt + bot.thigh, rk = lk + bot.knee;
    thigh.add(mesh([loft([[0.030, rt * 0.80, rt * 0.80, rt * 0.85, tL + 0.03], [-0.030, rt, rt, rt * 1.05, tL + 0.03], [-0.190, lerp(rt, rk, 0.5) + 0.004, lerp(rt, rk, 0.5) + 0.004, lerp(rt, rk, 0.5) + 0.004, tL],
      [-0.370, rk * 1.04, rk * 1.04, rk * 1.04, tL], [-0.415, rk * 0.90, rk * 0.90, rk * 0.90, tL]], k, 12)]));
    const shin = pivot(thigh, 0, -0.40, 0);
    shin.add(mesh([loft(bot.hem
      ? [[0.020, rk * 0.96, rk * 0.96, rk * 0.96, tL], [-0.200, lerp(rk, bot.hem, 0.5), lerp(rk, bot.hem, 0.5), lerp(rk, bot.hem, 0.5), tL - 0.03], [-0.380, bot.hem, bot.hem, bot.hem, tL - 0.06], [-0.398, bot.hem * 0.9, bot.hem * 0.9, bot.hem * 0.9, tL - 0.06]]
      : [[0.020, rk * 0.95, rk * 0.95, rk * 0.95, tL], [-0.030, rk, rk, rk, tL], [-0.120, lc * 0.97, lc * 0.90, lc * 1.20, tL], [-0.290, la * 1.12, la * 1.10, la * 1.18, tL - (bare ? 0.03 : 0)], [-0.385, la, la, la, tL - (bare ? 0.05 : 0)], [-0.400, la * 0.9, la * 0.9, la * 0.9, tL - (bare ? 0.05 : 0)]], k, 12)]));
    const foot = pivot(shin, 0, -0.40, 0);
    const shoe = loft([[-0.075, 0.020, 0.022, 0.030, T.shoe], [-0.045, 0.037, 0.038, 0.050, T.shoe + 0.04], [0.030, 0.045, 0.040, 0.040, T.shoe], [0.110, 0.043, 0.036, 0.022, T.shoe], [0.165, 0.028, 0.025, 0.012, T.shoe - 0.03], [0.185, 0.010, 0.012, 0.006, T.shoe - 0.03]], k, 10);
    shoe.rotateX(Math.PI / 2).scale(B.foot, 1, B.foot).translate(0, -0.04, 0);
    foot.add(mesh([shoe]));
    return { sx, thigh, shin, foot };
  });

  // 腕（半袖は二の腕の途中から素肌）
  const jp = top.pad > 0.008 ? 0.007 : 0.002, long = top.sleeve === 'long', tS = tT - 0.03;
  const [as, ab, ae, aw] = B.arm, hs = B.hand, poses = spec.arms || ['down', 'down'];
  const arms = [-1, 1].map((sx, i) => {
    const upper = pivot(torso, sx * sh, 0.425, 0);
    upper.add(mesh([loft(long
      ? [[0.030, (as + jp) * 0.35, (as + jp) * 0.35, (as + jp) * 0.35, tT], [0.018, (as + jp) * 0.75, (as + jp) * 0.75, (as + jp) * 0.75, tT], [-0.014, as + jp, as + jp, as + jp, tT], [-0.100, ab + jp, ab + jp, ab + jp, tS], [-0.245, ae + jp, ae + jp, ae + jp, tS], [-0.275, ae * 0.85, ae * 0.85, ae * 0.85, tS]]
      : [[0.030, (as + jp) * 0.35, (as + jp) * 0.35, (as + jp) * 0.35, tT], [0.018, (as + jp) * 0.75, (as + jp) * 0.75, (as + jp) * 0.75, tT], [-0.014, as + jp, as + jp, as + jp, tT], [-0.090, ab + 0.006, ab + 0.006, ab + 0.006, tS], [-0.125, ab + 0.006, ab + 0.006, ab + 0.006, tS], [-0.130, ab * 0.97, ab * 0.97, ab * 0.97, T.arm], [-0.245, ae, ae, ae, T.arm], [-0.275, ae * 0.85, ae * 0.85, ae * 0.85, T.arm]], k, 10)]));
    const fore = pivot(upper, 0, -0.26, 0), tF = long ? tS - 0.02 : T.arm, fp = long ? jp : 0;
    const fg = [loft([[0.022, (ae + fp) * 0.92, (ae + fp) * 0.92, (ae + fp) * 0.92, tF], [-0.050, ae * 1.03 + fp, ae * 1.03 + fp, ae * 1.03 + fp, tF], [-0.205, aw + fp, aw + fp, aw + fp, tF], [-0.222, aw, aw, aw, T.hand],
      [-0.250, 0.017 * hs, 0.030 * hs, 0.030 * hs, T.hand], [-0.250 - 0.050 * hs, 0.020 * hs, 0.043 * hs, 0.040 * hs, T.hand], [-0.250 - 0.090 * hs, 0.016 * hs, 0.032 * hs, 0.028 * hs, T.hand], [-0.250 - 0.112 * hs, 0.006, 0.012, 0.010, T.hand]], k, 10)];
    const pose = poses[i];
    if (pose === 'phone') fg.push(box([0, -0.335, 0.030], [0.068, 0.135, 0.012], T.phone, k, 0.15));                       // スマホ（画面が温かい）
    if (pose === 'bag') { fg.push(box([0, -0.530, 0.0], [0.100, 0.300, 0.300], T.bag, k)); fg.push(box([0, -0.370, 0.0], [0.016, 0.080, 0.130], T.bag, k)); } // 手提げ袋
    if (pose === 'case') { fg.push(box([sx * 0.02, -0.500, 0.0], [0.085, 0.270, 0.400], T.bag, k)); fg.push(box([0, -0.360, 0.0], [0.020, 0.050, 0.110], T.bag, k)); } // 書類かばん
    fore.add(mesh(fg));
    return { sx, upper, fore, pose };
  });

  const rig = { root, pelvis, torso, head, legs, arms, skirt, spec, B, sc, gait: { ...GAIT[spec.b], ...(spec.gait || {}) }, seed: k, side: k % 2 ? 1 : -1 };
  for (const A of arms) setArm(rig, A, 0);
  return rig;
}

// ---------- 腕のポーズ ----------
const L1 = 0.26, L2 = 0.245, _d = new THREE.Vector3(), _p = new THREE.Vector3(), _e = new THREE.Vector3(), _q = new THREE.Quaternion();
// 手首を目標の位置（胴の座標）へ持っていく。pole はひじを向ける方向
function armTo(A, W, pole) {
  const S = A.upper.position;
  _d.set(W[0] - S.x, W[1] - S.y, W[2] - S.z);
  const d = Math.min(L1 + L2 - 0.004, Math.max(Math.abs(L1 - L2) + 0.01, _d.length()));
  _d.normalize();
  const a = (L1 * L1 - L2 * L2 + d * d) / (2 * d), h = Math.sqrt(Math.max(0, L1 * L1 - a * a));
  _p.set(...pole); _p.addScaledVector(_d, -_p.dot(_d)).normalize();
  _e.copy(_d).multiplyScalar(a).addScaledVector(_p, h);            // 肩から見たひじの位置
  A.upper.quaternion.setFromUnitVectors(DOWN, _p.copy(_e).normalize());
  _e.multiplyScalar(-1).addScaledVector(_d, d).normalize();        // ひじから手首への向き
  _e.applyQuaternion(_q.copy(A.upper.quaternion).invert());
  A.fore.quaternion.setFromUnitVectors(DOWN, _e);
}
// 腕のポーズ（歩いている間も変わらないもの）。true を返したら、その腕は振らない
function setArm(R, A, sw) {
  const sx = A.sx, B = R.B, [cx, cf] = B.chest, [, , wb] = B.waist, [hx] = B.hip, sh = B.sh;
  switch (A.pose) {
    case 'phone': armTo(A, [sx * 0.045, 0.265, cf + 0.16], [sx * 0.7, -1, -0.2]); return true;           // スマホを見る
    case 'cross': armTo(A, [-sx * 0.095, 0.245 + sx * 0.012, cf + 0.050 + (sx > 0 ? 0.022 : 0)], [sx, -0.7, 0.15]); return true; // 腕を組む
    case 'back': armTo(A, [-sx * 0.025, 0.035, -wb - 0.040], [sx, 0.2, -0.7]); return true;              // 後ろで手を組む
    case 'hip': armTo(A, [sx * (B.waist[0] + 0.045), 0.050, -0.005], [sx, 0.1, -0.9]); return true;      // 腰に手を当てる
    case 'pocket': armTo(A, [sx * (hx - 0.012), -0.050, 0.045], [sx * 0.6, 0, -1]); return true;         // ポケットに手を入れる
    case 'strap': armTo(A, [sx * (sh - 0.040), 0.350, cf * 0.55 + 0.03], [sx * 0.5, -1, -0.45]); return true; // かばんのひもを持つ
    default: return false;
  }
}

// ---------- 立っている人の姿勢（片脚に体重を乗せ、ゆっくり揺れる） ----------
export function standPose(R, t) {
  const G = R.gait, s = R.seed, side = R.side;
  const sway = Math.sin(t * 0.55 + s * 1.9), look = Math.sin(t * 0.37 + s * 2.3), tilt = side * G.tilt * (1 + 0.15 * sway);
  R.pelvis.position.set(side * (0.018 + 0.004 * sway), 0.878, 0);
  R.pelvis.rotation.set(0, 0, tilt);
  R.torso.rotation.set(G.lean + (R.spec.stoop || 0), 0.04 * look, -tilt * 0.85);
  const phone = R.arms.some((A) => A.pose === 'phone');
  R.head.rotation.set(phone ? 0.42 : G.headPitch + 0.03 * sway, phone ? 0.03 * look : (R.spec.look || 0) + 0.22 * look, 0);
  for (const L of R.legs) {
    const free = L.sx !== side, bend = free ? 0.16 + G.tilt : 0.02;     // 体重を乗せない脚は、ひざを少し曲げる
    L.thigh.rotation.set(-bend, L.sx * G.toe * 0.8, L.sx * (G.stance + (free ? 0.03 : 0)) - tilt);
    L.shin.rotation.set(bend * 1.9, 0, 0);
    L.foot.rotation.set(-bend * 0.9, 0, 0);
  }
  for (const A of R.arms) if (!setArm(R, A, 0)) {
    A.upper.rotation.set(0.04 + 0.02 * sway * A.sx, 0, A.sx * (G.armOut + 0.01) + tilt * 0.6);
    A.fore.rotation.set(-0.16, 0, -A.sx * 0.03);
  }
  if (R.skirt) { R.skirt.scale.set(1, 1, 1); R.skirt.rotation.z = -tilt * 0.85; }
}

// ---------- 歩く人の姿勢 ----------
// φ（0〜1）は片脚の歩行周期：0 かかとが着く、0.25 片脚で立つ、0.6 つま先が離れる、0.6〜1 脚を振り出す
const cyc = (x) => x - Math.floor(x);
const bump = (x, c, w) => { const d = cyc(x - c + 0.5) - 0.5; return Math.exp(-(d * d) / (2 * w * w)); };
function legAngles(phi, amp) {
  const hip = amp * (0.06 + 0.42 * Math.cos(2 * Math.PI * (phi + 0.04)));          // もも：前へ約27°、後ろへ約20°
  const knee = 0.06 + 0.28 * bump(phi, 0.12, 0.06) + 1.05 * amp * bump(phi, 0.72, 0.09); // ひざ：着地の衝撃で少し、振り出しで大きく曲がる
  return { hip, knee };
}
// phi：歩行周期の位置、amp：歩幅の大きさ（1 が標準）。戻り値は左右の揺れ（m）
export function walkPose(R, phi, amp) {
  const G = R.gait, c = Math.cos(2 * Math.PI * phi), sn = Math.sin(2 * Math.PI * phi), a = amp * G.hip;
  let hipY = 0;
  for (const L of R.legs) {
    const ph = L.sx > 0 ? phi : cyc(phi + 0.5), { hip, knee } = legAngles(ph, a), a2 = hip - knee;
    L.thigh.rotation.set(-hip, L.sx * G.toe, -L.sx * G.add);
    L.shin.rotation.set(knee, 0, 0);
    // 足首：基本は地面と平行。かかとが着く瞬間はつま先を上げ、離れる瞬間はつま先で蹴る
    L.foot.rotation.set(a2 - 0.28 * bump(ph, 0.0, 0.05) + 0.65 * bump(ph, 0.6, 0.06), 0, 0);
    hipY = Math.max(hipY, 0.40 * Math.cos(hip) + 0.40 * Math.cos(a2) + 0.08);   // 支えている脚の長さで腰の高さが決まる（上下の揺れ）
  }
  R.pelvis.position.set(0, hipY, 0);
  R.pelvis.rotation.set(0, -G.pelYaw * amp * c, G.pelRoll * sn);            // 骨盤：脚と一緒に前後にひねり、振り出す側が下がる
  R.torso.rotation.set(G.lean + (R.spec.stoop || 0), G.torYaw * amp * c, -G.pelRoll * 0.8 * sn); // 胴：骨盤と逆にひねる
  const phone = R.arms.some((A) => A.pose === 'phone');
  R.head.rotation.set(phone ? 0.42 : G.headPitch, -0.4 * G.torYaw * amp * c, 0); // スマホの人はうつむく。頭はほぼ正面を保つ
  for (const A of R.arms) {
    if (setArm(R, A, 0)) continue;
    const ph = A.sx > 0 ? cyc(phi + 0.5) : phi;                                // 腕は同じ側の脚と逆に振る
    const carry = A.pose === 'bag' || A.pose === 'case';
    const sw = (carry ? 0.10 : G.arm) * amp * Math.cos(2 * Math.PI * (ph + 0.04));
    A.upper.rotation.set(-sw, 0, A.sx * G.armOut);
    A.fore.rotation.set(carry ? -0.06 : -(0.16 + 0.34 * Math.max(0, sw) / G.arm), 0, -A.sx * G.armOut * 0.5); // 前に振るときはひじが曲がる
  }
  if (R.skirt) { R.skirt.rotation.z = -G.pelRoll * 0.8 * sn; R.skirt.scale.set(1, 1, 1 + (R.spec.midi ? 0.42 : 0.30) * a * Math.abs(c)); }           // スカートは脚が前後に開くと広がる
  return G.sway * sn;
}
