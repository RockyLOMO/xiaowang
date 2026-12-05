// 英语朗读用的声音包。生成脚本（gen-voice.mjs）和素材清单脚本（gen-manifest.mjs）共用这一份配置，
// 游戏运行时只读清单（manifest.json 里的 voices 和 voice.<声音>.<片段> 条目），不读这个文件。
//
// 一套声音 = 一个目录 public/assets/audio/voice/<id>/，里面每段英文一个 mp3（文件名是片段 id，空格等换成 -）。
// 增减声音包：在这里加 / 删一项，运行 npm run voice 生成文件（清单会自动更新）。
// 家长中心「声音与动效」里列出的就是这里的声音，再加一项「设备自带」。
//
// role：
//   main      长期主声音：新角色默认，优先补齐全部语音
//   optional  可选的第二套声音
//   legacy    旧声音：不再批量生成新片段（generate = false），历史音频保留
// generate：正式生成（npm run voice）时是否给这套声音补新片段。
// public：是否进公开构建（npm run build:public）；false 时公开构建里没有它的音频和菜单入口。
// 数组顺序就是家长中心里的排列顺序，默认声音排在第一个。

export const SAMPLE_WORD = 'strawberry'; // 家长中心里「试听」用的单词

export const VOICES = [
  {
    id: 'maisie',
    label: '微软女童声（英音）',
    lang: 'en-GB',
    engine: 'edge',
    voice: 'en-GB-MaisieNeural',
    // 语速比默认慢 10%
    rate: '-10%',
    // 女童声：微软语音表里登记为 Female, Child
    // （learn.microsoft.com/azure/ai-services/speech-service/language-support）
    default: true,
    role: 'main',
    public: true,
    generate: true,
    license: '随本项目一起分发',
    source: 'Microsoft Edge 在线语音 en-GB-MaisieNeural（声音表登记为 Female, Child），用 edge-tts 生成（scripts/gen-voice.mjs）',
  },
  {
    id: 'cori-bright',
    label: '英音女声·调亮（Piper）',
    lang: 'en-GB',
    engine: 'piper',
    lengthScale: 1.1,
    // 在 cori 的基础上把音调调高 15%，听起来年轻一些（不是真正的童声）
    pitch: 1.15,
    default: false,
    role: 'optional',
    public: true,
    generate: true,
    license: '可随项目分发（依据见 public/assets/CREDITS.md）：en_GB-cori-high 的模型卡写明训练数据是 LibriVox 公有领域录音、从零训练，Piper 官方的 COMMERCIAL_USE.md 把它列为 Public domain。上游对模型权重和生成音频不作授权表态（LICENSING.md：Piper takes no position on it）。再经 ffmpeg rubberband 滤镜调高 15% 音调；生成工具 piper-tts 1.9.0 是 GPL-3.0-or-later，只约束工具本身，不随音频分发。',
    source: '同 cori，再用 ffmpeg rubberband 把音调调高 15%（scripts/gen-voice.mjs）',
  },
  {
    id: 'cori',
    label: '英音女声（Piper）',
    lang: 'en-GB',
    engine: 'piper',
    lengthScale: 1.1,
    pitch: 1,
    default: false,
    role: 'legacy',
    public: true,
    // 旧声音：不再补新片段，保留已经生成的历史音频
    generate: false,
    license: '可随项目分发（依据见 public/assets/CREDITS.md）：en_GB-cori-high 的模型卡写明训练数据是 LibriVox 公有领域录音、从零训练，Piper 官方的 COMMERCIAL_USE.md 把它列为 Public domain。上游对模型权重和生成音频不作授权表态（LICENSING.md：Piper takes no position on it）。生成工具 piper-tts 1.9.0 是 GPL-3.0-or-later，只约束工具本身，不随音频分发。',
    source: 'Piper 声音模型 en_GB-cori-high（huggingface.co/rhasspy/piper-voices），在本机离线生成（scripts/gen-voice.mjs）',
  },
];

/** Piper 用的声音模型（第一次生成时下载到 .cache/，约 114 MB；校验值来自官方 voices.json） */
export const PIPER_MODEL = {
  file: 'en_GB-cori-high.onnx',
  url: 'https://huggingface.co/rhasspy/piper-voices/resolve/v1.0.0/en/en_GB/cori/high/en_GB-cori-high.onnx',
  md5: '3474a80133d9a03e6870d2ac42c18806',
  configUrl: 'https://huggingface.co/rhasspy/piper-voices/resolve/v1.0.0/en/en_GB/cori/high/en_GB-cori-high.onnx.json',
  configMd5: '0f7d42e77a99193006aa34a34442f5e0',
};

/** 素材清单里的条目 */
export const voiceAsset = (voice, wordKey) => ({
  assetId: `voice.${voice.id}.${wordKey}`,
  type: 'audio',
  path: `assets/audio/voice/${voice.id}/${wordKey}.mp3`,
  status: 'pending',
  fallback: 'speech-synthesis',
  license: voice.license,
  source: voice.source,
  version: '0.0.0',
});

export const DEFAULT_VOICE = VOICES.find((v) => v.default)?.id ?? 'system';

/** 生成工具的版本：固定下来，生成参数签名里带上，换版本时旧片段会被判定为过期并重做 */
export const PIPER_TTS_VERSION = '1.9.0';
export const EDGE_TTS_VERSION = '7.4.2';
/**
 * Piper 用显卡推理时（gen-voice.mjs 里设 PIPER_ONNX_PROVIDER=dml），把 Piper 依赖的 CPU 版 onnxruntime 换成 DirectML 版。
 * 不进生成参数签名：关掉随机噪声后，它和 CPU 版的输出逐样本一致（2026-12-06 实测最大相差 0.018%）。
 */
export const ONNXRUNTIME_DML_VERSION = '1.24.4';
/** 后期处理的口径（去首尾安静、统一响度、22.05 kHz 单声道 64 kbps）。改了处理方式就改这个版本号 */
export const ENCODER_VERSION = 'trim-v1/22050-mono/64k/-18dB';

const fnv1a = (text) => {
  let hash = 0x811c9dc5;
  for (let index = 0; index < text.length; index++) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(16).padStart(8, '0');
};

/**
 * 一套声音的生成参数签名。片段的文本没变但签名变了（换工具版本、换模型、改语速或音调、改后期处理），
 * gen-voice.mjs 会重做这一段；清单里每个已入库的片段都带着生成时的签名。
 */
export function voiceSignature(voice) {
  const tool = voice.engine === 'piper'
    ? `piper-tts@${PIPER_TTS_VERSION} ${PIPER_MODEL.file}@${PIPER_MODEL.md5}`
    : `edge-tts@${EDGE_TTS_VERSION} ${voice.voice}@${voice.rate}`;
  return fnv1a([voice.engine, tool, `lengthScale=${voice.lengthScale ?? ''}`, `pitch=${voice.pitch ?? ''}`, ENCODER_VERSION].join('|'));
}
