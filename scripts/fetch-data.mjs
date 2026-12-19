// 国土地理院のタイルから、八幡浜市中心部の「地形」「建物」「道路」データを作る。
// 出典：国土地理院（標高タイル dem5a / dem10b、地理院地図Vector experimental_bvmap）
//
//   node scripts/fetch-data.mjs
//
// 出力: data/terrain.json + data/terrain.bin, data/buildings.json, data/roads.json,
//       data/photo_base.jpg, data/photo_detail.jpg, data/photo.json（航空写真 seamlessphoto）
import fs from 'node:fs/promises';
import path from 'node:path';
import { PNG } from 'pngjs';
import Pbf from 'pbf';
import { VectorTile } from '@mapbox/vector-tile';
import jpeg from 'jpeg-js';
import { BBOX, DETAIL_BBOX, ORIGIN, toLocal, toLonLat } from '../web/geo.js';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const CACHE = path.join(ROOT, 'data', 'cache');
const OUT = path.join(ROOT, 'data');
const GRID_RES = 8; // 地形メッシュの間隔[m]

// ---------- タイル計算 ----------
const lon2tx = (lon, z) => ((lon + 180) / 360) * 2 ** z;
const lat2ty = (lat, z) => {
  const r = (lat * Math.PI) / 180;
  return ((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * 2 ** z;
};
function tileRange(z, box = BBOX) {
  return {
    x0: Math.floor(lon2tx(box.west, z)), x1: Math.floor(lon2tx(box.east, z)),
    y0: Math.floor(lat2ty(box.north, z)), y1: Math.floor(lat2ty(box.south, z)),
  };
}

async function fetchCached(url, file) {
  const p = path.join(CACHE, file);
  try { return await fs.readFile(p); } catch {}
  for (let i = 0; i < 4; i++) {
    const res = await fetch(url);
    if (res.status === 404) return null; // データ無し（海など）
    if (res.ok) {
      const buf = Buffer.from(await res.arrayBuffer());
      await fs.mkdir(path.dirname(p), { recursive: true });
      await fs.writeFile(p, buf);
      return buf;
    }
    await new Promise((r) => setTimeout(r, 1000 * 2 ** i));
  }
  throw new Error(`取得失敗: ${url}`);
}

// ---------- 標高 ----------
// 標高PNG: x = R*65536 + G*256 + B, x<2^23 → x*0.01m, x==2^23 → 無効値
async function loadDemLayer(name, z) {
  const { x0, x1, y0, y1 } = tileRange(z);
  const tiles = new Map();
  for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) {
    const buf = await fetchCached(`https://cyberjapandata.gsi.go.jp/xyz/${name}/${z}/${x}/${y}.png`, `${name}/${z}/${x}/${y}.png`);
    if (!buf) continue;
    const png = PNG.sync.read(buf);
    const h = new Float32Array(256 * 256);
    for (let i = 0; i < 256 * 256; i++) {
      const v = png.data[i * 4] * 65536 + png.data[i * 4 + 1] * 256 + png.data[i * 4 + 2];
      h[i] = v === 2 ** 23 ? NaN : v < 2 ** 23 ? v * 0.01 : (v - 2 ** 24) * 0.01;
    }
    tiles.set(`${x}/${y}`, h);
  }
  console.log(`  ${name} z${z}: ${tiles.size} タイル`);
  return (lon, lat) => {
    const fx = lon2tx(lon, z), fy = lat2ty(lat, z);
    const t = tiles.get(`${Math.floor(fx)}/${Math.floor(fy)}`);
    if (!t) return NaN;
    const px = Math.min(255, Math.floor((fx % 1) * 256)), py = Math.min(255, Math.floor((fy % 1) * 256));
    return t[py * 256 + px];
  };
}

async function buildTerrain() {
  console.log('地形データ取得中…');
  const dem5a = await loadDemLayer('dem5a_png', 15);  // 航空レーザ測量 5m
  const dem10 = await loadDemLayer('dem_png', 14);    // 10m（5mが無い場所の補完）
  const a = toLocal(BBOX.west, BBOX.south), b = toLocal(BBOX.east, BBOX.north);
  const w = Math.floor((b.x - a.x) / GRID_RES) + 1, h = Math.floor((a.z - b.z) / GRID_RES) + 1;
  const heights = new Int16Array(w * h); // 0.1m 単位
  let sea = 0;
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    const x = a.x + i * GRID_RES, z = b.z + j * GRID_RES; // j=0 が北
    const { lon, lat } = toLonLat(x, z);
    let e = dem5a(lon, lat);
    if (Number.isNaN(e)) e = dem10(lon, lat);
    if (Number.isNaN(e)) { e = -4; sea++; } // データ無し＝海とみなす
    heights[j * w + i] = Math.round(e * 10);
  }
  await fs.writeFile(path.join(OUT, 'terrain.bin'), Buffer.from(heights.buffer));
  await fs.writeFile(path.join(OUT, 'terrain.json'), JSON.stringify({ w, h, res: GRID_RES, x0: a.x, z0: b.z, scale: 0.1 }));
  console.log(`  地形 ${w}x${h} 点（海 ${Math.round((sea / (w * h)) * 100)}%）`);
}

// ---------- 建物・道路 ----------
// 建物の高さはデータに無いため、種別から推定する（推定値）
const HEIGHT_BY_CODE = { 3101: 7, 3102: 14, 3103: 32, 3111: 4, 3112: 5 };
const hash = (s) => { let h = 2166136261; for (const c of s) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return (h >>> 0) / 4294967296; };

async function buildVectors() {
  console.log('建物・道路データ取得中…');
  const z = 16, { x0, x1, y0, y1 } = tileRange(z);
  const buildings = [], roads = [], seen = new Set();
  const inBox = ([lon, lat]) => lon >= BBOX.west && lon <= BBOX.east && lat >= BBOX.south && lat <= BBOX.north;
  const loc = ([lon, lat]) => { const p = toLocal(lon, lat); return [Math.round(p.x * 10) / 10, Math.round(p.z * 10) / 10]; };
  for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) {
    const buf = await fetchCached(`https://cyberjapandata.gsi.go.jp/xyz/experimental_bvmap/${z}/${x}/${y}.pbf`, `bvmap/${z}/${x}/${y}.pbf`);
    if (!buf) continue;
    const tile = new VectorTile(new Pbf(buf));
    const bl = tile.layers.building;
    for (let i = 0; bl && i < bl.length; i++) {
      const f = bl.feature(i).toGeoJSON(x, y, z);
      const polys = f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.type === 'MultiPolygon' ? f.geometry.coordinates : [];
      for (const poly of polys) {
        const ring = poly[0];
        if (!ring.some(inBox)) continue;
        const key = ring.map((c) => c.map((v) => v.toFixed(6)).join(',')).join(';');
        if (seen.has(key)) continue;
        seen.add(key);
        const code = f.properties.ftCode;
        const base = HEIGHT_BY_CODE[code] ?? 6;
        buildings.push({ p: ring.slice(0, -1).map(loc), h: Math.round(base * (0.75 + hash(key) * 0.6) * 10) / 10, c: code });
      }
    }
    const rl = tile.layers.road;
    for (let i = 0; rl && i < rl.length; i++) {
      const f = rl.feature(i).toGeoJSON(x, y, z);
      const lines = f.geometry.type === 'LineString' ? [f.geometry.coordinates] : f.geometry.type === 'MultiLineString' ? f.geometry.coordinates : [];
      for (const line of lines) if (line.some(inBox)) roads.push({ w: f.properties.rnkWidth ?? 0, p: line.map(loc) });
    }
  }
  await fs.writeFile(path.join(OUT, 'buildings.json'), JSON.stringify(buildings));
  await fs.writeFile(path.join(OUT, 'roads.json'), JSON.stringify(roads));
  console.log(`  建物 ${buildings.length} 棟 / 道路 ${roads.length} 本`);
}

// ---------- 航空写真（シームレス空中写真）を1枚につなぐ ----------
async function buildPhoto(name, z, box) {
  const { x0, x1, y0, y1 } = tileRange(z, box);
  const nx = x1 - x0 + 1, ny = y1 - y0 + 1, W = nx * 256, H = ny * 256;
  const rgba = Buffer.alloc(W * H * 4);
  for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) {
    const buf = await fetchCached(`https://cyberjapandata.gsi.go.jp/xyz/seamlessphoto/${z}/${x}/${y}.jpg`, `photo/${z}/${x}/${y}.jpg`);
    if (!buf) continue;
    const img = jpeg.decode(buf, { useTArray: true });
    for (let r = 0; r < 256; r++) {
      const off = ((y - y0) * 256 + r) * W * 4 + (x - x0) * 256 * 4;
      rgba.set(img.data.subarray(r * 256 * 4, (r + 1) * 256 * 4), off);
    }
  }
  await fs.writeFile(path.join(OUT, `photo_${name}.jpg`), jpeg.encode({ data: rgba, width: W, height: H }, 82).data);
  console.log(`  航空写真 ${name}: z${z} ${nx}x${ny} タイル (${W}x${H}px)`);
  return { z, x0, y0, nx, ny };
}

await fs.mkdir(CACHE, { recursive: true });
console.log(`範囲: ${JSON.stringify(BBOX)} 原点: ${JSON.stringify(ORIGIN)}`);
await buildTerrain();
await buildVectors();
console.log('航空写真取得中…');
const photo = { base: await buildPhoto('base', 16, BBOX), detail: await buildPhoto('detail', 18, DETAIL_BBOX) };
await fs.writeFile(path.join(OUT, 'photo.json'), JSON.stringify(photo));
console.log('完了');
