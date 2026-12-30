// 台本の時刻（秒）。絵（scenes.mjs）と音（apu.mjs）の両方がここを見る
export const FPS = 60;
export const T = {
  title: 0, press: 2.55, field: 3.2, menu: 6.7, pick: 7.85, town: 10.5, pop: 10.75, street: 14.2, arcade: 18.2, queue: 22.3,
  enc: 25.4, champ: 26.1, attack: 27.3, meshi: 28.0, growl: 33.3, warn: 34.4, boss: 36.0, bossTalk: 37.2, peer: 39.0, reply: 40.9,
  confuse: 45.05, flee: 46.5, join: 47.5, result: 50.2, glitch: 52.6, off: 53.35, end: 54.6,
};
export const DURATION = T.end;

// セリフ：[声のファイル, 始まり, 字幕を [声の中の秒, 文字] で区切ったもの, 顔]
export const LINES = [
  { no: 1, file: 'short/1', t: 8.05, dur: 2.30, mood: 'normal', parts: [[0, 'ちゃんぽん？\n'], [0.94, 'へー、そうなんだ。']] },
  { no: 2, file: 'short/2', t: 11.55, dur: 2.45, mood: 'flat', parts: [[0.1, 'っていうか、\n'], [1.12, 'ちゃんぽんや おおくない？']] },
  { no: 3, file: '3', t: 14.3, dur: 3.76, mood: 'normal', parts: [[0, 'ちょっと よりみち。\n'], [1.47, 'ちゃんぽんやなのに、\n'], [3.0, 'ロンドン。']] },
  { no: 4, file: '4', t: 18.6, dur: 3.05, mood: 'normal', parts: [[0, 'アーケード、はいるよ。\n'], [1.45, '……いいにおい しそう。']] },
  { no: 5, file: '5', t: 22.7, dur: 2.57, mood: 'wow', parts: [[0, 'ここか。\n'], [1.38, '……うわ、もう ならんでる。']] },
  { no: 6, file: '6', t: 28.65, dur: 4.54, mood: 'wow', parts: [[0, 'ちゃんぽんに、\nやきめしつき。\n'], [3.17, '……はんそくでしょ。']] },
  { no: 7, file: '7', t: 40.95, dur: 4.03, mood: 'angry', parts: [[0, '……はあ？\n'], [0.84, 'してるし。\n'], [1.78, 'ちゃんぽんの ちょうさ。']] },
  { no: 8, file: '8', t: 47.75, dur: 2.13, mood: 'normal', parts: [[0, 'つづきは たべてから。\n'], [1.5, 'ならんでくる。']] },
];
// システムの文章（1文字ずつピピピと出る）：[場面, 始まり, 文字/秒, 文]
export const MSGS = {
  quest: { t: 3.5, cps: 22, s: 'にんむ： えひめけん やわたはましを\nちょうさせよ！\nついでに おいしいものも さがせ。' },
  champ: { t: 26.4, cps: 24, s: 'ちゃんぽんが あらわれた！' },
  attack: { t: 27.35, cps: 30, s: 'ちゃんぽんの こうげき！\nやきめしが ついてきた！' },
  growl: { t: 33.3, cps: 30, s: 'ハッカーは はらが へった！\nくうふくが 100％に なった！' },
  warn: { t: 34.75, cps: 24, s: 'ぎょうむがい けんさくを けんち！\nかちょうに つうほうしました。' },
  boss: { t: 36.2, cps: 26, s: 'かちょうが あらわれた！' },
  bossTalk: { t: 37.25, cps: 16, s: 'かちょう「ちゃんと しごと してる？' },
  peer: { t: 39.05, cps: 30, s: 'どうりょう「けんさくログ、\nぜんいんに みえてるぞ。\nあと おれのぶんも。' },
  confuse: { t: 45.1, cps: 26, s: 'かちょうは こんらんした！' },
  flee: { t: 46.55, cps: 26, s: 'ハッカーは しごとから\nにげだした！' },
  result: { t: 50.25, cps: 24, s: 'やわたはまの ちょうさ：\nみかんりょう' },
};
export const MOVES = [7.0, 7.25, 7.5];           // メニューのカーソルが動く時刻
export const JUMPS = [[18.75, 0.62, 46], [19.75, 0.62, 46], [20.75, 0.62, 46]]; // 横スクロールのジャンプ [時刻, 長さ, 高さ]
export const MIKANS = JUMPS.flatMap(([t, d]) => [0.3, 0.5, 0.7].map((p) => t + d * p));
export const SHOPS = 27;
export const popTime = (i) => T.pop + i * 0.062;
export const HITS = [27.45, 28.05, 31.9];        // 画面がゆれる攻撃
export const MEOW = T.off + 0.35;                // 縦長版だけ：電源が切れたあとの猫
