// 台本の時刻（秒）。絵（scenes.mjs）と音（apu.mjs）の両方がここを見る
export const FPS = 60;
export const T = {
  title: 0, press: 2.55, field: 3.2, menu: 6.7, pick: 7.85, town: 10.5, pop: 10.75, street: 14.2, arcade: 18.2, queue: 22.3,
  enc: 25.4, champ: 26.1, attack: 27.3, meshi: 30.1, growl: 33.3, warn: 34.4, boss: 36.0, bossTalk: 37.2, peer: 39.0, reply: 40.9,
  confuse: 45.05, flee: 46.5, join: 47.5, result: 50.2, glitch: 52.6, off: 53.35, end: 53.9,
};
export const DURATION = T.end;

// セリフ：[声のファイル, 始まり, 字幕を [声の中の秒, 文字] で区切ったもの, 顔]。1行9文字まで・3行まで。\f で窓を消して次のページ
export const LINES = [
  { no: 1, file: 'short/1', t: 8.05, dur: 2.30, mood: 'normal', parts: [[0, 'ちゃんぽん？\n'], [0.94, 'へー、そうなんだ。']] },
  { no: 2, file: 'short/2', t: 11.55, dur: 2.45, mood: 'flat', parts: [[0.1, 'っていうか、\n'], [1.12, 'ちゃんぽんや\nおおくない？']] },
  { no: 3, file: '3', t: 14.3, dur: 3.76, mood: 'normal', parts: [[0, 'ちょっと\nよりみち。'], [1.47, '\fちゃんぽんや\nなのに、\n'], [3.0, 'ロンドン。']] },
  { no: 4, file: '4', t: 18.6, dur: 3.05, mood: 'normal', parts: [[0, 'アーケード、\nはいるよ。'], [1.45, '\f……いいにおい\nしそう。']] },
  { no: 5, file: '5', t: 22.7, dur: 2.57, mood: 'wow', parts: [[0, 'ここか。'], [1.38, '\f……うわ、\nもう ならんでる。']] },
  { no: 6, file: '6', t: 28.65, dur: 4.54, mood: 'wow', parts: [[0, 'ちゃんぽんに、\nやきめしつき。'], [3.17, '\f……はんそく\nでしょ。']] },
  { no: 7, file: '7', t: 40.95, dur: 4.03, mood: 'angry', parts: [[0, '……はあ？\n'], [0.84, 'してるし。'], [1.78, '\fちゃんぽんの\nちょうさ。']] },
  { no: 8, file: '8', t: 47.75, dur: 2.13, mood: 'normal', parts: [[0, 'つづきは\nたべてから。'], [1.5, '\fならんでくる。']] },
];
// システムの文章（1文字ずつピピピと出る）：pages = [始まり, 文]、cps = 1秒の文字数、who = 窓の見出し。1行11文字まで・3行まで
export const MSGS = {
  quest: { cps: 20, who: 'にんむ', pages: [[3.5, 'えひめけん\nやわたはましを\nちょうさせよ！'], [5.15, 'ついでに\nおいしいものも\nさがせ。']] },
  champ: { cps: 24, pages: [[26.4, 'ちゃんぽんが\nあらわれた！']] },
  attack: { cps: 30, pages: [[27.35, 'ちゃんぽんの\nこうげき！']] },
  growl: { cps: 30, pages: [[33.3, 'ハッカーは\nはらが へった！']] },
  warn: { cps: 34, pages: [[34.45, 'ぎょうむがい\nけんさくを\nけんち！'], [35.35, 'かちょうに\nつうほう！']] },
  boss: { cps: 26, pages: [[36.2, 'かちょうが\nあらわれた！']] },
  bossTalk: { cps: 15, who: 'かちょう', pages: [[37.25, 'ちゃんと\nしごと してる？']] },
  peer: { cps: 30, who: 'どうりょう', pages: [[39.05, 'けんさくログ\nみんなに\nみえてるぞ。'], [40.0, 'おれのぶんも。']] },
  confuse: { cps: 26, pages: [[45.1, 'かちょうは\nこんらんした！']] },
  flee: { cps: 26, pages: [[46.55, 'しごとから\nにげだした！']] },
  result: { cps: 22, pages: [[50.25, 'やわたはまの\nちょうさ：\nみかんりょう']] },
};
export const MOVES = [7.0, 7.25, 7.5];           // メニューのカーソルが動く時刻
export const JUMPS = [[18.75, 0.62, 46], [19.75, 0.62, 46], [20.75, 0.62, 46]]; // 横スクロールのジャンプ [時刻, 長さ, 高さ]
export const MIKANS = JUMPS.flatMap(([t, d]) => [0.3, 0.5, 0.7].map((p) => t + d * p));
export const SHOPS = 27;
export const popTime = (i) => T.pop + i * 0.062;
export const HITS = [27.45, 31.9];              // 画面がゆれる攻撃
