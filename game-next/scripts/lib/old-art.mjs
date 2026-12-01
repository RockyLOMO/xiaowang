// 从旧工程导入独立的矢量图：家具、甜品、食材、宠物、居民头像、小镇建筑和背景、物品图标。
//
// 旧工程的美术全部是 game/src/renderers/*.ts 里的内联 SVG 字符串。这里用 esbuild（Vite 自带的）
// 把那几个渲染模块打包成一个临时文件、执行一次，把每个资源导出成独立的 SVG 源文件，
// 存到 art-src/imported/。之后素材流水线只读这些源文件，不再依赖旧工程的代码。
// 旧工程本身一个字节都不改。
import { access, mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { pathToFileURL } from 'node:url';

const ENTRY = `
export { renderFurnitureSVG } from '../game/src/renderers/furniture';
export { renderFoodSVG, renderIngredientSVG } from '../game/src/renderers/food';
export { renderPetSVG } from '../game/src/renderers/pets';
export { renderNpcAvatarSVG } from '../game/src/renderers/npcs';
export { renderTownSVG, buildingThumbSVG, BUILDINGS } from '../game/src/renderers/buildings';
export { renderItemIconSVG } from '../game/src/renderers/items';
`;

/** 读 svg 根元素上的 viewBox（或 width / height），按比例改写 width / height */
export function retina(svg, scale) {
  const original = svg.match(/<svg\b[^>]*>/)?.[0] ?? '';
  // 旧工程的 SVG 是直接塞进页面里的，所以没写 xmlns；作为独立文件加载时必须有
  const withNamespace = original.includes('xmlns=') ? original : original.replace('<svg', '<svg xmlns="http://www.w3.org/2000/svg"');
  const viewBox = withNamespace.match(/viewBox="([\d.\-\s]+)"/);
  const sized = viewBox
    ? withNamespace
        .replace(/\swidth="[^"]*"/, '')
        .replace(/\sheight="[^"]*"/, '')
        .replace('<svg', `<svg width="${Math.round(Number(viewBox[1].trim().split(/\s+/)[2]) * scale)}" height="${Math.round(Number(viewBox[1].trim().split(/\s+/)[3]) * scale)}"`)
    : withNamespace
        .replace(/\swidth="[\d.]+"/, ` width="${Math.round(Number(withNamespace.match(/\swidth="([\d.]+)"/)?.[1] ?? 0) * scale)}"`)
        .replace(/\sheight="[\d.]+"/, ` height="${Math.round(Number(withNamespace.match(/\sheight="([\d.]+)"/)?.[1] ?? 0) * scale)}"`);
  return svg.replace(original, () => sized);
}

/** 把 class 以 prefix 开头的 <g> 整组删掉（组里可能还有嵌套的 <g>，按层数配对） */
export function stripGroups(svg, className) {
  const marker = `<g class="${className}`;
  let out = svg;
  for (;;) {
    const start = out.indexOf(marker);
    if (start < 0) return out;
    let depth = 0;
    let index = start;
    let end = -1;
    const tag = /<g\b|<\/g>/g;
    tag.lastIndex = start;
    for (let match = tag.exec(out); match; match = tag.exec(out)) {
      depth += match[0] === '</g>' ? -1 : 1;
      if (depth === 0) {
        end = tag.lastIndex;
        break;
      }
    }
    if (end < 0) return out;
    out = out.slice(0, start) + out.slice(end);
  }
}

/** 解析 svg 根元素的 width / height（像素） */
export function svgSize(svg) {
  const tag = svg.match(/<svg\b[^>]*>/)?.[0] ?? '';
  const w = Number(tag.match(/\swidth="([\d.]+)"/)?.[1] ?? 0);
  const h = Number(tag.match(/\sheight="([\d.]+)"/)?.[1] ?? 0);
  return Number.isFinite(w) && Number.isFinite(h) && w > 0 && h > 0 ? { width: w, height: h } : null;
}

async function loadOldRenderers(root, tmpDir) {
  const { build } = await import('esbuild');
  const result = await build({
    stdin: { contents: ENTRY, resolveDir: root, loader: 'ts', sourcefile: 'old-renderers-entry.ts' },
    bundle: true,
    write: false,
    format: 'esm',
    platform: 'node',
    target: 'es2022',
    logLevel: 'silent',
  });
  const file = path.join(tmpDir, `old-renderers-${Date.now()}.mjs`);
  await writeFile(file, result.outputFiles[0].text, 'utf8');
  return import(pathToFileURL(file).href);
}

/** 读旧工程的 content JSON（只读） */
async function oldJson(root, name) {
  return JSON.parse(await readFile(path.join(root, '..', 'game', 'public', 'content', name), 'utf8'));
}

/**
 * 执行导入。返回写出的文件数。
 * @param root game-next 目录
 * @param tmpDir 临时目录（放打包出来的旧渲染器）
 */
export async function importOldArt(root, tmpDir) {
  const outDir = path.join(root, 'art-src', 'imported');
  await mkdir(tmpDir, { recursive: true });
  const old = await loadOldRenderers(root, tmpDir);
  const [items, recipes, scenes, npcs] = await Promise.all(['items.json', 'recipes.json', 'scenes.json', 'npcs.json'].map((name) => oldJson(root, name)));
  const written = [];
  const write = async (group, assetId, svg) => {
    const dir = path.join(outDir, group);
    await mkdir(dir, { recursive: true });
    const file = path.join(dir, `${assetId}.svg`);
    await writeFile(file, `${svg.trim()}\n`, 'utf8');
    written.push(`${group}/${assetId}.svg`);
  };

  // 家具（28 件）
  for (const def of items.furniture) await write('furniture', `furn.${def.id}`, retina(old.renderFurnitureSVG(def), 3));
  // 甜品和食材
  for (const recipe of recipes.recipes) await write('food', `food.${recipe.id}`, retina(old.renderFoodSVG(recipe, recipe.toppings, 64), 4));
  for (const ing of recipes.ingredients) await write('food', `ing.${ing.id}`, retina(old.renderIngredientSVG(ing.id, ing.en, ing.zh, 48), 4));
  // 宠物（待机、开心、睡觉三种样子）
  for (const pet of scenes.pets) {
    for (const [suffix, options] of [['', {}], ['.happy', { happy: true }], ['.sleep', { sleeping: true }]]) {
      await write('pets', `pet.${pet.id}${suffix}`, retina(old.renderPetSVG(pet.id, pet, options), 3));
    }
  }
  // 居民头像（普通、开心）
  for (const npc of npcs.npcs) {
    for (const [suffix, happy] of [['', false], ['.happy', true]]) {
      await write('npcs', `npc.${npc.species}${suffix}`, retina(old.renderNpcAvatarSVG(npc.species, happy, 96), 3));
    }
  }
  // 物品图标（给 DOM 界面用）
  for (const item of items.items) {
    if (item.none || !item.assetId) continue;
    await write('items', item.assetId, retina(old.renderItemIconSVG(item, 64), 3));
  }

  // 小镇：只要背景（天空、太阳、云、草地、小路、树、花、喷泉），建筑是单独的精灵。
  // 背景在画面上会被拉伸铺满，但不跟着镜头移动，清晰度要求低一些；建筑要近看，比例高一些。
  const town = old.renderTownSVG({ raw: { scenes: { discoveries: [] } } }, { open: [], locks: {}, soon: [], busy: [], found: [] });
  const background = stripGroups(stripGroups(town, 'bld'), 'discovery');
  await write('town', 'town.bg', retina(background, 2.5));
  for (const building of old.BUILDINGS) await write('town', `town.building.${building.scene}`, retina(old.buildingThumbSVG(building.scene, 72), 3));

  await writeFile(path.join(outDir, 'provenance.json'), `${JSON.stringify({ source: '../game/src/renderers (旧工程的内联 SVG 渲染函数)', importedAt: new Date().toISOString(), license: 'original', files: written.length }, null, 2)}\n`, 'utf8');
  return written.length;
}

/** 旧工程的源码在不在（不在就不能导入，只能用已经导入的源文件） */
export async function oldProjectAvailable(root) {
  try {
    await access(path.join(root, '..', 'game', 'src', 'renderers', 'furniture.ts'));
    return true;
  } catch {
    return false;
  }
}

/** 临时目录：%TEMP%\ai\YYYYMMDD\任务名（见 CLAUDE.md 的文件规则） */
export function makeTempDir(task) {
  const day = new Date().toISOString().slice(0, 10).replaceAll('-', '');
  return path.join(os.tmpdir(), 'ai', day, task);
}
