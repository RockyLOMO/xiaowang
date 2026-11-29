// scripts/voices.mjs 的类型说明：单元测试会直接读这份配置，和素材清单核对。
// 增减字段时两边一起改。
export interface VoiceConfig {
  /** 声音包 id，也是音频目录名和设置里保存的值 */
  id: string;
  /** 家长中心里显示的名字 */
  label: string;
  lang: string;
  engine: 'edge' | 'piper';
  /** engine = 'edge'：微软的发音人名称和语速 */
  voice?: string;
  rate?: string;
  /** engine = 'piper'：语速（越大越慢）和音调倍数（1 = 不变） */
  lengthScale?: number;
  pitch?: number;
  /** 新角色的默认声音 */
  default?: boolean;
  license: string;
  source: string;
}

export interface PiperModel {
  file: string;
  url: string;
  md5: string;
  configUrl: string;
  configMd5: string;
}

export const SAMPLE_WORD: string;
export const VOICES: readonly VoiceConfig[];
export const PIPER_MODEL: PiperModel;
export const DEFAULT_VOICE: string;
export function voiceAsset(voice: VoiceConfig, clipKey: string): {
  assetId: string;
  type: 'audio';
  path: string;
  status: 'pending';
  fallback: string;
  license: string;
  source: string;
  version: string;
};
