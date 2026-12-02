/**
 * 素材登记表：代码只认素材 id，不写文件路径。
 *
 * 清单是 public/assets/manifest.json（由 `npm run assets:build` 生成），里面记着每个素材的
 * 文件、像素尺寸、锚点、用途、来源、许可和哈希。这里负责读清单、按 id 取地址、预加载。
 * 缺素材时直接报错，不悄悄换成别的东西。
 */
import type { StyleId } from './palette.ts';

export interface ManifestAsset {
  file: string;
  kind: 'sprite' | 'background';
  label: string;
  width: number;
  height: number;
  /** 锚点，0–1 的归一化坐标 */
  anchor: [number, number];
  purpose: string;
  source: string;
  license: string;
  sha256: string;
  bytes: number;
}

export interface AssetManifest {
  version: number;
  generator: string;
  source: string;
  note: string;
  styles: Record<string, { name: string; assets: Record<string, ManifestAsset> }>;
}

/** id 的组：food.strawberry、ui.back、character.bunny.face.happy、scene.back.desktop */
export type AssetGroup = 'food' | 'ui' | 'character' | 'scene';

export class AssetRegistry {
  private readonly loading = new Map<string, Promise<void>>();

  private constructor(private readonly manifest: AssetManifest) {}

  static async load(url = new URL('assets/manifest.json', document.baseURI)): Promise<AssetRegistry> {
    const response = await fetch(url);
    if (!response.ok) throw new Error(`读不到素材清单 ${url.href}（HTTP ${response.status}）。先运行 npm run assets:build。`);
    return new AssetRegistry(await response.json());
  }

  styles(): StyleId[] {
    return Object.keys(this.manifest.styles).filter((id): id is StyleId => id === 's1' || id === 's2');
  }

  has(style: StyleId, id: string): boolean {
    return Boolean(this.manifest.styles[style]?.assets[id]);
  }

  get(style: StyleId, id: string): ManifestAsset {
    const asset = this.manifest.styles[style]?.assets[id];
    if (!asset) throw new Error(`素材清单里没有 ${style} / ${id}`);
    return asset;
  }

  url(style: StyleId, id: string): string {
    return new URL(`assets/${this.get(style, id).file}`, document.baseURI).href;
  }

  /** 某一组里的全部 id */
  ids(style: StyleId, group: AssetGroup): string[] {
    return Object.keys(this.manifest.styles[style]?.assets ?? {}).filter((id) => id.startsWith(`${group}.`));
  }

  /** 预加载一组素材并等它们解码完；有一个读不出来就整体失败，并说是哪一个 */
  preload(style: StyleId, ids: string[]): Promise<void> {
    const key = `${style}:${[...ids].sort().join('|')}`;
    const cached = this.loading.get(key);
    if (cached) return cached;
    const task = Promise.all(
      ids.map(async (id) => {
        const image = new Image();
        image.decoding = 'async';
        image.src = this.url(style, id);
        try {
          await image.decode();
        } catch {
          throw new Error(`素材读不出来：${style} / ${id}（${image.src}）`);
        }
      }),
    ).then(() => undefined);
    this.loading.set(key, task);
    return task;
  }
}

/** 角色图层的 id：character.<who>.<layer> */
export const characterAsset = (who: 'bunny' | 'bear', layer: string): string => `character.${who}.${layer}`;
/** 界面图标的 id：ui.<name> */
export const uiAsset = (name: string): string => `ui.${name}`;
/** 食材的 id：food.<name> */
export const foodAsset = (name: string): string => `food.${name}`;
/** 背景层的 id：scene.<back|counter>.<view> */
export const sceneAsset = (layer: 'back' | 'counter', view: string): string => `scene.${layer}.${view}`;
