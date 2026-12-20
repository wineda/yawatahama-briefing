// ナレーションを Gemini の音声生成（TTS）で作り、data/voice/ に保存する。
//   キー：環境変数 GEMINI_API_KEY（クラウド環境の設定で登録）
//   この環境では Node の fetch をプロキシ経由にするため NODE_USE_ENV_PROXY=1 を付けて実行する
//
// 声のトーンをそろえるため、8本を「1つの台本」として1回の API 呼び出しで読ませ、
// 生成された1本の音声をセリフ間の無音で8つに切り分ける（docs/handoff_voice_consistency.md）。
//
//   使い方：
//     node scripts/make-voice-gemini.mjs --list              … 使える TTS モデルを表示
//     node scripts/make-voice-gemini.mjs --prompt            … TTS に送る台本（感情タグ入り）を表示するだけ
//     node scripts/make-voice-gemini.mjs                     … 8本を作り data/voice/raw/ と data/voice/ に保存
//     node scripts/make-voice-gemini.mjs --takes 3           … 同じ設定で3回作り out/voice_takes/take1〜3/ へ（聞き比べ用）
//     node scripts/make-voice-gemini.mjs --only 3,6          … 指定のセリフだけ作り直して data/voice/ に入れる（ほかはそのまま）
//     node scripts/make-voice-gemini.mjs --extra 'セリフ' --tags '[a],[b]' --out data/voice/extra/1.wav … 台本にないセリフを1本だけ作る
//     node scripts/make-voice-gemini.mjs --process           … API を呼ばず、data/voice/raw/ から後処理だけやり直す
//     node scripts/make-voice-gemini.mjs --sample            … 声の聞き比べ（セリフ7番を声ごとに out/voice_gemini/ へ）
//   オプション：--model <名前>（既定 gemini-3.8-flash-tts）、--voice <声>（既定 Fenrir）
//
// セリフ本文は web/story.js の PHASES[].say（読み用）→ なければ .line を唯一の元にする。
import fs from 'node:fs/promises';
import { execFileSync, spawnSync } from 'node:child_process';
import { PHASES } from '../web/story.js';

const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const has = (k) => process.argv.includes(k);
const MODEL = arg('--model', 'gemini-3.8-flash-tts');
const VOICE = arg('--voice', 'Fenrir');
const API = 'https://generativelanguage.googleapis.com/v1beta';

// ===== 台本 =====

// 読み間違えやすい語は、TTS に渡す前にひらがなへ置き換える
const READING = { '八幡浜港': 'やわたはまこう', '八幡浜': 'やわたはま', '港町': 'みなとまち', '新町': 'しんまち', '一軒': 'いっけん' };
const yomi = (t) => Object.entries(READING).reduce((x, [k, v]) => x.split(k).join(v), t);
const LINES = PHASES.filter((p) => p.line).map((p) => ({ no: p.no, text: yomi((p.say || p.line).replace(/…+/g, '…')) }));
// 逆に、ひらがなだと発音が崩れる語は TTS に渡すときだけ漢字に戻す（チェックはひらがなの読みのまま）
// しゅうちゅう：ひらがなで渡すと「しちじ」のように聞こえることが続いた
const SPEAK = { 'しゅうちゅうりょくていか': '集中力低下', 'しゅうちゅう': '集中' };
const speakable = (t) => Object.entries(SPEAK).reduce((x, [k, v]) => x.split(k).join(v), t);

// 全セリフ共通の声（3.8 系は文の指示を読み上げてしまうので、角かっこの短い英語タグで渡す）
const VOICE_TAG = '[young androgynous voice, sarcastic hungry hacker, close mic, same voice throughout]';
// 感情タグ。セリフの読み（say）を「。」「？」で区切った文ごとに1つずつ付ける（文の数が合わないセリフはタグなし）
const EMOTION = {
  // 発音が崩れやすいタグ（drooling, whispering など）や、強すぎる指定（expressive）はアドリブや言い間違いが増えたので使わない
  1: ['[bored]', '[sighs]'],
  2: ['[dismissive]', '[curious]'],
  3: ['[playful]', '[amused]'],
  4: ['[cheerful]', '[longing]'],
  5: ['[flat]', '[shocked]'],
  6: ['[dreamy]', '[exasperated]'],
  7: ['[angry, loud]', '[indignant]', '[smug]'],
  8: ['[dismissive]', '[happy]'],
};
function acted(l) {
  const sents = speakable(l.text).match(/[^。？！]+[。？！]?/g).map((x) => x.trim()).filter(Boolean);
  const tags = EMOTION[l.no];
  if (!tags || tags.length !== sents.length) {
    if (tags) console.log(`  ※ ${l.no}番：文の数（${sents.length}）と感情タグの数（${tags.length}）が合わないのでタグなし`);
    return speakable(l.text);
  }
  return sents.map((x, i) => `${tags[i]} ${x}`).join(' ');
}
// セリフ間の区切り。ただし間の長さは毎回ばらつき、セリフ途中の「……」の間と見分けがつかないこともあるので、
// 切り分けは下の split() で Gemini に位置を聞いて行う
const GAP = '[long pause]';

function prompt(model) {
  if (/3\.8/.test(model)) {
    return VOICE_TAG + '\n' + LINES.map(acted).join(`\n${GAP}\n`);
  }
  // 2.5 系などは日本語の文の指示を読み上げないので、指示文で渡す
  return '次の台本を、一人の人物として最初から最後まで同じ声・同じ距離感で読み上げてください。' +
    '中性的な声、10代後半〜20代前半、だるそうで皮肉屋のハッカー。声は張らず、ヘッドセットのマイクに近い距離で。' +
    '各セリフの間は必ず2秒あけてください。台本以外は読まないこと。\n\n' +
    LINES.map((l) => `「${speakable(l.text)}」`).join('\n\n');
}

// ===== API =====

async function api(path, body) {
  const KEY = process.env.GEMINI_API_KEY;
  if (!KEY) { console.error('GEMINI_API_KEY が設定されていません'); process.exit(1); }
  const res = await fetch(`${API}/${path}`, {
    method: body ? 'POST' : 'GET',
    headers: { 'x-goog-api-key': KEY, 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`${res.status} ${text.slice(0, 400)}`);
  return JSON.parse(text);
}

// テキストを読ませ、24kHz などの生 PCM を 48kHz モノラル wav にして保存する
async function tts(text, voice, file) {
  const d = await api(`models/${MODEL}:generateContent`, {
    contents: [{ parts: [{ text }] }],
    generationConfig: { responseModalities: ['AUDIO'], speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: voice } } } },
  });
  const part = d.candidates?.[0]?.content?.parts?.find((x) => x.inlineData);
  if (!part) throw new Error('音声が返ってきませんでした: ' + JSON.stringify(d).slice(0, 300));
  const rate = +(/rate=(\d+)/.exec(part.inlineData.mimeType || '')?.[1] || 24000);
  await fs.writeFile(file + '.pcm', Buffer.from(part.inlineData.data, 'base64'));
  ff(['-f', 's16le', '-ar', String(rate), '-ac', '1', '-i', file + '.pcm', '-ar', '48000', '-ac', '1', '-sample_fmt', 's16', file]);
  await fs.unlink(file + '.pcm');
}

// ===== 音声処理（ffmpeg） =====

const ff = (a) => execFileSync('ffmpeg', ['-v', 'error', '-y', ...a]);
const stderrOf = (a) => spawnSync('ffmpeg', ['-hide_banner', '-nostats', ...a, '-f', 'null', '-']).stderr.toString();
const dur = (f) => +execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', f]).toString().trim();

// 無音区間 [{s, e}] を返す
function silences(file, db = -40, min = 0.45) {
  const out = stderrOf(['-i', file, '-af', `silencedetect=noise=${db}dB:d=${min}`]);
  const r = []; let s = null;
  for (const m of out.matchAll(/silence_(start|end): ([\d.]+)/g)) {
    if (m[1] === 'start') s = +m[2]; else if (s !== null) { r.push({ s, e: +m[2] }); s = null; }
  }
  return r;
}

// ===== 切り分け =====
// セリフ間の間と、セリフ途中の「……」の間は長さが重なるため、無音の長さだけでは切れない。
//  1) Gemini（音声を聞けるモデル）に各セリフの読み始めの時刻を聞き、その近くの無音で切る
//  2) うまくいかなければ、文字数から見積もった位置の近くの長い無音で切る
// どちらも、切った8本を Gemini に聞かせて「i 本目にセリフ i だけが入っているか」を確かめ、合格した方を使う。
const EAR = 'gemini-3.5-flash-lite';
const SCRIPT_LIST = PHASES.filter((p) => p.line).map((p, i) => `${i + 1}. ${p.line}`).join('\n');
const b64 = async (f) => (await fs.readFile(f)).toString('base64');

async function listen(parts) {
  const d = await api(`models/${EAR}:generateContent`, { contents: [{ parts }], generationConfig: { responseMimeType: 'application/json' } });
  return JSON.parse(d.candidates?.[0]?.content?.parts?.[0]?.text || 'null');
}

// 無音の候補（中央の時刻 t、終わり e、長さ len）
const gaps = (full, total) => silences(full, -40, 0.25).filter((x) => x.s > 0.2 && x.e < total - 0.2)
  .map((x) => ({ t: (x.s + x.e) / 2, e: x.e, len: x.e - x.s }));

// 候補の中から、cost(k, 候補) の合計が最小になる n-1 個を順番どおりに選ぶ（動的計画法）
function choose(cand, n, cost) {
  const best = [], from = [];
  for (let k = 0; k < n - 1; k++) {
    best[k] = []; from[k] = [];
    for (let j = 0; j < cand.length; j++) {
      if (k === 0) { best[k][j] = cost(k, cand[j]); continue; }
      let m = Infinity, a = -1;
      for (let i = 0; i < j; i++) if (best[k - 1][i] < m) { m = best[k - 1][i]; a = i; }
      best[k][j] = m + cost(k, cand[j]); from[k][j] = a;
    }
  }
  let j = best[n - 2].indexOf(Math.min(...best[n - 2]));
  const cuts = [];
  for (let k = n - 2; k >= 0; k--) { cuts.unshift(cand[j].t); j = from[k][j]; }
  return cuts;
}

async function byEar(full, total, cand, n) {
  const starts = await listen([{ inlineData: { mimeType: 'audio/wav', data: await b64(full) } },
    { text: `この音声は、次の${n}つのセリフを順番に読み上げたものです。\n${SCRIPT_LIST}\n各セリフの読み始めの時刻（秒）を数値の JSON 配列で答えてください。` }]);
  if (!Array.isArray(starts) || starts.length !== n) return null;
  // k+1 番目のセリフの読み始め ≒ 無音の終わり。ずれが小さく、長い無音を選ぶ
  return choose(cand, n, (k, c) => Math.abs(c.e - +starts[k + 1]) - 0.3 * c.len);
}

function byLength(total, cand, n) {
  const w = LINES.map((l) => l.text.replace(/[…、。？！\s]/g, '').length), sum = w.reduce((a, b) => a + b, 0);
  let acc = 0;
  const expect = w.slice(0, -1).map((x) => (acc += x) / sum * total), unit = total / n;
  return choose(cand, n, (k, c) => 3 * ((c.t - expect[k]) / unit) ** 2 - c.len);
}

// 切った音声が正しいか確かめる。
// 期待するセリフを見せると聞こえていない言葉まで補ってしまうので、見せずにひらがなで書き起こさせ、
// 読み（PHASES[].say）と機械的に比べる。境目がずれると、書き起こしの長さが大きく変わる（半分や1.4倍など）。
const toHira = (s) => s.replace(/[ァ-ヶ]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0x60));
const kana = (s) => toHira(s).replace(/[^ぁ-ゖー]/g, '').replace(/^[あはおわふうんー]+(?=.{4})/, ''); // 頭のため息は無視
function similarity(a, b) {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++)
    d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return 1 - d[a.length][b.length] / Math.max(a.length, b.length, 1);
}
async function hearKana(file) {
  const r = await listen([{ inlineData: { mimeType: 'audio/wav', data: await b64(file) } },
    { text: 'この日本語の音声で話されている言葉を、聞こえた音のとおり最初から最後まで、すべてひらがなで書き起こしてください。漢字・カタカナは使わない。JSON {"hiragana": "..."} だけを出力。' }]);
  let h = r?.hiragana || '';
  if (/[一-龯]/.test(h)) h = (await listen([{ text: `次の文の読みを、すべてひらがなにして JSON {"hiragana": "..."} で出力：${h}` }]))?.hiragana || h;
  return h;
}
async function check(files, only) {
  let ok = true;
  for (const [i, f] of files.entries()) {
    if (only && !only.includes(LINES[i].no)) continue; // --only のときは、差し替えるセリフだけ確かめる
    const heard = kana(await hearKana(f)), want = kana(LINES[i].text);
    const ratio = heard.length / want.length, sim = similarity(heard, want);
    const good = ratio > 0.75 && ratio < 1.2 && sim > 0.55;
    if (!good) { ok = false; console.log(`    ${LINES[i].no}番：長さ比 ${ratio.toFixed(2)} 一致度 ${sim.toFixed(2)}「${heard}」`); }
  }
  return ok;
}

async function split(full, outFiles, only) {
  const total = dur(full), n = outFiles.length, cand = gaps(full, total);
  if (cand.length < n - 1) throw new Error(`切れ目が足りません（無音 ${cand.length} か所、必要 ${n - 1}）`);
  for (const [name, plan] of [['位置を聞く', () => byEar(full, total, cand, n)], ['文字数', () => byLength(total, cand, n)]]) {
    const cuts = await plan();
    if (!cuts) continue;
    const edges = [0, ...cuts, total];
    outFiles.forEach((f, i) => ff(['-i', full, '-ss', edges[i].toFixed(3), '-to', edges[i + 1].toFixed(3), '-c', 'copy', f]));
    const ok = await check(outFiles, only);
    console.log(`  切り分け（${name}）${ok ? '合格' : '不合格'}：${cuts.map((x) => x.toFixed(2)).join(', ')}`);
    if (ok) return edges;
  }
  throw new Error('セリフごとにうまく切り分けられませんでした');
}

// 後処理：前後の無音を削る → 0.3秒を超える間を0.3秒に詰める → 8%速く → 同じ音量（LUFS）にそろえる
const TARGET_LUFS = -18;
// gap：残す間の長さ（秒）、tempo：速さ。本編はすべて既定値（ショート版の1本だけ、長さに収めるため詰めることがある）
function polish(src, dst, { gap = 0.3, tempo = 1.08 } = {}) {
  const shape = 'silenceremove=start_periods=1:start_threshold=-45dB,areverse,silenceremove=start_periods=1:start_threshold=-45dB,areverse,' +
    `silenceremove=stop_periods=-1:stop_duration=${gap}:stop_threshold=-45dB:stop_silence=${gap},atempo=${tempo}`;
  const m = /"input_i" : "(-?[\d.]+)"/.exec(stderrOf(['-i', src, '-af', `${shape},loudnorm=print_format=json`]));
  const gain = m ? TARGET_LUFS - +m[1] : 0;
  ff(['-i', src, '-af', `${shape},volume=${gain.toFixed(2)}dB,alimiter=limit=0.89,adelay=50,apad=pad_dur=0.12`,
    '-ar', '48000', '-ac', '1', '-sample_fmt', 's16', dst]);
  return dur(dst);
}

// ===== 実行 =====

const rawFiles = (dir) => LINES.map((l) => `${dir}/${l.no}.wav`);

// 1回分を作る：台本を読ませて full.wav → 切り分けて raw/N.wav → 後処理して N.wav
async function make(dir, rawDir) {
  await fs.mkdir(rawDir, { recursive: true });
  const full = `${rawDir}/full.wav`;
  await tts(prompt(MODEL), VOICE, full);
  console.log(`  生成 ${dur(full).toFixed(2)}秒`);
  await split(full, rawFiles(rawDir));
  return finish(dir, rawDir);
}

async function finish(dir, rawDir) {
  const lines = {};
  for (const l of LINES) {
    const d = polish(`${rawDir}/${l.no}.wav`, `${dir}/${l.no}.wav`);
    lines[l.no] = { dur: +d.toFixed(3) };
    console.log(`  ${l.no}  ${d.toFixed(2)}秒  ${l.text}`);
  }
  await fs.writeFile(`${dir}/index.json`, JSON.stringify({ speaker: `Gemini TTS（${VOICE}, ${MODEL}）`, lines }, null, 1));
}

if (has('--prompt')) {
  console.log(prompt(MODEL)); // 送る台本を確かめるだけ（API は呼ばない）
} else if (has('--list')) {
  const d = await api('models?pageSize=200');
  console.log(d.models.filter((m) => /tts/i.test(m.name)).map((m) => m.name.replace('models/', '')).join('\n'));
} else if (has('--sample')) {
  const no = +arg('--line', 7), l = LINES.find((x) => x.no === no);
  await fs.mkdir('out/voice_gemini', { recursive: true });
  for (const v of ['Puck', 'Fenrir', 'Leda', 'Zephyr', 'Kore', 'Orus']) {
    const f = `out/voice_gemini/${no}_${v}.wav`;
    await tts(/3\.8/.test(MODEL) ? `${VOICE_TAG}\n${l.text}` : prompt(MODEL).split('\n\n')[0] + `\n\n「${l.text}」`, v, f + '.tmp.wav');
    console.log(`${v}  ${polish(f + '.tmp.wav', f).toFixed(2)}秒`);
    await fs.unlink(f + '.tmp.wav');
  }
} else if (has('--resplit')) {
  // API を呼ばず、保存済みの full.wav から切り分けと後処理をやり直す（--resplit out/voice_takes/take2）
  const dir = arg('--resplit');
  await split(`${dir}/raw/full.wav`, rawFiles(`${dir}/raw`));
  await finish(dir, `${dir}/raw`);
} else if (has('--process')) {
  console.log('data/voice/raw/ から後処理');
  await finish('data/voice', 'data/voice/raw');
} else if (has('--extra')) {
  // 台本にないセリフを1本だけ作る（ショート版用。docs/handoff_voice_short.md）
  //   --extra 'ちゃんぽん？　へー、そうなんだ。' --tags '[curious],[mildly impressed]' --out data/voice/extra/1.wav --min 1.6 --max 2.2
  // トーンを本編とそろえるため、本編のセリフ（--with、既定2番）を続けて1回で読ませ、最初の部分だけ切り出す。
  const text = arg('--extra'), tags = (arg('--tags', '') || '').split(',').filter(Boolean);
  const out = arg('--out', 'data/voice/extra/1.wav'), min = +arg('--min', 0), max = +arg('--max', 99), tries = +arg('--tries', 5);
  const withLine = LINES.find((l) => l.no === +arg('--with', 2));
  const sents = text.match(/[^。？！]+[。？！]?/g).map((x) => x.trim()).filter(Boolean);
  const first = tags.length === sents.length ? sents.map((x, i) => `${tags[i]} ${x}`).join(' ') : text;
  const script = `${VOICE_TAG}\n${speakable(first)}\n${GAP}\n${acted(withLine)}`;
  console.log(script);
  const dir = 'out/voice_takes/extra';
  await fs.mkdir(dir, { recursive: true });
  await fs.mkdir(out.replace(/\/[^/]+$/, ''), { recursive: true });
  const want = kana(text);
  let done = false;
  for (let i = 1; i <= tries && !done; i++) {
    const full = `${dir}/full${i}.wav`;
    await tts(script, VOICE, full);
    const total = dur(full);
    // 2つに切る：文字数の比から見積もった位置に近く、長い無音
    const est = total * want.length / (want.length + kana(withLine.text).length);
    const cand = silences(full, -40, 0.2).filter((x) => x.s > 0.3 && x.e < total - 0.3)
      .map((x) => ({ t: (x.s + x.e) / 2, score: (x.e - x.s) - 2 * Math.abs((x.s + x.e) / 2 - est) / total }))
      .sort((a, b) => b.score - a.score);
    if (!cand.length) { console.log(`  ${i}回目：切れ目なし`); continue; }
    const raw = `${dir}/raw${i}.wav`;
    ff(['-i', full, '-to', cand[0].t.toFixed(3), '-c', 'copy', raw]);
    const heard = kana(await hearKana(raw));
    const ratio = heard.length / want.length, sim = similarity(heard, want);
    let d = polish(raw, `${dir}/take${i}.wav`), note = '';
    // 長すぎるときは、間を0.12秒に詰め、それでも長ければ速さを最大1.15倍まで上げる（本編は1.08倍）
    if (d > max) {
      d = polish(raw, `${dir}/take${i}.wav`, { gap: 0.12 });
      note = '（間を詰めた）';
      for (let tempo = 1.1; d > max && tempo <= 1.151; tempo += 0.025) {
        d = polish(raw, `${dir}/take${i}.wav`, { gap: 0.12, tempo: +tempo.toFixed(3) });
        note = `（間を詰め、速さ ${tempo.toFixed(3)} 倍）`;
      }
    }
    const ok = ratio > 0.75 && ratio < 1.2 && sim > 0.55 && d >= min && d <= max;
    console.log(`  ${i}回目：${d.toFixed(2)}秒${note}  長さ比 ${ratio.toFixed(2)} 一致度 ${sim.toFixed(2)}「${heard}」${ok ? ' 合格' : ''}`);
    if (ok) { await fs.copyFile(`${dir}/take${i}.wav`, out); done = true; }
  }
  if (!done) { console.error('条件に合う音声を作れませんでした。もう一度実行してください'); process.exit(1); }
  console.log('保存：' + out);
} else if (has('--only')) {
  // 指定したセリフだけ作り直す（例 --only 3,6）。トーンをそろえるため台本全体を読ませ、指定のセリフだけ使う。
  // 指定のセリフが正しく切れるまで最大 --tries 回（既定4）生成し直す。ほかのセリフと raw/full.wav はそのまま。
  const only = arg('--only').split(',').map(Number), tries = +arg('--tries', 4);
  console.log(`モデル: ${MODEL}  声: ${VOICE}  差し替え: ${only.join(', ')}番`);
  const idx = JSON.parse(await fs.readFile('data/voice/index.json', 'utf8'));
  let done = false;
  for (let i = 1; i <= tries && !done; i++) {
    const dir = `out/voice_takes/only${i}`;
    await fs.mkdir(`${dir}/raw`, { recursive: true });
    try {
      await tts(prompt(MODEL), VOICE, `${dir}/raw/full.wav`);
      console.log(`  ${i}回目：生成 ${dur(`${dir}/raw/full.wav`).toFixed(2)}秒`);
      await split(`${dir}/raw/full.wav`, rawFiles(`${dir}/raw`), only);
      for (const no of only) {
        await fs.copyFile(`${dir}/raw/${no}.wav`, `data/voice/raw/${no}.wav`);
        const d = polish(`${dir}/raw/${no}.wav`, `data/voice/${no}.wav`);
        idx.lines[no] = { dur: +d.toFixed(3) };
        console.log(`  ${no}  ${d.toFixed(2)}秒  ${LINES.find((l) => l.no === no).text}`);
      }
      done = true;
    } catch (e) { console.log('  失敗：' + e.message.slice(0, 200)); }
  }
  if (!done) { console.error('指定のセリフをうまく作れませんでした。もう一度実行してください'); process.exit(1); }
  await fs.writeFile('data/voice/index.json', JSON.stringify(idx, null, 1));
} else if (has('--takes')) {
  const n = +arg('--takes', 3);
  console.log(`モデル: ${MODEL}  声: ${VOICE}  ${n}回`);
  for (let i = 1; i <= n; i++) {
    console.log(`take${i}`);
    const dir = `out/voice_takes/take${i}`;
    await fs.mkdir(dir, { recursive: true });
    try { await make(dir, `${dir}/raw`); } catch (e) { console.log('  失敗：' + e.message.slice(0, 200)); }
  }
} else {
  console.log(`モデル: ${MODEL}  声: ${VOICE}`);
  await make('data/voice', 'data/voice/raw');
}
