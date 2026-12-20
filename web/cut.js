// どの版を作るか：'full'（横長・縦長の本編）／'short'（ショート用・約30秒・最後が冒頭につながる）
// ブラウザは URL の ?cut=short、Node（効果音・つかみ）は環境変数 CUT=short で切り替える
export const CUT = (typeof location !== 'undefined' ? new URLSearchParams(location.search).get('cut') : globalThis.process?.env?.CUT) || 'full';
export const SHORT = CUT === 'short';
