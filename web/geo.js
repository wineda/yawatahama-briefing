// 座標の共通定義（Node と ブラウザの両方から使う）
// 座標は国土地理院「地名検索」(msearch.gsi.go.jp) で取得した値。

export const BBOX = { west: 132.392, east: 132.442, south: 33.440, north: 33.480 };
export const ORIGIN = { lon: 132.42337, lat: 33.46288 }; // 八幡浜市役所

const M_PER_DEG_LAT = 110574;
const M_PER_DEG_LON = 111320 * Math.cos((ORIGIN.lat * Math.PI) / 180);

// three.js 座標: x=東, z=南(北がマイナス), y=上
export const toLocal = (lon, lat) => ({ x: (lon - ORIGIN.lon) * M_PER_DEG_LON, z: -(lat - ORIGIN.lat) * M_PER_DEG_LAT });
export const toLonLat = (x, z) => ({ lon: ORIGIN.lon + x / M_PER_DEG_LON, lat: ORIGIN.lat - z / M_PER_DEG_LAT });

export const POIS = {
  port:    { name: '八幡浜港',            en: 'YAWATAHAMA PORT',     lon: 132.409184, lat: 33.454905 },
  minatto: { name: '道の駅 八幡浜みなっと', en: 'MICHI-NO-EKI MINATTO', lon: 132.418270, lat: 33.458238 },
  shinmachi: { name: '新町',              en: 'SHINMACHI DISTRICT',  lon: 132.424301, lat: 33.458153 },
  cityhall: { name: '八幡浜市役所',        en: 'CITY HALL',           lon: 132.423368, lat: 33.462882 },
  mukainada: { name: '向灘',              en: 'MUKAINADA TERRACES',  lon: 132.411072, lat: 33.463531 },
};
