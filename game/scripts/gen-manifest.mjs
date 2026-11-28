// 依据内容配置生成素材清单 public/assets/manifest.json。
// 用法：node scripts/gen-manifest.mjs   （内容或素材变更后重新生成；单测会校验清单与内容一致）
import { readFileSync, writeFileSync } from 'node:fs';

const root = new URL('../public/', import.meta.url);
const read = (name) => JSON.parse(readFileSync(new URL(`content/${name}.json`, root), 'utf8'));

const items = read('items');
const recipes = read('recipes');
const npcs = read('npcs');
const scenes = read('scenes');
const skills = read('skills');

const inline = (assetId, renderer, key, width, height, anchor) => ({
  assetId,
  type: 'svg-inline',
  path: null,
  renderer,
  key,
  width,
  height,
  anchor,
  license: 'original',
  source: 'project',
  version: '1.0.0',
  status: 'ready',
});
const pendingVoice = (id) => ({
  assetId: `voice.en-US.${id}`,
  type: 'audio',
  path: `assets/audio/voice/en-US/${id}.mp3`,
  status: 'pending',
  fallback: 'speech-synthesis',
  license: 'pending',
  source: 'to-be-recorded-or-self-recorded',
  version: '0.0.0',
});

const assets = [];
assets.push(inline('char.base', 'character', 'base', 320, 400, 'feet-center'));
for (const i of items.items) assets.push(inline(i.assetId, 'item', i.id, 60, 60, 'center'));
for (const f of items.furniture) assets.push(inline(f.assetId, 'furniture', f.id, f.artW, f.artH, 'bottom-center'));
for (const t of items.roomThemes) assets.push(inline(t.assetId, 'roomTheme', t.id, 400, 360, 'top-left'));
for (const r of recipes.recipes) assets.push(inline(r.assetId, 'food', r.id, 96, 96, 'bottom-center'));
for (const i of recipes.ingredients) assets.push(inline(`ing.${i.id}`, 'ingredient', i.id, 48, 48, 'center'));
for (const n of npcs.npcs) assets.push(inline(`npc.${n.id}`, 'npc', n.id, 100, 100, 'center'));
for (const p of scenes.pets) assets.push(inline(`pet.${p.id}`, 'pet', p.id, 100, 100, 'bottom-center'));
for (const b of scenes.photoBackgrounds) assets.push(inline(b.assetId, 'background', b.id, 320, 400, 'top-left'));
for (const s of scenes.stickers) assets.push(inline(`sticker.${s.id}`, 'stickerFrame', s.id, 96, 96, 'center'));
// 界面小图标：与 src/renderers/icons.ts 里的 ICON 一一对应（单测会核对两边一致）
for (const icon of ['key', 'photo', 'party', 'star', 'math', 'abc', 'letter', 'coin', 'gem', 'lock', 'heart', 'sparkle', 'house', 'book', 'sound', 'mute']) {
  assets.push(inline(`ui.${icon}`, 'icon', icon, 48, 48, 'center'));
}
// 素材 id 只能含字母数字和 - _（"ice cream" → ice-cream）
for (const w of skills.words) assets.push(pendingVoice(w.id.replace(/[^a-z0-9_-]+/gi, '-')));

assets.sort((a, b) => (a.assetId < b.assetId ? -1 : a.assetId > b.assetId ? 1 : 0));

const manifest = {
  version: items.version,
  note: '美术资源 ID（assetId）与游戏内容 ID 分离；替换图片时只改这里的 path，不需要改存档。pending 表示素材尚未入库，运行时走 fallback。',
  assets,
};
writeFileSync(new URL('assets/manifest.json', root), JSON.stringify(manifest, null, 2) + '\n', 'utf8');
console.log(`manifest: ${assets.length} assets`);
