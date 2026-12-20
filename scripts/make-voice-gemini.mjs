// ナレーションを Gemini の音声生成（TTS）で作り、data/voice/ に保存する。
//   キー：環境変数 GEMINI_API_KEY（クラウド環境の設定で登録）
//   この環境では Node の fetch をプロキシ経由にするため NODE_USE_ENV_PROXY=1 を付けて実行する
//   使い方：
//     node scripts/make-voice-gemini.mjs --list                 … 使える TTS モデルを表示
//     node scripts/make-voice-gemini.mjs --sample               … 声の聞き比べ（セリフ7番を声ごとに out/voice_gemini/ へ）
//     node scripts/make-voice-gemini.mjs --voice Puck           … 8本を作って data/voice/ に保存
//   オプション：--model <名前>（省略時は gemini-2.5-flash-preview-tts）、--out <フォルダ>（保存先。省略時は data/voice）、--only 5,7（指定した番号だけ作る）
// 演技の指示は下の STYLE と ACT（docs/voice_spec.md と同じ内容）。
import fs from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { PHASES } from '../web/timeline.js';

const KEY = process.env.GEMINI_API_KEY;
if (!KEY) { console.error('GEMINI_API_KEY が設定されていません'); process.exit(1); }
const API = 'https://generativelanguage.googleapis.com/v1beta';
const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const has = (k) => process.argv.includes(k);

// 全体の演技指示
const STYLE = '中性的な声（男性とも女性とも取れる）、10代後半〜20代前半。生意気で皮肉屋、だるそうなハッカー。' +
  'やや早口でぶっきらぼう、語尾は投げやり。声は張らず、ヘッドセットのマイクに近い距離で話す。アニメっぽい高い声や、アナウンサーの丁寧さは避ける。';
// セリフごとの感情（番号 → 指示）
const ACT = {
  1: '任務の確認は面倒くさそうに、棒読み気味。少し間を置いて「その前にお腹すいた」は本音がこぼれるように、ため息まじりで。',
  2: '「港はこれでよし」は雑に片づける。「で、」で話を切り替え、「ちゃんぽん屋多くない？」は興味が隠せない。',
  3: '「ちょっと寄り道」は悪びれず軽く。「ロンドン」の前に少し間を置き、狙いを定めるように。',
  4: '前半は淡々と。「いい匂いしそう」は思わず本音がこぼれる感じで、少し声がゆるむ。',
  5: '「ここか」は短く確認。「うわ、」で本気で驚き、「もう並んでる」は呆れと焦り。',
  6: '前半は写真を見て思わずうっとり、よだれが出そうな感じ。「ずるい」は拗ねて悔しそうに。',
  7: '一番の見せ場。画面の警告に言い返す。「はあ？」は強く、「集中してるし」は早口でムキになる。最後の「お腹へった」は急に情けなく力が抜ける。',
  8: '「続きは食べてから」は投げやりに切り上げる。少し間を置いて「並んでくる」は、ちょっと嬉しそうに決める。',
};
// 3.8 系の TTS は、日本語でも英語でも、文で書いた指示は読み上げてしまう。
// 角かっこの短い英語タグ（[sighs] など）なら読まずに演技に使うので、セリフにタグを挟んだ版を使う。
// ※ セリフ本文は web/story.js の PHASES[].line と同じにしておくこと（変えたらここも直す）
const TAGGED = {
  1: '[bored, flat] 八幡浜港の調査ね。[short pause] [sighs, tired] …その前にお腹すいた。',
  2: '[dismissive] 港はこれでよし。[curious] …で、ちゃんぽん屋多くない？',
  3: '[casual] ちょっと寄り道。[focused, smug] 新町の老舗、[short pause] ロンドン。',
  4: '[flat] アーケード、入るよ。[softly, longing] …いい匂いしそう。',
  5: '[flat] ここか。[surprised] …うわ、[exasperated] もう並んでる。',
  6: '[dreamy] ちゃんぽんに、焼き飯つき。[sulky] …ずるい。',
  7: '[annoyed, sharp] …はあ？ [fast, defensive] 集中してるし。[deflated, pathetic] …お腹へった。',
  8: '[dismissive] 続きは食べてから。[pause] [slightly happy] 並んでくる。',
};
// 読み間違えやすい地名は、TTS に渡す前にひらがなへ置き換える
const READING = { '八幡浜港': 'やわたはまこう', '港町': 'みなとまち', '新町': 'しんまち' };
const yomi = (t) => Object.entries(READING).reduce((x, [k, v]) => x.split(k).join(v), t);
// 聞き比べ用の声（Gemini の既定の声から、中性的・若め・勢いのあるもの）
const SAMPLE_VOICES = ['Puck', 'Fenrir', 'Leda', 'Zephyr', 'Kore', 'Orus'];

async function api(path, body) {
  const res = await fetch(`${API}/${path}`, {
    method: body ? 'POST' : 'GET',
    headers: { 'x-goog-api-key': KEY, 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`${res.status} ${text.slice(0, 400)}`);
  return JSON.parse(text);
}

async function ttsModels() {
  const d = await api('models?pageSize=200');
  return d.models.filter((m) => /tts/i.test(m.name)).map((m) => m.name.replace('models/', ''));
}

async function speak(model, voice, no) {
  const p = PHASES.find((q) => q.no === no);
  const line = p.line.replace(/……/g, '…');
  const prompt = /3\.8/.test(model)
    ? (TAGGED[no] || `[sarcastic, bored] ${line}`)
    : `次のセリフを、日本語で演じて読み上げてください。\n声と人物：${STYLE}\nこのセリフの演技：${ACT[no]}\nセリフ：「${line}」`;
  const d = await api(`models/${model}:generateContent`, {
    contents: [{ parts: [{ text: yomi(prompt) }] }],
    generationConfig: { responseModalities: ['AUDIO'], speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: voice } } } },
  });
  const part = d.candidates?.[0]?.content?.parts?.find((x) => x.inlineData);
  if (!part) throw new Error('音声が返ってきませんでした: ' + JSON.stringify(d).slice(0, 300));
  const m = /rate=(\d+)/.exec(part.inlineData.mimeType || '');
  return { pcm: Buffer.from(part.inlineData.data, 'base64'), rate: m ? +m[1] : 24000 };
}

// 生の PCM を、前後の無音を詰めた 48kHz モノラル wav にする
async function save({ pcm, rate }, file) {
  const raw = file + '.raw';
  await fs.writeFile(raw, pcm);
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 's16le', '-ar', String(rate), '-ac', '1', '-i', raw,
    '-af', 'silenceremove=start_periods=1:start_threshold=-50dB,areverse,silenceremove=start_periods=1:start_threshold=-50dB,areverse,adelay=50,apad=pad_dur=0.12',
    '-ar', '48000', '-ac', '1', '-sample_fmt', 's16', file]);
  await fs.unlink(raw);
  return +execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', file]).toString().trim();
}

const models = await ttsModels();
if (has('--list')) { console.log(models.join('\n')); process.exit(0); }
// 既定は gemini-2.5-flash-preview-tts（Pro は無料枠では 429、3.8 Flash は演技指示まで読み上げてしまうため）
const DEFAULT_MODEL = 'gemini-2.5-flash-preview-tts';
const model = arg('--model', models.includes(DEFAULT_MODEL) ? DEFAULT_MODEL : models[0]);
if (!model) { console.error('TTS モデルが見つかりません'); process.exit(1); }
console.log('モデル:', model);

if (has('--sample')) {
  const no = +arg('--line', 7);
  await fs.mkdir('out/voice_gemini', { recursive: true });
  for (const v of SAMPLE_VOICES) {
    const dur = await save(await speak(model, v, no), `out/voice_gemini/${no}_${v}.wav`);
    console.log(`${v}  ${dur.toFixed(2)}秒`);
  }
  process.exit(0);
}

const voice = arg('--voice', 'Puck');
const only = arg('--only', '') ? arg('--only').split(',').map(Number) : null;
const outDir = arg('--out', 'data/voice');
await fs.mkdir(outDir, { recursive: true });
const idxFile = `${outDir}/index.json`;
const old = JSON.parse(await fs.readFile(idxFile, 'utf8').catch(() => '{"lines":{}}'));
const lines = only ? old.lines : {};
for (const p of PHASES) {
  if (!p.line || (only && !only.includes(p.no))) continue;
  const dur = await save(await speak(model, voice, p.no), `${outDir}/${p.no}.wav`);
  lines[p.no] = { dur: +dur.toFixed(3) };
  console.log(`${p.no}  ${dur.toFixed(2)}秒  ${p.line}`);
}
await fs.writeFile(idxFile, JSON.stringify({ speaker: `Gemini TTS（${voice}）`, lines }, null, 1));
