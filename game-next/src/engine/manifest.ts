/**
 * 素材清单（manifest.json）的结构（docs/9 §11.6）。由 scripts/assets-build.mjs 生成，运行时只读。
 * 每个素材有全局稳定的 assetId；内容 JSON 只引用逻辑 ID，不写任何 URL。
 */

export interface AssetLicense {
  name: string;
  source?: string;
  note?: string;
}

export interface AtlasManifestEntry {
  /** 图集名；Phaser 纹理键是 `包名@图集名`，带上包名是为了不误删共享纹理 */
  name: string;
  /** 相对 assets 目录的路径 */
  image: string;
  json: string;
  width: number;
  height: number;
  sha256: string;
  size: number;
}

export type AssetEntry =
  | { assetId: string; kind: 'frame'; atlas: string; frame: string; licenseId: string }
  | { assetId: string; kind: 'image'; path: string; sha256: string; size: number; licenseId: string };

export interface PackManifest {
  id: string;
  atlases: AtlasManifestEntry[];
  assets: AssetEntry[];
}

export interface AudioManifestEntry {
  assetId: string;
  kind: 'sfx' | 'voice';
  /** 语音对应的英文原文（没有则按 assetId 查） */
  text?: string;
  path: string;
  sha256: string;
  size: number;
  licenseId: string;
}

/** 给 DOM 界面直接用的 SVG 文件（物品图标、居民头像等）：矢量，在任何缩放下都清晰 */
export interface SvgManifestEntry {
  assetId: string;
  path: string;
  sha256: string;
  size: number;
  licenseId: string;
}

export interface AssetManifest {
  version: number;
  licenses: Record<string, AssetLicense>;
  packs: PackManifest[];
  audio: AudioManifestEntry[];
  svg: SvgManifestEntry[];
}

/** 读取并做最基本的结构检查；详细校验在构建期由 scripts/assets-check.mjs 完成 */
export async function fetchManifest(baseUrl: string, fetchImpl: typeof fetch = fetch): Promise<AssetManifest> {
  const url = new URL(`${baseUrl}manifest.json`, document.baseURI).href;
  const response = await fetchImpl(url, { cache: 'no-cache' });
  if (!response.ok) throw new Error(`素材清单读取失败：manifest.json（HTTP ${response.status}）`);
  const manifest = (await response.json()) as Partial<AssetManifest>;
  if (typeof manifest !== 'object' || manifest === null || !Array.isArray(manifest.packs) || !Array.isArray(manifest.audio)) {
    throw new Error('素材清单的结构不对');
  }
  // 旧一版的清单没有 svg 一节：当作没有
  return { ...manifest, svg: Array.isArray(manifest.svg) ? manifest.svg : [] } as AssetManifest;
}
