// 依据内容配置生成素材清单 public/assets/manifest.json。
// 用法：node scripts/gen-manifest.mjs   （内容或素材变更后重新生成；单测会校验清单与内容一致）
import { existsSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { catalogEntries, textHash } from '../src/core/voice-catalog.mjs';
import { SAMPLE_WORD, VOICES, voiceAsset, voiceSignature } from './voices.mjs';

const root = new URL('../public/', import.meta.url);
const read = (name) => JSON.parse(readFileSync(new URL(`content/${name}.json`, root), 'utf8'));
const raw = {
  items: read('items'), skills: read('skills'), recipes: read('recipes'), npcs: read('npcs'),
  economy: read('economy'), scenes: read('scenes'), quests: read('quests'),
};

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
for (const i of raw.items.items) assets.push(inline(i.assetId, 'item', i.id, 60, 60, 'center'));
for (const f of raw.items.furniture) assets.push(inline(f.assetId, 'furniture', f.id, f.artW, f.artH, 'bottom-center'));
for (const t of raw.items.roomThemes) assets.push(inline(t.assetId, 'roomTheme', t.id, 400, 360, 'top-left'));
for (const r of raw.recipes.recipes) assets.push(inline(r.assetId, 'food', r.id, 96, 96, 'bottom-center'));
for (const i of raw.recipes.ingredients) assets.push(inline(`ing.${i.id}`, 'ingredient', i.id, 48, 48, 'center'));
for (const n of raw.npcs.npcs) assets.push(inline(`npc.${n.id}`, 'npc', n.id, 100, 100, 'center'));
for (const p of raw.scenes.pets) assets.push(inline(`pet.${p.id}`, 'pet', p.id, 100, 100, 'bottom-center'));
for (const b of raw.scenes.photoBackgrounds) assets.push(inline(b.assetId, 'background', b.id, 320, 400, 'top-left'));
for (const s of raw.scenes.stickers) assets.push(inline(`sticker.${s.id}`, 'stickerFrame', s.id, 96, 96, 'center'));
// 界面小图标：与 src/renderers/icons.ts 里的 ICON 一一对应（单测会核对两边一致）
for (const icon of ['key', 'photo', 'party', 'star', 'math', 'abc', 'letter', 'coin', 'gem', 'lock', 'heart', 'sparkle', 'house', 'book', 'sound', 'mute']) {
  assets.push(inline(`ui.${icon}`, 'icon', icon, 48, 48, 'center'));
}

// 英语朗读：每套声音、每个已入库的英文片段一个条目（文件由 scripts/gen-voice.mjs 生成）。
// 语音目录里没有文件的片段不进清单：运行时查不到就退回设备自带的语音，check-voice.mjs 负责报告缺口。
// 条目带着字节数、文本哈希和生成参数签名：预加载按字节数算进度，生成脚本按哈希和签名判断要不要重做。
const catalog = catalogEntries(raw);
const voiceEntries = [];
for (const voice of VOICES) {
  const gen = voiceSignature(voice);
  for (const entry of catalog) {
    const asset = voiceAsset(voice, entry.id);
    const file = new URL(asset.path, root);
    if (!existsSync(file)) continue;
    asset.status = 'ready';
    asset.version = '1.0.0';
    // 授权和来源写在清单的 voices 里（完整说明见 public/assets/CREDITS.md），条目里只留引用，免得几千条重复长文本
    asset.license = `voices.${voice.id}`;
    asset.source = 'scripts/gen-voice.mjs';
    asset.voice = voice.id;
    asset.category = entry.category;
    asset.tier = entry.tier;
    asset.kind = entry.kind;
    asset.bytes = statSync(file).size;
    asset.hash = textHash(entry.text);
    asset.gen = gen;
    voiceEntries.push(asset);
  }
}
assets.push(...voiceEntries);

assets.sort((a, b) => (a.assetId < b.assetId ? -1 : a.assetId > b.assetId ? 1 : 0));

// 声音清单：家长中心「英语用哪个声音读」里的选项就是它。status 看试听片段在不在
const voices = VOICES.map((voice) => ({
  id: voice.id,
  label: voice.label,
  lang: voice.lang,
  default: !!voice.default,
  sample: SAMPLE_WORD,
  status: voiceEntries.find((a) => a.assetId === `voice.${voice.id}.${SAMPLE_WORD}`)?.status ?? 'pending',
  role: voice.role,
  public: voice.public,
  gen: voiceSignature(voice),
  license: voice.license,
  source: voice.source,
}));

const manifest = {
  version: raw.items.version,
  note: '美术资源 ID（assetId）与游戏内容 ID 分离；替换图片时只改这里的 path，不需要改存档。voices 是英语朗读的声音包；voice.<声音>.<片段> 条目只列已经入库的音频，带 bytes（字节数）、hash（朗读文本的哈希）、gen（生成参数签名）、category / tier / kind，授权和来源见 voices 与 CREDITS.md。catalog 是语音目录的规模。清单条目多，写成不带缩进的紧凑格式。',
  catalog: { entries: catalog.length, tier1: catalog.filter((entry) => entry.tier === 1).length, tier2: catalog.filter((entry) => entry.tier === 2).length },
  voices,
  assets,
};
writeFileSync(new URL('assets/manifest.json', root), JSON.stringify(manifest) + '\n', 'utf8');
console.log(`manifest: ${assets.length} assets（语音片段 ${voiceEntries.length} 段；语音目录共 ${catalog.length} 段）`);
