/**
 * 甜品的合成：按真实的制作状态，把容器、面糊 / 蛋糕胚、顶料一层层叠出来（docs/14 第 6.3 节）。
 *
 * 图层：容器 → 面糊 / 蛋糕胚 → 顶料。
 * 所有「放在容器上」的图共用同一张 200×200 的画布和同一套坐标：显示时叠成一样大的方块就自然对齐，
 * 缩放到多小都一样（位置按画布坐标算，不写死像素）。
 *
 * 现在只有「草莓蛋糕」画全了 S1 的图层（见 art-src/s1/build.mjs 的 recipes）。其它食谱没有 S1 图时，
 * 订单小图、托盘、图鉴里照旧用原版的 renderFoodSVG——不会出现「显示的顶料和实际做的不一样」。
 */
import type { RecipeDef } from '../../core/types';
import { renderFoodSVG } from '../food';
import { s1Asset, s1Img, s1RecipeArt, withArtFallback, type S1RecipeArt } from './assets';

/** 制作到了哪一步（和 core/cooking.ts 的 CookSession 是同一份数据） */
export interface DishProgress {
  added: Record<string, number>;
  stirred: boolean;
  baked: boolean;
  toppings: string[];
}

/** 容器画布的边长（设计单位） */
export const DISH_CANVAS = 200;

/** 把「面粉 ×2」摊开成一份一份：按加进来的先后（同一种挨在一起） */
export const addedItems = (added: Record<string, number>): string[] => Object.entries(added).flatMap(([id, n]) => Array.from({ length: n }, () => id));

/** 现在该显示容器里的什么：还没搅拌是堆着的材料，搅完是面糊，烤完是蛋糕胚 */
export type DishStage = 'pile' | 'batter' | 'base';
export const dishStageOf = (def: RecipeDef, s: DishProgress): DishStage => {
  const done = def.ingredients.every((ing) => (s.added[ing.id] ?? 0) >= ing.count);
  if (!done) return 'pile';
  if (def.process.includes('stir') && !s.stirred) return 'pile';
  if (def.process.includes('bake') && !s.baked) return 'batter';
  return 'base';
};

function place(img: HTMLImageElement, x: number, y: number, w: number, h: number): HTMLImageElement {
  Object.assign(img.style, { position: 'absolute', left: `${x}px`, top: `${y}px`, width: `${w}px`, height: `${h}px` });
  return img;
}

/** 把一张小图按它自己的锚点，摆到容器画布的 (x, y) 上。w 是显示宽度 */
function seat(base: string, id: string, x: number, y: number, w: number, k: number): HTMLImageElement {
  const img = s1Img(base, id);
  const asset = s1Asset(id);
  const [ax, ay] = asset?.anchor ?? [0.5, 0.5];
  const h = asset ? (w * asset.logical[1]) / asset.logical[0] : w;
  return place(img, x * k - w * ax, y * k - h * ay, w, h);
}

/**
 * 容器里那一层的内容（不含容器本身）。返回 null 表示这种甜品没有 S1 的图层。
 * size 是整张容器画布的显示边长（CSS 像素）。
 */
export function s1DishContent(base: string, def: RecipeDef, s: DishProgress, size: number): HTMLElement | null {
  const art: S1RecipeArt | undefined = s1RecipeArt(def.id);
  if (!art) return null;
  const k = size / DISH_CANVAS;
  const box = document.createElement('span');
  box.className = 's1-dish-content';
  box.style.width = `${size}px`;
  box.style.height = `${size}px`;
  const stage = dishStageOf(def, s);
  if (stage === 'pile') {
    // 材料堆在容器里：每一份一张小图，按加的先后落在记好的位置上
    addedItems(s.added)
      .slice(0, art.pileSpots.length)
      .forEach((id, i) => {
        const img = seat(base, `s1.ing.${id}`, art.pileSpots[i][0], art.pileSpots[i][1], size * art.pileScale, k);
        img.classList.add('s1-pile-item');
        img.dataset.ingredient = id;
        box.appendChild(img);
      });
  } else {
    box.appendChild(place(s1Img(base, art.stages[stage]), 0, 0, size, size));
  }
  s.toppings.slice(0, art.toppingSpots.length).forEach((id, i) => {
    const top = art.toppings[id];
    if (!top) return;
    const asset = s1Asset(top.asset);
    const w = size * top.scale * (asset ? asset.logical[0] / 100 : 1);
    const img = place(s1Img(base, top.asset), art.toppingSpots[i][0] * k - w * top.anchor[0], art.toppingSpots[i][1] * k - w * top.anchor[1], w, w);
    img.dataset.topping = id;
    box.appendChild(img);
  });
  return box;
}

/** 制作过程中的甜品（容器 + 现在的内容）。没有 S1 图层时返回 null */
export function s1DishProgress(base: string, def: RecipeDef, s: DishProgress, size: number): HTMLElement | null {
  const art = s1RecipeArt(def.id);
  if (!art) return null;
  const box = document.createElement('span');
  box.className = 's1-dish';
  box.style.width = `${size}px`;
  box.style.height = `${size}px`;
  box.setAttribute('aria-hidden', 'true');
  for (const id of art.vessel) box.appendChild(place(s1Img(base, id), 0, 0, size, size));
  const content = s1DishContent(base, def, s, size);
  if (content) box.appendChild(content);
  return box;
}

/** 做好的甜品（工序全做完、带着这些顶料）。没有 S1 图层时返回 null */
export function s1Dish(base: string, def: RecipeDef, toppings: string[], size: number): HTMLElement | null {
  const done: DishProgress = { added: Object.fromEntries(def.ingredients.map((ing) => [ing.id, ing.count])), stirred: true, baked: true, toppings: [...toppings] };
  return s1DishProgress(base, def, done, size);
}

/**
 * 一张甜品小图（订单气泡、托盘、完成页用）：有 S1 图层的用 S1 的合成，没有的用原版 SVG。size 是显示尺寸。
 * name 用作无障碍名称；不给就当装饰图。
 */
export function dishPicture(base: string, def: RecipeDef, toppings: string[], size: number, name = ''): HTMLElement {
  const original = (): HTMLElement => {
    const span = document.createElement('span');
    span.className = 'ing-art s1-dish-fallback';
    span.innerHTML = renderFoodSVG(def, toppings, size);
    if (name) span.firstElementChild?.setAttribute('aria-label', name);
    return span;
  };
  const s1 = s1Dish(base, def, toppings, size);
  if (s1) {
    if (name) {
      s1.removeAttribute('aria-hidden');
      s1.setAttribute('role', 'img');
      s1.setAttribute('aria-label', name);
    }
    return withArtFallback(s1, original);
  }
  return original();
}
