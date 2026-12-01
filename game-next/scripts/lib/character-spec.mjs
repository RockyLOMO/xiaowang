// 纸娃娃的部件清单：把 art-src/character/rig.json 和 items.json 组合成
//   1) 要生成的帧列表（每帧 = 一个渲染函数 + 一组变量 + 一个缩放比例）
//   2) public/content/characters.json 的内容（骨架、层序、每个物品对应哪些帧）
// 被 scripts/assets-build.mjs 和 scripts/assets-check.mjs 共用。
import { readFile } from 'node:fs/promises';
import path from 'node:path';

/** 可穿戴物品的帧 ID：char.wear.<物品ID>；妆容是 char.makeup.<物品ID> */
export function wearAssetId(kind, itemId) {
  return `char.${kind}.${itemId}`;
}

/** 根据物品数据算出渲染函数要的变量 */
export function wearVars(item) {
  switch (item.slot) {
    case 'dress':
      return { dress: { color: item.color, accent: item.accent, trim: item.trim ?? 'none', fill: item.gradient === 'aurora' ? 'url(#aurora)' : item.color } };
    case 'shoes':
      return { shoes: { fill: item.glass ? 'rgba(186,230,253,0.82)' : item.color, stroke: item.glass ? '#38BDF8' : '#BE185D', strap: item.color, glass: item.glass === true } };
    case 'wings':
      return { wings: { fill: item.variant === 'sakura' ? 'url(#wingSakura)' : item.color, light: item.color === '#93C5FD' ? '#E0F2FE' : '#FFE4F2', sakura: item.variant === 'sakura' } };
    case 'lips':
      return { lips: { color: item.color } };
    case 'blush':
      return { blush: { color: item.color } };
    case 'eyeshadow':
      return { shadow: { color: item.color } };
    default:
      return {};
  }
}

/**
 * 组合出部件清单。
 * @returns {{ frames: Array<{ assetId: string, template: string, vars: object, scale: number }>, rigJson: object, problems: string[] }}
 */
export async function buildCharacterSpec(root) {
  const rig = JSON.parse(await readFile(path.join(root, 'art-src', 'character', 'rig.json'), 'utf8'));
  const items = JSON.parse(await readFile(path.join(root, 'public', 'content', 'items.json'), 'utf8'));
  const frames = [];
  const parts = [];
  const problems = [];
  const fill = (text, values) => Object.entries(values).reduce((out, [key, value]) => out.replaceAll(`{${key}}`, value), text);

  for (const group of rig.groups) {
    if (group.styles) {
      for (const style of rig.hairStyles) {
        for (const [hair, value] of Object.entries(rig.hairColors)) {
          frames.push({ assetId: fill(group.assetId, { style, hair }), template: group.template, vars: { hair: value, style }, scale: group.scale });
        }
      }
    } else if (group.forEach) {
      for (const [key, value] of Object.entries(rig[group.forEach.of])) {
        frames.push({ assetId: fill(group.assetId, { [group.forEach.name]: key }), template: group.template, vars: { [group.forEach.name]: value }, scale: group.scale });
      }
    } else {
      frames.push({ assetId: group.assetId, template: group.template, vars: {}, scale: group.scale });
    }
  }

  for (const item of items.items) {
    if (item.slot === 'petAcc' || item.slot === 'hairColor') continue;
    const base = { id: `part.${item.id}`, itemId: item.id, slot: item.slot, rig: rig.rig, offset: [0, 0] };
    if (item.slot === 'hairStyle') {
      if (!rig.hairStyles.includes(item.hairStyle)) problems.push(`发型 ${item.id} 的 hairStyle=${item.hairStyle} 不在 rig.hairStyles 里`);
      parts.push({ ...base, kind: 'hair', layers: ['backHair', 'frontHair'], anchor: 'headTop', coverTags: [], assetIds: ['char.hair.back.{style}.{color}', 'char.hair.front.{style}.{color}'], styleKey: item.hairStyle });
      continue;
    }
    const wear = rig.wear[item.slot];
    if (!wear) {
      problems.push(`槽位 ${item.slot} 在 rig.json 的 wear 里没有定义`);
      continue;
    }
    if (item.none === true) {
      parts.push({ ...base, kind: 'none', layers: [], anchor: 'origin', coverTags: [], assetIds: [], none: true });
      continue;
    }
    const template = (wear.byId ? wear.byId[item.id] : undefined) ?? wear.template;
    if (!template) {
      problems.push(`物品 ${item.id}（${item.slot}）没有对应的渲染函数`);
      continue;
    }
    frames.push({ assetId: wearAssetId(wear.kind, item.id), template, vars: wearVars(item), scale: wear.scale ?? 0.5 });
    parts.push({ ...base, kind: wear.kind, layers: wear.layers, anchor: wear.anchor, coverTags: wear.coverTags, assetIds: [wearAssetId(wear.kind, item.id)] });
  }

  const hairColors = items.items.filter((item) => item.slot === 'hairColor');
  for (const item of hairColors) {
    const key = item.id.replace(/^hairc_/, '');
    if (!rig.hairColors[key]) problems.push(`发色 ${item.id} 在 rig.hairColors 里没有 ${key}`);
  }

  const rigJson = {
    version: 1,
    rig: { id: rig.rig, templateWidth: rig.template.svgWidth, templateHeight: rig.template.svgHeight, anchors: rig.anchors },
    layers: rig.layers,
    bodies: Object.keys(rig.skins).map((skin) => ({ skin, back: `char.body.back.${skin}`, front: `char.body.front.${skin}` })),
    eyes: Object.keys(rig.irises).map((eyes) => ({ eyes, open: `char.eyes.${eyes}` })),
    eyesClosed: 'char.eyes.closed',
    mouthDefault: 'char.mouth.default',
    shadow: 'char.fx.shadow',
    hairColors: hairColors.map((item) => ({ itemId: item.id, key: item.id.replace(/^hairc_/, '') })),
    parts,
  };
  const ids = frames.map((frame) => frame.assetId);
  if (new Set(ids).size !== ids.length) problems.push('帧 ID 有重复');
  return { frames, rigJson, problems };
}
