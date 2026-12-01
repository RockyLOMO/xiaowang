// 生成英语朗读音频：public/assets/audio/voice/<声音>/<片段>.mp3。片段 = 词表里的单词 + 衣服饰品、家具的英文名（名单见 spoken-list.mjs）。
// 三套声音的配置在 scripts/voices.mjs。
//
// 用法（在 game/ 下）：
//   npm run voice                      生成全部三套，再更新素材清单
//   npm run voice -- cori              只生成某一套（maisie / cori / cori-bright）
//   npm run voice -- --only-missing    只补还没有文件的片段：已有的文件原样保留，不重做（新增了几个单词时用，几分钟就好）
//   npm run voice -- cori --only-missing   只给某一套补缺失的片段
// 参数直接传给本脚本，所以上面两种写法都可以；本脚本做完会接着重新生成素材清单（scripts/gen-manifest.mjs）。
//
// 需要：
//   - Node 20 以上；
//   - uv（命令 uvx）：临时运行 Piper 和 edge-tts，不装进系统、不改 PATH；
//   - ffmpeg、ffprobe 在 PATH 里；
//   - 能联网：微软的声音每次都要联网；Piper 的声音模型只在第一次运行时下载（约 114 MB，放到 .cache/，之后离线可用）。
//   全部生成一遍大约 20 分钟（微软每段要联网等 2–3 秒）。
//
// 每段音频都做同样的处理：去掉开头结尾多余的安静、统一响度、转成 22.05 kHz 单声道 64 kbps 的 MP3（每段 10 KB 左右）。
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { spokenEntries } from './spoken-list.mjs';
import { PIPER_MODEL, SAMPLE_WORD, VOICES } from './voices.mjs';

const GAME = new URL('../', import.meta.url);
/** 项目目录下的相对路径 → 本机路径（game/.cache/ 等临时文件都在这里，已加进 .gitignore） */
const pathOf = (relative) => fileURLToPath(new URL(relative, GAME));
const CACHE = pathOf('.cache/');
const WORK = pathOf('.cache/voice-work/');
const md5 = (bytes) => createHash('md5').update(bytes).digest('hex');

/** 本机如果是通过代理上网，Node 的 fetch 默认不走代理。Node 24 起可以打开对代理环境变量的支持，这里自动带着它重新运行一次 */
const usesProxy = ['HTTPS_PROXY', 'https_proxy', 'HTTP_PROXY', 'http_proxy', 'ALL_PROXY', 'all_proxy'].some((name) => process.env[name]);
if (usesProxy && !process.env.NODE_USE_ENV_PROXY && Number(process.versions.node.split('.')[0]) >= 24 && !process.env.DREAMTOWN_VOICE_PROXY_RETRY) {
  const again = spawnSync(process.execPath, [process.argv[1], ...process.argv.slice(2)], {
    stdio: 'inherit',
    env: { ...process.env, NODE_USE_ENV_PROXY: '1', DREAMTOWN_VOICE_PROXY_RETRY: '1' },
  });
  process.exit(again.status ?? 1);
}

/** 运行一个命令行工具；不成功时把工具自己的报错里最关键的几行带出来 */
const run = (command, args, options = {}) => {
  const result = spawnSync(command, args, { stdio: ['pipe', 'pipe', 'pipe'], encoding: 'utf8', ...options });
  if (result.error?.code === 'ENOENT') throw new Error(`找不到 ${command}。这个脚本需要 uv（命令 uvx）和 ffmpeg / ffprobe，请先安装并确认它们在 PATH 里。`);
  if (result.error || result.status !== 0) {
    const lines = (result.stderr ?? '').trim().split('\n').map((line) => line.replace(/^\[[^\]]*\]\s*/, '').trim()).filter(Boolean);
    const detail = (lines.filter((line) => /error|invalid|no such|not found|failed|用法|usage/i.test(line)).slice(-3).join(' | ')) || lines.slice(-2).join(' | ');
    throw new Error(`${command} 没有运行成功（${result.error?.message ?? `退出码 ${result.status}`}）${detail ? `：${detail}` : ''}`);
  }
  return result;
};

const download = async (url, target, expectedMd5) => {
  if (existsSync(target) && md5(readFileSync(target)) === expectedMd5) return;
  console.log(`  下载 ${url.split('/').pop()} …`);
  const response = await fetch(url);
  if (!response.ok) throw new Error(`下载失败：${url}（HTTP ${response.status}）`);
  const bytes = Buffer.from(await response.arrayBuffer());
  const digest = md5(bytes);
  if (digest !== expectedMd5) throw new Error(`下载的文件校验不对（${url}）：${digest}`);
  writeFileSync(target, bytes);
};

/** Piper 的声音模型：第一次运行时下载到 .cache/piper/，之后直接用 */
const piperModel = async () => {
  mkdirSync(`${CACHE}piper/`, { recursive: true });
  const model = `${CACHE}piper/${PIPER_MODEL.file}`;
  await download(PIPER_MODEL.configUrl, `${model}.json`, PIPER_MODEL.configMd5);
  await download(PIPER_MODEL.url, model, PIPER_MODEL.md5);
  return model;
};

// ───────────────────── 合成 ─────────────────────

/** 用微软 Edge 的在线语音合成，直接得到 mp3。带负号的参数要写成 --rate=-10% 一个整体，否则会被当成选项 */
const synthesizeEdge = (voice, text, output) =>
  run('uvx', ['--from', 'edge-tts', 'edge-tts', '--voice', voice.voice, `--rate=${voice.rate}`, '--text', text, '--write-media', output, '--no-progress']);

/** 用 Piper 在本机合成，得到 wav */
const synthesizePiper = (voice, text, output, model) =>
  run('uvx', ['--from', 'piper-tts', 'piper', '-m', model, '--length-scale', String(voice.lengthScale), '-f', output], { input: `${text}\n` });

/**
 * 把合成出来的音频整理成游戏里用的样子：去掉开头结尾多余的安静、（需要时）调高音调、统一响度、转成 22.05 kHz 单声道 MP3。
 * 响度按平均值对齐到 -18 dB，同时保证最响的地方不超过 -1.5 dB，这样三套声音听起来一样大小。
 */
const polish = (voice, raw, output) => {
  const trimmed = `${output}.trim.wav`;
  const filters = [
    // 各留一点点安静（开头 0.05 秒、结尾 0.15 秒），听起来不突兀
    'silenceremove=start_periods=1:start_duration=0:start_threshold=-45dB:start_silence=0.05',
    'areverse',
    'silenceremove=start_periods=1:start_duration=0:start_threshold=-45dB:start_silence=0.15',
    'areverse',
    ...(voice.pitch && voice.pitch !== 1 ? [`rubberband=pitch=${voice.pitch}:formant=shifted`] : []),
  ];
  const first = run('ffmpeg', ['-hide_banner', '-nostats', '-y', '-i', raw, '-af', `${filters.join(',')},volumedetect`, '-ar', '22050', '-ac', '1', trimmed]);
  const mean = Number(/mean_volume:\s*(-?[\d.]+) dB/.exec(first.stderr)?.[1] ?? -18);
  const max = Number(/max_volume:\s*(-?[\d.]+) dB/.exec(first.stderr)?.[1] ?? 0);
  const gain = Math.min(-18 - mean, -1.5 - max);
  run('ffmpeg', ['-hide_banner', '-nostats', '-y', '-i', trimmed, '-af', `volume=${gain.toFixed(1)}dB`, '-codec:a', 'libmp3lame', '-b:a', '64k', output]);
  rmSync(trimmed, { force: true });
};

const durationOf = (file) => Number(run('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', file]).stdout.trim());

// ───────────────────── 主流程 ─────────────────────

const readContent = (name) => JSON.parse(readFileSync(pathOf(`public/content/${name}.json`), 'utf8'));
// 要生成哪些片段（单词 + 衣服饰品、家具的英文名），名单和文件名的规则在 spoken-list.mjs
const clips = spokenEntries({ items: readContent('items'), skills: readContent('skills') });
if (new Set(clips.map((clip) => clip.key)).size !== clips.length) throw new Error('有英文片段整理成文件名后重名');
if (!clips.some((clip) => clip.key === SAMPLE_WORD)) throw new Error(`试听单词 ${SAMPLE_WORD} 不在要生成的片段里`);

const args = process.argv.slice(2);
// 只补缺失的片段：已有的文件不动，目录也不清空。内容里删掉的英文这时不会跟着删掉，要清理就用一次完整生成
const onlyMissing = args.includes('--only-missing');
const wanted = args.filter((arg) => arg !== '--only-missing');
const voices = wanted.length ? VOICES.filter((v) => wanted.includes(v.id)) : VOICES;
if (!voices.length) throw new Error(`没有这样的声音：${wanted.join(' ')}（可选：${VOICES.map((v) => v.id).join(' / ')}）`);

mkdirSync(WORK, { recursive: true });
let failures = 0;
for (const voice of voices) {
  const started = Date.now();
  const model = voice.engine === 'piper' ? await piperModel() : null;
  const outDir = pathOf(`public/assets/audio/voice/${voice.id}/`);
  if (onlyMissing) {
    mkdirSync(outDir, { recursive: true });
  } else {
    // 整个目录重新生成，内容里删掉的英文不会留下旧文件
    rmSync(outDir, { recursive: true, force: true });
    mkdirSync(outDir, { recursive: true });
  }
  let failed = 0;
  let kept = 0;
  let bytes = 0;
  let seconds = 0;
  for (const clip of clips) {
    const output = `${outDir}${clip.key}.mp3`;
    if (onlyMissing && existsSync(output)) {
      kept += 1;
      continue;
    }
    try {
      const isEdge = voice.engine === 'edge';
      const raw = `${WORK}${voice.id}-${clip.key}.${isEdge ? 'mp3' : 'wav'}`;
      if (isEdge) synthesizeEdge(voice, clip.text, raw);
      else synthesizePiper(voice, clip.text, raw, model);
      polish(voice, raw, output);
      rmSync(raw, { force: true });
      const duration = durationOf(output);
      if (statSync(output).size < 1500 || duration < 0.25) throw new Error(`生成出来的音频太短（${duration.toFixed(2)} 秒）`);
      bytes += statSync(output).size;
      seconds += duration;
    } catch (error) {
      failed += 1;
      console.log(`  失败 ${clip.key}（${clip.text}）：${String(error.message).split('\n')[0]}`);
    }
  }
  failures += failed;
  const count = clips.length - failed - kept;
  console.log(
    `${voice.id}（${voice.label}）：${kept ? `补做 ${count} 段，已有的 ${kept} 段没有重做` : `${count}/${clips.length} 段`}，新做 ${count} 段共 ${(bytes / 1024).toFixed(0)} KB，平均每段 ${(seconds / Math.max(count, 1)).toFixed(2)} 秒，用时 ${((Date.now() - started) / 1000).toFixed(0)} 秒`,
  );
}
rmSync(WORK, { recursive: true, force: true });

if (failures) process.exitCode = 1;
// 清单要跟着音频文件走：有文件就是 ready，没有就是 pending。放在这里做是因为 npm 会把 `npm run voice -- xxx` 的参数接在整条命令的最后，
// 清单那一步不能和生成音频写在同一个 npm script 里用 && 连起来（那样参数会落到清单那一步，音频那一步收不到，变成整套重做）
const manifest = spawnSync(process.execPath, [pathOf('scripts/gen-manifest.mjs')], { stdio: 'inherit' });
if (manifest.status !== 0) {
  process.exitCode = 1;
  console.log('素材清单没有更新成功，请手动运行 npm run manifest。');
}
console.log(failures ? `有 ${failures} 段没有生成成功，见上面的「失败」。` : '完成，素材清单已更新。');
