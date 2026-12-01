/**
 * 素材注册表（docs/9 §11.6）：按 assetId 找到帧，管理素材包的加载状态和引用计数。
 *
 * - common 常驻；其它包按场景懒加载。
 * - 场景进入时 acquire，场景 SHUTDOWN 时 release；引用计数到 0 的包在下一帧释放纹理
 *   （那时场景已经停掉，不会有游戏对象还指着这些纹理）。
 * - 纹理键里带包名和图集名，释放时只删自己这一个。
 */
import Phaser from 'phaser';
import { fetchManifest, type AssetEntry, type AssetManifest, type AtlasManifestEntry, type AudioManifestEntry, type PackManifest } from './manifest';

interface AssetRecord {
  entry: AssetEntry;
  packId: string;
}

const EMPTY_MANIFEST: AssetManifest = { version: 0, licenses: {}, packs: [], audio: [], svg: [] };

export function atlasKey(packId: string, atlasName: string): string {
  return `${packId}@${atlasName}`;
}

export class AssetRegistry {
  private manifest: AssetManifest = EMPTY_MANIFEST;
  private readonly entries = new Map<string, AssetRecord>();
  private readonly packs = new Map<string, PackManifest>();
  private readonly loaded = new Set<string>();
  private readonly users = new Map<string, number>();

  constructor(
    private game: Phaser.Game,
    readonly baseUrl: string,
  ) {}

  /** 读取素材清单。启动时调用一次；读之前注册表是空的（什么都查不到） */
  async load(fetchImpl: typeof fetch = fetch): Promise<void> {
    const manifest = await fetchManifest(this.baseUrl, fetchImpl);
    for (const pack of manifest.packs) {
      this.packs.set(pack.id, pack);
      for (const asset of pack.assets) {
        if (this.entries.has(asset.assetId)) throw new Error(`素材 ID 重复：${asset.assetId}`);
        this.entries.set(asset.assetId, { entry: asset, packId: pack.id });
      }
    }
    this.manifest = manifest;
  }

  /** 相对 assets 目录的路径 → 完整地址。按页面地址解析，根路径和子路径部署都能用 */
  url(relativePath: string): string {
    return new URL(`${this.baseUrl}${relativePath}`, document.baseURI).href;
  }

  has(assetId: string): boolean {
    return this.entries.has(assetId);
  }

  packIdOf(assetId: string): string | undefined {
    return this.entries.get(assetId)?.packId;
  }

  /**
   * 这个素材对应的 Phaser 纹理键和帧名。
   * 素材不存在、或者所在包还没加载时返回 null——场景据此画占位图，而不是带着坏纹理启动。
   */
  frame(assetId: string): { key: string; frame?: string } | null {
    const record = this.entries.get(assetId);
    if (!record || !this.loaded.has(record.packId)) return null;
    const entry = record.entry;
    return entry.kind === 'frame' ? { key: atlasKey(record.packId, entry.atlas), frame: entry.frame } : { key: entry.assetId };
  }

  isPackLoaded(packId: string): boolean {
    return this.loaded.has(packId);
  }

  hasPack(packId: string): boolean {
    return this.packs.has(packId);
  }

  /** 清单里没有登记的包（内容还没做）：调用方要当它加载失败处理 */
  missingPacks(packIds: readonly string[]): string[] {
    return packIds.filter((packId) => !this.packs.has(packId));
  }

  atlasesOf(packId: string): AtlasManifestEntry[] {
    return this.packs.get(packId)?.atlases ?? [];
  }

  /** 把一个包里还没加载的文件加进场景的加载队列 */
  enqueue(loader: Phaser.Loader.LoaderPlugin, packId: string): number {
    const pack = this.packs.get(packId);
    if (!pack || this.loaded.has(packId)) return 0;
    for (const atlas of pack.atlases) {
      loader.atlas(atlasKey(packId, atlas.name), this.url(atlas.image), this.url(atlas.json));
    }
    for (const asset of pack.assets) {
      if (asset.kind === 'image') loader.image(asset.assetId, this.url(asset.path));
    }
    return pack.atlases.length + pack.assets.filter((asset) => asset.kind === 'image').length;
  }

  markLoaded(packId: string): void {
    this.loaded.add(packId);
  }

  /** 加载失败后清掉可能已经进来的半截纹理和图集数据，下次重试才能重新加载 */
  forget(packId: string): void {
    this.loaded.delete(packId);
    const pack = this.packs.get(packId);
    if (!pack) return;
    for (const atlas of pack.atlases) {
      const key = atlasKey(packId, atlas.name);
      if (this.game.textures.exists(key)) this.game.textures.remove(key);
      if (this.game.cache.json.exists(key)) this.game.cache.json.remove(key);
    }
    for (const asset of pack.assets) {
      if (asset.kind === 'image' && this.game.textures.exists(asset.assetId)) this.game.textures.remove(asset.assetId);
    }
  }

  /** 场景开始使用一个包；返回释放函数（场景 SHUTDOWN 时调用） */
  acquire(packId: string): () => void {
    if (!this.packs.has(packId)) return (): void => undefined;
    this.users.set(packId, (this.users.get(packId) ?? 0) + 1);
    let released = false;
    return (): void => {
      if (released) return;
      released = true;
      this.release(packId);
    };
  }

  private release(packId: string): void {
    const left = (this.users.get(packId) ?? 1) - 1;
    if (left > 0) {
      this.users.set(packId, left);
      return;
    }
    this.users.delete(packId);
    if (packId === 'common') return; // 常驻
    // 等一帧再释放：同一帧里刚启动的下一个场景如果还要用这个包，会先 acquire
    this.game.events.once(Phaser.Core.Events.POST_STEP, () => {
      if ((this.users.get(packId) ?? 0) === 0) this.unload(packId);
    });
  }

  unload(packId: string): void {
    const pack = this.packs.get(packId);
    if (!pack || !this.loaded.has(packId)) return;
    for (const atlas of pack.atlases) {
      const key = atlasKey(packId, atlas.name);
      if (this.game.textures.exists(key)) this.game.textures.remove(key);
      if (this.game.cache.json.exists(key)) this.game.cache.json.remove(key);
    }
    for (const asset of pack.assets) {
      if (asset.kind === 'image' && this.game.textures.exists(asset.assetId)) this.game.textures.remove(asset.assetId);
    }
    this.loaded.delete(packId);
  }

  audio(assetId: string): AudioManifestEntry | undefined {
    return this.manifest.audio.find((entry) => entry.assetId === assetId);
  }

  audioEntries(): readonly AudioManifestEntry[] {
    return this.manifest.audio;
  }

  /** 给 DOM 用的 SVG 文件地址（物品图标、居民头像）；清单里没有这个文件时返回 null */
  svgUrl(assetId: string): string | null {
    const entry = this.manifest.svg.find((item) => item.assetId === assetId);
    return entry ? this.url(entry.path) : null;
  }

  /** 做一个 img 元素；没有对应文件时返回 null，调用方自己画占位 */
  svgImage(assetId: string, alt = ''): HTMLImageElement | null {
    const url = this.svgUrl(assetId);
    if (!url) return null;
    const image = new Image();
    image.src = url;
    image.alt = alt;
    image.decoding = 'async';
    image.draggable = false;
    return image;
  }

  /** 按英文原文找本地语音；找到时返回 assetId */
  voiceForText(text: string): AudioManifestEntry | undefined {
    const normalized = text.trim().toLowerCase();
    return this.manifest.audio.find((entry) => entry.kind === 'voice' && (entry.text?.trim().toLowerCase() === normalized || entry.assetId === `voice.${voiceSlug(text)}`));
  }

  /** 素材纹理解码后占用的字节数（RGBA），调试快照用。不含文字对象自己的临时画布 */
  textureBytes(): number {
    let total = 0;
    const measure = (key: string): void => {
      const source = this.game.textures.get(key)?.source[0];
      if (source) total += source.width * source.height * 4;
    };
    for (const pack of this.manifest.packs) {
      for (const atlas of pack.atlases) {
        const key = atlasKey(pack.id, atlas.name);
        if (this.game.textures.exists(key)) measure(key);
      }
      for (const asset of pack.assets) {
        if (asset.kind === 'image' && this.game.textures.exists(asset.assetId)) measure(asset.assetId);
      }
    }
    return total;
  }

  /** 当前在显存里的素材纹理数量（图集 + 独立图片）。不含文字对象自己画的临时画布，也不含 Phaser 的内置白图 */
  textureCount(): number {
    let count = 0;
    for (const pack of this.manifest.packs) {
      for (const atlas of pack.atlases) {
        if (this.game.textures.exists(atlasKey(pack.id, atlas.name))) count += 1;
      }
      for (const asset of pack.assets) {
        if (asset.kind === 'image' && this.game.textures.exists(asset.assetId)) count += 1;
      }
    }
    return count;
  }
}

/** 语音 ID 的写法：小写，连续的非字母数字压成一个连字符（沿用旧工程 voiceKeyOf 的规则） */
export function voiceSlug(text: string): string {
  return text.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
}
