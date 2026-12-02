/**
 * S1「精致柔和绘本」素材的登记表。
 *
 * 清单 s1-assets.json 由 `npm run s1:build`（art-src/s1/build.mjs）生成：每个素材的 id、文件、尺寸、锚点、哈希都在里面，
 * 这里只读，不手改。代码只认素材 id（`s1.ing.flour`、`s1.char.bunny.face.happy` …），不写文件路径。
 * 这些素材同时登记在 public/assets/manifest.json（由 scripts/gen-manifest.mjs 从这份清单合并进去）。
 */
import list from './s1-assets.json';
import type { S1CharacterId, S1Expression } from '../../../art-src/s1/palette.mjs';

export interface S1Asset {
  id: string;
  /** 相对站点根目录的路径（和内容清单 manifest.json 里的 path 同一个基准） */
  file: string;
  group: string;
  label: string;
  purpose: string;
  /** 设计尺寸（CSS 像素） */
  logical: [number, number];
  /** 输出像素（设计尺寸的 2 倍） */
  width: number;
  height: number;
  /** 归一化的锚点 [x, y] */
  anchor: [number, number];
  /** 能平铺的小块：background-repeat 的方向和平铺周期 */
  repeat?: 'repeat' | 'repeat-x';
  tile?: [number, number];
  /** border-image 四边固定的像素（输出像素） */
  slice?: number;
  type: string;
  bytes: number;
  sha256: string;
  source: string;
  license: string;
}

/** 一种甜品怎么合成：容器 → 面糊 / 蛋糕胚 → 顶料。坐标都在 200 的容器画布上 */
export interface S1RecipeArt {
  vessel: string[];
  /** 工序做完一步换一张图：stir 之后是 batter，bake 之后是 base（没有的工序跳过） */
  stages: { batter: string; base: string };
  /** 还没搅拌时，材料直接堆在容器里：按加的先后落在这些位置 */
  pileSpots: [number, number][];
  pileScale: number;
  /** 顶料按加的先后落在这些位置 */
  toppingSpots: [number, number][];
  toppings: Record<string, { asset: string; scale: number; anchor: [number, number]; flat: boolean }>;
}

export interface S1AssetList {
  version: number;
  generator: string;
  source: string;
  license: string;
  scale: number;
  characters: {
    canvas: [number, number];
    anchor: [number, number];
    ids: Record<S1CharacterId, string[]>;
    expressions: S1Expression[];
    /** 游戏里哪种居民（npcs.json 的 species）用哪个角色；没列出的走原版头像 */
    species: Record<string, S1CharacterId>;
  };
  recipes: Record<string, S1RecipeArt>;
  vessels: Record<string, string[]>;
  assets: S1Asset[];
}

export const S1_LIST = list as unknown as S1AssetList;

const byId = new Map<string, S1Asset>(S1_LIST.assets.map((a) => [a.id, a]));

export const s1Asset = (id: string): S1Asset | undefined => byId.get(id);

/** 图片地址。base 是站点根地址（站点根目录或子路径部署都行），和 Game.base 是同一个基准 */
export const s1Url = (base: string, id: string): string => `${base}${s1Asset(id)?.file ?? ''}`;

/** 一张 S1 图。width 是显示宽度（CSS 像素），不给就用设计尺寸；图是装饰性的，alt 默认为空，名字由外面的控件给 */
export function s1Img(base: string, id: string, opts: { className?: string; width?: number; alt?: string } = {}): HTMLImageElement {
  const img = document.createElement('img');
  const asset = s1Asset(id);
  if (asset) img.src = `${base}${asset.file}`;
  img.alt = opts.alt ?? '';
  img.decoding = 'async';
  img.draggable = false;
  if (opts.className) img.className = opts.className;
  const w = opts.width ?? asset?.logical[0];
  if (w && asset) {
    img.width = Math.round(w);
    img.height = Math.round((w * asset.logical[1]) / asset.logical[0]);
  }
  return img;
}

/** 某个图层缺失时，用原版图替换整个组件，避免露出残缺的叠层。 */
export function withArtFallback(art: HTMLElement, fallback: () => HTMLElement): HTMLElement {
  const images = Array.from(art.querySelectorAll('img'));
  if (images.some((img) => !img.hasAttribute('src') || (img.complete && !img.naturalWidth))) return fallback();
  for (const img of images) {
    img.addEventListener('error', () => {
      if (art.parentNode) art.replaceWith(fallback());
    }, { once: true });
  }
  return art;
}

/** 把一批图先解码好。失败时带着出错的 id 抛出来，不悄悄留一张空图 */
export function s1Preload(base: string, ids: string[]): Promise<void> {
  return Promise.all(
    ids.map(
      (id) =>
        new Promise<void>((resolve, reject) => {
          const img = new Image();
          img.onload = () => resolve();
          img.onerror = () => reject(new Error(`S1 素材加载失败：${id}`));
          img.src = s1Url(base, id);
        }),
    ),
  ).then(() => undefined);
}

export const s1IngredientId = (ingredientId: string): string => `s1.ing.${ingredientId}`;
export const s1ToppingId = (toppingId: string): string => `s1.top.${toppingId}`;
/** 某种食谱有没有画全 S1 的图层（容器、面糊、蛋糕胚、顶料） */
export const s1RecipeArt = (recipeId: string): S1RecipeArt | undefined => S1_LIST.recipes[recipeId];
export const s1VesselLayers = (vessel: string): string[] => S1_LIST.vessels[vessel] ?? [];
export const S1_CHARACTER = S1_LIST.characters;

/** 角色某个图层的 id：who = bunny / bear，layer = body / ears.happy / face.expectant … */
export const s1CharacterAsset = (who: S1CharacterId, layer: string): string => `s1.char.${who}.${layer}`;
