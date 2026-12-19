// 八幡浜 SF風ブリーフィング：three.js シーン
// window.renderAt(t秒) で、その時刻の1コマを決定的に描く（録画用）。
// ?mode=play なら実時間で再生（プレビュー用）。
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { POIS, toLocal, toLonLat, lon2tx, lat2ty } from './geo.js';
import { DURATION, PHASES, TYPE_RATE, cameraAt, focusAt, scanAt, markersAt, introAt, profileAt, photoAt, groundAt, realAt, glitchAt } from './timeline.js';

const params = new URLSearchParams(location.search);
const W = +params.get('w') || 1280, H = +params.get('h') || 720;
const MODE = params.get('mode') || 'play';
document.documentElement.style.setProperty('--w', W + 'px');
document.documentElement.style.setProperty('--h', H + 'px');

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
for (const p of PHASES) p.body = p.body.replace('{B}', buildings.length.toLocaleString('ja-JP'));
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
scene.background = new THREE.Color().setRGB(0.005, 0.004, 0.003, THREE.LinearSRGBColorSpace); // 霧の色と一致させる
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
  uSeaUv: { value: new THREE.Vector4() }, // 海面用：全域写真のUV = xy + x*z + z*w（m単位の一次近似）
  uSeaUvZ: { value: new THREE.Vector2() },
};
const FOG_GLSL = /* glsl */`
  uniform float uFog; uniform float uReal;
  vec3 applyFog(vec3 c, float depth) { float f = 1.0 - exp(-pow(uFog * (1.0 - 0.7 * uReal) * depth, 2.0)); return mix(c, vec3(0.005, 0.004, 0.003), f); }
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
      uniform sampler2D uPhotoB; uniform sampler2D uPhotoD; uniform float uPhoto;
      ${FOG_GLSL}
      float line(float v, float stepv, float wpx) { float f = v / stepv; float d = abs(fract(f - 0.5) - 0.5) / fwidth(f); return 1.0 - clamp(d / wpx, 0.0, 1.0); }
      void main() {
        float sea = clamp(-vH / 1000.0, 0.0, 1.0); // 陸=0, 海=1（境目で 0〜1 に補間される）
        float h = max(vH, 0.0);
        vec3 col = mix(vec3(0.006, 0.004, 0.003), vec3(0.030, 0.012, 0.003), smoothstep(0.0, 350.0, h));
        // 航空写真：港〜新町は高解像度、それ以外は全域の写真。青緑系に色調を寄せて重ねる
        vec2 inD = step(vec2(0.0), vUvD) * step(vUvD, vec2(1.0));
        vec3 ph = mix(texture2D(uPhotoB, vUvB).rgb, texture2D(uPhotoD, vUvD).rgb, inD.x * inD.y);
        float lum = dot(ph, vec3(0.299, 0.587, 0.114));
        vec3 graded = mix(lum * vec3(1.0, 0.48, 0.14), ph, 0.04);
        col += graded * uPhoto * 0.32 * (1.0 - sea);
        col = mix(col, ph * 1.1, uReal * (1.0 - sea)); // 一瞬だけ本物の写真
        float flat_ = smoothstep(8.0, 18.0, h);
        col += vec3(0.80, 0.30, 0.04) * line(h, 10.0, 1.0) * 0.20 * flat_;
        col += vec3(1.00, 0.45, 0.08) * line(h, 50.0, 1.2) * 0.50 * flat_; // 0m の線は海岸線で代用
        float g = max(line(vW.x, 250.0, 1.0), line(vW.z, 250.0, 1.0));
        col += vec3(0.45, 0.17, 0.03) * g * 0.35;
        col += vec3(1.0, 0.62, 0.25) * (1.0 - clamp(abs(sea - 0.5) / max(fwidth(sea), 1e-4) / 1.5, 0.0, 1.0)) * 0.7; // 海岸線
        float d = distance(vW.xz, uScan.xy);
        col += vec3(1.0, 0.92, 0.80) * exp(-pow((d - uScan.z) / 7.0, 2.0)) * uScan.w;
        col += vec3(1.0, 0.92, 0.80) * 0.10 * uScan.w * step(d, uScan.z) * line(h, 10.0, 1.0) * flat_;
        float fd = distance(vW.xz, uFocus.xz);
        col += vec3(1.0, 0.58, 0.14) * (1.0 - smoothstep(uFocus.y * 0.97, uFocus.y, fd)) * line(h, 5.0, 1.0) * 0.35 * uFocusAmt * flat_;
        gl_FragColor = vec4(applyFog(col, vDepth), 1.0);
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
    fragmentShader: /* glsl */`varying vec3 vW; varying float vDepth; uniform float uTime;
      uniform sampler2D uPhotoB; uniform vec4 uSeaUv; uniform vec2 uSeaUvZ;
      ${FOG_GLSL}
      float line(float v, float stepv) { float f = v / stepv; float d = abs(fract(f - 0.5) - 0.5) / fwidth(f); return 1.0 - clamp(d, 0.0, 1.0); }
      void main() {
        vec3 col = vec3(0.004, 0.003, 0.002);
        col += vec3(0.40, 0.15, 0.02) * max(line(vW.x, 100.0), line(vW.z, 100.0)) * 0.30;
        float wave = line(vW.x * 0.8 + vW.z * 0.6 + uTime * 12.0, 60.0);
        col += vec3(0.45, 0.18, 0.03) * wave * 0.08;
        vec2 uv = uSeaUv.xy + vW.x * uSeaUv.zw + vW.z * uSeaUvZ;
        vec2 inB = step(vec2(0.0), uv) * step(uv, vec2(1.0));
        col = mix(col, texture2D(uPhotoB, uv).rgb * 1.1, uReal * inB.x * inB.y);
        gl_FragColor = vec4(applyFog(col, vDepth), 1.0);
      }`,
  });
  scene.add(new THREE.Mesh(geo, mat));
}

// ---------- 建物 ----------
{
  let triCount = 0, segCount = 0;
  const prepared = [];
  for (const b of buildings) {
    const pts = b.p;
    if (pts.length < 3) continue;
    const v2 = pts.map(([x, z]) => new THREE.Vector2(x, z));
    let tris;
    try { tris = THREE.ShapeUtils.triangulateShape(v2, []); } catch { continue; }
    let base = Infinity;
    for (const [x, z] of pts) base = Math.min(base, elevation(x, z));
    base = Math.max(base, 0);
    let area = 0;
    for (let i = 0; i < pts.length; i++) { const [x1, z1] = pts[i], [x2, z2] = pts[(i + 1) % pts.length]; area += x1 * z2 - x2 * z1; }
    const edges = Math.abs(area) / 2 >= 40 && b.c !== 3111; // 小さな小屋・車庫は輪郭線を省く（ちらつき防止）
    prepared.push({ pts, tris, base, top: base + b.h, tall: b.h > 10, edges });
    triCount += tris.length + pts.length * 2;
    segCount += edges ? pts.length + (b.h > 10 ? pts.length : 0) : 0;
  }
  const P = new Float32Array(triCount * 9), A = new Float32Array(triCount * 3);
  const LP = new Float32Array(segCount * 6), LA = new Float32Array(segCount * 2);
  let p = 0, l = 0;
  const put = (x, y, z, a) => { P[p * 3] = x; P[p * 3 + 1] = y; P[p * 3 + 2] = z; A[p] = a; p++; };
  const seg = (x1, y1, z1, a1, x2, y2, z2, a2) => { LP.set([x1, y1, z1, x2, y2, z2], l * 6); LA[l * 2] = a1; LA[l * 2 + 1] = a2; l++; };
  for (const { pts, tris, base, top, tall, edges } of prepared) {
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
  const vs = /* glsl */`attribute float aT; varying float vT; varying vec3 vW; varying float vDepth;
    void main() { vT = aT; vW = position; vec4 mv = modelViewMatrix * vec4(position, 1.0); vDepth = -mv.z; gl_Position = projectionMatrix * mv; }`;
  const fs = (fill) => /* glsl */`varying float vT; varying vec3 vW; varying float vDepth;
    uniform vec3 uFocus; uniform float uFocusAmt; uniform vec4 uScan;
    ${FOG_GLSL}
    void main() {
      ${fill ? 'if (uReal > 0.5) discard;' : ''}
      float roof = step(1.1, vT);
      float lineY = 1.0 - clamp(abs(fract(vW.y / 3.2 - 0.5) - 0.5) / fwidth(vW.y / 3.2), 0.0, 1.0);
      float lineH = 1.0 - clamp(abs(fract((vW.x + vW.z) / 2.6 - 0.5) - 0.5) / fwidth((vW.x + vW.z) / 2.6), 0.0, 1.0);
      float near_ = (1.0 - smoothstep(60.0, 220.0, vDepth)) * (1.0 - roof);
      float a = ${fill ? 'mix(0.06, 0.16, clamp(vT, 0.0, 1.0)) + roof * 0.10 + near_ * (lineY * 0.35 + lineH * 0.12)' : '0.30 + 0.30 * clamp(vT, 0.0, 1.0)'};
      vec3 col = vec3(1.0, 0.42, 0.06);
      float f = (1.0 - smoothstep(uFocus.y * 0.9, uFocus.y, distance(vW.xz, uFocus.xz))) * uFocusAmt;
      col = mix(col, vec3(1.0, 0.58, 0.14) * ${fill ? '1.9' : '1.6'}, f);
      float d = distance(vW.xz, uScan.xy);
      col += vec3(1.0, 0.92, 0.80) * exp(-pow((d - uScan.z) / 10.0, 2.0)) * uScan.w * 1.5;
      float fog = 1.0 - exp(-pow(uFog * vDepth, 2.0));
      gl_FragColor = vec4(mix(col * a${fill ? '' : ' * (1.0 - 0.8 * uReal)'}, vec3(0.005, 0.004, 0.003), fog), 1.0);
    }`;
  const fillGeo = new THREE.BufferGeometry();
  fillGeo.setAttribute('position', new THREE.BufferAttribute(P, 3));
  fillGeo.setAttribute('aT', new THREE.BufferAttribute(A, 1));
  scene.add(new THREE.Mesh(fillGeo, new THREE.ShaderMaterial({ uniforms: shared, vertexShader: vs, fragmentShader: fs(true), side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 })));
  const lineGeo = new THREE.BufferGeometry();
  lineGeo.setAttribute('position', new THREE.BufferAttribute(LP, 3));
  lineGeo.setAttribute('aT', new THREE.BufferAttribute(LA, 1));
  scene.add(new THREE.LineSegments(lineGeo, new THREE.ShaderMaterial({ uniforms: shared, vertexShader: vs, fragmentShader: fs(false), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending })));
}

// ---------- 道路 ----------
{
  let n = 0;
  for (const r of roads) n += r.p.length - 1;
  const LP = new Float32Array(n * 6), LW = new Float32Array(n * 2);
  let l = 0;
  for (const r of roads) for (let i = 0; i < r.p.length - 1; i++) {
    const [x1, z1] = r.p[i], [x2, z2] = r.p[i + 1];
    LP.set([x1, Math.max(0, elevation(x1, z1)) + 1.2, z1, x2, Math.max(0, elevation(x2, z2)) + 1.2, z2], l * 6);
    LW[l * 2] = LW[l * 2 + 1] = r.w; l++;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(LP, 3));
  geo.setAttribute('aW', new THREE.BufferAttribute(LW, 1));
  scene.add(new THREE.LineSegments(geo, new THREE.ShaderMaterial({
    uniforms: shared, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: /* glsl */`attribute float aW; varying float vW; varying float vDepth;
      void main() { vW = aW; vec4 mv = modelViewMatrix * vec4(position, 1.0); vDepth = -mv.z; gl_Position = projectionMatrix * mv; }`,
    fragmentShader: /* glsl */`varying float vW; varying float vDepth; uniform float uFog; uniform float uReal;
      void main() { float a = (vW >= 3.0 ? 0.40 : 0.13) * (1.0 - 0.85 * uReal); float fog = 1.0 - exp(-pow(uFog * vDepth, 2.0)); gl_FragColor = vec4(vec3(1.0, 0.78, 0.55) * a * 0.7 * (1.0 - fog), 1.0); }`,
  })));
}

// ---------- ポストエフェクト ----------
const composer = new EffectComposer(renderer);
composer.setPixelRatio(1);
composer.setSize(W, H);
composer.addPass(new RenderPass(scene, camera));
const bloom = new UnrealBloomPass(new THREE.Vector2(W, H), 0.55, 0.35, 0.28);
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
      gl_FragColor = vec4(c + vec3(1.0, 0.45, 0.08) * line * 0.35, 1.0);
    }`,
});
composer.addPass(glitch);
composer.addPass(new OutputPass());

// ---------- ミニマップ ----------
const mm = document.getElementById('mm');
const MM_SCALE = 3; // 地形グリッド3点 = 1px
mm.width = Math.floor(meta.w / MM_SCALE); mm.height = Math.floor(meta.h / MM_SCALE);
const mmCtx = mm.getContext('2d');
const mmBase = (() => {
  const img = mmCtx.createImageData(mm.width, mm.height);
  for (let j = 0; j < mm.height; j++) for (let i = 0; i < mm.width; i++) {
    const e = hm[(j * MM_SCALE) * meta.w + i * MM_SCALE] * meta.scale, k = (j * mm.width + i) * 4;
    if (e <= SEA) { img.data.set([6, 5, 4, 235], k); continue; }
    const c = Math.min(1, e / 400), band = Math.abs((e % 50) - 25) < 2.5 ? 60 : 0;
    img.data.set([14 + c * 90 + band, 6 + c * 34 + band * 0.45, 2 + band * 0.1, 235], k);
  }
  return img;
})();
const toMM = (x, z) => [(x - meta.x0) / meta.res / MM_SCALE, (z - meta.z0) / meta.res / MM_SCALE];
function drawMinimap(t) {
  mmCtx.putImageData(mmBase, 0, 0);
  for (const p of Object.values(poiLocal)) {
    const [mx, my] = toMM(p.x, p.z);
    mmCtx.fillStyle = '#ffffff'; mmCtx.fillRect(mx - 1.5, my - 1.5, 3, 3);
  }
  const dir = new THREE.Vector3(); camera.getWorldDirection(dir);
  const [cx, cy] = toMM(camera.position.x, camera.position.z);
  const ang = Math.atan2(dir.z, dir.x), fov = 0.55;
  mmCtx.fillStyle = 'rgba(255,140,26,0.22)';
  mmCtx.beginPath(); mmCtx.moveTo(cx, cy);
  mmCtx.arc(cx, cy, 70, ang - fov, ang + fov); mmCtx.closePath(); mmCtx.fill();
  mmCtx.fillStyle = '#ff8c1a'; mmCtx.beginPath(); mmCtx.arc(cx, cy, 3, 0, Math.PI * 2); mmCtx.fill();
  if (Math.floor(t * 2) % 2 === 0) { mmCtx.strokeStyle = '#ff8c1a'; mmCtx.beginPath(); mmCtx.arc(cx, cy, 6, 0, Math.PI * 2); mmCtx.stroke(); }
}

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
    <line x1="20" y1="105" x2="310" y2="105" stroke="rgba(255,140,26,.4)"/>
    <polyline points="20,105 ${pts} ${X(n - 1).toFixed(1)},105" fill="rgba(255,140,26,.2)" stroke="#ff8c1a" stroke-width="1.5"/>
    ${n > peakI ? `<circle cx="${X(peakI)}" cy="${Y(max)}" r="3" fill="#ffffff"/><text x="${Math.min(X(peakI) + 6, 250)}" y="${Y(max) + 3}">MAX ${max.toFixed(0)}m</text>` : ''}
    <text x="20" y="117">S  SHORE</text><text x="250" y="117">N +${(len / 1000).toFixed(1)}km</text>`;
}

// ---------- 地点マーカー ----------
const markerEl = document.getElementById('markers');
const markerNodes = {};
for (const [k, p] of Object.entries(poiLocal)) {
  const el = document.createElement('div');
  el.className = 'marker';
  const ll = `${p.lat.toFixed(4)}N ${p.lon.toFixed(4)}E  EL ${p.y.toFixed(1)}m`;
  el.innerHTML = `<div class="box"></div><div class="leader"></div><div class="label"><div class="e">TARGET // ${p.en}</div><div class="n">${p.name}</div><div class="c">${ll}</div></div>`;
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
    const size = (26 + 90 * (1 - s.lock)) * U;
    const box = el.querySelector('.box');
    box.style.width = box.style.height = size + 'px';
    box.style.transform = `translate(-50%, -50%) rotate(${(1 - s.lock) * 45}deg)`;
    const lx = 70 * U, ly = -70 * U;
    const leader = el.querySelector('.leader');
    leader.style.width = Math.hypot(lx, ly) * s.lock + 'px';
    leader.style.transform = `rotate(${Math.atan2(ly, lx)}rad)`;
    const label = el.querySelector('.label');
    label.style.left = lx + 6 * U + 'px'; label.style.top = ly - 40 * U + 'px';
    label.style.opacity = Math.max(0, s.lock * 1.4 - 0.4);
    const full = label.querySelector('.n');
    full.textContent = p.name.slice(0, Math.ceil(p.name.length * Math.min(1, s.lock * 1.5)));
  }
}

// ---------- HUD ----------
const $ = (id) => document.getElementById(id);
const pad = (n, d = 2) => String(Math.floor(n)).padStart(d, '0');
function updateHud(t) {
  $('clock').textContent = `T+00:${pad(t / 60)}:${pad(t % 60)}.${pad((t % 1) * 100)}`;
  document.querySelector('.rec .dot').style.opacity = Math.floor(t * 1.5) % 2 ? 0.2 : 1;
  const ll = toLonLat(camera.position.x, camera.position.z);
  $('lat').textContent = `${ll.lat.toFixed(5)}°N`;
  $('lon').textContent = `${ll.lon.toFixed(5)}°E`;
  $('alt').textContent = `${camera.position.y.toFixed(0).padStart(4, '0')} m`;
  const dir = new THREE.Vector3(); camera.getWorldDirection(dir);
  const hdg = ((Math.atan2(dir.x, -dir.z) * 180) / Math.PI + 360) % 360;
  $('hdg').textContent = `${hdg.toFixed(1).padStart(5, '0')}°`;
  $('altbar').style.width = Math.min(100, (camera.position.y / 1000) * 100) + '%';

  let ph = PHASES[0];
  for (const p of PHASES) if (t >= p.t) ph = p;
  const lt = t - ph.t;
  $('phase-no').textContent = `PHASE ${pad(ph.no)} // ${ph.code}`;
  $('phase-title').textContent = ph.title.slice(0, Math.floor(lt * TYPE_RATE.title));
  $('phase-body').textContent = ph.body.slice(0, Math.max(0, Math.floor((lt - TYPE_RATE.bodyDelay) * TYPE_RATE.body)));
  // 地上走査中の照準と警告
  const g = groundAt(t);
  $('reticle').style.opacity = g;
  $('reticle').style.transform = `translate(-50%, -50%) scale(${1.25 - 0.25 * g})`;
  $('lowalt').style.opacity = g * (Math.floor(t * 3) % 2 ? 0.35 : 1);
  $('phase').style.opacity = ph.no === 0 ? 0 : Math.min(1, lt * 4);

  const intro = introAt(t);
  $('intro').style.opacity = intro;
  $('intro').style.letterSpacing = `${(1 - intro) * 0.2}em`;
  const prof = profileAt(t);
  $('profile').style.opacity = prof.a;
  drawProfile(prof.prog);
  drawMinimap(t);
}

// ---------- 1コマ描画 ----------
function renderAt(t) {
  t = Math.max(0, Math.min(DURATION, t));
  const cam = cameraAt(t);
  const ground = Math.max(0, elevation(cam.pos.x, cam.pos.z));
  cam.pos.y = Math.max(cam.pos.y, ground + 3);
  camera.near = Math.min(5, Math.max(0.3, (cam.pos.y - ground) / 25));
  camera.position.copy(cam.pos);
  camera.lookAt(cam.target);
  camera.fov = cam.fov; camera.updateProjectionMatrix();
  shared.uTime.value = t;
  shared.uPhoto.value = photoAt(t);
  shared.uGround.value = groundAt(t);
  const real = realAt(t);
  shared.uReal.value = real;
  bloom.strength = 0.55 * (1 - 0.8 * real);
  glitch.uniforms.uGlitch.value = glitchAt(t);
  glitch.uniforms.uSeed.value = Math.floor(t * 30) % 97;
  document.getElementById('realtag').style.opacity = real > 0.5 ? 1 : 0;
  const f = focusAt(t, poiLocal);
  shared.uFocus.value.set(f.x, f.r, f.z); shared.uFocusAmt.value = f.a;
  const s = scanAt(t, poiLocal);
  shared.uScan.value.set(s.x, s.z, s.r, s.a);
  composer.render();
  updateHud(t);
  updateMarkers(t);
}

// 字形の先読み（日本語フォントは文字ごとに分割読込のため）
document.getElementById('glyphs').textContent =
  PHASES.map((p) => p.title + p.body).join('') + Object.values(POIS).map((p) => p.name).join('') + document.querySelector('.hud').textContent;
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
