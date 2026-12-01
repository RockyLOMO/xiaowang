// 素材清单核对（docs/9 §11.6：构建期检查文件存在、大小、哈希、重复 ID、帧引用、音频引用、来源授权）。
// 只读，不改任何文件；不依赖浏览器和 Python，一秒左右跑完。
//
//   npm run assets:check
//
// 核对三样东西：
//   1. public/assets/manifest.json 本身，以及它指向的每个文件（在不在、大小、SHA-256、许可、图片的真实尺寸）；
//   2. 图集里的帧：登记的帧都要在图集里、不超出图集的范围、互不重叠、裁切信息自洽，图集里也没有没登记的帧；
//   3. 内容和代码会向素材库要的每一个 ID 都真的存在——缺了的话，运行时只会画出一个写着 ID 的占位块。
//
// 改了内容（public/content）或重新构建素材（npm run assets:build）之后运行；npm run test:e2e 开头也会运行。
import { createHash } from 'node:crypto';
import { readdir, readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildCharacterSpec } from './lib/character-spec.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ASSETS = path.join(ROOT, 'public', 'assets');
const CONTENT = path.join(ROOT, 'public', 'content');
/** 图集的最大边长，和 assets-build-lib.mjs 一致 */
const MAX_ATLAS_SIDE = 2048;
/** 清单和许可说明之外的文件都要在清单里登记过 */
const UNLISTED = new Set(['manifest.json', 'CREDITS.md']);

const sha256 = (buffer) => createHash('sha256').update(buffer).digest('hex');

async function readJson(file) {
  return JSON.parse(await readFile(file, 'utf8'));
}

/** 读出图片的像素尺寸。只认 PNG 和 WebP（素材流水线只会产出这两种）；认不出返回 null */
function imageSize(buffer) {
  if (buffer.length >= 24 && buffer.toString('latin1', 1, 4) === 'PNG') {
    return { width: buffer.readUInt32BE(16), height: buffer.readUInt32BE(20) };
  }
  if (buffer.length >= 30 && buffer.toString('latin1', 0, 4) === 'RIFF' && buffer.toString('latin1', 8, 12) === 'WEBP') {
    const kind = buffer.toString('latin1', 12, 16);
    if (kind === 'VP8 ') return { width: buffer.readUInt16LE(26) & 0x3fff, height: buffer.readUInt16LE(28) & 0x3fff };
    if (kind === 'VP8L') {
      // 签名 1 字节之后，宽 −1 和高 −1 各占 14 位，一共 28 位：要读满 4 个字节
      const bits = buffer.readUIntLE(21, 4);
      return { width: 1 + (bits & 0x3fff), height: 1 + ((bits >> 14) & 0x3fff) };
    }
    if (kind === 'VP8X') return { width: 1 + buffer.readUIntLE(24, 3), height: 1 + buffer.readUIntLE(27, 3) };
  }
  return null;
}

/** 列出一个目录下的全部文件（相对路径） */
async function walk(dir, prefix = '') {
  const out = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const relative = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (entry.isDirectory()) out.push(...(await walk(path.join(dir, entry.name), relative)));
    else out.push(relative);
  }
  return out;
}

/** 去掉注释，免得注释里举的例子被当成真的引用 */
function stripComments(source) {
  return source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`])\/\/.*$/gm, '$1');
}

async function main() {
  const problems = [];
  const warnings = [];
  const add = (message) => problems.push(message);
  const manifest = await readJson(path.join(ASSETS, 'manifest.json'));
  const licenseIds = new Set(Object.keys(manifest.licenses ?? {}));
  if (licenseIds.size === 0) add('清单的 licenses 是空的：每个素材都要能查到来源和许可');

  const listed = new Set();
  /**
   * 核对一个被清单登记的文件：在不在、大小、SHA-256、许可。返回文件内容；找不到时返回 null
   */
  const checkFile = async (relative, entry, what) => {
    let buffer;
    try {
      buffer = await readFile(path.join(ASSETS, relative));
    } catch {
      add(`${what}：找不到文件 ${relative}`);
      return null;
    }
    listed.add(relative);
    if (entry.size !== undefined && entry.size !== buffer.length) add(`${what}：${relative} 实际 ${buffer.length} 字节，清单里记的是 ${entry.size}（重新运行 npm run assets:build）`);
    if (entry.sha256 !== undefined && entry.sha256 !== sha256(buffer)) add(`${what}：${relative} 的内容和清单里的 SHA-256 对不上（文件被改过，或者清单没更新）`);
    if (entry.licenseId !== undefined && !licenseIds.has(entry.licenseId)) add(`${what}：${relative} 的许可「${entry.licenseId}」不在清单的 licenses 里`);
    return buffer;
  };

  // ── 素材包和图集 ──
  /** 帧素材 ID → 所在的包 */
  const frames = new Map();
  let atlasCount = 0;
  for (const pack of manifest.packs ?? []) {
    const atlases = new Map();
    for (const atlas of pack.atlases ?? []) {
      atlasCount += 1;
      const what = `图集 ${atlas.name}`;
      const image = await checkFile(atlas.image, atlas, what);
      const json = await checkFile(atlas.json, {}, what);
      let data = null;
      try {
        data = JSON.parse(json?.toString('utf8') ?? 'null');
      } catch {
        add(`${what}：${atlas.json} 不是合法的 JSON`);
      }
      if (!data || typeof data !== 'object') continue;
      const size = data.meta?.size ?? {};
      if (size.w !== atlas.width || size.h !== atlas.height) add(`${what}：图集数据里的尺寸是 ${size.w}×${size.h}，清单里是 ${atlas.width}×${atlas.height}`);
      if (path.basename(data.meta?.image ?? '') !== path.basename(atlas.image)) add(`${what}：图集数据里写的图片是 ${data.meta?.image}，清单里是 ${path.basename(atlas.image)}`);
      if (atlas.width > MAX_ATLAS_SIDE || atlas.height > MAX_ATLAS_SIDE) add(`${what}：${atlas.width}×${atlas.height} 超过了移动端的安全上限 ${MAX_ATLAS_SIDE}`);
      if (image) {
        const real = imageSize(image);
        if (!real) add(`${what}：认不出 ${atlas.image} 的图片格式（只支持 PNG 和 WebP）`);
        else if (real.width !== atlas.width || real.height !== atlas.height) add(`${what}：图片实际是 ${real.width}×${real.height}，清单里是 ${atlas.width}×${atlas.height}`);
      }
      atlases.set(atlas.name, { name: atlas.name, data, width: atlas.width, height: atlas.height, used: new Set() });
    }
    for (const asset of pack.assets ?? []) {
      if (frames.has(asset.assetId)) {
        add(`素材 ID 重复：${asset.assetId}（${frames.get(asset.assetId)} 包和 ${pack.id} 包里都有）`);
        continue;
      }
      if (!licenseIds.has(asset.licenseId)) add(`素材 ${asset.assetId} 的许可「${asset.licenseId}」不在清单的 licenses 里`);
      if (asset.kind === 'image') {
        await checkFile(asset.path, asset, `图片 ${asset.assetId}`);
        continue;
      }
      if (asset.kind !== 'frame') {
        add(`素材 ${asset.assetId} 的类别不对：${asset.kind}`);
        continue;
      }
      frames.set(asset.assetId, pack.id);
      const atlas = atlases.get(asset.atlas);
      if (!atlas) {
        add(`帧 ${asset.assetId} 指向的图集 ${asset.atlas} 不在 ${pack.id} 包里`);
        continue;
      }
      const frame = atlas.data?.frames?.[asset.frame];
      if (!frame) {
        add(`图集 ${asset.atlas} 里没有帧 ${asset.frame}（素材 ${asset.assetId}）`);
        continue;
      }
      atlas.used.add(asset.frame);
      const { x, y, w, h } = frame.frame ?? {};
      if (![x, y, w, h].every((value) => Number.isInteger(value)) || w <= 0 || h <= 0) {
        add(`帧 ${asset.frame} 在图集 ${asset.atlas} 里的矩形不对：${JSON.stringify(frame.frame)}`);
        continue;
      }
      // 装箱时坐标算错，帧就会指到图集外面或者别的图上（素材流水线出过这个问题）
      if (x < 0 || y < 0 || x + w > atlas.width || y + h > atlas.height) add(`帧 ${asset.frame} 超出了图集 ${asset.atlas} 的范围：(${x}, ${y}) ${w}×${h}，图集是 ${atlas.width}×${atlas.height}`);
      const source = frame.sourceSize ?? {};
      const sprite = frame.spriteSourceSize ?? {};
      if (sprite.x + w > (source.w ?? 0) || sprite.y + h > (source.h ?? 0)) add(`帧 ${asset.frame} 的裁切信息不自洽：裁下来的 ${w}×${h} 放不回 ${source.w}×${source.h} 的原图`);
    }
    // 图集里的每一帧都要有素材指向它；帧和帧之间不能重叠
    for (const atlas of atlases.values()) {
      for (const name of Object.keys(atlas.data?.frames ?? {})) {
        if (!atlas.used.has(name)) add(`图集 ${atlas.name} 里的帧 ${name} 没有登记进清单`);
      }
      const rects = Object.entries(atlas.data?.frames ?? {}).map(([name, frame]) => ({ name, ...frame.frame }));
      for (let first = 0; first < rects.length; first++) {
        for (let second = first + 1; second < rects.length; second++) {
          const a = rects[first];
          const b = rects[second];
          if (a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y) add(`图集 ${atlas.name} 里的帧 ${a.name} 和 ${b.name} 重叠`);
        }
      }
    }
  }

  // ── 音频和界面用的 SVG ──
  // 同一个 ID 可以既是图集里的帧、又是 SVG（运行时按用途分表查找，例如 npc.rabbit 既是小镇里的向导、又是对话里的头像），
  // 所以唯一性只在同一张表里检查
  const audio = new Map();
  for (const entry of manifest.audio ?? []) {
    if (audio.has(entry.assetId)) add(`素材 ID 重复：${entry.assetId}（音频）`);
    audio.set(entry.assetId, entry);
    if (entry.kind !== 'sfx' && entry.kind !== 'voice') add(`音频 ${entry.assetId} 的类别不对：${entry.kind}`);
    if (entry.kind === 'voice' && !entry.text) add(`语音 ${entry.assetId} 没有写它对应的英文原文`);
    await checkFile(entry.path, entry, `音频 ${entry.assetId}`);
  }
  const svg = new Map();
  for (const entry of manifest.svg ?? []) {
    if (svg.has(entry.assetId)) add(`素材 ID 重复：${entry.assetId}（SVG）`);
    svg.set(entry.assetId, entry);
    const buffer = await checkFile(entry.path, entry, `SVG ${entry.assetId}`);
    if (buffer && !/^\s*(<\?xml[\s\S]*?\?>\s*)?(<!--[\s\S]*?-->\s*)*<svg[\s>]/.test(buffer.toString('utf8'))) add(`SVG ${entry.assetId}：${entry.path} 的内容不是 <svg>`);
  }

  // ── 代码里直接写出来的素材 ID ──
  const usedSomewhere = new Set();
  const has = (assetId) => frames.has(assetId) || svg.has(assetId) || audio.has(assetId);
  const require = (assetId, where) => {
    usedSomewhere.add(assetId);
    if (!has(assetId)) add(`${where}用到的素材 ${assetId} 不在清单里（缺了的话运行时只会画出占位块）`);
  };
  const literal = /'((?:sfx|npc|pet|furn|town|food|ing|item)\.[a-z0-9_]+(?:\.[a-z0-9_]+)*)'/g;
  for (const file of (await walk(path.join(ROOT, 'src'))).filter((name) => name.endsWith('.ts'))) {
    const source = stripComments(await readFile(path.join(ROOT, 'src', file), 'utf8'));
    for (const match of source.matchAll(literal)) require(match[1], `代码 ${file.replace(/\\/g, '/')} `);
  }

  // ── 内容会向素材库要的素材 ──
  const content = async (name) => readJson(path.join(CONTENT, `${name}.json`));

  // 纸娃娃：骨架加物品清单决定要生成哪些帧；characters.json 是它的产物，必须一致
  const spec = await buildCharacterSpec(ROOT);
  for (const problem of spec.problems) add(`纸娃娃部件清单：${problem}`);
  for (const frame of spec.frames) require(frame.assetId, '纸娃娃骨架 ');
  const characters = await content('characters');
  if (JSON.stringify(characters) !== JSON.stringify(spec.rigJson)) add('public/content/characters.json 和 art-src/character/rig.json + items.json 对不上：运行 npm run assets:build -- --rig-only 重新生成');
  // characters.json 里登记的每一帧都要在图集里。发型的帧名带 {style} {color}，按骨架里列出的发型和发色展开
  const rig = await readJson(path.join(ROOT, 'art-src', 'character', 'rig.json'));
  const expand = (assetId) => {
    if (!assetId.includes('{')) return [assetId];
    const out = [];
    for (const style of rig.hairStyles ?? []) for (const color of Object.keys(rig.hairColors ?? {})) out.push(assetId.replaceAll('{style}', style).replaceAll('{color}', color));
    return out;
  };
  const rigFrames = [
    ...(characters.bodies ?? []).flatMap((body) => [body.back, body.front]),
    ...(characters.eyes ?? []).map((eyes) => eyes.open),
    characters.eyesClosed,
    characters.mouthDefault,
    characters.shadow,
    ...(characters.parts ?? []).flatMap((part) => part.assetIds ?? []).flatMap(expand),
  ];
  for (const assetId of rigFrames) require(assetId, 'characters.json ');

  const items = await content('items');
  // 每件物品（「不戴」的除外）都要有给界面用的小图
  for (const item of items.items ?? []) {
    if (item.none !== true) require(`item.${item.id}`, `物品 ${item.id} `);
  }
  // 家具：摆在小屋和甜品屋里，也要有界面小图
  for (const def of items.furniture ?? []) {
    const assetId = def.assetId ?? `furn.${def.id}`;
    usedSomewhere.add(assetId);
    if (!frames.has(assetId)) add(`家具 ${def.id} 的帧 ${assetId} 不在图集里`);
    if (!svg.has(assetId)) add(`家具 ${def.id} 没有小图 ${assetId}`);
  }
  // 居民：对话和休息提醒里的头像
  const npcs = await content('npcs');
  for (const npc of npcs.npcs ?? []) require(`npc.${npc.species}`, `居民 ${npc.name} `);
  // 宠物：小屋里的伙伴、创建向导里的选择
  const scenes = await content('scenes');
  for (const pet of scenes.pets ?? []) {
    usedSomewhere.add(`pet.${pet.id}`);
    if (!frames.has(`pet.${pet.id}`)) add(`宠物 ${pet.id} 的帧 pet.${pet.id} 不在图集里`);
    if (!svg.has(`pet.${pet.id}`)) add(`宠物 ${pet.id} 没有小图 pet.${pet.id}`);
  }
  // 甜品屋的食材：画布上的食材碗和任务板里的小图
  const recipes = await content('recipes');
  for (const list of [recipes.ingredients, recipes.toppings]) {
    if (!Array.isArray(list)) continue;
    for (const entry of list) {
      if (!entry?.id) continue;
      usedSomewhere.add(`ing.${entry.id}`);
      if (!frames.has(`ing.${entry.id}`)) add(`食材 ${entry.id} 的帧 ing.${entry.id} 不在图集里`);
      if (!svg.has(`ing.${entry.id}`)) add(`食材 ${entry.id} 没有小图 ing.${entry.id}`);
    }
  }
  // 小镇的建筑和背景
  require('town.bg', '小镇 ');
  for (const scene of [...(scenes.scenes ?? []).filter((entry) => entry.id !== 'town'), ...(scenes.comingSoon ?? [])]) require(`town.building.${scene.id}`, `建筑 ${scene.name} `);

  // ── 没有登记进清单的文件 ──
  for (const file of await walk(ASSETS)) {
    if (!listed.has(file) && !UNLISTED.has(file)) warnings.push(`public/assets/${file} 没有登记进清单（不会被加载，白占仓库体积）`);
  }

  const unused = [...frames.keys(), ...svg.keys()].filter((assetId) => !usedSomewhere.has(assetId));
  for (const warning of warnings) console.warn(`  提醒：${warning}`);
  if (unused.length > 0) console.log(`  提醒：清单里有 ${unused.length} 个素材目前没有内容和代码用到，例如 ${unused.slice(0, 6).join('、')}`);
  if (problems.length > 0) {
    console.error(`assets-check: 发现 ${problems.length} 个问题：`);
    for (const problem of problems) console.error(`  - ${problem}`);
    process.exit(1);
  }
  console.log(`assets-check: ${manifest.packs?.length ?? 0} 个素材包、${atlasCount} 张图集、${frames.size} 帧、${audio.size} 个音频、${svg.size} 个 SVG；文件、哈希、许可、帧范围都正确，内容和代码用到的素材都在`);
}

main().catch((error) => {
  console.error(error instanceof Error ? error.stack ?? error.message : error);
  process.exit(1);
});
