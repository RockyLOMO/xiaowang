// 生成英语朗读音频：public/assets/audio/voice/<声音>/<片段>.mp3。
// 片段名单来自 src/core/voice-catalog.mjs（游戏里会读到的全部英文：单词、物品、句子和拼句用的片段），
// 三套声音的配置在 scripts/voices.mjs。做完会接着重新生成素材清单（scripts/gen-manifest.mjs）。
//
// 用法（在 game/ 下）：
//   npm run voice                               主声音（maisie，在线生成）整套重做
//   npm run voice -- --only-missing             只补缺失或过期的片段（已有的原样保留；几分钟到几十分钟）
//   npm run voice -- --tier 1                   只重做第一批发行的片段（其他批次不动）
//   npm run voice -- --tier 1 --only-missing    只补第一批发行的片段
//   npm run voice -- cori-bright --only-missing 指定另一套声音（cori 已停止补新片段，加 --force 才生成）
//   PIPER_ONNX_PROVIDER=dml npm run voice -- cori-bright --only-missing   Piper 用显卡推理（DirectML），见下面「需要」
//   选项：--jobs <n> 并行数（默认 4； Piper 是同时加载几个模型，微软的在线语音是同时发几个请求）
// 不加 --only-missing 就是重做：这次要生成的片段全部重新生成，已经不在语音目录里的旧文件一并清掉。
// 「过期」指片段的文本变了（按文本哈希）或这套声音的生成参数变了（工具版本、模型、语速、音调、后期处理）。
// 中途断了（断网、关机）不用从头再来：--only-missing 会按 .cache/voice-progress.json 接着上次做完的地方往下做，
// 第一批发行的片段排在第二批前面，先做完的是各处都会读到的。
//
// 需要：
//   - Node 20 以上；
//   - uv（命令 uvx）：临时运行 Piper 和 edge-tts，不装进系统、不改 PATH；
//   - ffmpeg、ffprobe 在 PATH 里；
//   - 能联网：微软的声音每次都要联网；Piper 的声音模型只在第一次运行时下载（约 114 MB，放到 .cache/，之后离线可用）。
//
// 显卡推理（可选）：Piper 默认用 CPU。设 PIPER_ONNX_PROVIDER=dml 改用显卡（DirectML，支持 DirectX 12 的显卡都行，
// 不需要 CUDA）。Piper 自带依赖的是 CPU 版 onnxruntime，两个版本不能装在同一个环境里，所以第一次用时会在
// .cache/piper-gpu-env/ 里单独建一个小环境（Piper + DirectML 版 onnxruntime），之后直接复用；不装进系统、不改 PATH。
// 显卡只有一个，这时只开一个合成进程。2026-12-06 在 Radeon RX 580 + Ryzen 7 1700X 上实测：显卡 2.16 段/秒，
// 默认的 4 个 CPU 进程 1.02 段/秒。两种后端的输出一致（关掉随机噪声后逐样本比较，最大相差 0.018%）。
//
// 每段音频都做同样的处理：去掉开头结尾多余的安静、统一响度、转成 22.05 kHz 单声道 64 kbps 的 MP3（每段 10 KB 左右）。
import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { catalogEntries, textHash } from '../src/core/voice-catalog.mjs';
import { EDGE_TTS_VERSION, ONNXRUNTIME_DML_VERSION, PIPER_MODEL, PIPER_TTS_VERSION, SAMPLE_WORD, VOICES, voiceSignature } from './voices.mjs';

const GAME = new URL('../', import.meta.url);
/** 项目目录下的相对路径 → 本机路径（game/.cache/ 等临时文件都在这里，已加进 .gitignore） */
const pathOf = (relative) => fileURLToPath(new URL(relative, GAME));
const CACHE = pathOf('.cache/');
/**
 * 这次运行的临时目录（合成出来的原始音频、Piper 的任务清单）。每次运行一个目录：
 * 同时开着两个生成进程时（比如两个 Agent 各补一套声音）互不干扰，收尾也只清自己的。
 */
const WORK = pathOf(`.cache/voice-work/run-${process.pid}/`);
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

// ───────────────────── 参数 ─────────────────────

const argv = process.argv.slice(2);
const option = (name) => argv.indexOf(name);
const onlyMissing = argv.includes('--only-missing');
const force = argv.includes('--force');
const tier = option('--tier') >= 0 ? Number(argv[option('--tier') + 1]) : 0;
const jobs = Math.max(1, Math.min(8, option('--jobs') >= 0 ? Number(argv[option('--jobs') + 1]) || 4 : 4));
const wanted = argv.filter((arg, index) => !arg.startsWith('--') && argv[index - 1] !== '--tier' && argv[index - 1] !== '--jobs');
const voices = wanted.length ? VOICES.filter((voice) => wanted.includes(voice.id)) : VOICES.filter((voice) => voice.role === 'main');
if (!voices.length) throw new Error(`没有这样的声音：${wanted.join(' ')}（可选：${VOICES.map((voice) => voice.id).join(' / ')}）`);
for (const voice of voices) {
  if (!voice.generate && !force) throw new Error(`${voice.id} 是旧声音，已经不再补新片段；确实要生成的话加 --force`);
}

// ───────────────────── 工具 ─────────────────────

/** 把工具自己的报错里最关键的几行提炼出来 */
const detailOf = (command, code, stderr) => {
  const lines = (stderr ?? '').trim().split('\n').map((line) => line.replace(/^\[[^\]]*\]\s*/, '').trim()).filter(Boolean);
  const detail = (lines.filter((line) => /error|invalid|no such|not found|failed|用法|usage/i.test(line)).slice(-3).join(' | ')) || lines.slice(-2).join(' | ');
  return `${command} 没有运行成功（退出码 ${code}）${detail ? `：${detail}` : ''}`;
};

/** 异步运行一个命令行工具，收集输出；不成功时抛出带关键报错的 Error */
const runAsync = (command, args, options = {}) =>
  new Promise((resolve, reject) => {
    const child = spawn(command, args, { stdio: ['pipe', 'pipe', 'pipe'], ...options });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (chunk) => { stdout += chunk; });
    child.stderr.on('data', (chunk) => { stderr += chunk; });
    child.on('error', (error) => reject(error.code === 'ENOENT' ? new Error(`找不到 ${command}。这个脚本需要 uv（命令 uvx）和 ffmpeg / ffprobe，请先安装并确认它们在 PATH 里。`) : error));
    child.on('close', (code) => (code === 0 ? resolve({ stdout, stderr }) : reject(new Error(detailOf(command, code, stderr)))));
    child.stdin.end(options.input ?? '');
  });

/** 固定并发地跑一批任务；每项的结果是 { ok, value } 或 { ok: false, error }，不会因为一项失败而中断 */
async function pool(items, limit, worker) {
  const results = new Array(items.length);
  let next = 0;
  const runners = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const index = next++;
      try {
        results[index] = { ok: true, value: await worker(items[index], index) };
      } catch (error) {
        results[index] = { ok: false, error };
      }
    }
  });
  await Promise.all(runners);
  return results;
}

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

// ───────────────────── 合成与后期 ─────────────────────

/** 用微软 Edge 的在线语音合成，直接得到 mp3。带负号的参数要写成 --rate=-10% 一个整体，否则会被当成选项 */
const synthesizeEdge = (voice, text, output) =>
  runAsync('uvx', ['--from', `edge-tts==${EDGE_TTS_VERSION}`, 'edge-tts', '--voice', voice.voice, `--rate=${voice.rate}`, '--text', text, '--write-media', output, '--no-progress']);

/** 微软的在线语音连续失败这么多次，就当作接口整体不通，这一轮不再往下发请求 */
const OUTAGE_STREAK = 6;
/** 微软的在线语音分批做（每批合成 + 后期，批尾记一次断点） */
const EDGE_BATCH = 100;

/**
 * 微软的在线语音偶尔会拒连、返回空音频：隔一会儿再试（1.5 / 3 / 6 / 12 秒），几次都不行才算这一段失败。
 * 工具不在 PATH 不重试。
 */
const synthesizeEdgeReliably = async (voice, text, output) => {
  for (let attempt = 1; ; attempt++) {
    try {
      await synthesizeEdge(voice, text, output);
      if (existsSync(output) && statSync(output).size > 1000) return;
      throw new Error('微软没有返回音频');
    } catch (error) {
      if (attempt >= 5 || /^找不到/.test(error.message)) throw error;
      if (attempt > 1) console.log(`  重试 ${attempt}（${text}）：${String(error.message).split('\n')[0]}`);
      await new Promise((resolve) => setTimeout(resolve, 1500 * 2 ** (attempt - 1)));
    }
  }
};

/** Piper 的推理后端：默认 CPU；设 PIPER_ONNX_PROVIDER=dml 用显卡（DirectML） */
const piperGpu = process.env.PIPER_ONNX_PROVIDER === 'dml';
/** 显卡推理用的小环境（.cache/piper-gpu-env/，已加进 .gitignore）；建好之后写一个带版本号的标记，下次直接用 */
const PIPER_GPU_ENV = pathOf('.cache/piper-gpu-env/');
const PIPER_GPU_READY = `${PIPER_GPU_ENV}ready`;
const PIPER_GPU_VERSIONS = `${PIPER_TTS_VERSION} / onnxruntime-directml ${ONNXRUNTIME_DML_VERSION}`;
const piperGpuPython = () => `${PIPER_GPU_ENV}${process.platform === 'win32' ? 'Scripts/python.exe' : 'bin/python'}`;

/**
 * 显卡推理的环境：Piper + DirectML 版 onnxruntime。Piper 依赖的是 CPU 版，两者不能装在一起，
 * 所以单独建一个环境：先正常装 Piper，再把 onnxruntime 换成 DirectML 版。第一次用时要联网下载，之后复用；
 * 版本变了或者上次没建完，整个重建。
 */
const piperGpuEnv = async () => {
  const ready = existsSync(PIPER_GPU_READY) ? readFileSync(PIPER_GPU_READY, 'utf8').trim() : '';
  if (ready === PIPER_GPU_VERSIONS) return piperGpuPython();
  console.log('  第一次用显卡推理：在 .cache/piper-gpu-env/ 里建环境（Piper + DirectML 版 onnxruntime）……');
  rmSync(PIPER_GPU_ENV, { recursive: true, force: true });
  await runAsync('uv', ['venv', PIPER_GPU_ENV]);
  const python = piperGpuPython();
  await runAsync('uv', ['pip', 'install', '--python', python, `piper-tts==${PIPER_TTS_VERSION}`]);
  await runAsync('uv', ['pip', 'uninstall', '--python', python, 'onnxruntime']);
  await runAsync('uv', ['pip', 'install', '--python', python, `onnxruntime-directml==${ONNXRUNTIME_DML_VERSION}`]);
  mkdirSync(PIPER_GPU_ENV, { recursive: true });
  writeFileSync(PIPER_GPU_READY, `${PIPER_GPU_VERSIONS}\n`, 'utf8');
  return python;
};

/** 用 Piper 在本机合成：一次加载模型，把一批片段写成 wav（scripts/piper-batch.py） */
const synthesizePiper = async (voice, entries, shard, model, rawDir) => {
  const jobsFile = `${WORK}${voice.id}-jobs-${shard}.json`;
  writeFileSync(jobsFile, JSON.stringify(entries.map((entry) => ({ id: entry.id, text: entry.text }))), 'utf8');
  const args = [pathOf('scripts/piper-batch.py'), model, String(voice.lengthScale), jobsFile, rawDir];
  if (!piperGpu) return runAsync('uvx', ['--from', `piper-tts==${PIPER_TTS_VERSION}`, 'python', ...args]);
  return runAsync(await piperGpuEnv(), args);
};

/**
 * 把合成出来的音频整理成游戏里用的样子：去掉开头结尾多余的安静、（需要时）调高音调、统一响度、转成 22.05 kHz 单声道 MP3。
 * 响度按平均值对齐到 -18 dB，同时保证最响的地方不超过 -1.5 dB，这样三套声音听起来一样大小。
 */
const polish = async (voice, raw, output) => {
  const trimmed = `${output}.trim.wav`;
  const filters = [
    // 各留一点点安静（开头 0.05 秒、结尾 0.15 秒），听起来不突兀
    'silenceremove=start_periods=1:start_duration=0:start_threshold=-45dB:start_silence=0.05',
    'areverse',
    'silenceremove=start_periods=1:start_duration=0:start_threshold=-45dB:start_silence=0.15',
    'areverse',
    ...(voice.pitch && voice.pitch !== 1 ? [`rubberband=pitch=${voice.pitch}:formant=shifted`] : []),
  ];
  const first = await runAsync('ffmpeg', ['-hide_banner', '-nostats', '-y', '-i', raw, '-af', `${filters.join(',')},volumedetect`, '-ar', '22050', '-ac', '1', trimmed]);
  const mean = Number(/mean_volume:\s*(-?[\d.]+) dB/.exec(first.stderr)?.[1] ?? -18);
  const max = Number(/max_volume:\s*(-?[\d.]+) dB/.exec(first.stderr)?.[1] ?? 0);
  const gain = Math.min(-18 - mean, -1.5 - max);
  await runAsync('ffmpeg', ['-hide_banner', '-nostats', '-y', '-i', trimmed, '-af', `volume=${gain.toFixed(1)}dB`, '-codec:a', 'libmp3lame', '-b:a', '64k', output]);
  rmSync(trimmed, { force: true });
};

const durationOf = async (file) => Number((await runAsync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', file])).stdout.trim());

// ───────────────────── 主流程 ─────────────────────

const readContent = (name) => JSON.parse(readFileSync(pathOf(`public/content/${name}.json`), 'utf8'));
const raw = {
  items: readContent('items'), skills: readContent('skills'), recipes: readContent('recipes'), npcs: readContent('npcs'),
  economy: readContent('economy'), scenes: readContent('scenes'), quests: readContent('quests'),
};
const catalog = catalogEntries(raw);
const entries = tier ? catalog.filter((entry) => entry.tier === tier) : catalog;
if (!catalog.some((entry) => entry.id === SAMPLE_WORD)) throw new Error(`试听单词 ${SAMPLE_WORD} 不在语音目录里`);
console.log(`语音目录：${catalog.length} 段（第一批发行的 ${catalog.filter((entry) => entry.tier === 1).length} 段），本次处理 ${entries.length} 段。`);

/** 清单里已入库的片段：assetId → 条目（用来判断文本和生成参数有没有变） */
const listed = new Map();
const manifestFile = pathOf('public/assets/manifest.json');
if (existsSync(manifestFile)) {
  try {
    for (const asset of JSON.parse(readFileSync(manifestFile, 'utf8')).assets ?? []) listed.set(asset.assetId, asset);
  } catch {
    console.log('  现有清单读不出来，按全部重做处理。');
  }
}

mkdirSync(WORK, { recursive: true });

/**
 * 断点记录（.cache/voice-progress.json）：这次运行里已经做完、但清单还没登记的片段。
 * 清单只在最后更新一次；几千段的在线生成中途断了（断网、关机），下一次 --only-missing 接着往下做，不用从头再来。
 * 结构：{ <声音>: { gen: <生成参数签名>, done: { <片段 id>: <文本哈希> } } }；签名对不上的记录不认。
 */
const PROGRESS_FILE = `${CACHE}voice-progress.json`;
let progress = {};
try {
  const saved = JSON.parse(readFileSync(PROGRESS_FILE, 'utf8'));
  progress = saved && typeof saved === 'object' ? saved : {};
} catch {
  // 没有记录：第一次运行，或者上次已经正常做完
}
const saveProgress = () => writeFileSync(PROGRESS_FILE, JSON.stringify(progress), 'utf8');

let failures = 0;
for (const voice of voices) {
  const started = Date.now();
  const signature = voiceSignature(voice);
  const outDir = pathOf(`public/assets/audio/voice/${voice.id}/`);
  const fileOf = (id) => `${outDir}${id}.mp3`;
  const isEdge = voice.engine === 'edge';
  // 上次中断前做完的片段：只认生成参数签名一样的
  const resumed = onlyMissing && progress[voice.id]?.gen === signature ? progress[voice.id].done ?? {} : {};
  /** 这次运行里做完的片段（片段 id → 文本哈希），写进断点记录 */
  const done = {};
  let todo = entries;
  let kept = 0;
  let resumedCount = 0;
  let orphans = 0;
  if (onlyMissing) {
    mkdirSync(outDir, { recursive: true });
    todo = entries.filter((entry) => {
      if (!existsSync(fileOf(entry.id))) return true;
      const asset = listed.get(`voice.${voice.id}.${entry.id}`);
      const hash = textHash(entry.text);
      if (asset?.hash === hash && asset?.gen === signature) {
        kept += 1;
        return false;
      }
      if (resumed[entry.id] === hash) {
        resumedCount += 1;
        return false;
      }
      return true;
    });
    // 第一批发行的片段排在第二批（双色花束、两份甜品这类）前面：中途断了，先做完的是各处都会读到的
    todo.sort((a, b) => a.tier - b.tier);
    // 目录里已经不在语音目录里的旧文件：清单不会再引用它们，删掉免得跟着发布
    const ids = new Set(catalog.map((entry) => entry.id));
    for (const name of readdirSync(outDir)) {
      if (name.endsWith('.mp3') && !ids.has(name.slice(0, -4))) {
        rmSync(`${outDir}${name}`, { force: true });
        orphans += 1;
      }
    }
  } else {
    // 重做：清掉这次要生成的片段和已经不在语音目录里的旧文件（其他批次的文件不动）
    mkdirSync(outDir, { recursive: true });
    const ids = new Set(catalog.map((entry) => entry.id));
    for (const name of readdirSync(outDir)) {
      const id = name.endsWith('.mp3') ? name.slice(0, -4) : '';
      if (!id || !ids.has(id) || todo.some((entry) => entry.id === id)) rmSync(`${outDir}${name}`, { force: true });
    }
  }
  console.log(`${voice.id}（${voice.label}）：要生成 ${todo.length} 段${kept ? `，已有的 ${kept} 段没有重做` : ''}${resumedCount ? `，上次中断前做完的 ${resumedCount} 段没有重做` : ''}${orphans ? `，清掉了 ${orphans} 个不再需要的旧文件` : ''}。`);
  if (!todo.length) continue;

  const rawDir = `${WORK}${voice.id}-raw/`;
  rmSync(rawDir, { recursive: true, force: true });
  mkdirSync(rawDir, { recursive: true });
  /** 后期处理一段合成好的音频：整理成游戏里用的格式并核对。做坏的文件不留（清单只看文件在不在，留着会被当成「已入库」） */
  const finish = async (entry, rawFile) => {
    const output = fileOf(entry.id);
    try {
      await polish(voice, rawFile, output);
      const duration = await durationOf(output);
      const size = statSync(output).size;
      if (size < 1500 || duration < 0.25) throw new Error(`生成出来的音频太短（${duration.toFixed(2)} 秒）`);
      done[entry.id] = textHash(entry.text);
      return { size, duration };
    } catch (error) {
      rmSync(output, { force: true });
      throw error;
    } finally {
      rmSync(rawFile, { force: true });
    }
  };
  /** 一批的结果：成功的累加进去，失败的逐条打印（接口不通之后没轮到的不算失败）。返回做成功的段数 */
  const collect = (list, results, outage = '') => {
    let made = 0;
    for (const [index, result] of results.entries()) {
      if (result.ok) {
        made += 1;
        bytes += result.value.size;
        seconds += result.value.duration;
      } else if (!outage) {
        console.log(`  失败 ${list[index].id}（${list[index].text}）：${String(result.error.message).split('\n')[0]}`);
      }
    }
    return made;
  };
  let made = 0;
  let bytes = 0;
  let seconds = 0;
  if (isEdge) {
    // 微软的在线语音逐段请求（每段 2–3 秒），按 --jobs 并行，每段合成完接着做后期。单段失败隔一会儿重试，
    // 几次都不行只算这一段失败，不耽误其它片段；连续失败说明接口整体不通，停下来报告，其余留给下一次。
    // 分批进行、每批结束记一次断点：中途断了，最多丢一批。
    let streak = 0;
    let outage = '';
    for (let offset = 0; offset < todo.length && !outage; offset += EDGE_BATCH) {
      const batch = todo.slice(offset, offset + EDGE_BATCH);
      const results = await pool(batch, jobs, async (entry) => {
        if (outage) throw new Error('微软接口不通，这一轮先不做');
        const rawFile = `${rawDir}${entry.id}.mp3`;
        try {
          await synthesizeEdgeReliably(voice, entry.text, rawFile);
        } catch (error) {
          streak += 1;
          if (streak >= OUTAGE_STREAK) outage = String(error.message).split('\n')[0];
          throw error;
        }
        streak = 0;
        return finish(entry, rawFile);
      });
      made += collect(batch, results, outage);
      progress[voice.id] = { gen: signature, done: { ...resumed, ...done } };
      saveProgress();
      console.log(`  ${voice.id}：${Math.min(offset + batch.length, todo.length)} / ${todo.length}`);
    }
    if (outage) console.log(`  合成中断：${outage}。已经做完的 ${made} 段保留，其余的下一次运行接着做。`);
  } else {
    try {
      const model = await piperModel();
      // 显卡只有一个：用显卡推理时只开一个进程（多个进程会互相抢）
      const workers = piperGpu ? 1 : jobs;
      const shardSize = Math.ceil(todo.length / workers);
      const shards = Array.from({ length: workers }, (_, index) => todo.slice(index * shardSize, (index + 1) * shardSize)).filter((shard) => shard.length);
      await Promise.all(shards.map((shard, index) => synthesizePiper(voice, shard, index, model, rawDir)));
    } catch (error) {
      // Piper 这一步整体失败（模型没下载好、工具不在 PATH）：已有的文件不动，直接报告
      failures += todo.length;
      console.log(`  合成失败：${String(error.message).split('\n')[0]}`);
      rmSync(rawDir, { recursive: true, force: true });
      continue;
    }
    made = collect(todo, await pool(todo, jobs, (entry) => finish(entry, `${rawDir}${entry.id}.wav`)));
    progress[voice.id] = { gen: signature, done: { ...resumed, ...done } };
    saveProgress();
  }
  failures += todo.length - made;
  console.log(
    `${voice.id}：新做 ${made} 段共 ${(bytes / 1024).toFixed(0)} KB，平均每段 ${(seconds / Math.max(made, 1)).toFixed(2)} 秒，用时 ${((Date.now() - started) / 1000).toFixed(0)} 秒${todo.length - made ? `，没有做成功 ${todo.length - made} 段` : ''}`,
  );
  rmSync(rawDir, { recursive: true, force: true });
}
rmSync(WORK, { recursive: true, force: true });

if (failures) process.exitCode = 1;
// 清单要跟着音频文件走：有文件就是 ready。放在这里做是因为 npm 会把 `npm run voice -- xxx` 的参数接在整条命令的最后，
// 清单那一步不能和生成音频写在同一个 npm script 里用 && 连起来（那样参数会落到清单那一步，音频那一步收不到，变成整套重做）
const manifest = spawnSync(process.execPath, [pathOf('scripts/gen-manifest.mjs')], { stdio: 'inherit' });
if (manifest.status !== 0) {
  process.exitCode = 1;
  console.log('素材清单没有更新成功，请手动运行 npm run manifest。');
} else {
  // 清单已经登记了所有做完的片段，断点记录用不上了（没做成功的那些下一次照常重做）
  rmSync(PROGRESS_FILE, { force: true });
}
console.log(failures ? `有 ${failures} 段没有生成成功，见上面的「失败」。` : '完成，素材清单已更新。');
