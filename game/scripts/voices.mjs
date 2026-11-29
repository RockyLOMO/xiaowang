// 英语单词朗读用的声音包。生成脚本（gen-voice.mjs）和素材清单脚本（gen-manifest.mjs）共用这一份配置，
// 游戏运行时只读清单（manifest.json 里的 voices 和 voice.<声音>.<单词> 条目），不读这个文件。
//
// 一套声音 = 一个目录 public/assets/audio/voice/<id>/，里面每个英语单词一个 mp3（文件名是单词 id，空格等换成 -）。
// 增减声音包：在这里加 / 删一项，运行 npm run voice 生成文件（清单会自动更新）。
// 家长中心「声音与动效」里列出的就是这里的声音，再加一项「设备自带」。

export const SAMPLE_WORD = 'strawberry'; // 家长中心里「试听」用的单词

export const VOICES = [
  {
    id: 'maisie',
    label: '微软女童声（英音）',
    lang: 'en-GB',
    engine: 'edge',
    voice: 'en-GB-MaisieNeural',
    rate: '-10%',
    // 新角色的默认声音。对外正式发布前请先看下面 license 的说明。
    default: true,
    license: '未确认：微软 Edge 在线语音生成的音频能不能对外分发，没有明确的授权。自己家里用没有问题；公开发布前请先确认，或把默认声音换成下面两套 Piper 的声音。',
    source: 'Microsoft Edge 在线语音 en-GB-MaisieNeural，用 edge-tts 生成（scripts/gen-voice.mjs）',
  },
  {
    id: 'cori',
    label: '英音女声（Piper）',
    lang: 'en-GB',
    engine: 'piper',
    lengthScale: 1.1,
    pitch: 1,
    license: '可随项目分发：模型用 LibriVox 的公有领域录音训练（见模型卡），生成工具 Piper 是 MIT 许可。',
    source: 'Piper 声音模型 en_GB-cori-high（huggingface.co/rhasspy/piper-voices），在本机离线生成（scripts/gen-voice.mjs）',
  },
  {
    id: 'cori-bright',
    label: '英音女声·调亮（Piper）',
    lang: 'en-GB',
    engine: 'piper',
    lengthScale: 1.1,
    // 在 cori 的基础上把音调调高 15%，听起来年轻一些（不是真正的童声）
    pitch: 1.15,
    license: '可随项目分发：模型用 LibriVox 的公有领域录音训练（见模型卡），生成工具 Piper 是 MIT 许可。',
    source: '同 cori，再用 ffmpeg rubberband 把音调调高 15%（scripts/gen-voice.mjs）',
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
