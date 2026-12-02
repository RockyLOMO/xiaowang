// 依据内容配置生成素材清单 public/assets/manifest.json。
// 用法：node scripts/gen-manifest.mjs   （内容或素材变更后重新生成；单测会校验清单与内容一致）
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { spokenEntries } from './spoken-list.mjs';
import { SAMPLE_WORD, VOICES, voiceAsset } from './voices.mjs';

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
// 英语朗读：每套声音、每个英文片段（单词和物品、家具的英文名）一个文件，由 scripts/gen-voice.mjs 生成。
// 文件在就是 ready；不在就是 pending，运行时改用设备自带的语音。片段名单和文件名规则在 spoken-list.mjs。
const clips = spokenEntries({ items, skills });
const voiceEntries = [];
for (const voice of VOICES) {
  for (const clip of clips) {
    const entry = voiceAsset(voice, clip.key);
    if (existsSync(new URL(entry.path, root))) {
      entry.status = 'ready';
      entry.version = '1.0.0';
    }
    voiceEntries.push(entry);
  }
}
assets.push(...voiceEntries);

// S1「精致柔和绘本」的图片素材（R1 美术重制用的 PNG，放在 public/assets/s1/）。
// 它们的清单由 `npm run s1:build`（art-src/s1/build.mjs）生成：id、文件、尺寸、锚点、哈希都在那一份里，这里原样合并，不另写第二份。
// 所以这是同一份清单里的同一个 assetId 空间（s1.*）。单测核对：两边的条目一致、哈希和文件对得上。
// anchor 是归一化的 [x, y]（图片按这个点对齐），css 是设计尺寸（CSS 像素；图片本身是它的 2 倍）。
const s1ListFile = new URL('../src/renderers/s1/s1-assets.json', import.meta.url);
let s1Meta = null;
if (existsSync(s1ListFile)) {
  const s1 = JSON.parse(readFileSync(s1ListFile, 'utf8'));
  s1Meta = { source: s1.source, license: s1.license, count: s1.assets.length };
  for (const a of s1.assets) {
    assets.push({ assetId: a.id, type: 'image', path: a.file, width: a.width, height: a.height, anchor: a.anchor.join(','), css: a.logical, sha256: a.sha256, license: a.license, source: a.source, version: '1.0.0', status: 'ready' });
  }
}

assets.sort((a, b) => (a.assetId < b.assetId ? -1 : a.assetId > b.assetId ? 1 : 0));

// 声音清单：家长中心「单个英语单词用哪个声音读」里的选项就是它。status 看试听片段在不在
const voices = VOICES.map((voice) => ({
  id: voice.id,
  label: voice.label,
  lang: voice.lang,
  default: !!voice.default,
  sample: SAMPLE_WORD,
  status: voiceEntries.find((a) => a.assetId === `voice.${voice.id}.${SAMPLE_WORD}`)?.status ?? 'pending',
  license: voice.license,
  source: voice.source,
}));

const manifest = {
  version: items.version,
  note: '美术资源 ID（assetId）与游戏内容 ID 分离；替换图片时只改这里的 path，不需要改存档。pending 表示素材尚未入库，运行时走 fallback。voices 是英语朗读的声音包，对应 voice.<声音>.<片段> 条目。s1.* 是 S1 美术重制的图片素材，清单来自 src/renderers/s1/s1-assets.json（npm run s1:build 生成），带 anchor、css、sha256。',
  s1: s1Meta ?? undefined,
  voices,
  assets,
};
writeFileSync(new URL('assets/manifest.json', root), JSON.stringify(manifest, null, 2) + '\n', 'utf8');
console.log(`manifest: ${assets.length} assets${s1Meta ? `（其中 S1 图片 ${s1Meta.count} 个）` : ''}`);
