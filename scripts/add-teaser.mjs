// 書き出した本編の頭に「つかみ」を付ける：終盤の警告の場面を一瞬見せ → 砂嵐 → 本編
//   node scripts/add-teaser.mjs 入力.mp4 出力.mp4
// 警告の場面は「警告が消える約0.3秒前」までの1.45秒（課長と同僚のチャットが畳みかけるところ）
import { execFileSync } from 'node:child_process';
import { ALERT } from '../web/timeline.js';

const [IN, OUT] = process.argv.slice(2);
if (!IN || !OUT) { console.error('使い方: node scripts/add-teaser.mjs 入力.mp4 出力.mp4'); process.exit(1); }
const probe = (entries) => execFileSync('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', entries, '-of', 'csv=p=0', IN]).toString().trim();
const [W, H] = probe('stream=width,height').split(',').map(Number);
const t1 = +(ALERT[1] - 0.3).toFixed(3), t0 = +(t1 - 1.45).toFixed(3), NOISE = 0.3;

const fc = [
  `[0:v]trim=${t0}:${t1},setpts=PTS-STARTPTS,fps=30,format=yuv420p,setsar=1[v1]`,
  `[0:a]atrim=${t0}:${t1},asetpts=PTS-STARTPTS,afade=t=out:st=${(t1 - t0 - 0.15).toFixed(2)}:d=0.15[a1]`,
  `[1:v]fps=30,setsar=1[v2]`,
  `[2:a]afade=t=out:st=${NOISE - 0.1}:d=0.1[a2]`,
  `[0:v]setpts=PTS-STARTPTS,fps=30,format=yuv420p,setsar=1[v3]`,
  `[0:a]asetpts=PTS-STARTPTS[a3]`,
  `[v1][a1][v2][a2][v3][a3]concat=n=3:v=1:a=1[v][a]`,
].join(';');
execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', IN,
  '-f', 'lavfi', '-i', `nullsrc=s=${W}x${H}:r=30:d=${NOISE},geq=lum='random(1)*255':cb=128:cr=128,format=yuv420p`,
  '-f', 'lavfi', '-i', `anoisesrc=d=${NOISE}:c=white:a=0.25:r=48000,aformat=channel_layouts=stereo`,
  '-filter_complex', fc, '-map', '[v]', '-map', '[a]',
  '-c:v', 'libx264', '-crf', '20', '-preset', 'medium', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '192k', '-movflags', '+faststart', OUT], { stdio: 'inherit' });
console.log(`つかみ付きで書き出し: ${OUT}（警告 ${t0}〜${t1}秒 → 砂嵐 ${NOISE}秒 → 本編）`);
