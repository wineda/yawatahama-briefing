// 演出の台本（物語の時間で書く）。実際の動画の時間への変換は timeline.js が行う。
// Node（効果音生成）からも読み込むため、three.js 以外に依存しないこと。
import * as THREE from 'three';
import { SHORT } from './cut.js';

export const DURATION = 37;

// テロップ。{B} は建物の棟数に置き換わる
export const PHASES = [
  { t: 0, no: 0, code: 'INIT', title: '', body: '', line: '' },
  { t: 3.5, no: 1, code: 'APPROACH', title: '任務：八幡浜港 周辺調査', body: '宇和海より湾へ進入。地形：国土地理院 5mメッシュ標高', line: '八幡浜港の調査ね。……その前にお腹すいた。', say: 'やわたはまこうのちょうさね。そのまえに、おなかすいた。' },
  { t: 7.5, no: 2, code: 'PORT', title: '八幡浜港・道の駅 八幡浜みなっと', body: '港湾施設 確認完了。周辺に飲食店が集中', line: '港は……まぁいいや。っていうか、ちゃんぽん屋多くない？', say: 'みなとは…まあいいや。っていうか、ちゃんぽんやおおくない？' },
  { t: 11.6, no: 3, code: 'CITY', title: '市役所を目標に降下　※任務範囲外', body: '市役所から南へ、新町アーケードへ進入。解析範囲内の建物 {B} 棟', line: 'ちょっと寄り道。ちゃんぽん屋なのに、ロンドン。', say: 'ちょっとよりみち。ちゃんぽんやなのに、ロンドン。' },
  { t: 14.6, no: 4, code: 'GROUND', title: '地上走査 ― 新町アーケードへ', body: '目線 2.5m。商店街のアーケードを進む', line: 'アーケード、入るよ。……いい匂いしそう。', say: 'アーケード、はいるよ。いいにおいしそう。' },
  { t: 19.2, no: 5, code: 'TARGET', title: '目標照合 ― お食事処 ロンドン　※任務範囲外', body: '新町の老舗。SNS 投稿画像と照合', line: 'ここか。……うわ、もう並んでる。', say: 'ここか。うわ、もうならんでる。' },
  { t: 23.6, no: 6, code: 'MENU', title: 'メニュー解析', body: 'ちゃんぽん＋焼き飯　野菜たっぷり・透き通ったスープ', line: 'ちゃんぽんに、焼き飯つき。……反則でしょ。', say: 'ちゃんぽんに、やきめしつき。はんそくでしょ。' },
  { t: 28.9, no: 7, code: 'OVERLOAD', title: '警告：空腹度 限界', body: '業務外検索を検知 ／ 課長に自動通知', line: '……はあ？　してるし。ちゃんぽんの調査。', say: 'はあ？　してるし。ちゃんぽんのちょうさ。' },
  { t: 33.3, no: 8, code: 'ABORT', title: 'ブリーフィング中断', body: 'オペレーター離席 ／ 港湾調査：未完了', line: '続きは食べてから。並んでくる。', say: 'つづきはたべてから。ならんでくる。' },
];

const clamp01 = (x) => Math.min(1, Math.max(0, x));
const smooth = (x) => { x = clamp01(x); return x * x * (3 - 2 * x); };
const ramp = (t, a, b) => smooth((t - a) / (b - a));
const window_ = (t, a, b, fade = 0.4) => Math.min(ramp(t, a, a + fade), 1 - ramp(t, b - fade, b));

// ---------- 地上ルート ----------
// 市役所の南の交差点から、まっすぐ南へ延びる通り（建物データから計測）→ 南北アーケードに入り、ロンドンの店先へ
export const ROUTE = [
  [-5, 55], [40, 55], [77.5, 60], [78, 200], [78.4, 330], [78.6, 426], [79.5, 455], [82, 475], [83.5, 490], [85.2, 510.5],
];
export const GROUND_T0 = 14.6;   // 通りの上を低く飛び始める時刻
export const GROUND_T1 = 19.2;   // 店先で止まる時刻
const EYE = 3.4;                 // 店先での目の高さ（地面 約1.7m ＋ 1.7m。提供写真と同じ目線）
// ロンドン（新町1丁目、南北アーケードの東側）。店先と行列は、北から南を向いて左手（東側）に見える
const LONDON = [102, 518];
const SHOP_VIEW = [89.6, EYE - 0.4, 548]; // 店先で見る方向（アーケードの奥、行列の先）

// カメラのキーフレーム [時刻, 位置(x,y,z), 注視点(x,y,z), 画角]
const KEYS = [
  [0,    [-2800, 650, 1400], [-600, 0, 300], 42],
  [3.5,  [-2500, 500, 1250], [-900, 0, 500], 42],
  [7.5,  [-1900, 260, 1050], [-900, 10, 700], 40],
  [10,   [-1150, 170, 900],  [-474, 10, 513], 38],
  [11.6, [-420, 170, 420],   [0, 10, 0], 40],          // 市役所を目指す
  [12.7, [-120, 80, 120],    [0, 14, 0], 44],          // 市役所に向かって降下
  [13.5, [5, 46, 40],        [60, 10, 110], 50],       // 市役所の南側をかすめて南へ向きを変える
  [14.1, [55, 32, 56],       [78, 8, 220], 54],
  [GROUND_T0, [77.5, 24, 120], [78, 8, 330], 56],      // 南へ延びる通りの上
  [15.4, [78, 16, 280],      [79, 6, 470], 58],
  [16.0, [78.4, 7.0, 385],   [80, 3.8, 500], 60],        // アーケードの入口へ降りる
  [16.5, [78.7, 4.4, 432],   [82, 3.8, 520], 62],      // アーケードの中
  [17.4, [81.2, 4.2, 472],   [86, 3.6, 545], 62],
  [18.3, [84.0, 3.8, 501],   [89, 3.2, 548], 60],      // 速度を落として店先へ
  [GROUND_T1, [85.2, EYE, 510.5], SHOP_VIEW, 58],     // 店先で止まる（提供写真と同じ向き：行列が左手前から奥へ）
  [23.0, [85.4, EYE, 512.5], SHOP_VIEW, 56],
  [27.6, [85.7, EYE, 515], SHOP_VIEW, 50],             // ゆっくり寄る
  [29.6, [70, 48, 566], [LONDON[0], 3, LONDON[1]], 56], // いらついて上昇
  [31.8, [10, 150, 680],     [LONDON[0], 0, LONDON[1]], 48],
  [33.8, [-170, 360, 880],   [LONDON[0], 0, LONDON[1]], 44],
  [37,   [-330, 640, 1130],  [LONDON[0], 0, LONDON[1]], 44],
];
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
  { a: 11.6, b: 14.2, poi: 'cityhall', r: 90 },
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
export const SCANS = [[3.6, 'cityhall', 420], [7.6, 'minatto', 420], [11.7, 'cityhall', 300], [29.3, 'london', 260]];
export function scanAt(t, P) {
  for (const [t0, k, speed] of SCANS) if (t >= t0 && t < t0 + 3) {
    const lt = t - t0, p = k === 'street' ? { x: -31, z: 560 } : P[k];
    return { x: p.x, z: p.z, r: lt * speed, a: 1 - smooth(lt / 3) };
  }
  return { x: 0, z: 0, r: 0, a: 0 };
}

// 地点マーカーの表示期間
export const MARKERS = {
  minatto: [8.5, 11.6], cityhall: [11.7, 14.0], shinmachi: [14.4, 16.4],
  london: [29.0, 37],   // 店先では四角のフォーカス枠（shopFocusAt）を使う
};
// 店先に当てる四角いフォーカス枠（店に着いてから、上昇するまで）
export const SHOP_FOCUS = [18.9, 27.6];
export function shopFocusAt(t) {
  const [a, b] = SHOP_FOCUS;
  return { a: window_(t, a, b, 0.3), lock: ramp(t, a, a + 0.7) };
}
export function markersAt(t) {
  const out = {};
  for (const [k, [a, b]] of Object.entries(MARKERS)) out[k] = { a: window_(t, a, b, 0.3), lock: ramp(t, a, a + 0.9) };
  return out;
}

// 一瞬だけ「本物の航空写真」に切り替わる（上空の場面）[開始時刻, 長さ]
export const REAL_FLASHES = [[9.2, 0.75], [12.9, 0.6]];
// 写真（data/spots/<img>.jpg）へ一瞬だけ画面全体を切り替える [開始時刻, 長さ, 地点, 画像名, 見出し, 補足]
export const RECONS = [
  [24.5, SHORT ? 2.4 : 1.2, 'london', 'london_dish', 'ちゃんぽん ＋ 焼き飯', 'MENU MATCH ／ SNS 投稿画像'],
];
// いらだちで画面が乱れる瞬間
export const IRRITATE = [28.05, 28.6, 30.655, 32.2];
// 「業務外検索を検知」の警告エラー画面 [出る時刻, 消える時刻]（消える瞬間＝「してるし」で課長の連絡ごと払いのける）
// 赤外線カメラの「校正」：数秒に1回、映像が一瞬止まってカチッと鳴る（本物の赤外線カメラの動き）
export const NUC = [22.4, 26.6];
export const ALERT = [28.0, 30.655]; // 消えるのは「してるし」の声に合わせる（動画で約33.75秒）
// 警告が課長に告げ口する：notify＝「課長に通知しました」が出る時刻、msg＝課長から連絡が届く時刻（声なし・文字だけ）
// セリフ7番（PHASES の 28.9）は、連絡を読んでから言い返す
// 課長からの連絡：最初の1通のあと、課長と同僚のチャットが間隔を詰めて畳みかける（more：[時刻, 文面, 送り主]）
// 警告が消える（ALERT の終わり＝「してるし」）までに全部届く
export const BOSS = { notify: 28.3, msg: 28.55, name: '課長', peer: '同僚', text: 'ちゃんと仕事してる？',
  // 読ませたい通（4つ目の true）は大きめにして、次の通まで間を空ける。ほかは短い間隔で畳みかける
  more: [[28.750, 'なにやってんだよ笑', 'peer'], [28.935, '港の報告は？', 'boss'], [29.153, '検索ログ、全員に見えてるぞ', 'peer', true], [29.629, 'いまどこ？', 'boss'],
    [29.758, '課長キレてるって', 'peer'], [29.863, '位置情報、新町になってるけど', 'boss'], [29.953, 'ロンドンなら俺の分も', 'peer'], [30.026, '既読ついてるよね？', 'boss'], [30.119, '……ちゃんぽん？', 'boss', true]] };
export const bossAt = (t) => ({ notified: t >= BOSS.notify, on: t >= BOSS.msg });
export function alertAt(t) {
  const [a, b] = ALERT;
  if (t < a || t > b + 0.35) return { a: 0, p: 0, out: 0 };
  return { a: 1, p: t - a, out: clamp01((t - b) / 0.35) };
}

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
  h += 12 * ramp(t, THERMAL[0][0], THERMAL[0][0] + 0.6) + 14 * ramp(t, RECONS[0][0], RECONS[0][0] + 0.6);
  return Math.min(100, Math.max(h, 100 * ramp(t, 27.8, 28.3)));
}

export const introAt = (t) => (SHORT ? 0 : window_(t, 0.3, 3.4, 0.6)); // ショート版は冒頭のプロンプトがタイトル代わり
export const profileAt = () => ({ a: 0, prog: 0 }); // 断面図は今回使わない

// テロップの文字送りの速さ（文字/秒）。効果音のタイプ音もこれに合わせる
export const TYPE_RATE = { title: 22, body: 30, bodyDelay: 0.4, line: 14, lineDelay: 0.2 };
// 地上ルートの点線（オレンジ）を見せる時間
export const routeLineAt = (t) => window_(t, 11.8, 20.5, 0.6);

// 効果音のきっかけ
export const CUES = { descend: 12.4, groundStart: GROUND_T0, groundEnd: GROUND_T1, rise: GROUND_END, growls: [27.8, 36.25], end: 33.3, kickEnd: 33.3, alert: ALERT[0], dismiss: ALERT[1], notify: BOSS.notify, boss: BOSS.msg, nuc: NUC, bossMore: BOSS.more.filter((m) => m[2] === 'boss').map((m) => m[0]), peerMore: BOSS.more.filter((m) => m[2] === 'peer').map((m) => m[0]) };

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
  [20.1, 21.0, 'IR', '店先の熱源'],
  [23.7, 24.5, 'SNS', '料理の写真'],
];

// サーモグラフィ表示に切り替える時間 [開始, 終了]（行列の人の熱、店から立ちのぼる湯気）
export const THERMAL = [[20.1, 28.6]]; // ちゃんぽんの写真の前後もサーモグラフィのまま。警告（28.0）が出てからグレーに戻る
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
  [89.7, 521.6], [89.3, 523.3], [90.1, 524.9], [89.8, 526.8], [90.6, 528.6], [90.2, 530.4], [90.8, 532.1], [90.4, 533.9],
];
export const STEAM = [88.6, 519.6]; // 店の入口（アーケード側）

// ---------- ショート版（?cut=short）：約30秒。声は今の8本から切り出して使う（data/voice/short） ----------
// 冒頭は AI にプロンプトを打ち込むところから（動画の秒。この間、物語の時間は止まっている）
export const PROMPT = { len: 2.8, lines: [['愛媛県八幡浜市を調査して。', 0.35, 1.05], ['ついでに、美味しいものも。', 1.2, 2.0]], enter: 2.3 };
// プロンプトの答え：八幡浜の美味しいものの候補が地図の上に出る → ちゃんぽんが選ばれる → 町中のちゃんぽんの検索ヒットが光る（動画の秒）
export const CANDS = {
  items: [ // [名前, 英字, 一致率, 地点, 地点からのずれ x, z, 出る時刻]
    ['八幡浜ちゃんぽん', 'YAWATAHAMA CHAMPON', 98, 'shinmachi', 0, 0, 2.95],
    ['じゃこカツ・じゃこ天', 'JAKO-KATSU', 91, 'minatto', 0, 0, 3.25],
    ['みかん（真穴・日の丸）', 'MIKAN', 88, 'mukainada', 0, 0, 3.55],
    ['太刀魚の巻き焼き', 'TACHIUO MAKIYAKI', 72, 'minatto', -160, 140, 3.85],
  ],
  pick: 4.25,           // ちゃんぽんが選ばれる（ほかは暗くなる）
  end: 6.4,             // 候補が消える
  hits: [6.7, 9.3],     // 町中のちゃんぽんの検索ヒットが光る（演出。実際の店の位置ではない）
};
if (SHORT) {
  // 任務は「愛媛県八幡浜市の調査」。港の調査と言っている1番の声は使わない
  const L = { 1: 'ちゃんぽん？　へー、そうなんだ。', 2: 'っていうか、ちゃんぽん屋多くない？', 3: 'ちょっと寄り道。', 5: 'うわ、もう並んでる。', 6: '……反則でしょ。' };
  const T = { 5: 19.9, 6: 24.4 };
  for (const p of PHASES) { if (L[p.no] !== undefined) p.line = L[p.no]; if (T[p.no]) p.t = T[p.no]; }
  PHASES.find((p) => p.no === 1).say = 'ちゃんぽん？　へー、そうなんだ。';
  PHASES.find((p) => p.no === 1).title = '任務：愛媛県八幡浜市 調査';
  PHASES.find((p) => p.no === 8).body = 'オペレーター離席 ／ 八幡浜市 調査：未完了';
  BOSS.more.find((m) => m[1] === '港の報告は？')[1] = '調査の報告は？';
  Object.assign(CUES, { growls: [27.8] });
  FOCUS.splice(FOCUS.findIndex((f) => f.poi === 'minatto'), 1); // 港の建物をオレンジにしない（ちゃんぽん店の光と紛れるため）
}
