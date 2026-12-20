// 八幡浜 SF風ブリーフィング：three.js シーン
// window.renderAt(t秒) で、その時刻の1コマを決定的に描く（録画用）。
// ?mode=play なら実時間で再生（プレビュー用）。
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { POIS, LANDMARKS, ARCADE, toLocal, toLonLat, lon2tx, lat2ty } from './geo.js';
import { DURATION, PHASES, TYPE_RATE, cameraAt, focusAt, scanAt, markersAt, introAt, profileAt, photoAt, groundAt, realAt, glitchAt, reconAt, routeLineAt, ROUTE, MARKERS, voiceSchedule, RECONS, INTEL, hungerAt, rageAt, thermalAt, peopleAt, alertAt, bossAt, BOSS, shopFocusAt, QUEUE, STEAM } from './timeline.js';

const params = new URLSearchParams(location.search);
const W = +params.get('w') || 1280, H = +params.get('h') || 720;
const MODE = params.get('mode') || 'play';
document.documentElement.style.setProperty('--w', W + 'px');
document.documentElement.style.setProperty('--h', H + 'px');
// 縦長（ショート動画用）：HUD の大きさを横幅基準にし、配置を縦向けに切り替える
const PORTRAIT = H > W;
if (PORTRAIT) { document.documentElement.classList.add('portrait'); document.documentElement.style.setProperty('--u', (W / 760) + 'px'); }

// ---------- データ読み込み ----------
const texLoader = new THREE.TextureLoader();
const loadTex = (url) => texLoader.loadAsync(url).then((t) => { t.colorSpace = THREE.SRGBColorSpace; t.flipY = false; t.anisotropy = 8; return t; });
const [meta, terrainBuf, buildings, roads, photo, photoBase, photoDetail] = await Promise.all([
  fetch('/data/terrain.json').then((r) => r.json()),
  fetch('/data/terrain.bin').then((r) => r.arrayBuffer()),
  fetch('/data/buildings.json').then((r) => r.json()),
  fetch('/data/roads.json').then((r) => r.json()),
  fetch('/data/photo.json').then((r) => r.json()),
  loadTex('/data/photo_base.jpg'),
  loadTex('/data/photo_detail.jpg'),
]);
const hm = new Int16Array(terrainBuf);
for (const p of PHASES) { p.body = p.body.replace('{B}', buildings.length.toLocaleString('ja-JP')); p.line = p.line.replace('{B}', buildings.length.toLocaleString('ja-JP')); }
const SEA = -3.5;
function elevation(x, z) {
  const fi = (x - meta.x0) / meta.res, fj = (z - meta.z0) / meta.res;
  const i = Math.max(0, Math.min(meta.w - 2, Math.floor(fi))), j = Math.max(0, Math.min(meta.h - 2, Math.floor(fj)));
  const u = Math.min(1, Math.max(0, fi - i)), v = Math.min(1, Math.max(0, fj - j));
  const g = (a, b) => hm[b * meta.w + a] * meta.scale;
  return (g(i, j) * (1 - u) + g(i + 1, j) * u) * (1 - v) + (g(i, j + 1) * (1 - u) + g(i + 1, j + 1) * u) * v;
}
const poiLocal = Object.fromEntries(Object.entries(POIS).map(([k, p]) => {
  const l = toLocal(p.lon, p.lat);
  return [k, { ...p, x: l.x, z: l.z, y: Math.max(0, elevation(l.x, l.z)) }];
}));

// ---------- レンダラ ----------
const canvas = document.getElementById('gl');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(1);
renderer.setSize(W, H, false);
const scene = new THREE.Scene();
scene.background = new THREE.Color().setRGB(0.004, 0.004, 0.005, THREE.LinearSRGBColorSpace); // 霧の色と一致させる
const camera = new THREE.PerspectiveCamera(45, W / H, 5, 20000);

const shared = {
  uTime: { value: 0 },
  uFocus: { value: new THREE.Vector3(0, 0, 0) }, // x,z: 中心, y: 半径
  uFocusAmt: { value: 0 },
  uScan: { value: new THREE.Vector4(0, 0, 0, 0) }, // x,z: 中心, z: 半径, w: 強さ
  uFog: { value: 0.00028 },
  uPhoto: { value: 0.3 },       // 航空写真の濃さ
  uPhotoB: { value: photoBase },   // 全域（z16）
  uPhotoD: { value: photoDetail }, // 港〜新町（z18）
  uGround: { value: 0 },        // 地上走査の度合い
  uReal: { value: 0 },          // 本物の航空写真に切り替える度合い
  uSpot: { value: new THREE.Vector3() }, // お店（1〜3）の建物を光らせる度合い
  uSeaUv: { value: new THREE.Vector4() }, // 海面用：全域写真のUV = xy + x*z + z*w（m単位の一次近似）
  uSeaUvZ: { value: new THREE.Vector2() },
  uRoute: { value: 0 },         // 地上ルートの点線の濃さ
  uThermal: { value: 0 },
  uPeople: { value: 0 },        // 行列の人を見せる度合い
  uSteam: { value: new THREE.Vector2(STEAM[0], STEAM[1]) },       // サーモグラフィ表示の度合い（各シェーダーは明るさ＝温度として出す）
};
const FOG_GLSL = /* glsl */`
  uniform float uFog; uniform float uReal;
  vec3 applyFog(vec3 c, float depth) { float f = 1.0 - exp(-pow(uFog * (1.0 - 0.7 * uReal) * depth, 2.0)); return mix(c, vec3(0.004, 0.004, 0.005), f); }
`;

// ---------- 地形 ----------
{
  const { w, h, res, x0, z0, scale } = meta;
  const pos = new Float32Array(w * h * 3), hAttr = new Float32Array(w * h);
  const uvB = new Float32Array(w * h * 2), uvD = new Float32Array(w * h * 2);
  const tileUV = (lon, lat, t, out, k) => { out[k * 2] = (lon2tx(lon, t.z) - t.x0) / t.nx; out[k * 2 + 1] = (lat2ty(lat, t.z) - t.y0) / t.ny; };
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    const k = j * w + i, e = hm[k] * scale;
    pos[k * 3] = x0 + i * res;
    pos[k * 3 + 1] = e <= SEA ? -25 : e; // 海は海面の下へ沈める
    pos[k * 3 + 2] = z0 + j * res;
    hAttr[k] = e <= SEA ? -1000 : e; // 海は -1000 として海岸線の判定に使う
    const { lon, lat } = toLonLat(pos[k * 3], pos[k * 3 + 2]);
    tileUV(lon, lat, photo.base, uvB, k);
    tileUV(lon, lat, photo.detail, uvD, k);
  }
  const idx = new Uint32Array((w - 1) * (h - 1) * 6);
  let n = 0;
  for (let j = 0; j < h - 1; j++) for (let i = 0; i < w - 1; i++) {
    const a = j * w + i, b = a + 1, c = a + w, d = c + 1;
    idx.set([a, c, b, b, c, d], n); n += 6;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('aH', new THREE.BufferAttribute(hAttr, 1));
  geo.setAttribute('aUvB', new THREE.BufferAttribute(uvB, 2));
  geo.setAttribute('aUvD', new THREE.BufferAttribute(uvD, 2));
  geo.setIndex(new THREE.BufferAttribute(idx, 1));
  const mat = new THREE.ShaderMaterial({
    uniforms: shared,
    vertexShader: /* glsl */`
      attribute float aH; attribute vec2 aUvB; attribute vec2 aUvD;
      varying float vH; varying vec3 vW; varying float vDepth; varying vec2 vUvB; varying vec2 vUvD;
      void main() { vH = aH; vW = position; vUvB = aUvB; vUvD = aUvD; vec4 mv = modelViewMatrix * vec4(position, 1.0); vDepth = -mv.z; gl_Position = projectionMatrix * mv; }`,
    fragmentShader: /* glsl */`
      varying float vH; varying vec3 vW; varying float vDepth; varying vec2 vUvB; varying vec2 vUvD;
      uniform vec4 uScan; uniform vec3 uFocus; uniform float uFocusAmt;
      uniform sampler2D uPhotoB; uniform sampler2D uPhotoD; uniform float uPhoto; uniform float uThermal; uniform vec2 uSteam;
      ${FOG_GLSL}
      float line(float v, float stepv, float wpx) { float f = v / stepv; float d = abs(fract(f - 0.5) - 0.5) / fwidth(f); return 1.0 - clamp(d / wpx, 0.0, 1.0); }
      void main() {
        float sea = clamp(-vH / 1000.0, 0.0, 1.0); // 陸=0, 海=1（境目で 0〜1 に補間される）
        float h = max(vH, 0.0);
        vec3 col = mix(vec3(0.007, 0.007, 0.008), vec3(0.018, 0.018, 0.020), smoothstep(0.0, 350.0, h));
        // 航空写真：港〜新町は高解像度、それ以外は全域の写真。白黒にして薄く重ねる
        vec2 inD = step(vec2(0.0), vUvD) * step(vUvD, vec2(1.0));
        vec3 ph = mix(texture2D(uPhotoB, vUvB).rgb, texture2D(uPhotoD, vUvD).rgb, inD.x * inD.y);
        float lum = dot(ph, vec3(0.299, 0.587, 0.114));
        col += lum * vec3(0.90, 0.95, 1.0) * uPhoto * 0.12 * (1.0 - sea);
        col = mix(col, ph * 1.1, uReal * (1.0 - sea)); // 一瞬だけ本物の写真
        float flat_ = smoothstep(8.0, 18.0, h);
        float cl = (1.0 - 0.8 * uReal) * flat_;
        col += vec3(0.55) * line(h, 10.0, 1.0) * 0.07 * cl;
        col += vec3(0.70) * line(h, 50.0, 1.2) * 0.17 * cl; // 0m の線は海岸線で代用
        float g = max(line(vW.x, 250.0, 1.0), line(vW.z, 250.0, 1.0));
        col += vec3(0.40) * g * 0.10;
        col += vec3(0.75, 0.80, 0.86) * (1.0 - clamp(abs(sea - 0.5) / max(fwidth(sea), 1e-4) / 1.5, 0.0, 1.0)) * 0.45; // 海岸線
        float d = distance(vW.xz, uScan.xy);
        col += vec3(1.0, 0.92, 0.80) * exp(-pow((d - uScan.z) / 7.0, 2.0)) * uScan.w;
        col += vec3(1.0, 0.92, 0.80) * 0.10 * uScan.w * step(d, uScan.z) * line(h, 10.0, 1.0) * flat_;
        float fd = distance(vW.xz, uFocus.xz);
        // 注目範囲：オレンジは外周の細い円だけ。中は白い等高線を少し濃く
        col += vec3(0.80) * (1.0 - smoothstep(uFocus.y * 0.97, uFocus.y, fd)) * line(h, 5.0, 1.0) * 0.07 * uFocusAmt * flat_;
        col += vec3(1.0, 0.45, 0.10) * (1.0 - clamp(abs(fd - uFocus.y) / max(fwidth(fd), 1e-4) / 1.2, 0.0, 1.0)) * 0.8 * uFocusAmt;
        // サーモグラフィ：地面は冷たく、店先の路面だけ少し温かい
        float temp = mix(0.13 + 0.03 * clamp(h / 300.0, 0.0, 1.0), 0.05, sea) + 0.22 * exp(-distance(vW.xz, uSteam) / 7.0);
        gl_FragColor = vec4(mix(applyFog(col, vDepth), vec3(temp), uThermal), 1.0);
      }`,
  });
  scene.add(new THREE.Mesh(geo, mat));
}

// ---------- 海面 ----------
{
  const uvAt = (x, z) => { const { lon, lat } = toLonLat(x, z), t = photo.base; return [(lon2tx(lon, t.z) - t.x0) / t.nx, (lat2ty(lat, t.z) - t.y0) / t.ny]; };
  const o = uvAt(0, 0), ex = uvAt(1000, 0), ez = uvAt(0, 1000);
  shared.uSeaUv.value.set(o[0], o[1], (ex[0] - o[0]) / 1000, (ex[1] - o[1]) / 1000);
  shared.uSeaUvZ.value.set((ez[0] - o[0]) / 1000, (ez[1] - o[1]) / 1000);
}
{
  const geo = new THREE.PlaneGeometry(40000, 40000, 1, 1).rotateX(-Math.PI / 2);
  const mat = new THREE.ShaderMaterial({
    uniforms: shared,
    vertexShader: /* glsl */`varying vec3 vW; varying float vDepth;
      void main() { vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; vec4 mv = viewMatrix * w; vDepth = -mv.z; gl_Position = projectionMatrix * mv; }`,
    fragmentShader: /* glsl */`varying vec3 vW; varying float vDepth; uniform float uTime; uniform float uThermal;
      uniform sampler2D uPhotoB; uniform vec4 uSeaUv; uniform vec2 uSeaUvZ;
      ${FOG_GLSL}
      float line(float v, float stepv) { float f = v / stepv; float d = abs(fract(f - 0.5) - 0.5) / fwidth(f); return 1.0 - clamp(d, 0.0, 1.0); }
      void main() {
        vec3 col = vec3(0.004, 0.004, 0.005);
        col += vec3(0.35) * max(line(vW.x, 100.0), line(vW.z, 100.0)) * 0.12;
        float wave = line(vW.x * 0.8 + vW.z * 0.6 + uTime * 12.0, 60.0);
        col += vec3(0.40) * wave * 0.04;
        vec2 uv = uSeaUv.xy + vW.x * uSeaUv.zw + vW.z * uSeaUvZ;
        vec2 inB = step(vec2(0.0), uv) * step(uv, vec2(1.0));
        col = mix(col, texture2D(uPhotoB, uv).rgb * 1.1, uReal * inB.x * inB.y);
        gl_FragColor = vec4(mix(applyFog(col, vDepth), vec3(0.05), uThermal), 1.0);
      }`,
  });
  scene.add(new THREE.Mesh(geo, mat));
}

// ---------- 建物 ----------
const polyArea = (pts) => { let a = 0; for (let i = 0; i < pts.length; i++) { const [x1, z1] = pts[i], [x2, z2] = pts[(i + 1) % pts.length]; a += x1 * z2 - x2 * z1; } return Math.abs(a) / 2; };
const inPoly = ([x, z], pts) => { let c = false; for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) { const [xi, zi] = pts[i], [xj, zj] = pts[j]; if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) c = !c; } return c; };
const centroid = (pts) => pts.reduce((a, [x, z]) => [a[0] + x / pts.length, a[1] + z / pts.length], [0, 0]);
// 地点を含む建物（無ければ 20m 以内で最も近い建物）
function buildingAt(x, z) {
  const hit = buildings.filter((b) => b.c !== 3111 && inPoly([x, z], b.p));
  if (hit.length) return hit;
  let best = null, bd = 20;
  for (const b of buildings) { if (b.c === 3111) continue; const [cx, cz] = centroid(b.p), d = Math.hypot(cx - x, cz - z); if (d < bd) { bd = d; best = b; } }
  return best ? [best] : [];
}
// 主要な建物の高さを上書き、お店の建物に番号を付ける
for (const lm of LANDMARKS) for (const b of buildingAt(poiLocal[lm.poi].x, poiLocal[lm.poi].z)) { b.h = lm.h; b.tag = 10; }
for (const p of Object.values(poiLocal)) if (p.spot) for (const b of buildingAt(p.x, p.z)) b.tag = p.spot;
// アーケードの屋根（細長い無壁舎）は箱ではなく、下でアーチ屋根として作る
const segDist = (x, z, [ax, az], [bx, bz]) => { const dx = bx - ax, dz = bz - az, t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz))); return Math.hypot(ax + dx * t - x, az + dz * t - z); };
const nearArcade = ([x, z]) => ARCADE.lines.some((ln) => ln.some((a, i) => i > 0 && segDist(x, z, ln[i - 1], a) < 8));
const isArcade = (b) => b.c === 3111 && polyArea(b.p) > 800 && b.p.filter(nearArcade).length > b.p.length * 0.5;
// 市役所側から新町へ南北に延びる通りの屋根（低い無壁舎）。箱だと中に入ったとき灰色の板に見えるので、骨組みの線で描く
const isCanopy = (b) => b.c === 3111 && !isArcade(b) && polyArea(b.p) > 800 && inPoly([78.5, 300], b.p);
{
  let triCount = 0, segCount = 0;
  const prepared = [];
  for (const b of buildings) {
    const pts = b.p;
    if (pts.length < 3 || isArcade(b) || isCanopy(b)) continue;
    const v2 = pts.map(([x, z]) => new THREE.Vector2(x, z));
    let tris;
    try { tris = THREE.ShapeUtils.triangulateShape(v2, []); } catch { continue; }
    let base = Infinity;
    for (const [x, z] of pts) base = Math.min(base, elevation(x, z));
    base = Math.max(base, 0);
    let area = 0;
    for (let i = 0; i < pts.length; i++) { const [x1, z1] = pts[i], [x2, z2] = pts[(i + 1) % pts.length]; area += x1 * z2 - x2 * z1; }
    const edges = (Math.abs(area) / 2 >= 40 && b.c !== 3111) || b.tag; // 小さな小屋・車庫は輪郭線を省く（ちらつき防止）
    const tall = b.h > 10 || !!b.tag;
    prepared.push({ pts, tris, base, top: base + b.h, tall, edges, tag: b.tag || 0 });
    triCount += tris.length + pts.length * 2;
    segCount += edges ? pts.length + (tall ? pts.length : 0) : 0;
  }
  const P = new Float32Array(triCount * 9), A = new Float32Array(triCount * 3), TG = new Float32Array(triCount * 3);
  const LP = new Float32Array(segCount * 6), LA = new Float32Array(segCount * 2), LT = new Float32Array(segCount * 2);
  let p = 0, l = 0, curTag = 0;
  const put = (x, y, z, a) => { P[p * 3] = x; P[p * 3 + 1] = y; P[p * 3 + 2] = z; A[p] = a; TG[p] = curTag; p++; };
  const seg = (x1, y1, z1, a1, x2, y2, z2, a2) => { LP.set([x1, y1, z1, x2, y2, z2], l * 6); LA[l * 2] = a1; LA[l * 2 + 1] = a2; LT[l * 2] = LT[l * 2 + 1] = curTag; l++; };
  for (const { pts, tris, base, top, tall, edges, tag } of prepared) {
    curTag = tag;
    for (const t of tris) for (const k of t) put(pts[k][0], top, pts[k][1], 1.25);
    for (let i = 0; i < pts.length; i++) {
      const [x1, z1] = pts[i], [x2, z2] = pts[(i + 1) % pts.length];
      put(x1, base, z1, 0); put(x2, base, z2, 0); put(x1, top, z1, 1);
      put(x2, base, z2, 0); put(x2, top, z2, 1); put(x1, top, z1, 1);
      if (!edges) continue;
      seg(x1, top, z1, 1, x2, top, z2, 1);
      if (tall) seg(x1, base, z1, 0, x1, top, z1, 1);
    }
  }
  const vs = /* glsl */`attribute float aT; attribute float aTag; varying float vT; varying float vTag; varying vec3 vW; varying float vDepth;
    void main() { vT = aT; vTag = aTag; vW = position; vec4 mv = modelViewMatrix * vec4(position, 1.0); vDepth = -mv.z; gl_Position = projectionMatrix * mv; }`;
  const fs = (fill) => /* glsl */`varying float vT; varying float vTag; varying vec3 vW; varying float vDepth;
    uniform vec3 uFocus; uniform float uFocusAmt; uniform vec4 uScan; uniform vec3 uSpot; uniform float uTime; uniform float uThermal; uniform vec2 uSteam;
    ${FOG_GLSL}
    void main() {
      ${fill ? 'if (uReal > 0.5) discard;' : ''}
      float roof = step(1.1, vT);
      float lineY = 1.0 - clamp(abs(fract(vW.y / 3.2 - 0.5) - 0.5) / fwidth(vW.y / 3.2), 0.0, 1.0);
      float lineH = 1.0 - clamp(abs(fract((vW.x + vW.z) / 2.6 - 0.5) - 0.5) / fwidth((vW.x + vW.z) / 2.6), 0.0, 1.0);
      float near_ = (1.0 - smoothstep(60.0, 220.0, vDepth)) * (1.0 - roof);
      // 基本は「黒い箱＋細い白い輪郭線」。オレンジは注目中の建物とお店だけ
      float a = ${fill ? 'mix(0.010, 0.024, clamp(vT, 0.0, 1.0)) + roof * 0.014 + near_ * (lineY * 0.05 + lineH * 0.015)' : '0.22 + 0.20 * clamp(vT, 0.0, 1.0)'};
      vec3 col = vec3(0.82, 0.85, 0.90);
      float f = (1.0 - smoothstep(uFocus.y * 0.9, uFocus.y, distance(vW.xz, uFocus.xz))) * uFocusAmt;
      ${fill ? '' : 'col = mix(col, vec3(1.0, 0.42, 0.08) * 1.3, f);'}
      ${fill ? '' : 'a *= mix(1.0, 0.45, smoothstep(500.0, 2500.0, vDepth)); // 遠くの輪郭線は控えめに'}
      float d = distance(vW.xz, uScan.xy);
      col += vec3(1.0) * exp(-pow((d - uScan.z) / 10.0, 2.0)) * uScan.w * 1.5;
      // お店の建物：捕捉中はオレンジに脈打つ／主要な建物：少し明るく
      float spot = abs(vTag - 1.0) < 0.5 ? uSpot.x : abs(vTag - 2.0) < 0.5 ? uSpot.y : abs(vTag - 3.0) < 0.5 ? uSpot.z : 0.0;
      float pulse = spot * (0.8 + 0.2 * sin(uTime * 14.0));
      col = mix(col, vec3(1.0, 0.45, 0.08) * ${fill ? '1.0' : '1.1'}, min(1.0, spot * 1.5));
      a = mix(a, ${fill ? '0.016' : '0.75'}, pulse);
      col *= vTag > 9.0 ? 1.4 : 1.0;
      float fog = 1.0 - exp(-pow(uFog * vDepth, 2.0));
      vec3 outc = mix(col * a${fill ? '' : ' * (1.0 - 0.8 * uReal)'}, vec3(0.004, 0.004, 0.005), fog);
      // サーモグラフィ：建物は冷たい。店（ロンドン）の壁の下の方と、店先に近い壁は温かい
      ${fill
        ? `float shop = abs(vTag - 1.0) < 0.5 ? 1.0 : 0.0;
      float temp = 0.17 + 0.05 * roof + shop * (0.22 + 0.18 * (1.0 - clamp(vT, 0.0, 1.0))) + 0.25 * exp(-distance(vW.xz, uSteam) / 5.0) * (1.0 - roof);
      outc = mix(outc, vec3(temp), uThermal);`
        : 'outc *= 1.0 - 0.75 * uThermal;'}
      gl_FragColor = vec4(outc, 1.0);
    }`;
  const fillGeo = new THREE.BufferGeometry();
  fillGeo.setAttribute('position', new THREE.BufferAttribute(P, 3));
  fillGeo.setAttribute('aT', new THREE.BufferAttribute(A, 1));
  fillGeo.setAttribute('aTag', new THREE.BufferAttribute(TG, 1));
  scene.add(new THREE.Mesh(fillGeo, new THREE.ShaderMaterial({ uniforms: shared, vertexShader: vs, fragmentShader: fs(true), side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 })));
  const lineGeo = new THREE.BufferGeometry();
  lineGeo.setAttribute('position', new THREE.BufferAttribute(LP, 3));
  lineGeo.setAttribute('aT', new THREE.BufferAttribute(LA, 1));
  lineGeo.setAttribute('aTag', new THREE.BufferAttribute(LT, 1));
  scene.add(new THREE.LineSegments(lineGeo, new THREE.ShaderMaterial({ uniforms: shared, vertexShader: vs, fragmentShader: fs(false), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending })));
}

// ---------- アーケード（新町商店街のアーチ屋根） ----------
{
  const { width: W2, height: AH, rise, rib } = ARCADE, NJ = 8;
  const fillP = [], lineP = [];
  for (const ln of ARCADE.lines) {
    // 中心線を 1m 間隔に分割
    const pts = [];
    for (let i = 0; i < ln.length - 1; i++) {
      const [x1, z1] = ln[i], [x2, z2] = ln[i + 1], L = Math.hypot(x2 - x1, z2 - z1), n = Math.max(1, Math.round(L));
      for (let k = 0; k < n; k++) pts.push([x1 + ((x2 - x1) * k) / n, z1 + ((z2 - z1) * k) / n]);
    }
    pts.push(ln[ln.length - 1]);
    // 断面（左端→右端）の点
    const section = (i) => {
      const [x, z] = pts[i], [xa, za] = pts[Math.max(0, i - 1)], [xb, zb] = pts[Math.min(pts.length - 1, i + 1)];
      const dx = xb - xa, dz = zb - za, L = Math.hypot(dx, dz) || 1, nx = -dz / L, nz = dx / L, g = Math.max(0, elevation(x, z));
      return Array.from({ length: NJ + 1 }, (_, j) => { const u = j / NJ * 2 - 1; return [x + nx * u * W2 / 2, g + AH + rise * (1 - u * u), z + nz * u * W2 / 2, g]; });
    };
    let prev = section(0), dist = 0;
    for (let i = 1; i < pts.length; i++) {
      const cur = section(i);
      for (let j = 0; j < NJ; j++) fillP.push(...prev[j].slice(0, 3), ...cur[j].slice(0, 3), ...prev[j + 1].slice(0, 3), ...prev[j + 1].slice(0, 3), ...cur[j].slice(0, 3), ...cur[j + 1].slice(0, 3));
      for (const j of [0, NJ / 2, NJ]) lineP.push(...prev[j].slice(0, 3), ...cur[j].slice(0, 3)); // 肩と棟の線
      dist += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
      if (dist >= rib) { // アーチの骨組み＋柱
        dist = 0;
        for (let j = 0; j < NJ; j++) lineP.push(...cur[j].slice(0, 3), ...cur[j + 1].slice(0, 3));
        for (const j of [0, NJ]) lineP.push(cur[j][0], cur[j][3], cur[j][2], ...cur[j].slice(0, 3));
      }
      prev = cur;
    }
  }
  // 低い屋根（isCanopy）：z ごとに屋根の両端を求め、1m 間隔の断面でつなぐ。4m ごとに横の骨、8m ごとに柱
  for (const b of buildings.filter(isCanopy)) {
    const zs = b.p.map((q) => q[1]), z0 = Math.ceil(Math.min(...zs)), z1 = Math.floor(Math.max(...zs));
    let prev = null;
    for (let z = z0 + 0.5; z <= z1; z += 1) {
      const xs = [];
      for (let i = 0, j = b.p.length - 1; i < b.p.length; j = i++) {
        const [xi, zi] = b.p[i], [xj, zj] = b.p[j];
        if ((zi > z) !== (zj > z)) xs.push(xi + ((xj - xi) * (z - zi)) / (zj - zi));
      }
      if (xs.length < 2) { prev = null; continue; }
      xs.sort((p, q) => p - q);
      // 中心線に一番近い区間（通りの部分）を使う。横に張り出した部分は無視
      let best = [xs[0], xs[1]];
      for (let k = 0; k + 1 < xs.length; k += 2) if (Math.abs((xs[k] + xs[k + 1]) / 2 - 78.5) < Math.abs((best[0] + best[1]) / 2 - 78.5)) best = [xs[k], xs[k + 1]];
      const [xl, xr] = best, xm = (xl + xr) / 2, g = Math.max(0, elevation(xm, z)), y = g + b.h, yc = y + 0.35;
      const cur = [[xl, y, z], [xm, yc, z], [xr, y, z], g];
      if (prev && Math.abs(prev[0][0] - xl) < 1.2 && Math.abs(prev[2][0] - xr) < 1.2) { // 幅が急に変わる所はつながない
        for (let j = 0; j < 2; j++) fillP.push(...prev[j], ...cur[j], ...prev[j + 1], ...prev[j + 1], ...cur[j], ...cur[j + 1]);
        for (const j of [0, 2]) lineP.push(...prev[j], ...cur[j]);
      }
      const iz = Math.round(z - 0.5);
      if (iz % 4 === 0) lineP.push(...cur[0], ...cur[1], ...cur[1], ...cur[2]);
      if (iz % 8 === 0) for (const j of [0, 2]) lineP.push(cur[j][0], cur[3], cur[j][2], ...cur[j]);
      prev = cur;
    }
  }
  const mk = (arr) => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(arr), 3)); return g; };
  const vsA = /* glsl */`varying float vDepth; void main() { vec4 mv = modelViewMatrix * vec4(position, 1.0); vDepth = -mv.z; gl_Position = projectionMatrix * mv; }`;
  const fsA = (a) => /* glsl */`varying float vDepth; uniform float uFog; uniform float uReal; uniform float uThermal;
    void main() { float fog = 1.0 - exp(-pow(uFog * vDepth, 2.0)); gl_FragColor = vec4(vec3(0.85, 0.88, 0.92) * ${a} * (1.0 - uReal) * (1.0 - 0.15 * uThermal) * (1.0 - fog), 1.0); }`;
  const opts = { uniforms: shared, vertexShader: vsA, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending };
  scene.add(new THREE.Mesh(mk(fillP), new THREE.ShaderMaterial({ ...opts, fragmentShader: fsA('0.035'), side: THREE.DoubleSide })));
  scene.add(new THREE.LineSegments(mk(lineP), new THREE.ShaderMaterial({ ...opts, fragmentShader: fsA('0.55') })));
}

// ---------- 道路 ----------
// 細い白線＋主要道路には流れる小さな光（車の流れのイメージ）
{
  let n = 0;
  for (const r of roads) n += r.p.length - 1;
  const LP = new Float32Array(n * 6), LW = new Float32Array(n * 2), LS = new Float32Array(n * 2);
  let l = 0, ri = 0;
  for (const r of roads) {
    const dir = ri++ % 2 ? -1 : 1; // 向きを交互に
    let s0 = (ri * 37.3) % 50;
    for (let i = 0; i < r.p.length - 1; i++) {
      const [x1, z1] = r.p[i], [x2, z2] = r.p[i + 1], s1 = s0 + Math.hypot(x2 - x1, z2 - z1);
      LP.set([x1, Math.max(0, elevation(x1, z1)) + 1.2, z1, x2, Math.max(0, elevation(x2, z2)) + 1.2, z2], l * 6);
      LW[l * 2] = LW[l * 2 + 1] = r.w;
      LS[l * 2] = s0 * dir; LS[l * 2 + 1] = s1 * dir;
      s0 = s1; l++;
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(LP, 3));
  geo.setAttribute('aW', new THREE.BufferAttribute(LW, 1));
  geo.setAttribute('aS', new THREE.BufferAttribute(LS, 1));
  scene.add(new THREE.LineSegments(geo, new THREE.ShaderMaterial({
    uniforms: shared, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: /* glsl */`attribute float aW; attribute float aS; varying float vW; varying float vS; varying float vDepth;
      void main() { vW = aW; vS = aS; vec4 mv = modelViewMatrix * vec4(position, 1.0); vDepth = -mv.z; gl_Position = projectionMatrix * mv; }`,
    fragmentShader: /* glsl */`varying float vW; varying float vS; varying float vDepth; uniform float uFog; uniform float uReal; uniform float uTime; uniform float uThermal;
      void main() {
        float major = step(3.0, vW);
        float a = mix(0.06, 0.17, major);
        float dot_ = major * step(0.93, fract(vS / 42.0 - uTime * 0.35));
        vec3 col = vec3(0.80, 0.86, 0.95) * a + vec3(0.55, 0.80, 1.0) * dot_ * 0.6;
        float fog = 1.0 - exp(-pow(uFog * vDepth, 2.0));
        gl_FragColor = vec4(col * (1.0 - 0.85 * uReal) * (1.0 - 0.9 * uThermal) * (1.0 - fog), 1.0);
      }`,
  })));
}

// ---------- 地上ルート（オレンジの点線） ----------
{
  const pts = [], S = [];
  let acc = 0;
  for (let i = 0; i < ROUTE.length - 1; i++) {
    const [x1, z1] = ROUTE[i], [x2, z2] = ROUTE[i + 1], L = Math.hypot(x2 - x1, z2 - z1), n = Math.max(1, Math.round(L / 2));
    for (let k = 0; k < n; k++) {
      const xa = x1 + ((x2 - x1) * k) / n, za = z1 + ((z2 - z1) * k) / n, xb = x1 + ((x2 - x1) * (k + 1)) / n, zb = z1 + ((z2 - z1) * (k + 1)) / n;
      pts.push(xa, Math.max(0, elevation(xa, za)) + 1.0, za, xb, Math.max(0, elevation(xb, zb)) + 1.0, zb);
      S.push(acc + (L * k) / n, acc + (L * (k + 1)) / n);
    }
    acc += L;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pts), 3));
  geo.setAttribute('aS', new THREE.BufferAttribute(new Float32Array(S), 1));
  scene.add(new THREE.LineSegments(geo, new THREE.ShaderMaterial({
    uniforms: shared, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: /* glsl */`attribute float aS; varying float vS; void main() { vS = aS; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: /* glsl */`varying float vS; uniform float uRoute; uniform float uReal; uniform float uTime; uniform float uThermal;
      void main() { float dash = step(0.45, fract(vS / 7.0 - uTime * 0.6)); gl_FragColor = vec4(vec3(1.0, 0.45, 0.08) * dash * uRoute * (1.0 - uReal) * (1.0 - uThermal), 1.0); }`,
  })));
}

// ---------- ロンドンの前の行列（人）と湯気 ----------
// 行列はサーモグラフィのときだけ見える（普段のグレーの画面は建物の形だけ）
let peopleMesh;
const walkGroup = new THREE.Group(), walkers = [];
// 通りを歩く人 [基準の位置 z, 中心線からの横ずれ, 向き(+1:奥へ / -1:手前へ), ポーズ, 番号, 速さ m/s]
const WALKERS = [[519.5, -2.5, 1, 3, 31, 0.8], [524, -1.0, -1, 0, 32, 0.7], [531, 0.9, 1, 2, 33, 1.0], [538, -1.9, -1, 3, 34, 0.9], // 手前を歩く人
  [527.5, -1.5, -1, 3, 21, 1.1], [535, -0.2, 1, 0, 22, 1.0], [544, -1.3, -1, 2, 23, 1.2], [552, 0.6, 1, 3, 24, 1.15], [559, -0.7, -1, 1, 25, 0.9], [566, 1.3, 1, 3, 26, 1.25], [571, -1.8, -1, 0, 27, 1.05]];
// アーケード（南北）の中心線の x を z から求める
const arcadeX = (z) => { const L = ARCADE.lines[1]; for (let i = 0; i < L.length - 1; i++) { const [x1, z1] = L[i], [x2, z2] = L[i + 1]; if ((z - z1) * (z - z2) <= 0) return x1 + ((x2 - x1) * (z - z1)) / (z2 - z1); } return L[0][0]; };
// 普段は白い線の人型。サーモグラフィでは体温で明るく光る
{
  // 人体を部位ごとの形で作る（頭・首・胴・腰・腕・手・脚・足）。部位ごとに温度を持たせる
  // 温度：顔と手が一番熱く、首、胴（服の上）、脚（ズボン）、足元（靴）の順に低い
  const parts = [];
  const T = { face: 0.98, hair: 0.82, neck: 0.95, torso: 0.74, arm: 0.70, hand: 0.92, hip: 0.66, leg: 0.62, foot: 0.42, bag: 0.30, phone: 0.55 };
  const add = (geo, temp, M, k) => {
    geo.applyMatrix4(M);
    const g2 = geo.index ? geo.toNonIndexed() : geo;
    g2.setAttribute('aKind', new THREE.BufferAttribute(new Float32Array(g2.attributes.position.count).fill(temp), 1));
    g2.setAttribute('aSeed', new THREE.BufferAttribute(new Float32Array(g2.attributes.position.count).fill(k), 1));
    parts.push(g2);
  };
  // a→b を結ぶ手足（先細りの円柱＋関節の球）
  const limb = (a, b, r0, r1, temp, M, k) => {
    const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b), L = A.distanceTo(B);
    const geo = new THREE.CylinderGeometry(r1, r0, L, 10, 1);
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), B.clone().sub(A).normalize());
    geo.applyMatrix4(new THREE.Matrix4().compose(A.clone().add(B).multiplyScalar(0.5), q, new THREE.Vector3(1, 1, 1)));
    add(geo, temp, M, k);
    add(new THREE.SphereGeometry(r1 * 1.02, 10, 8).translate(...b), temp, M, k);
  };
  const ellip = (c, r, temp, M, k) => add(new THREE.SphereGeometry(1, 16, 12).scale(...r).translate(...c), temp, M, k);
  // 1人分を組み立てる。walk に歩く位相（ラジアン）を渡すと、脚と腕を振った歩き姿になる
  function person(M, k, pose, walk = null) {
    const wide = k % 2 ? 1.06 : 0.96;         // 体格
    // 頭（顔と髪）・首
    ellip([0, 1.58, 0.01], [0.085, 0.11, 0.095], T.face, M, k);
    ellip([0, 1.64, -0.015], [0.09, 0.07, 0.095], T.hair, M, k);
    limb([0, 1.40, 0], [0, 1.47, 0.005], 0.05, 0.045, T.neck, M, k);
    // 胴（胸と腹）・肩・腰
    ellip([0, 1.25, 0], [0.19 * wide, 0.17, 0.11], T.torso, M, k);
    ellip([0, 1.05, 0], [0.16 * wide, 0.16, 0.10], T.torso, M, k);
    ellip([0, 0.90, 0], [0.165 * wide, 0.10, 0.11], T.hip, M, k);
    const sh = 0.2 * wide;
    ellip([-sh, 1.36, 0], [0.06, 0.055, 0.06], T.torso, M, k);
    ellip([sh, 1.36, 0], [0.06, 0.055, 0.06], T.torso, M, k);
    // 脚（左右）・足
    for (const sx of [-1, 1]) {
      const hx = sx * 0.09;
      if (walk !== null) {
        const sw = Math.sin(walk + (sx > 0 ? 0 : Math.PI));           // +1：前に出た脚
        const fz = sw * 0.3, lift = Math.max(0, -Math.cos(walk + (sx > 0 ? 0 : Math.PI))) * 0.12;
        const kz = fz * 0.5 + 0.06, ky = 0.48 + lift * 0.5;
        limb([hx, 0.88, 0], [hx, ky, kz], 0.075, 0.055, T.leg, M, k);
        limb([hx, ky, kz], [hx, 0.08 + lift, fz], 0.055, 0.04, T.leg, M, k);
        ellip([hx, 0.04 + lift, fz + 0.06], [0.05, 0.04, 0.12], T.foot, M, k);
      } else {
        const st = sx * (k % 3 === 0 ? 0.06 : 0.0);
        limb([hx, 0.88, 0], [hx + st * 0.5, 0.48, 0.02], 0.075, 0.055, T.leg, M, k);
        limb([hx + st * 0.5, 0.48, 0.02], [hx + st, 0.08, -0.01], 0.055, 0.04, T.leg, M, k);
        ellip([hx + st, 0.04, 0.06], [0.05, 0.04, 0.12], T.foot, M, k);
      }
    }
    // 腕（ポーズ別。歩く人は脚と逆に振る）
    for (const sx of [-1, 1]) {
      const S = [sx * sh, 1.36, 0];
      let E, W;
      if (walk !== null && !(pose === 0 && sx === 1) && !(pose === 2 && sx === -1)) {
        const sw = -Math.sin(walk + (sx > 0 ? 0 : Math.PI)) * 0.2;
        E = [sx * 0.23, 1.1, sw * 0.6]; W = [sx * 0.24, 0.87, sw + 0.03];
      }
      else if (pose === 0 && sx === 1) { E = [sx * 0.2, 1.12, 0.1]; W = [sx * 0.08, 1.2, 0.3]; }          // スマホを持つ手
      else if (pose === 0) { E = [sx * 0.2, 1.12, 0.1]; W = [sx * 0.05, 1.18, 0.29]; }
      else if (pose === 1) { E = [sx * 0.22, 1.12, 0.08]; W = [-sx * 0.1, 1.2, 0.17]; }               // 腕を組む
      else if (pose === 2 && sx === -1) { E = [sx * 0.24, 1.1, -0.01]; W = [sx * 0.26, 0.86, 0.0]; } // 袋を提げる
      else { E = [sx * 0.23, 1.1, 0.0]; W = [sx * 0.24, 0.86, 0.04]; }
      limb(S, E, 0.05, 0.042, T.arm, M, k);
      limb(E, W, 0.042, 0.032, T.arm, M, k);
      ellip(W, [0.04, 0.05, 0.03], T.hand, M, k);
    }
    if (pose === 0) add(new THREE.BoxGeometry(0.07, 0.13, 0.012).rotateX(-0.9).translate(0.02, 1.24, 0.32), T.phone, M, k); // スマホ（画面が温かい）
    if (pose === 2) add(new THREE.BoxGeometry(0.1, 0.32, 0.28).translate(-0.27, 0.68, 0.0), T.bag, M, k);              // 手提げ袋
    if (k % 5 === 4) ellip([0.0, 1.2, -0.16], [0.15, 0.2, 0.08], T.bag, M, k);                                         // リュック
  }
  QUEUE.forEach(([x, z], k) => {
    const g = Math.max(0, elevation(x, z)), s = 0.94 + ((k * 37) % 7) * 0.018;          // 身長のばらつき
    const face = -Math.PI / 2 + ((k % 3) - 1) * 0.3;                                    // 店の方（東）を向く
    const M = new THREE.Matrix4().compose(new THREE.Vector3(x, g, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, face, 0)), new THREE.Vector3(s, s, s));
    person(M, k, k % 4);                      // 0:スマホを見る 1:腕を組む 2:手提げ袋 3:手を下ろす
  });
  // 通りで立ち止まっている人（店をのぞく・立ち話）
  for (const [z, dx, face, pose, k] of [[541, -2.4, Math.PI * 0.5, 3, 11], [549.5, 1.9, -Math.PI * 0.4, 0, 12], [550.2, 1.2, Math.PI * 0.6, 3, 13]]) {
    const x = arcadeX(z) + dx, g = Math.max(0, elevation(x, z)), s = 0.95 + (k % 3) * 0.03;
    person(new THREE.Matrix4().compose(new THREE.Vector3(x, g, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, face, 0)), new THREE.Vector3(s, s, s)), k, pose);
  }
  const mergeParts = (list) => {
    const merged = new THREE.BufferGeometry();
    for (const name of ['position', 'normal', 'aKind', 'aSeed']) {
      const arrs = list.map((g) => g.attributes[name].array), size = list[0].attributes[name].itemSize;
      const all = new Float32Array(arrs.reduce((n, a) => n + a.length, 0));
      let o = 0; for (const a of arrs) { all.set(a, o); o += a.length; }
      merged.setAttribute(name, new THREE.BufferAttribute(all, size));
    }
    return merged;
  };
  const merged = mergeParts(parts);
  const vs = /* glsl */`attribute float aKind; attribute float aSeed; varying float vKind; varying float vSeed; varying vec3 vN; varying vec3 vV;
    void main() { vKind = aKind; vSeed = aSeed; vN = normalize(normalMatrix * normal); vec4 mv = modelViewMatrix * vec4(position, 1.0); vV = normalize(-mv.xyz); gl_Position = projectionMatrix * mv; }`;
  // aKind に部位の温度が入っている。輪郭（rim）ほど少し冷たく見えるので立体感が出る
  const fs = /* glsl */`varying float vKind; varying float vSeed; varying vec3 vN; varying vec3 vV; uniform float uThermal; uniform float uTime; uniform float uReal; uniform float uPeople;
    void main() {
      float rim = pow(1.0 - abs(dot(vN, vV)), 2.0);
      vec3 normal_ = vec3(0.010) + vec3(0.85, 0.88, 0.92) * rim * 0.55;
      float temp = vKind + 0.03 * sin(uTime * 3.0 + vSeed * 1.7) - 0.16 * rim;
      gl_FragColor = vec4(mix(normal_ * uPeople * (1.0 - uReal), vec3(temp) * uPeople, uThermal), 1.0);
    }`;
  const pMat = new THREE.ShaderMaterial({ uniforms: shared, vertexShader: vs, fragmentShader: fs });
  peopleMesh = new THREE.Mesh(merged, pMat);
  scene.add(peopleMesh);
  // 通りを歩く人：関節（骨盤・胴・頭・もも・すね・足・上腕・前腕）ごとに部品を作り、毎コマ角度を動かす
  // 部品は関節の位置を原点にして作る（ローカル座標：前が +z、上が +y）
  const seg3 = (fn, temp, k) => { parts.length = 0; fn(temp, k); const m = new THREE.Mesh(mergeParts(parts), pMat); m.frustumCulled = false; return m; };
  const I4 = new THREE.Matrix4();
  const pivot = (parent, x, y, z) => { const o = new THREE.Object3D(); o.position.set(x, y, z); parent.add(o); return o; };
  WALKERS.forEach(([z0, dx, dir, pose, k, v]) => {
    const root = new THREE.Object3D(), wide = k % 2 ? 1.06 : 0.96, sh = 0.2 * wide;
    const sc = 0.95 + (k % 5) * 0.022; root.scale.setScalar(sc);
    const pelvis = pivot(root, 0, 0.88, 0);
    pelvis.add(seg3((T0, kk) => ellip([0, 0.02, 0], [0.165 * wide, 0.10, 0.11], T.hip, I4, kk), 0, k));
    const torso = pivot(pelvis, 0, 0.04, 0);
    torso.add(seg3((T0, kk) => {
      ellip([0, 0.33, 0], [0.19 * wide, 0.17, 0.11], T.torso, I4, kk);
      ellip([0, 0.13, 0], [0.16 * wide, 0.16, 0.10], T.torso, I4, kk);
      ellip([-sh, 0.44, 0], [0.06, 0.055, 0.06], T.torso, I4, kk);
      ellip([sh, 0.44, 0], [0.06, 0.055, 0.06], T.torso, I4, kk);
      limb([0, 0.48, 0], [0, 0.55, 0.005], 0.05, 0.045, T.neck, I4, kk);
      if (k % 5 === 4) ellip([0.0, 0.28, -0.16], [0.15, 0.2, 0.08], T.bag, I4, kk);   // リュック
    }, 0, k));
    const head = pivot(torso, 0, 0.55, 0.005);
    head.add(seg3((T0, kk) => { ellip([0, 0.11, 0.005], [0.085, 0.11, 0.095], T.face, I4, kk); ellip([0, 0.17, -0.02], [0.09, 0.07, 0.095], T.hair, I4, kk); }, 0, k));
    const legs = [-1, 1].map((sx) => {
      const thigh = pivot(pelvis, sx * 0.09, 0, 0);
      thigh.add(seg3((T0, kk) => limb([0, 0, 0], [0, -0.40, 0.02], 0.075, 0.055, T.leg, I4, kk), 0, k));
      const shin = pivot(thigh, 0, -0.40, 0.02);
      shin.add(seg3((T0, kk) => limb([0, 0, 0], [0, -0.40, -0.02], 0.055, 0.04, T.leg, I4, kk), 0, k));
      const foot = pivot(shin, 0, -0.40, -0.02);
      foot.add(seg3((T0, kk) => ellip([0, -0.04, 0.06], [0.05, 0.04, 0.12], T.foot, I4, kk), 0, k));
      return { sx, thigh, shin, foot };
    });
    const arms = [-1, 1].map((sx) => {
      const upper = pivot(torso, sx * sh, 0.44, 0);
      upper.add(seg3((T0, kk) => limb([0, 0, 0], [sx * 0.02, -0.26, 0], 0.05, 0.042, T.arm, I4, kk), 0, k));
      const fore = pivot(upper, sx * 0.02, -0.26, 0);
      fore.add(seg3((T0, kk) => { limb([0, 0, 0], [0, -0.24, 0.0], 0.042, 0.032, T.arm, I4, kk); ellip([0, -0.29, 0.0], [0.04, 0.05, 0.03], T.hand, I4, kk); }, 0, k));
      // スマホ（ポーズ0の右手側）・手提げ袋（ポーズ2の左手側）は前腕に付ける
      const fixed = (pose === 0 && sx === 1) ? 'phone' : (pose === 2 && sx === -1) ? 'bag' : null;
      if (fixed === 'phone') fore.add(seg3((T0, kk) => add(new THREE.BoxGeometry(0.07, 0.13, 0.012).rotateX(0.6).translate(-0.02, -0.31, 0.03), T.phone, I4, kk), 0, k));
      if (fixed === 'bag') fore.add(seg3((T0, kk) => add(new THREE.BoxGeometry(0.1, 0.32, 0.28).translate(-0.02, -0.48, 0.0), T.bag, I4, kk), 0, k));
      return { sx, upper, fore, fixed };
    });
    walkGroup.add(root);
    // 歩幅（左右1歩ずつで1周期）は速さに合わせる。歩き出しの位相は人ごとにずらす
    walkers.push({ z0, dx, dir, v, root, pelvis, torso, head, legs, arms, pose, stride: 0.95 + 0.4 * v, ph: (k * 0.37) % 1 });
  });
  scene.add(walkGroup);
}
// 歩く人の姿勢。φ（0〜1）は片脚の歩行周期：0 かかとが着く、0.25 片脚で立つ、0.6 つま先が離れる、0.6〜1 脚を振り出す
const cyc = (x) => x - Math.floor(x);
const bump = (x, c, w) => { const d = cyc(x - c + 0.5) - 0.5; return Math.exp(-(d * d) / (2 * w * w)); };
function legAngles(phi, amp) {
  const hip = amp * (0.06 + 0.42 * Math.cos(2 * Math.PI * (phi + 0.04)));          // もも：前へ約27°、後ろへ約20°
  const knee = 0.06 + 0.28 * bump(phi, 0.12, 0.06) + 1.05 * amp * bump(phi, 0.72, 0.09); // ひざ：着地の衝撃で少し、振り出しで大きく曲がる
  return { hip, knee };
}
function poseWalker(w, t) {
  const d = w.v * (t - 25.3), z = w.z0 + w.dir * d, x = arcadeX(z) + w.dx;   // サーモグラフィの真ん中（25.3秒）を基準に前後へ歩く
  const amp = Math.min(1.1, w.stride / 1.4);
  const phi = cyc(d / w.stride + w.ph), c = Math.cos(2 * Math.PI * phi), sn = Math.sin(2 * Math.PI * phi);
  let hipY = 0;
  for (const L of w.legs) {
    const ph = L.sx > 0 ? phi : cyc(phi + 0.5), { hip, knee } = legAngles(ph, amp), a2 = hip - knee;
    L.thigh.rotation.x = -hip;
    L.shin.rotation.x = knee;
    // 足首：基本は地面と平行。かかとが着く瞬間はつま先を上げ、離れる瞬間はつま先で蹴る
    L.foot.rotation.x = a2 - 0.28 * bump(ph, 0.0, 0.05) + 0.65 * bump(ph, 0.6, 0.06);
    hipY = Math.max(hipY, 0.40 * Math.cos(hip) + 0.40 * Math.cos(a2) + 0.08);   // 支えている脚の長さで腰の高さが決まる（上下の揺れ）
  }
  w.pelvis.position.y = hipY;
  w.pelvis.rotation.set(0, -0.11 * amp * c, 0.045 * sn);                    // 骨盤：脚と一緒に前後にひねり、振り出す側が少し下がる
  w.torso.rotation.set(0.06, 0.17 * amp * c, -0.035 * sn);                  // 胴：骨盤と逆にひねる。少し前かがみ
  w.head.rotation.set(w.pose === 0 ? 0.45 : -0.04, -0.06 * amp * c, 0);      // スマホの人はうつむく。頭はほぼ正面を保つ
  for (const A of w.arms) {
    if (A.fixed === 'phone') { A.upper.rotation.set(-0.35, 0, -0.12 * A.sx); A.fore.rotation.set(-1.35, 0, 0.25 * A.sx); continue; }
    const ph = A.sx > 0 ? cyc(phi + 0.5) : phi;                                 // 腕は同じ側の脚と逆に振る
    const sw = (A.fixed === 'bag' ? 0.12 : 0.34) * amp * Math.cos(2 * Math.PI * (ph + 0.04));
    A.upper.rotation.set(-sw, 0, 0.06 * A.sx);
    A.fore.rotation.set(-(0.18 + 0.32 * Math.max(0, sw) / 0.34), 0, 0);        // 前に振るときはひじが曲がる
  }
  const side = 0.022 * sn;                                                    // 体重が乗る側へ左右に揺れる
  const yaw = w.dir > 0 ? 0.04 : Math.PI + 0.04;
  w.root.position.set(x + Math.cos(yaw) * side, Math.max(0, elevation(x, z)), z - Math.sin(yaw) * side);
  w.root.rotation.y = yaw;
}

// ---------- ロンドンの店先（看板・ひさし・のれん・電飾看板・のぼり） ----------
// 店の正面は x=91（アーケード側＝西を向く）、z=520〜527。北から南を向くカメラの左手に見える
{
  const FX = 91, g = Math.max(0, elevation(89.5, 523));
  const ACC = '#ff7a1a', FG = '#e9edf2', DIM = '#8d949c';
  // 看板の面を canvas に描く（枠だけ。文字は入れない）
  function signTex(lines, { w = 512, h = 256, color = FG, bg = '#060606', border = color, vertical = false } = {}) {
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    const x = c.getContext('2d');
    x.fillStyle = bg; x.fillRect(0, 0, w, h);
    x.strokeStyle = border; x.lineWidth = Math.max(4, w / 64); x.strokeRect(x.lineWidth, x.lineWidth, w - 2 * x.lineWidth, h - 2 * x.lineWidth);
    // 文字は入れず、形だけ（内側にもう1本細い枠）
    const m = Math.max(10, Math.min(w, h) * 0.09);
    x.globalAlpha = 0.45; x.lineWidth = Math.max(2, w / 160); x.strokeRect(m, m, w - 2 * m, h - 2 * m); x.globalAlpha = 1;
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
  }
  // 普段は黒地に線。サーモグラフィでは temp（明るさ＝温度）で描く
  const fillMat = (temp) => new THREE.ShaderMaterial({ uniforms: shared, side: THREE.DoubleSide,
    vertexShader: 'void main(){ gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `uniform float uThermal; uniform float uReal; void main(){ gl_FragColor = vec4(mix(vec3(0.012) * (1.0 - uReal), vec3(${temp.toFixed(3)}), uThermal), 1.0); }` });
  const lineMat = (hex, k = 1) => { const c = new THREE.Color(hex).multiplyScalar(k); return new THREE.ShaderMaterial({ uniforms: shared,
    vertexShader: 'void main(){ gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `uniform float uThermal; uniform float uReal; void main(){ gl_FragColor = vec4(vec3(${c.r.toFixed(3)}, ${c.g.toFixed(3)}, ${c.b.toFixed(3)}) * (1.0 - 0.8 * uThermal) * (1.0 - uReal), 1.0); }` }); };
  const texMat = (tex, temp) => new THREE.ShaderMaterial({ uniforms: { ...shared, map: { value: tex } },
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `uniform sampler2D map; uniform float uThermal; uniform float uReal; varying vec2 vUv;
      void main(){ vec3 c = texture2D(map, vUv).rgb; float l = dot(c, vec3(0.299, 0.587, 0.114));
        gl_FragColor = vec4(mix(c * 0.92 * (1.0 - uReal), vec3(${temp.toFixed(3)} + 0.06 * l), uThermal), 1.0); }` });
  const grp = new THREE.Group(); scene.add(grp);
  // 箱：黒い面＋線
  function box(cx, cy, cz, sx, sy, sz, { line = FG, k = 0.8, temp = 0.14, ry = 0, rz = 0 } = {}) {
    const geo = new THREE.BoxGeometry(sx, sy, sz);
    const m = new THREE.Mesh(geo, fillMat(temp)), l = new THREE.LineSegments(new THREE.EdgesGeometry(geo), lineMat(line, k));
    for (const o of [m, l]) { o.position.set(cx, cy, cz); o.rotation.set(0, ry, rz); grp.add(o); }
  }
  // 看板の面（normal の向きに顔を向ける）
  function face(tex, cx, cy, cz, w, h, dir, temp = 0.16) {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), texMat(tex, temp));
    m.position.set(cx, cy, cz); m.rotation.y = { '-x': -Math.PI / 2, '+x': Math.PI / 2, '-z': Math.PI, '+z': 0 }[dir]; grp.add(m);
  }
  const line = (pts, hex = FG, k = 0.8) => grp.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts.map((p) => new THREE.Vector3(...p))), lineMat(hex, k)));

  // ひさし（店の間口いっぱい、少し前に傾ける）
  box(FX - 0.5, g + 2.78, 523.5, 1.0, 0.1, 6.9, { k: 0.9, rz: 0.12 });
  // 店名の看板（ひさしの上、正面）
  face(signTex([['お食事処', 0.34], ['ロンドン', 0.62]], { w: 1024, h: 160, color: ACC }), FX - 0.03, g + 3.45, 523.5, 6.2, 0.95, '-x', 0.2);
  // 突き出し看板（入口の北側。北から来る人に読める向き）
  box(FX - 0.72, g + 3.95, 520.9, 1.3, 1.0, 0.1, { line: ACC, k: 1.0, temp: 0.2 });
  const proj = signTex([['お食事処', 0.3], ['ロンドン', 0.55], ['いらっしゃいませ', 0.15]], { w: 512, h: 400, color: ACC, bg: '#0a0a0a' });
  face(proj, FX - 0.72, g + 3.95, 520.84, 1.2, 0.92, '-z', 0.22);
  face(proj, FX - 0.72, g + 3.95, 520.96, 1.2, 0.92, '+z', 0.22);
  line([[FX - 1.3, g + 4.5, 520.9], [FX, g + 4.5, 520.9]], DIM);               // 吊り金具
  // 入口（枠）とのれん
  line([[FX - 0.02, g, 521.0], [FX - 0.02, g + 2.25, 521.0], [FX - 0.02, g + 2.25, 522.6], [FX - 0.02, g, 522.6]], FG, 0.9);
  face(signTex([['ロンドン', 0.7]], { w: 512, h: 220, color: FG, bg: '#151515', border: '#151515' }), FX - 0.08, g + 2.0, 521.8, 1.5, 0.62, '-x', 0.45);
  for (const z of [521.3, 521.8, 522.3]) line([[FX - 0.09, g + 1.7, z], [FX - 0.09, g + 2.3, z]], '#000', 1);     // のれんの切れ目
  // ショーケース（料理見本）と窓
  box(FX - 0.3, g + 0.55, 524.7, 0.6, 1.1, 2.2, { k: 0.7, temp: 0.2 });
  face(signTex([['MENU', 0.45], ['本日のおすすめ', 0.3]], { w: 512, h: 220, color: FG }), FX - 0.61, g + 0.82, 524.7, 1.9, 0.5, '-x', 0.24);
  line([[FX - 0.02, g + 1.2, 523.0], [FX - 0.02, g + 2.4, 523.0], [FX - 0.02, g + 2.4, 526.6], [FX - 0.02, g + 1.2, 526.6], [FX - 0.02, g + 1.2, 523.0]], FG, 0.6);
  line([[FX - 0.02, g + 1.2, 524.8], [FX - 0.02, g + 2.4, 524.8]], FG, 0.6);
  // 電飾の立て看板（入口の前。サーモグラフィではほんのり温かい）
  box(FX - 0.65, g + 0.62, 520.55, 0.34, 1.24, 0.34, { line: ACC, k: 1.0, temp: 0.5 });
  const stand = signTex(['お食事処ロンドン'], { w: 128, h: 512, color: ACC, vertical: true });
  face(stand, FX - 0.65, g + 0.66, 520.37, 0.3, 1.16, '-z', 0.55);
  face(stand, FX - 0.83, g + 0.66, 520.55, 0.3, 1.16, '-x', 0.55);
  // のぼり（店の南端）
  line([[FX - 0.9, g, 527.4], [FX - 0.9, g + 2.7, 527.4]], DIM, 1);
  face(signTex(['ちゃんぽん'], { w: 128, h: 512, color: ACC, bg: '#0d0d0d' }), FX - 0.9 + 0.25, g + 1.75, 527.4, 0.45, 1.75, '-z', 0.16);
}
// ---------- アーケードの中の作り込み（店の間口・看板帯・吊り照明・旗・床の目地） ----------
// 形だけ（文字なし）。すべて1つの面と1つの線にまとめて描く。サーモグラフィでは照明と開いた店の奥がほんのり温かい
{
  const { width: AW0, height: AH, rise } = ARCADE;
  let AW = AW0, seed = 7; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const FP = [], FT = [], LP = [], LC = [];
  const near = buildings.filter((b) => b.c !== 3111 && b.p.some(([x, z]) => x > 0 && x < 330 && z > 320 && z < 600));
  const solidAt = (x, z) => near.some((b) => inPoly([x, z], b.p));
  // 向きのある箱：中心、接線方向 t、内向き n、半分の大きさ（t, 上, n）
  function obox(c, t, n, hw, hh, hd, temp, col = 0.75, edges = true) {
    const P = [];
    for (const sx of [-1, 1]) for (const sy of [-1, 1]) for (const sz of [-1, 1])
      P.push([c[0] + t[0] * sx * hw + n[0] * sz * hd, c[1] + sy * hh, c[2] + t[1] * sx * hw + n[1] * sz * hd]);
    // 角の番号：(sx,sy,sz) → 4*sx' + 2*sy' + sz'
    const quads = [[0, 1, 3, 2], [4, 6, 7, 5], [0, 4, 5, 1], [2, 3, 7, 6], [0, 2, 6, 4], [1, 5, 7, 3]];
    for (const [a, b, c2, d] of quads) for (const i of [a, b, c2, a, c2, d]) { FP.push(...P[i]); FT.push(temp); }
    if (edges) for (const [a, b] of [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]]) { LP.push(...P[a], ...P[b]); LC.push(col, col); }
  }
  const seg = (a, b, col = 0.6) => { LP.push(...a, ...b); LC.push(col, col); };
  // アーケード2本（屋根の照明・旗・床の目地つき）と、手前の屋根付きの通り（店の間口だけ。幅 5.6m）
  const LINES = [...ARCADE.lines.map((l) => [l, AW0, true]), [[[77.6, 330], [77.4, 352], [77.2, 395], [77.5, 412]], 5.6, false]];
  for (const [ln, wid, roof] of LINES) {
    AW = wid;
    // 中心線を 0.5m 間隔に
    const pts = [];
    for (let i = 0; i < ln.length - 1; i++) {
      const [x1, z1] = ln[i], [x2, z2] = ln[i + 1], L = Math.hypot(x2 - x1, z2 - z1), m = Math.max(1, Math.round(L * 2));
      for (let k = 0; k < m; k++) pts.push([x1 + ((x2 - x1) * k) / m, z1 + ((z2 - z1) * k) / m, Math.atan2(z2 - z1, x2 - x1)]);
    }
    const frame = (i) => { const [x, z, a] = pts[Math.min(pts.length - 1, Math.max(0, i))]; return { x, z, t: [Math.cos(a), Math.sin(a)], n: [-Math.sin(a), Math.cos(a)], g: Math.max(0, elevation(x, z)) }; };
    // 両側の店の間口
    for (const side of [-1, 1]) {
      let i = 0;
      while (i < pts.length) {
        const w = 3.5 + rnd() * 3, steps = Math.round(w * 2), f = frame(i + (steps >> 1));
        const n = [f.n[0] * -side, f.n[1] * -side];                 // 通りの中心を向く
        const fx = f.x + f.n[0] * side * (AW / 2 - 0.05), fz = f.z + f.n[1] * side * (AW / 2 - 0.05); // 店の正面
        const london = Math.abs(fx - 91) < 2.5 && fz > 518.5 && fz < 528.5;      // ロンドンは別に作り込み済み
        if (!london && solidAt(f.x + f.n[0] * side * (AW / 2 + 2), f.z + f.n[1] * side * (AW / 2 + 2))) {
          const g = f.g, hw = w / 2 - 0.15, at = (dn, y) => [fx + n[0] * dn, g + y, fz + n[1] * dn];
          const kind = rnd();
          if (kind < 0.25) {
            // シャッターの閉まった店：横線の入った板と、上の収納箱
            obox(at(0.05, 1.3), f.t, n, hw, 1.3, 0.04, 0.12, 0.45, false);
            for (let y = 0.15; y < 2.6; y += 0.22) seg(at(0.1, y).map((v, k) => v - (k === 1 ? 0 : (k === 0 ? f.t[0] : f.t[1]) * hw)), at(0.1, y).map((v, k) => v + (k === 1 ? 0 : (k === 0 ? f.t[0] : f.t[1]) * hw)), 0.32);
            obox(at(0.2, 2.75), f.t, n, hw, 0.15, 0.2, 0.12, 0.6);
          } else if (kind < 0.4) {
            // ガラス張りの店：窓枠と縦の仕切り
            const L = (dt, y) => at(0.04, y).map((v, k) => v + (k === 1 ? 0 : (k === 0 ? f.t[0] : f.t[1]) * dt));
            for (const [a, b] of [[[-hw, 0.4], [hw, 0.4]], [[-hw, 2.5], [hw, 2.5]], [[-hw, 0.4], [-hw, 2.5]], [[hw, 0.4], [hw, 2.5]]]) seg(L(a[0], a[1]), L(b[0], b[1]), 0.7);
            for (let dt = -hw + 1.2; dt < hw - 0.3; dt += 1.2) seg(L(dt, 0.4), L(dt, 2.5), 0.45);
            obox(at(0.15, 0.2), f.t, n, hw, 0.2, 0.15, 0.14, 0.5);
          } else {
            // 開いた店：ひさし、商品台、のれん（ときどき）
            obox(at(0.45, 2.65), f.t, n, hw, 0.05, 0.45, 0.14, 0.8);
            const tw = hw * (0.4 + rnd() * 0.4);
            obox(at(0.55, 0.42), f.t, n, tw, 0.42, 0.35, 0.22, 0.6);
            if (rnd() < 0.35) obox(at(0.06, 2.25), f.t, n, Math.min(0.9, hw * 0.5), 0.3, 0.02, 0.3, 0.55);
            obox(at(-0.3, 1.2), f.t, n, hw, 1.2, 0.02, 0.32, 0, false); // 店の奥（サーモグラフィで温かい）
          }
          // 店の上の看板帯（文字なし）と、突き出し看板（ときどき）
          if (rnd() < 0.75) obox(at(0.08, 3.25), f.t, n, hw, 0.32, 0.06, 0.13, 0.55);
          if (rnd() < 0.45) {
            const e = (rnd() < 0.5 ? -1 : 1) * (hw - 0.3), c = at(0.55, 4.45).map((v, k) => v + (k === 1 ? 0 : (k === 0 ? f.t[0] : f.t[1]) * e));
            obox(c, f.t, n, 0.05, 0.36, 0.45, 0.14, 0.7);
          }
        }
        i += steps;
      }
    }
    // 天井の吊り照明（9m ごと）と吊り下げの旗（18m ごと、左右に2枚）、床の目地（3m ごと）
    if (roof) for (let i = 0; i < pts.length; i++) {
      const f = frame(i), d = i / 2, top = f.g + AH + rise;
      if (i % 18 === 9) { const c = [f.x, f.g + AH - 0.4, f.z]; seg([f.x, top, f.z], [f.x, c[1] + 0.18, f.z], 0.35); obox(c, f.t, f.n, 0.22, 0.16, 0.22, 0.6, 0.85); }
      if (i % 36 === 0) for (const o of [-1.6, 1.6]) {
        const x = f.x + f.n[0] * o, z = f.z + f.n[1] * o, y0 = f.g + AH + rise * (1 - (o / (AW / 2)) ** 2);
        seg([x, y0, z], [x, f.g + 6.9, z], 0.35);
        obox([x, f.g + 6.1, z], f.t, f.n, 0.03, 0.8, 0.35, 0.14, 0.6);
      }
      if (i % 6 === 0) seg([f.x - f.n[0] * (AW / 2 - 0.3), f.g + 0.02, f.z - f.n[1] * (AW / 2 - 0.3)], [f.x + f.n[0] * (AW / 2 - 0.3), f.g + 0.02, f.z + f.n[1] * (AW / 2 - 0.3)], 0.16);
      if (i > 0) for (const o of [-2.6, 2.6]) { const p0 = frame(i - 1); seg([p0.x + p0.n[0] * o, p0.g + 0.02, p0.z + p0.n[1] * o], [f.x + f.n[0] * o, f.g + 0.02, f.z + f.n[1] * o], 0.2); }
    }
  }
  const fg = new THREE.BufferGeometry();
  fg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(FP), 3));
  fg.setAttribute('aTemp', new THREE.BufferAttribute(new Float32Array(FT), 1));
  scene.add(new THREE.Mesh(fg, new THREE.ShaderMaterial({ uniforms: shared, side: THREE.DoubleSide,
    vertexShader: 'attribute float aTemp; varying float vT; void main(){ vT = aTemp; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: 'uniform float uThermal; uniform float uReal; varying float vT; void main(){ gl_FragColor = vec4(mix(vec3(0.012) * (1.0 - uReal), vec3(vT), uThermal), 1.0); }' })));
  const lg = new THREE.BufferGeometry();
  lg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(LP), 3));
  lg.setAttribute('aC', new THREE.BufferAttribute(new Float32Array(LC), 1));
  scene.add(new THREE.LineSegments(lg, new THREE.ShaderMaterial({ uniforms: shared,
    vertexShader: 'attribute float aC; varying float vC; varying float vD; void main(){ vC = aC; vec4 mv = modelViewMatrix * vec4(position, 1.0); vD = -mv.z; gl_Position = projectionMatrix * mv; }',
    fragmentShader: 'uniform float uThermal; uniform float uReal; varying float vC; varying float vD; void main(){ float k = vC * exp(-vD / 140.0); gl_FragColor = vec4(vec3(0.85, 0.88, 0.92) * k * (1.0 - 0.8 * uThermal) * (1.0 - uReal), 1.0); }' })));
  console.log('arcade detail', FP.length / 9, 'tris', LP.length / 6, 'lines');
}
{
  // 湯気：店先から立ちのぼる粒（サーモグラフィのときだけ見える）
  const N = 900, P = new Float32Array(N * 3), R = new Float32Array(N);
  for (let i = 0; i < N; i++) { R[i] = Math.random(); P.set([(Math.random() - 0.5) * 2.2, Math.random(), (Math.random() - 0.5) * 2.2], i * 3); }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(P, 3));
  geo.setAttribute('aR', new THREE.BufferAttribute(R, 1));
  const g0 = Math.max(0, elevation(STEAM[0], STEAM[1]));
  const steam = new THREE.Points(geo, new THREE.ShaderMaterial({
    uniforms: { ...shared, uBase: { value: new THREE.Vector3(STEAM[0], g0 + 1.6, STEAM[1]) } },
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: /* glsl */`attribute float aR; uniform float uTime; uniform vec3 uBase; varying float vA; varying float vK;
      void main() {
        float life = fract(aR * 7.31 + uTime * (0.22 + 0.12 * aR));       // 0→1 で上へ
        vec3 p = uBase + vec3(position.x * (0.6 + life * 1.8), life * 9.0, position.z * (0.6 + life * 1.8));
        p.x += sin(uTime * 1.3 + aR * 20.0 + life * 4.0) * life * 1.2 - life * 1.5; // 風で少し通りへ流れる
        vA = sin(3.14159 * life) * (1.0 - life * 0.5);
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        gl_PointSize = (2.2 + 5.0 * life) * ${(260 * Math.min(W, H) / 720).toFixed(2)} / -mv.z; // 画面の大きさに合わせる
        vK = mix(0.45, 1.0, clamp((-mv.z - 8.0) / 40.0, 0.0, 1.0)); // 近くでは粒が大きく重なるので暗めに
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */`varying float vA; varying float vK; uniform float uThermal;
      void main() { float d = length(gl_PointCoord - 0.5); float a = smoothstep(0.5, 0.0, d) * vA; gl_FragColor = vec4(vec3(0.075 * vK * a * uThermal), 1.0); }`,
  }));
  steam.frustumCulled = false; // 位置はシェーダーで動かすので、視野外判定で消えないようにする
  scene.add(steam);
}

// ---------- ポストエフェクト ----------
const composer = new EffectComposer(renderer);
composer.setPixelRatio(1);
composer.setSize(W, H);
composer.addPass(new RenderPass(scene, camera));
// サーモグラフィ：明るさ＝温度として、鉄の色（黒→紫→赤→橙→黄→白）に置き換える
const thermal = new ShaderPass({
  uniforms: { tDiffuse: { value: null }, uAmt: { value: 0 }, uTime: { value: 0 }, uPx: { value: new THREE.Vector2(1 / W, 1 / H) } },
  vertexShader: /* glsl */`varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: /* glsl */`
    uniform sampler2D tDiffuse; uniform float uAmt; uniform float uTime; uniform vec2 uPx; varying vec2 vUv;
    float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233)) + uTime * 3.1) * 43758.5453); }
    vec3 iron(float t) {
      t = clamp(t, 0.0, 1.0);
      vec3 c = mix(vec3(0.0, 0.0, 0.02), vec3(0.10, 0.0, 0.30), smoothstep(0.0, 0.22, t));
      c = mix(c, vec3(0.50, 0.0, 0.42), smoothstep(0.18, 0.38, t));
      c = mix(c, vec3(0.88, 0.12, 0.05), smoothstep(0.36, 0.55, t));
      c = mix(c, vec3(1.0, 0.50, 0.0), smoothstep(0.52, 0.70, t));
      c = mix(c, vec3(1.0, 0.86, 0.20), smoothstep(0.68, 0.86, t));
      return mix(c, vec3(1.0, 1.0, 0.92), smoothstep(0.86, 1.0, t));
    }
    void main() {
      vec3 base = texture2D(tDiffuse, vUv).rgb;
      if (uAmt <= 0.001) { gl_FragColor = vec4(base, 1.0); return; }
      vec2 uv = vUv + vec2(sin(vUv.y * 90.0 + uTime * 9.0), 0.0) * 0.0012 * uAmt; // 熱のゆらぎ
      float T = 0.0; // 熱画像らしく少しぼかす
      for (int i = -1; i <= 1; i++) for (int j = -1; j <= 1; j++) T += dot(texture2D(tDiffuse, uv + vec2(float(i), float(j)) * uPx * 1.5).rgb, vec3(0.3333));
      T = T / 9.0 + (hash(floor(vUv / uPx / 2.0)) - 0.5) * 0.03;
      vec3 c = pow(iron(T), vec3(2.2)); // 色は sRGB で決めて線形に戻す
      gl_FragColor = vec4(mix(base, c, uAmt), 1.0);
    }`,
});
composer.addPass(thermal);
const bloom = new UnrealBloomPass(new THREE.Vector2(W, H), 0.35, 0.3, 0.32);
composer.addPass(bloom);
const glitch = new ShaderPass({
  uniforms: { tDiffuse: { value: null }, uGlitch: { value: 0 }, uSeed: { value: 0 } },
  vertexShader: /* glsl */`varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: /* glsl */`
    uniform sampler2D tDiffuse; uniform float uGlitch; uniform float uSeed; varying vec2 vUv;
    float hash(float n) { return fract(sin(n * 12.9898 + uSeed * 78.233) * 43758.5453); }
    void main() {
      vec2 uv = vUv;
      float band = floor(uv.y * 28.0);
      if (hash(band) < uGlitch * 0.55) uv.x += (hash(band + 3.1) - 0.5) * 0.12 * uGlitch; // 横ずれ
      float sh = 0.008 * uGlitch;
      vec3 c = vec3(texture2D(tDiffuse, uv + vec2(sh, 0.0)).r, texture2D(tDiffuse, uv).g, texture2D(tDiffuse, uv - vec2(sh, 0.0)).b);
      float line = step(0.985 - 0.05 * uGlitch, hash(floor(uv.y * 360.0) + 7.0)) * uGlitch;
      gl_FragColor = vec4(c + vec3(0.9) * line * 0.30, 1.0);
    }`,
});
// 写真（data/spots/<画像名>.jpg）を画面全体に一瞬出す。無ければお店の真上の航空写真
const spotList = await fetch('/data/spots/index.json').then((r) => (r.ok ? r.json() : [])).catch(() => []);
const spotPhotos = Object.fromEntries(await Promise.all(RECONS.map(async ([, , , img]) => {
  return [img, spotList.includes(`${img}.jpg`) ? await loadTex(`/data/spots/${img}.jpg`) : null];
})));
const detailUV = (x, z) => { const { lon, lat } = toLonLat(x, z), t = photo.detail; return new THREE.Vector2((lon2tx(lon, t.z) - t.x0) / t.nx, (lat2ty(lat, t.z) - t.y0) / t.ny); };
const recon = new ShaderPass({
  uniforms: { tDiffuse: { value: null }, tPhoto: { value: photoDetail }, tCustom: { value: null }, uUseCustom: { value: 0 }, uCustomScale: { value: new THREE.Vector2(1, 1) }, uFitScale: { value: new THREE.Vector2(1, 1) },
    uCenter: { value: new THREE.Vector2() }, uHalf: { value: new THREE.Vector2() }, uAmt: { value: 0 }, uZoom: { value: 1 } },
  vertexShader: /* glsl */`varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: /* glsl */`
    uniform sampler2D tDiffuse; uniform sampler2D tPhoto; uniform sampler2D tCustom; uniform float uUseCustom; uniform vec2 uCustomScale; uniform vec2 uFitScale;
    uniform vec2 uCenter; uniform vec2 uHalf; uniform float uAmt; uniform float uZoom; varying vec2 vUv;
    void main() {
      vec3 base = texture2D(tDiffuse, vUv).rgb;
      vec2 d = vec2(vUv.x - 0.5, 0.5 - vUv.y) / uZoom;
      vec3 ph;
      if (uUseCustom > 0.5) {
        // 写真は切らずに全体を見せる。余白は同じ写真を拡大して暗くしたもの
        vec2 uvFit = 0.5 + d * uFitScale;
        vec2 inside = step(vec2(0.0), uvFit) * step(uvFit, vec2(1.0));
        vec3 back = vec3(0.0);
        for (int i = -2; i <= 2; i++) for (int j = -2; j <= 2; j++) back += texture2D(tCustom, 0.5 + d * uCustomScale * 0.8 + vec2(float(i), float(j)) * 0.012).rgb;
        back = back / 25.0 * 0.22;
        ph = mix(back, texture2D(tCustom, uvFit).rgb * 1.05, inside.x * inside.y);
      } else {
        ph = texture2D(tPhoto, uCenter + d * 2.0 * uHalf).rgb;
        ph = mix(vec3(dot(ph, vec3(0.299, 0.587, 0.114))), ph, 0.85) * 1.1;         // 少しだけ色を落とす
      }
      ph *= 1.0 - 0.55 * smoothstep(0.35, 0.75, length(vUv - 0.5));                 // 周辺を暗く
      gl_FragColor = vec4(mix(base, ph, uAmt), 1.0);
    }`,
});
composer.addPass(recon);
composer.addPass(glitch);
composer.addPass(new OutputPass());

// ---------- 断面図（向灘：南北方向） ----------
const profSvg = document.getElementById('prof-svg');
const PROF = (() => {
  const m = poiLocal.mukainada, samples = [];
  const z0 = m.z + 300, z1 = m.z - 1300, N = 120;
  for (let i = 0; i <= N; i++) { const z = z0 + (z1 - z0) * (i / N); samples.push(Math.max(0, elevation(m.x, z))); }
  const max = Math.max(...samples);
  return { samples, max, len: Math.abs(z1 - z0) };
})();
function drawProfile(prog) {
  const { samples, max, len } = PROF, n = Math.max(2, Math.floor(samples.length * prog));
  const X = (i) => 20 + (i / (samples.length - 1)) * 290, Y = (e) => 105 - (e / (max * 1.1)) * 90;
  const pts = samples.slice(0, n).map((e, i) => `${X(i).toFixed(1)},${Y(e).toFixed(1)}`).join(' ');
  const peakI = samples.indexOf(max);
  profSvg.innerHTML = `
    <polyline points="20,105 ${pts} ${X(n - 1).toFixed(1)},105" fill="rgba(233,237,242,.06)" stroke="rgba(233,237,242,.85)" stroke-width="1"/>
    ${n > peakI ? `<circle cx="${X(peakI)}" cy="${Y(max)}" r="2.5" fill="#ff7a1a"/><text x="${Math.min(X(peakI) + 6, 250)}" y="${Y(max) + 3}" fill="#ff7a1a" style="fill:#ff7a1a">MAX ${max.toFixed(0)}m</text>` : ''}
    <text x="20" y="117">S  SHORE</text><text x="250" y="117">N +${(len / 1000).toFixed(1)}km</text>`;
}

// ---------- 地点マーカー ----------
const markerEl = document.getElementById('markers');
const markerNodes = {};
const TGT_NO = {};
Object.keys(MARKERS).forEach((k, i) => (TGT_NO[k] = String(i + 1).padStart(2, '0')));
for (const [k, p] of Object.entries(poiLocal)) {
  const el = document.createElement('div');
  el.className = 'marker';
  const ll = p.addr ? `${p.addr}  ${p.lat.toFixed(4)}N ${p.lon.toFixed(4)}E` : `${p.lat.toFixed(4)}N ${p.lon.toFixed(4)}E  EL ${p.y.toFixed(1)}m`;
  el.innerHTML = `<div class="box"></div><div class="leader"></div><div class="label"><div class="e">TGT-${TGT_NO[k] || '--'} // ${p.en}</div><div class="n">${p.name}</div><div class="c">${ll}</div></div>`;
  el.style.opacity = 0;
  markerEl.appendChild(el);
  markerNodes[k] = el;
}
const U = H / 720;
function updateMarkers(t) {
  const states = markersAt(t);
  for (const [k, el] of Object.entries(markerNodes)) {
    const s = states[k];
    if (!s || s.a <= 0.001) { el.style.opacity = 0; continue; }
    const p = poiLocal[k];
    const v = new THREE.Vector3(p.x, p.y + 4, p.z).project(camera);
    if (v.z > 1) { el.style.opacity = 0; continue; }
    const sx = (v.x * 0.5 + 0.5) * W, sy = (-v.y * 0.5 + 0.5) * H;
    el.style.opacity = s.a;
    el.style.transform = `translate(${sx}px, ${sy}px)`;
    const size = (16 + 60 * (1 - s.lock)) * U;
    const box = el.querySelector('.box');
    box.style.width = box.style.height = size + 'px';
    box.style.transform = `translate(-50%, -50%) rotate(${(1 - s.lock) * 45}deg)`;
    const lx = 56 * U, ly = -56 * U;
    const leader = el.querySelector('.leader');
    leader.style.width = Math.hypot(lx, ly) * s.lock + 'px';
    leader.style.transform = `rotate(${Math.atan2(ly, lx)}rad)`;
    const label = el.querySelector('.label');
    label.style.left = lx + 6 * U + 'px'; label.style.top = ly - 34 * U + 'px';
    label.style.opacity = Math.max(0, s.lock * 1.4 - 0.4);
    const full = label.querySelector('.n');
    full.textContent = p.name.slice(0, Math.ceil(p.name.length * Math.min(1, s.lock * 1.5)));
  }
}

// ---------- HUD ----------
const voiceIndex = await fetch('/data/voice/index.json').then((r) => (r.ok ? r.json() : null)).catch(() => null);
const VOICE = voiceSchedule(voiceIndex ? voiceIndex.lines : null); // ナレーションの開始時刻と長さ
if (voiceIndex && voiceIndex.speaker) document.getElementById('credit-voice').textContent = `ナレーション：${voiceIndex.speaker}`;
const $ = (id) => document.getElementById(id);
const pad = (n, d = 2) => String(Math.floor(n)).padStart(d, '0');

const headingOf = (d) => ((Math.atan2(d.x, -d.z) * 180) / Math.PI + 360) % 360;
const camDir = (c) => new THREE.Vector3().subVectors(c.target, c.pos).normalize();

function drawTape(hdg) {
  const PX = 440 / 90; // 1度あたりの幅
  let h = '';
  for (let a = Math.ceil((hdg - 45) / 5) * 5; a <= hdg + 45; a += 5) {
    const x = 220 + (a - hdg) * PX, n = ((a % 360) + 360) % 360, major = n % 15 === 0;
    h += `<line x1="${x.toFixed(1)}" y1="${major ? 15 : 18}" x2="${x.toFixed(1)}" y2="22"/>`;
    if (major) h += `<text x="${x.toFixed(1)}" y="32">${{ 0: 'N', 90: 'E', 180: 'S', 270: 'W' }[n] ?? String(n).padStart(3, '0')}</text>`;
  }
  h += `<rect x="202" y="0" width="36" height="11"/><text x="220" y="8.5" class="acc-t">${String(Math.round(hdg) % 360).padStart(3, '0')}</text><line x1="220" y1="12" x2="220" y2="24" style="stroke:#ff7a1a"/>`;
  $('tape').innerHTML = h;
}
function drawScale(el, value, step, labelEvery, pxPer, side, fmt) {
  let h = '';
  const span = 150 / pxPer;
  for (let v = Math.ceil((value - span) / step) * step; v <= value + span; v += step) {
    const y = 150 - (v - value) * pxPer, major = Math.abs(v % labelEvery) < 1e-6;
    const x1 = side === 'l' ? (major ? 44 : 52) : 0, x2 = side === 'l' ? 60 : (major ? 16 : 8);
    h += `<line x1="${x1}" y1="${y.toFixed(1)}" x2="${x2}" y2="${y.toFixed(1)}"/>`;
    if (major) h += `<text x="${side === 'l' ? 0 : 22}" y="${(y + 3).toFixed(1)}">${fmt(v)}</text>`;
  }
  h += side === 'l' ? `<line x1="34" y1="150" x2="60" y2="150" style="stroke:#e9edf2"/>` : `<line x1="-8" y1="150" x2="20" y2="150" class="acc-l"/>`;
  el.innerHTML = h;
}

function updateHud(t) {
  const sec = 5 * 3600 + 42 * 60 + t; // 作戦開始 05:42:00（演出用の時刻）
  $('jst').textContent = `${pad(sec / 3600)}:${pad((sec / 60) % 60)}:${pad(sec % 60)}`;
  const ll = toLonLat(camera.position.x, camera.position.z);
  $('latlon').textContent = `${ll.lat.toFixed(5)}N  ${ll.lon.toFixed(5)}E`;
  $('alt').textContent = `${camera.position.y.toFixed(1).padStart(6, '0')} m`;
  const dir = new THREE.Vector3(); camera.getWorldDirection(dir);
  const hdg = headingOf(dir);
  $('hdg').textContent = String(Math.round(hdg) % 360).padStart(3, '0');
  $('fov').textContent = camera.fov.toFixed(1);
  // 旋回の速さから機体の傾き（ROLL）を演出として計算
  const dh = ((headingOf(camDir(cameraAt(Math.min(DURATION, t + 0.25)))) - hdg + 540) % 360) - 180;
  const roll = Math.max(-25, Math.min(25, -dh * 0.8));
  $('roll').textContent = `${roll >= 0 ? '+' : '-'}${Math.abs(roll).toFixed(1)}`;
  drawTape(hdg);
  const pitch = (Math.asin(Math.max(-1, Math.min(1, dir.y))) * 180) / Math.PI;
  drawScale($('scale-l'), pitch, 2, 10, 6, 'l', (v) => `${v > 0 ? '+' : ''}${v}`);
  drawScale($('scale-r'), camera.position.y, 10, 50, 1.2, 'r', (v) => `${v}`);

  // 追跡中の目標と候補リスト
  const ms = markersAt(t);
  let trk = null;
  for (const k of Object.keys(MARKERS)) if (ms[k] && ms[k].a > 0.5) trk = k;
  const dist = (k) => Math.hypot(poiLocal[k].x - camera.position.x, poiLocal[k].z - camera.position.z) / 1000;
  $('trk').textContent = trk ? `TRK TGT-${TGT_NO[trk]} // ${POIS[trk].en}` : 'TRK ---';
  $('rng').textContent = trk ? `RNG ${dist(trk).toFixed(2)} km  BRG ${headingOf(new THREE.Vector3(poiLocal[trk].x - camera.position.x, 0, poiLocal[trk].z - camera.position.z)).toFixed(0).padStart(3, '0')}` : '';
  // 左下：情報収集ログ（取得中は点滅、取得済みは OK、いま取っている行はオレンジ）
  $('cand-rows').innerHTML = INTEL.filter(([a]) => t >= a - 0.4).map(([a, b, src, what]) => {
    const busy = t < b, cls = busy ? 'on' : t < b + 1.2 ? 'fresh' : 'done';
    const st = busy ? (Math.floor(t * 6) % 2 ? 'FETCH' : '     ') : 'OK';
    return `<div class="row ${cls}"><span class="i">${busy ? '▮' : ' '}${src}</span><span class="n">${what}</span><span class="d">${st}</span></div>`;
  }).join('');
  // 空腹度メーター
  const hg = hungerAt(t), cells = 12, on = Math.round((hg / 100) * cells);
  $('hunger').textContent = `HUNGER ${'▮'.repeat(on)}${'▯'.repeat(cells - on)} ${hg.toFixed(0).padStart(3, ' ')}%`;
  $('hunger').style.opacity = hg >= 100 ? (Math.floor(t * 5) % 2 ? 0.35 : 1) : 1;

  let ph = PHASES[0];
  for (const p of PHASES) if (t >= p.t) ph = p;
  const lt = t - ph.t;
  $('ph-no').textContent = `PHASE ${pad(ph.no)} // ${ph.code}`;
  $('ph-title').textContent = ph.title.slice(0, Math.floor(lt * TYPE_RATE.title));
  $('ph-body').textContent = ph.body.slice(0, Math.max(0, Math.floor((lt - TYPE_RATE.bodyDelay) * TYPE_RATE.body)));
  // 字幕：ナレーションがあれば声に合わせて文字を出す
  const vs = VOICE[ph.no];
  const nline = vs ? Math.ceil(ph.line.length * Math.min(1, Math.max(0, (t - vs.start) / (vs.dur * 0.8)))) : Math.max(0, Math.floor((lt - TYPE_RATE.lineDelay) * TYPE_RATE.line));
  $('sub-text').textContent = ph.line.slice(0, nline);
  $('sub').style.opacity = ph.line && nline > 0 ? 1 : 0;
  // 地上走査中の照準と警告
  const g = groundAt(t);
  $('reticle').style.opacity = g;
  $('reticle').style.transform = `translate(-50%, -50%) scale(${1.25 - 0.25 * g})`;
  $('lowalt').style.opacity = g * (Math.floor(t * 3) % 2 ? 0.35 : 1);

  const intro = introAt(t);
  $('intro').style.opacity = intro;
  $('intro').style.letterSpacing = `${(1 - intro) * 0.2}em`;
  const prof = profileAt(t);
  $('profile').style.opacity = prof.a;
  drawProfile(prof.prog);
}

// ---------- 1コマ描画 ----------
function renderAt(t) {
  t = Math.max(0, Math.min(DURATION, t));
  const cam = cameraAt(t);
  const ground = Math.max(0, elevation(cam.pos.x, cam.pos.z));
  cam.pos.y = Math.max(cam.pos.y, ground + 1.5);
  camera.near = Math.min(5, Math.max(0.3, (cam.pos.y - ground) / 25));
  camera.position.copy(cam.pos);
  camera.lookAt(cam.target);
  camera.fov = PORTRAIT ? Math.min(92, cam.fov * 1.45) : cam.fov; camera.updateProjectionMatrix(); // 縦長では縦の画角を広げて横の見え方を確保
  shared.uTime.value = t;
  shared.uPhoto.value = photoAt(t);
  shared.uGround.value = groundAt(t);
  shared.uRoute.value = routeLineAt(t);
  shared.uPeople.value = peopleAt(t);
  const th = thermalAt(t);
  shared.uThermal.value = th; thermal.uniforms.uAmt.value = th; thermal.uniforms.uTime.value = t;
  const real = realAt(t);
  shared.uReal.value = real;
  bloom.strength = 0.35 * (1 - 0.8 * real) * (1 - 0.3 * th);
  glitch.uniforms.uGlitch.value = glitchAt(t);
  glitch.uniforms.uSeed.value = Math.floor(t * 30) % 97;
  document.getElementById('realtag').style.opacity = real > 0.5 ? 1 : 0;
  // お店の写真に切り替え
  const rc = reconAt(t);
  recon.uniforms.uAmt.value = rc.a;
  if (rc.poi) {
    const p = poiLocal[rc.poi], c = detailUV(p.x, p.z), ex = detailUV(p.x + 1, p.z), ez = detailUV(p.x, p.z + 1);
    const halfM = 70; // 画面の横幅の半分[m]
    recon.uniforms.uCenter.value.copy(c);
    recon.uniforms.uHalf.value.set((ex.x - c.x) * halfM, (ez.y - c.y) * halfM * (H / W));
    const tex = spotPhotos[rc.img];
    recon.uniforms.uZoom.value = tex ? 1 + 0.06 * rc.p : 1 + 0.6 * rc.p; // ゆっくり寄る
    recon.uniforms.uUseCustom.value = tex ? 1 : 0;
    if (tex) {
      recon.uniforms.tCustom.value = tex;
      const ia = tex.image.width / tex.image.height, sa = W / H, fitH = 0.9; // 画面の高さの 90% に収める
      recon.uniforms.uCustomScale.value.set(ia > sa ? sa / ia : 1, ia > sa ? 1 : ia / sa);           // 余白用（画面いっぱい）
      const fw = Math.min(1, (ia * fitH) / sa), fh = (fw * sa) / ia;                                 // 写真が画面に占める幅・高さ
      recon.uniforms.uFitScale.value.set(1 / fw, 1 / fh);
    }
    $('recon-name').textContent = rc.name || p.name;
    $('recon-sub').textContent = rc.sub || `${p.addr} ／ ${p.lat.toFixed(5)}N ${p.lon.toFixed(5)}E`;
    $('recon-src').textContent = tex ? '提供写真' : '出典：国土地理院 空中写真';
  }
  $('recon').style.opacity = rc.a > 0.5 ? 1 : 0;
  // お店の建物を光らせる
  const ms = markersAt(t), sv = (k) => (ms[k] ? ms[k].a * ms[k].lock : 0);
  shared.uSpot.value.set(sv('london'), sv('maruyama'), sv('eagle'));
  const f = focusAt(t, poiLocal);
  shared.uFocus.value.set(f.x, f.r, f.z); shared.uFocusAmt.value = f.a;
  const s = scanAt(t, poiLocal);
  shared.uScan.value.set(s.x, s.z, s.r, s.a);
  peopleMesh.visible = th > 0.02; // 行列はサーモグラフィのときだけ
  walkGroup.visible = peopleMesh.visible;
  if (walkGroup.visible) for (const w of walkers) poseWalker(w, t);
  composer.render();
  updateHud(t);
  updateMarkers(t);
  updateThermalHud(t, th);
  updateShopBox(t, rc.a);
  updateAlert(t);
}
// サーモグラフィ中の表示：温度の目盛り、人の体温、湯気
const tLabels = document.getElementById('tlabels');
const tNodes = [...[0, 3].map((k) => [...QUEUE[k], k]).map(([x, z, k], j) => ({ x, z, y: Math.max(0, elevation(x, z)) + 1.9 + j * 0.45, text: `${(36.1 + ((k * 7) % 9) / 10).toFixed(1)}°C` })),
  { x: STEAM[0], z: STEAM[1], y: Math.max(0, elevation(STEAM[0], STEAM[1])) + 3.6, text: 'HEAT PLUME // 店内から放熱', hot: true }].map((n) => {
  const el = document.createElement('div'); el.className = 'tl' + (n.hot ? ' hot' : ''); el.textContent = n.text; tLabels.appendChild(el); return { ...n, el };
});
// 店先の四角いフォーカス枠：店の間口（看板・ひさしを含む箱）を画面に投影して囲む
const shopBoxEl = document.getElementById('shopbox');
const shopCorners = (() => {
  const g = Math.max(0, elevation(89.5, 523)), out = [];
  for (const x of [89.4, 91.0]) for (const y of [g, g + 4.6]) for (const z of [520.0, 527.6]) out.push(new THREE.Vector3(x, y, z));
  return out;
})();
function updateShopBox(t, recon) {
  const f = shopFocusAt(t);
  if (f.a <= 0.01 || recon > 0.5) { shopBoxEl.style.opacity = 0; return; }
  let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
  for (const c of shopCorners) {
    const v = c.clone().project(camera);
    const sx = (v.x * 0.5 + 0.5) * W, sy = (-v.y * 0.5 + 0.5) * H;
    x0 = Math.min(x0, sx); x1 = Math.max(x1, sx); y0 = Math.min(y0, sy); y1 = Math.max(y1, sy);
  }
  x0 = Math.max(x0, 8); y0 = Math.max(y0, 8); x1 = Math.min(x1, W - 8); y1 = Math.min(y1, H - 8);
  const k = 1 + 0.5 * (1 - f.lock), cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, w = (x1 - x0) * k, h = (y1 - y0) * k; // 大きい枠から絞り込む
  const blink = f.lock < 1 ? (Math.floor(t * 16) % 2 ? 0.4 : 1) : 1;
  shopBoxEl.style.opacity = f.a * blink;
  shopBoxEl.style.width = w.toFixed(1) + 'px'; shopBoxEl.style.height = h.toFixed(1) + 'px';
  shopBoxEl.style.transform = `translate(${(cx - w / 2).toFixed(1)}px, ${(cy - h / 2).toFixed(1)}px)`;
}
// 「集中力低下」の警告エラー画面
const alEl = document.getElementById('alert');
const alWins = [...alEl.querySelectorAll('.al-win')], alMain = alEl.querySelector('.al-main'), alBig = alEl.querySelector('.big');
const alBars = [...alEl.querySelectorAll('.al-bar span')], alFill = alEl.querySelector('.fill'), alVal = alEl.querySelector('.val'), alTint = alEl.querySelector('.al-tint');
const alRep = alEl.querySelector('.rep'), alBoss = alEl.querySelector('.al-boss'), alBossText = document.getElementById('boss-text');
document.getElementById('boss-name').textContent = BOSS.name;
const hash = (n) => { const x = Math.sin(n * 127.1) * 43758.5453; return x - Math.floor(x); };
function updateAlert(t) {
  const { a, p, out } = alertAt(t);
  if (!a) { alEl.style.opacity = 0; return; }
  const fr = Math.floor(t * 30);
  // 払いのける瞬間：横にずれながらチラついて消える
  const gone = out > 0 ? (hash(fr) < out ? 0 : 1) * (1 - out) : 1;
  alEl.style.opacity = gone;
  alTint.style.opacity = 0.55 + 0.45 * (Math.sin(p * Math.PI * 4.4) > 0 ? 1 : 0.35);
  const pop = (t0) => (p < t0 ? 0 : p < t0 + 0.12 ? (Math.floor((p - t0) * 60) % 2 ? 0.3 : 1) : 1); // 出る瞬間はチラつく
  const jx = (k, amt) => (out > 0 ? (hash(fr + k * 7) - 0.5) * 160 * out : (hash(fr + k) - 0.5) * amt);
  alMain.style.opacity = pop(0);
  alMain.style.transform = `translate(calc(-50% + ${jx(0, 4).toFixed(1)}px), -50%) scale(${(1 + 0.08 * Math.max(0, 1 - p / 0.15)).toFixed(3)})`;
  alWins.forEach((w, k) => {
    w.style.opacity = pop(0.35 + k * 0.28);
    w.style.transform = `translate(${jx(k + 1, 3).toFixed(1)}px, ${((hash(fr + k * 3) - 0.5) * 2).toFixed(1)}px)`;
  });
  alBig.style.opacity = Math.floor(p * 4) % 2 ? 0.55 : 1; // 「集中力低下」を点滅
  alBars.forEach((b, k) => { b.style.transform = `translateX(${(-(p * 140) % 300 * (k ? -1 : 1)).toFixed(1)}px)`; });
  const f = 62 - 31 * Math.min(1, p / 0.9);
  alFill.style.width = f.toFixed(0) + '%'; alVal.textContent = f.toFixed(0) + '%';
  // 課長への通知 → 課長からの連絡（下からせり上がり、文字が打たれる）
  const boss = bossAt(t);
  alRep.style.opacity = boss.notified ? (boss.on || Math.floor(t * 8) % 2 ? 1 : 0.3) : 0;
  const bp = boss.p, rise = 1 - Math.min(1, bp / 0.18);
  alBoss.style.opacity = boss.on ? (bp < 0.1 ? (Math.floor(bp * 60) % 2 ? 0.4 : 1) : 1) : 0;
  alBoss.style.transform = `translate(calc(-50% + ${jx(9, 0).toFixed(1)}px), ${(rise * rise * 40).toFixed(1)}px)`;
  alBossText.textContent = BOSS.text.slice(0, Math.max(0, Math.floor((bp - 0.2) * 26)));
}
function updateThermalHud(t, th) {
  $('thermo').style.opacity = th > 0.5 ? 1 : 0;
  $('lowalt').style.visibility = th > 0.5 ? 'hidden' : 'visible';
  for (const n of tNodes) {
    const v = new THREE.Vector3(n.x, n.y, n.z).project(camera);
    const show = th > 0.5 && v.z < 1 && Math.abs(v.x) < 1 && Math.abs(v.y) < 1;
    n.el.style.opacity = show ? 1 : 0;
    if (show) n.el.style.transform = `translate(${((v.x * 0.5 + 0.5) * W).toFixed(1)}px, ${((-v.y * 0.5 + 0.5) * H).toFixed(1)}px)`;
  }
}

// 字形の先読み（日本語フォントは文字ごとに分割読込のため）
document.getElementById('glyphs').textContent =
  PHASES.map((p) => p.title + p.body + p.line).join('') + BOSS.name + BOSS.text + 'みなっと新町市役所ロンドン丸山イーグル向灘▪▮' + Object.values(POIS).map((p) => p.name + (p.addr || '')).join('') + '写真出典：国土地理院空中写真' + document.querySelector('.hud').textContent;
await document.fonts.ready;

window.DURATION = DURATION;
window.renderAt = renderAt;
renderAt(+params.get('t') || 0);
window.__ready = true;

if (MODE === 'play') {
  const start = performance.now();
  const loop = () => { renderAt(((performance.now() - start) / 1000) % DURATION); requestAnimationFrame(loop); };
  requestAnimationFrame(loop);
}
