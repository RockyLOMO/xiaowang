/**
 * 预览页用到的全部素材 id（纯数据，不碰 DOM）。
 *
 * `scripts/validate-assets.mjs` 会把这里的每个 id 拿到 manifest.json 里对一遍：
 * 代码要的素材清单里必须有，少一个就报错。
 */
import type { ViewName } from '../shared/layout.ts';
import { VIEW_NAMES } from '../shared/layout.ts';
import { CHARACTERS, EXPRESSIONS } from '../shared/palette.ts';
import { FOODS } from '../shared/prototypeState.ts';

export const UI_NAMES = ['back', 'sound', 'muted', 'coin', 'undo', 'check', 'heart', 'star'] as const;
export const BOWL_TOOLS = ['bowl-back', 'bowl-front', 'spoon', 'plate', 'cake'] as const;

const characterLayers = (who: (typeof CHARACTERS)[number]): string[] => ['body', ...EXPRESSIONS.flatMap((e) => [`ears.${e}`, `face.${e}`, `arms.${e}`])].map((layer) => `character.${who}.${layer}`);

/** 关键画面（一个风格、一个视口）要加载的素材 */
export function sceneAssetIds(view: ViewName): string[] {
  return [
    `scene.back.${view}`,
    `scene.counter.${view}`,
    ...FOODS.map((food) => `food.${food}`),
    ...BOWL_TOOLS.map((tool) => `food.${tool}`),
    ...UI_NAMES.map((name) => `ui.${name}`),
    ...characterLayers('bunny'),
  ];
}

/** 角色页和图标页要加载的素材（一个风格） */
export function sheetAssetIds(): string[] {
  return [
    ...FOODS.map((food) => `food.${food}`),
    ...BOWL_TOOLS.map((tool) => `food.${tool}`),
    ...UI_NAMES.map((name) => `ui.${name}`),
    ...CHARACTERS.flatMap(characterLayers),
  ];
}

/** 生成出来、也应该在清单里的全部 id（一个风格） */
export function allAssetIds(): string[] {
  return [...new Set([...VIEW_NAMES.flatMap(sceneAssetIds), ...sheetAssetIds()])];
}
