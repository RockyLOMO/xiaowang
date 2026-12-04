#!/usr/bin/env node
// 【历史冻结参考，2026-12-02 起】S1 这一套生成器（svgkit、palette、subjects-*、build-art）已经按 docs/14 第 6.4 节
// 迁到 game-s1/art-src/s1/：那边是唯一还在改的正式源，game-s1/ 里的素材只从那边生成（原版 game/ 不用 S1 的素材）。
// 这里留作 E1 小样的原始记录，不再跟着改——改了这里不会影响 game-s1/ 的素材，只会让两处对不上。
// 要改 S1 的画法：去 game-s1/art-src/s1/（见那边的 README）。
//
// 生成两套风格的原创矢量小样：
//   用 svgkit 画 SVG → 本机 Chrome 栅格化 → PNG（透明、无损，给角色和物品）/ WebP（背景）
//   → public/assets/manifest.json（id、文件、尺寸、锚点、用途、来源、许可、哈希）+ CREDITS.md
//
// 说明：这台机器上没有可用的图像生成能力（没有 ImageGen，本地没有扩散模型，公司中转站只有对话模型），
// 所以这里的小样是「程序绘制的原创矢量图」，不是 AI 生成图，也不是手绘扫描件。两套风格共用同一套几何。
//
//   npm run assets:build                         全部
//   node art-src/working/build-art.mjs --only=food,character
//   node art-src/working/build-art.mjs --no-sheet 不生成检查用的拼图
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';
import { ART_STYLES, STYLE_IDS, EXPRESSIONS, CHARACTERS, EXPRESSION_LABEL, CHARACTER_LABEL } from '../../src/shared/palette.ts';
import { VIEW_NAMES, computeStage, CHARACTER } from '../../src/shared/layout.ts';
import { resetSvgKit, createPainter, wrapSvg } from './svgkit.mjs';
import { FOOD, FOOD_IDS } from './subjects-food.mjs';
import { UI, UI_IDS } from './subjects-ui.mjs';
import { CHARACTER_LAYERS, drawCharacterLayer } from './subjects-characters.mjs';
import { drawSceneBack, drawSceneCounter } from './scene-background.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..', '..'); // prototypes/
const OUT_DIR = path.join(ROOT, 'public', 'assets');
const BUILD_DIR = path.join(HERE, '.build'); // 检查用的拼图和 SVG 源，不入库
const argv = process.argv.slice(2);
const arg = (name, fallback) => {
  const hit = argv.find((a) => a.startsWith(`--${name}=`));
  return hit ? hit.slice(name.length + 3) : fallback;
};
const groups = (arg('only', 'food,ui,character,scene') ?? '').split(',').map((s) => s.trim()).filter(Boolean);
const wantSheet = !argv.includes('--no-sheet');
const SCALE = 2; // 输出像素是逻辑尺寸的 2 倍：高分屏上清楚，普通屏幕上缩小了也柔和
const SOURCE = 'original-vector-program';
const LICENSE = 'original-vector-sample';

for (const key of ['NO_PROXY', 'no_proxy']) {
  const cur = process.env[key];
  if (!cur?.split(',').includes('127.0.0.1')) process.env[key] = cur ? `${cur},127.0.0.1,localhost` : '127.0.0.1,localhost';
}

// ───────────────────── 列出要生成的素材 ─────────────────────

/** 画在透明画布上的物品或角色（PNG，无损） */
function sprite(style, id, label, width, height, anchor, purpose, draw) {
  resetSvgKit();
  const painter = createPainter(style);
  const body = draw(painter, style);
  return { id, style: style.id, label, kind: 'sprite', type: 'image/png', quality: undefined, width, height, anchor, purpose, svg: wrapSvg(width, height, body, painter, { scale: SCALE }) };
}

/** 铺满整个画面的背景层（WebP，可略有损） */
function background(style, id, label, width, height, purpose, draw) {
  resetSvgKit();
  const painter = createPainter(style);
  const body = draw(painter, style);
  return { id, style: style.id, label, kind: 'background', type: 'image/webp', quality: 0.88, width, height, anchor: [0, 0], purpose, svg: wrapSvg(width, height, body, painter, { scale: SCALE }) };
}

function collect() {
  const list = [];
  for (const sid of STYLE_IDS) {
    const style = ART_STYLES[sid];
    if (groups.includes('food')) {
      for (const id of FOOD_IDS) list.push(sprite(style, `food.${id}`, FOOD[id].label, 200, 200, FOOD[id].anchor, `食材或工具：${FOOD[id].label}`, (p) => FOOD[id].draw(p, style)));
    }
    if (groups.includes('ui')) {
      for (const id of UI_IDS) list.push(sprite(style, `ui.${id}`, UI[id].label, 48, 48, [0.5, 0.5], `界面图标：${UI[id].label}`, (p) => UI[id].draw(p, style)));
    }
    if (groups.includes('character')) {
      for (const who of CHARACTERS) {
        for (const layer of CHARACTER_LAYERS) {
          list.push(sprite(style, `character.${who}.${layer.id}`, `${CHARACTER_LABEL[who]}·${layer.label}`, CHARACTER.width, CHARACTER.height, [CHARACTER.footX / CHARACTER.width, CHARACTER.footY / CHARACTER.height], `角色图层：${CHARACTER_LABEL[who]}，${layer.label}`, (p) => drawCharacterLayer(who, layer.id, p, style)));
        }
      }
    }
    if (groups.includes('scene')) {
      for (const view of VIEW_NAMES) {
        const { width, height } = computeStage(view).size;
        list.push(background(style, `scene.back.${view}`, `店铺背景（${view}）`, width, height, `甜品店后景：墙、橱窗、吊旗、置物架。${view} 视口`, (p) => drawSceneBack(view, p, style)));
        list.push(background(style, `scene.counter.${view}`, `柜台（${view}）`, width, height, `甜品店前层：柜台台面和食材托盘（上面那个圆口是空的，食材是单独的图）。${view} 视口`, (p) => drawSceneCounter(view, p, style)));
      }
    }
  }
  return list;
}

// ───────────────────── 用本机 Chrome 栅格化 ─────────────────────

async function rasterize(page, asset) {
  return page.evaluate(
    async ({ svg, type, quality }) => {
      // 这个版本的 Chrome 里 createImageBitmap 读不了 SVG，改用 <img> 解码
      const image = new Image();
      image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
      await image.decode();
      const width = image.naturalWidth;
      const height = image.naturalHeight;
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const g = canvas.getContext('2d');
      g.drawImage(image, 0, 0, width, height);
      const blob = await new Promise((resolve) => canvas.toBlob(resolve, type, quality));
      const bytes = new Uint8Array(await blob.arrayBuffer());
      let binary = '';
      for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
      return { data: btoa(binary), mime: blob.type, width, height, bytes: bytes.length };
    },
    { svg: asset.svg, type: asset.type, quality: asset.quality },
  );
}

// ───────────────────── 检查用的拼图 ─────────────────────

/** 把各层按版式叠成一张关键画面，看看背景、顾客、柜台、食材对不对得上（只是检查用，真正的画面在预览页里） */
function compositeHtml(sid, files) {
  const base = path.relative(BUILD_DIR, OUT_DIR).replace(/\\/g, '/');
  const have = (id) => files.has(`${sid}:${id}`);
  const at = (x, y, w, h) => `left:${x}px;top:${y}px;width:${w}px;height:${h}px;`;
  const rect = (r) => at(r.x, r.y, r.width, r.height);
  const dashed = (r, text = '') => `<div style="position:absolute;${rect(r)}border:2px dashed rgba(0,0,0,.45);border-radius:14px;box-sizing:border-box;font:14px sans-serif;color:#333;padding:4px">${text}</div>`;
  const blocks = [];
  for (const view of VIEW_NAMES) {
    const L = computeStage(view);
    const character = ['body', 'ears.happy', 'face.happy', 'arms.happy'].map((k) => `character.bunny.${k}`);
    const ingredients = ['strawberry', 'blueberry', 'cream', 'dough', 'egg'].map((k) => `food.${k}`);
    const need = [`scene.back.${view}`, `scene.counter.${view}`, 'food.bowl-back', 'food.bowl-front', 'food.spoon', 'food.plate', ...character, ...ingredients];
    if (!need.every(have)) continue;
    const img = (id, css) => `<img src="${base}/${files.get(`${sid}:${id}`)}" style="position:absolute;${css}">`;
    const s = L.customer.scale;
    const who = at(L.customer.x - CHARACTER.footX * s, L.customer.y - CHARACTER.footY * s, CHARACTER.width * s, CHARACTER.height * s);
    const item = (p) => at(p.x - p.size / 2, p.y - p.size / 2, p.size, p.size);
    const layers = [
      img(`scene.back.${view}`, at(0, 0, L.size.width, L.size.height)),
      img(character[1], who), img(character[0], who), img(character[2], who), img(character[3], who),
      img(`scene.counter.${view}`, at(0, 0, L.size.width, L.size.height)),
      ...L.slots.map((slot, i) => img(ingredients[i], at(slot.x + slot.width * 0.06, slot.y + slot.height * 0.06, slot.width * 0.88, slot.height * 0.88))),
      img('food.bowl-back', item(L.bowl)), img('food.bowl-front', item(L.bowl)), img('food.spoon', item(L.bowl)), img('food.plate', item(L.plate)),
      dashed(L.bubble, '订单气泡'),
      dashed(L.topItems.back, '‹'), dashed(L.topItems.mute, '♪'), dashed(L.topItems.coins, '金币'), dashed(L.actions.undo, '撤销'), dashed(L.actions.give, '送给兔兔'),
    ];
    blocks.push(`<div style="position:relative;overflow:hidden;display:inline-block;vertical-align:top;margin:6px;${at(0, 0, L.size.width, L.size.height)}">${layers.join('')}</div>`);
  }
  return blocks.length ? `<!doctype html><meta charset="utf-8"><body style="margin:0;background:#888">${blocks.join('')}</body>` : '';
}

/** 把角色的图层叠成完整的人物：两个角色 × 三种表情，每种看三种大小（最小的接近竖屏里的头身） */
function charactersHtml(sid, files) {
  const base = path.relative(BUILD_DIR, OUT_DIR).replace(/\\/g, '/');
  const have = (id) => files.has(`${sid}:${id}`);
  const need = CHARACTERS.flatMap((who) => ['body', ...EXPRESSIONS.flatMap((e) => [`ears.${e}`, `face.${e}`, `arms.${e}`])].map((k) => `character.${who}.${k}`));
  if (!need.every(have)) return '';
  const one = (who, expr, k) => {
    const w = CHARACTER.width * k;
    const h = CHARACTER.height * k;
    const layers = [`ears.${expr}`, 'body', `face.${expr}`, `arms.${expr}`].map((id) => `<img src="${base}/${files.get(`${sid}:character.${who}.${id}`)}" style="position:absolute;left:0;top:0;width:${w}px;height:${h}px">`).join('');
    return `<div style="position:relative;width:${w}px;height:${h}px">${layers}</div>`;
  };
  const sections = CHARACTERS.map((who) => {
    const cells = EXPRESSIONS.map(
      (expr) => `<figure>${one(who, expr, 0.62)}${one(who, expr, 0.42)}${one(who, expr, 0.3)}<figcaption>${EXPRESSION_LABEL[expr]}　大 0.62 倍 / 中 0.42 倍 / 小 0.3 倍</figcaption></figure>`,
    ).join('');
    return `<h3>${ART_STYLES[sid].name} / ${CHARACTER_LABEL[who]}</h3>${cells}`;
  }).join('');
  return `<!doctype html><meta charset="utf-8"><style>body{margin:8px;font:13px/1.4 system-ui,"Microsoft YaHei",sans-serif;color:${ART_STYLES[sid].palette.ink};background:${ART_STYLES[sid].palette.scene.wall}}figure{display:inline-flex;align-items:flex-end;gap:14px;margin:8px 18px 8px 0;padding:12px 16px 8px;border-radius:14px;background:${ART_STYLES[sid].palette.scene.wainscot}}figcaption{align-self:flex-start;margin-top:6px}</style>${sections}`;
}

async function makeSheets(browser, assets, written, previous) {
  fs.mkdirSync(BUILD_DIR, { recursive: true });
  const ctx = await browser.newContext({ viewport: { width: 660, height: 800 }, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  const open = async (name, html, fullPage = true, width = 660) => {
    await page.setViewportSize({ width, height: 800 });
    const file = path.join(BUILD_DIR, name);
    fs.writeFileSync(file, html);
    await page.goto(`file:///${file.replace(/\\/g, '/')}`);
    await page.waitForFunction(() => [...document.images].every((i) => i.complete));
    await page.screenshot({ path: file.replace(/\.html$/, '.png'), fullPage });
  };
  for (const sid of STYLE_IDS) {
    for (const group of groups) {
      if (group === 'character') continue; // 角色看叠好的整身，见下面的 characters-*
      const mine = assets.filter((a) => a.style === sid && a.id.startsWith(`${group}.`));
      if (!mine.length) continue;
      const tiles = mine
        .map((a) => {
          const file = path.relative(BUILD_DIR, path.join(OUT_DIR, written.get(`${a.style}:${a.id}`))).replace(/\\/g, '/');
          const label = a.id.slice(group.length + 1);
          const big = group === 'ui' ? 96 : group === 'scene' ? 420 : 140;
          const bg = a.kind === 'background' ? '' : `background:${ART_STYLES[sid].palette.main.cream};`;
          return `<figure><img src="${file}" style="width:${big}px;height:${a.kind === 'background' ? 'auto' : big}px;${bg}object-fit:contain"><figcaption>${label}<br><img src="${file}" style="width:48px;height:${a.kind === 'background' ? 'auto' : 48}px;vertical-align:middle"><img src="${file}" style="width:32px;height:${a.kind === 'background' ? 'auto' : 32}px;vertical-align:middle"></figcaption></figure>`;
        })
        .join('');
      await open(`sheet-${sid}-${group}.html`, `<!doctype html><meta charset="utf-8"><style>body{margin:8px;font:12px/1.3 system-ui,"Microsoft YaHei",sans-serif;color:#333;background:#fff}figure{display:inline-block;margin:4px;padding:6px;border:1px solid #ddd;border-radius:8px;text-align:center;vertical-align:top;background:#fbf3ec}figcaption{margin-top:4px}</style><h3>${ART_STYLES[sid].name} / ${group}</h3>${tiles}`);
    }
    // 把已有的素材（这次的 + 上次的）按版式叠起来看
    const files = new Map(Object.entries(previous?.styles?.[sid]?.assets ?? {}).map(([id, a]) => [`${sid}:${id}`, a.file]));
    for (const a of assets) if (a.style === sid) files.set(`${sid}:${a.id}`, a.file);
    const characters = charactersHtml(sid, files);
    if (characters) await open(`characters-${sid}.html`, characters, true, 900);
    const composite = compositeHtml(sid, files);
    if (composite) await open(`composite-${sid}.html`, composite, false, 1300);
  }
  await ctx.close();
}

// ───────────────────── 主流程 ─────────────────────

async function main() {
  const assets = collect();
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const manifestFile = path.join(OUT_DIR, 'manifest.json');
  const previous = fs.existsSync(manifestFile) ? JSON.parse(fs.readFileSync(manifestFile, 'utf8')) : null;

  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  const ctx = await browser.newContext({ deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  const written = new Map();
  try {
    for (const a of assets) {
      // 栅格化失败时把这份 SVG 留在 .build/failed/ 里，方便对着看是哪里画错了
      const out = await rasterize(page, a).catch((e) => {
        fs.mkdirSync(path.join(BUILD_DIR, 'failed'), { recursive: true });
        const file = path.join(BUILD_DIR, 'failed', `${a.style}-${a.id}.svg`);
        fs.writeFileSync(file, a.svg);
        throw new Error(`${a.style} / ${a.id} 栅格化失败（SVG 已存到 ${path.relative(ROOT, file)}）：${e.message.split('\n')[0]}`);
      });
      const ext = a.kind === 'background' ? 'webp' : 'png';
      a.file = `${a.style}/${a.id.slice(0, a.id.indexOf('.'))}/${a.id.slice(a.id.indexOf('.') + 1).replace(/\./g, '-')}.${ext}`;
      const target = path.join(OUT_DIR, a.file);
      fs.mkdirSync(path.dirname(target), { recursive: true });
      const buffer = Buffer.from(out.data, 'base64');
      fs.writeFileSync(target, buffer);
      a.widthPx = out.width;
      a.heightPx = out.height;
      a.bytes = buffer.length;
      a.sha256 = crypto.createHash('sha256').update(buffer).digest('hex');
      written.set(`${a.style}:${a.id}`, a.file);
      if (wantSheet) {
        fs.mkdirSync(path.join(BUILD_DIR, 'svg'), { recursive: true });
        fs.writeFileSync(path.join(BUILD_DIR, 'svg', `${a.style}-${a.id}.svg`), a.svg);
      }
    }
    if (wantSheet) await makeSheets(browser, assets, written, previous);
  } finally {
    await browser.close();
  }

  // 合并清单：只生成一部分时，保留上次生成的其它素材
  const manifest = {
    version: 1,
    generator: 'art-src/working/build-art.mjs',
    source: SOURCE,
    note: '程序绘制的原创矢量小样：没有用图像生成模型，也没有第三方素材。详见 CREDITS.md。',
    styles: {},
  };
  for (const sid of STYLE_IDS) {
    const keep = previous?.styles?.[sid]?.assets ?? {};
    const fresh = Object.fromEntries(assets.filter((a) => a.style === sid).map((a) => [a.id, { file: a.file, kind: a.kind, label: a.label, width: a.widthPx, height: a.heightPx, anchor: a.anchor, purpose: a.purpose, source: SOURCE, license: LICENSE, sha256: a.sha256, bytes: a.bytes }]));
    manifest.styles[sid] = { name: ART_STYLES[sid].name, assets: { ...keep, ...fresh } };
  }
  // 全量生成时，清单里没有的旧文件一并删掉（public/assets 只归这个脚本管）
  const full = ['food', 'ui', 'character', 'scene'].every((g) => groups.includes(g));
  if (full) {
    const known = new Set(Object.values(manifest.styles).flatMap((s) => Object.values(s.assets).map((a) => a.file)));
    for (const sid of STYLE_IDS) {
      const dir = path.join(OUT_DIR, sid);
      if (!fs.existsSync(dir)) continue;
      for (const full of walk(dir)) {
        if (!known.has(`${sid}/${path.relative(dir, full).replace(/\\/g, '/')}`)) fs.unlinkSync(full);
      }
    }
  }
  fs.writeFileSync(manifestFile, JSON.stringify(manifest, null, 1) + '\n');
  fs.writeFileSync(path.join(OUT_DIR, 'CREDITS.md'), credits(manifest));
  const total = assets.reduce((sum, a) => sum + a.bytes, 0);
  console.log(`生成 ${assets.length} 个素材（${(total / 1024).toFixed(0)} KB）→ ${path.relative(ROOT, OUT_DIR)}`);
}

function* walk(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) yield* walk(full);
    else yield full;
  }
}

function credits(manifest) {
  const rows = [];
  for (const sid of STYLE_IDS) {
    rows.push(`## ${ART_STYLES[sid].name}`, '', `| id | 文件 | 像素 | 用途 | sha256（前 12 位） |`, `|---|---|---|---|---|`);
    for (const [id, a] of Object.entries(manifest.styles[sid].assets)) rows.push(`| \`${id}\` | \`${a.file}\` | ${a.width}×${a.height} | ${a.purpose} | \`${a.sha256.slice(0, 12)}\` |`);
    rows.push('');
  }
  return [
    '# 素材来源与许可',
    '',
    '`public/assets/` 里的全部图片都是**本项目原创、由程序绘制的矢量图**：源码在 `art-src/working/`（`svgkit.mjs` 是画笔，`subjects-*.mjs`、`scene-background.mjs` 是各个素材的几何），`npm run assets:build` 用本机 Chrome 栅格化成 PNG / WebP，并重写 `manifest.json` 和本文件。',
    '',
    '- 没有使用图像生成模型（本机没有可用的图像生成能力），没有使用任何第三方图片、字体或可识别的 IP 形象。',
    '- 许可：随仓库其余自有代码一样，归项目所有（`license: original-vector-sample`）。对外发布前仍需项目所有者确认。',
    '- 这是 G1 之前的小样，只用来比较两套风格；方向选定后再按 `docs/13` §6.4 的清单扩大生产。',
    '- 语音：本阶段没有制作，也没有引用任何已有语音文件。',
    '',
    `生成命令：\`npm run assets:build\`（输出像素是逻辑尺寸的 ${SCALE} 倍）。完整哈希见 \`manifest.json\`。`,
    '',
    ...rows,
  ].join('\n');
}

main().catch((e) => {
  console.error(e?.stack || e);
  process.exit(1);
});
