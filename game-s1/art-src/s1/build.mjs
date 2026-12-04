#!/usr/bin/env node
// 生成 S1「精致柔和绘本」的运行素材（R1 重制用）：
//   svgkit 画 SVG → 本机 Chrome 栅格化 → PNG（透明、无损）/ WebP（带纸纹、可以平铺的底纹）
//   → public/assets/s1/**，外加一份清单 src/renderers/s1/s1-assets.json
//     （运行时按它取图、尺寸和锚点；scripts/gen-manifest.mjs 按它把这些素材登记进 public/assets/manifest.json）
//
// 说明：这里的一切都是「程序绘制的原创矢量图」——不是 AI 生成图，不是手绘，也不是第三方素材。
//
//   npm run s1:build                         全部重新生成
//   node art-src/s1/build.mjs --out=<目录>   生成到别处（试画法时用，不动 public/ 和清单）
//   node art-src/s1/build.mjs --no-sheet     不生成检查用的拼图
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';
import { S1, S1_INGREDIENT_STYLE, CHARACTERS, CHARACTER_LABEL, EXPRESSIONS, EXPRESSION_LABEL } from './palette.mjs';
import { resetSvgKit, createPainter, wrapSvg } from './svgkit.mjs';
import { INGREDIENTS, TOPPINGS, KITCHEN } from './subjects-food.mjs';
import { CHARACTER_LAYERS, drawCharacterLayer, CHARACTER } from './subjects-characters.mjs';
import { DECOR, TILES } from './subjects-scene.mjs';
import { UI, UI_IDS } from './subjects-ui.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const GAME = path.resolve(HERE, '..', '..'); // game-s1/
const PUBLIC_OUT = path.join(GAME, 'public');
const LIST_OUT = path.join(GAME, 'src', 'renderers', 's1', 's1-assets.json');
const SHEET_DIR = path.join(GAME, '.cache', 's1-sheets'); // 检查用的拼图，不入库
const argv = process.argv.slice(2);
const arg = (name, fallback) => {
  const hit = argv.find((a) => a.startsWith(`--${name}=`));
  return hit ? hit.slice(name.length + 3) : fallback;
};
const OUT = path.resolve(arg('out', PUBLIC_OUT));
const wantSheet = !argv.includes('--no-sheet');
const SCALE = 2; // 输出像素是逻辑尺寸的 2 倍：高分屏上清楚，普通屏幕上缩小了也柔和
const SOURCE = 'original-vector-program';
const LICENSE = 'original';
/** 游戏里哪种居民用哪个 S1 角色（按 npcs.json 的 species）。没列出的物种运行时走原版头像 */
const SPECIES_OF = { bunny: 'rabbit', bear: 'bear' };

for (const key of ['NO_PROXY', 'no_proxy']) {
  const cur = process.env[key];
  if (!cur?.split(',').includes('127.0.0.1')) process.env[key] = cur ? `${cur},127.0.0.1,localhost` : '127.0.0.1,localhost';
}

// ───────────────────── 蛋糕的合成规则（运行时和检查用的拼图共用这一份） ─────────────────────

/** 放在盘子上的坐标（200 的画布）：加进去的材料堆在盘子里，按加的先后占这几个位置 */
const CAKE_PILE_SPOTS = [
  [70, 112], [122, 108], [96, 100], [80, 126], [120, 124], [98, 120], [62, 118], [130, 116],
];
/** 顶料落在奶油顶面上的位置（200 的画布），按加的先后：第一样放在正中间，然后往两边、往前排 */
const CAKE_TOPPING_SPOTS = [
  [100, 90], [70, 96], [130, 96], [100, 108], [56, 106], [144, 106], [84, 114], [116, 114],
];
/** 堆在盘子里的材料显示多大（相对 200 画布的比例） */
const CAKE_PILE_SCALE = 0.34;

// ───────────────────── 列出要生成的素材 ─────────────────────

const base = (id, group, name, label, canvas, anchor, purpose, draw, extra = {}) => ({
  id: `s1.${group}.${name}`,
  group,
  file: `assets/s1/${group}/${name.replace(/\./g, '-')}.png`,
  label,
  purpose,
  logical: canvas,
  anchor,
  type: 'image/png',
  quality: undefined,
  draw,
  ...extra,
});

function collect() {
  const list = [];
  for (const [id, ing] of Object.entries(INGREDIENTS)) {
    list.push(base(id, 'ing', id, ing.label, [200, 200], [0.5, 0.84], `食材：${ing.label}`, ing.draw));
  }
  for (const [id, top] of Object.entries(TOPPINGS)) {
    list.push(base(id, 'top', id, id === 'rose_petal' ? '玫瑰花瓣（蛋糕上）' : `${INGREDIENTS[id].label}（蛋糕上）`, [100, 100], top.anchor, `蛋糕上的顶料：${INGREDIENTS[id].label}`, top.draw));
  }
  for (const [name, k] of Object.entries(KITCHEN)) {
    list.push(base(name, 'kitchen', name, k.label, k.canvas ?? [200, 200], k.anchor, k.purpose ?? `厨房：${k.label}`, k.draw));
  }
  for (const [name, d] of Object.entries(DECOR)) {
    list.push(base(name, 'decor', name, d.label, d.canvas, d.anchor, d.purpose, d.draw));
  }
  for (const [name, t] of Object.entries(TILES)) {
    list.push(base(name, 'tile', name, t.label, t.canvas, [0, 0], t.purpose, t.draw, { repeat: t.repeat, tile: t.tile, slice: t.slice }));
  }
  for (const name of UI_IDS) {
    list.push(base(name, 'ui', name, UI[name].label, [48, 48], [0.5, 0.5], UI[name].purpose, UI[name].draw));
  }
  for (const who of CHARACTERS) {
    for (const layer of CHARACTER_LAYERS) {
      list.push(
        base(`${who}.${layer.id}`, 'char', `${who}.${layer.id}`, `${CHARACTER_LABEL[who]}·${layer.label}`, [CHARACTER.width, CHARACTER.height], [CHARACTER.footX / CHARACTER.width, CHARACTER.footY / CHARACTER.height], `角色图层：${CHARACTER_LABEL[who]}，${layer.label}`, (p, s) => drawCharacterLayer(who, layer.id, p, s)),
      );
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

const esc = (text) => String(text).replace(/&/g, '&amp;').replace(/</g, '&lt;');

function sheetHtml(assets, rel) {
  const groups = [...new Set(assets.map((a) => a.group))];
  const sections = groups
    .map((group) => {
      const tiles = assets
        .filter((a) => a.group === group)
        .map((a) => {
          const big = a.group === 'char' ? 150 : a.group === 'decor' ? 200 : a.group === 'tile' ? Math.min(260, a.logical[0] * 2) : a.group === 'ui' ? 96 : 130;
          const style = a.group === 'tile' ? `width:${big}px;height:${(big * a.logical[1]) / a.logical[0]}px` : `width:${big}px;height:${big}px;object-fit:contain`;
          const small = a.group === 'char' || a.group === 'decor' ? '' : `<img src="${rel(a)}" style="width:48px;height:48px;object-fit:contain;vertical-align:middle"><img src="${rel(a)}" style="width:32px;height:32px;object-fit:contain;vertical-align:middle">`;
          return `<figure><img src="${rel(a)}" style="${style}"><figcaption>${esc(a.id.slice(3))}<br>${small}</figcaption></figure>`;
        })
        .join('');
      return `<h3>${esc(group)}</h3>${tiles}`;
    })
    .join('');
  return `<!doctype html><meta charset="utf-8"><style>body{margin:8px;font:12px/1.35 system-ui,"Microsoft YaHei",sans-serif;color:#5D4037}figure{display:inline-block;margin:4px;padding:6px;border:1px solid #E6C9A3;border-radius:10px;text-align:center;vertical-align:top;background:#FFF7EC}figcaption{margin-top:4px}h3{margin:14px 0 4px}</style><h2>S1 素材拼图（左：大图；下：48px / 32px）</h2>${sections}`;
}

/** 蛋糕的各个阶段：和运行时同一个叠法（盘子 → 面 / 蛋糕胚 → 顶料） */
function cakeSheet(assets, rel) {
  const by = Object.fromEntries(assets.map((a) => [a.id, a]));
  const need = ['s1.kitchen.vessel.plate', 's1.kitchen.dish.cake.batter', 's1.kitchen.dish.cake.base', 's1.kitchen.tool.spoon'];
  if (!need.every((id) => by[id])) return '';
  const S = 200; // 显示大小（逻辑像素）
  const layer = (id, x, y, w, h, extra = '') => `<img src="${rel(by[id])}" style="position:absolute;left:${x}px;top:${y}px;width:${w}px;height:${h}px;${extra}">`;
  const pile = ['flour', 'egg', 'milk', 'sugar', 'flour'];
  const raw = CAKE_PILE_SPOTS.slice(0, pile.length)
    .map(([x, y], i) => {
      const id = `s1.ing.${pile[i]}`;
      const size = S * CAKE_PILE_SCALE;
      const [ax, ay] = by[id].anchor;
      return layer(id, x - size * ax, y - size * ay, size, size);
    })
    .join('');
  const topped = (tops) =>
    tops
      .map((t, i) => {
        const a = by[`s1.top.${t}`];
        const k = TOPPINGS[t].k;
        const size = S * k * (a.logical[0] / 100);
        const [x, y] = CAKE_TOPPING_SPOTS[i];
        const [ax, ay] = a.anchor;
        return layer(a.id, x - size * ax, y - size * ay, size, size);
      })
      .join('');
  const cell = (title, inner) => `<figure><div style="position:relative;width:${S}px;height:${S}px;background:#FFF4E9;border-radius:12px">${inner}</div><figcaption>${esc(title)}</figcaption></figure>`;
  const tops = Object.keys(TOPPINGS);
  const cells = [
    cell('空盘', layer('s1.kitchen.vessel.plate', 0, 0, S, S)),
    cell('加了 5 样材料', layer('s1.kitchen.vessel.plate', 0, 0, S, S) + raw),
    cell('搅好的面糊', layer('s1.kitchen.vessel.plate', 0, 0, S, S) + layer('s1.kitchen.dish.cake.batter', 0, 0, S, S)),
    cell('烤好的蛋糕胚', layer('s1.kitchen.vessel.plate', 0, 0, S, S) + layer('s1.kitchen.dish.cake.base', 0, 0, S, S)),
    ...tops.map((t) => cell(`+ ${t}`, layer('s1.kitchen.vessel.plate', 0, 0, S, S) + layer('s1.kitchen.dish.cake.base', 0, 0, S, S) + topped([t]))),
    cell('+ 6 样（草莓 蜡烛 奶油 蓝莓 彩针 薄荷）', layer('s1.kitchen.vessel.plate', 0, 0, S, S) + layer('s1.kitchen.dish.cake.base', 0, 0, S, S) + topped(['strawberry', 'candle', 'cream', 'blueberry', 'sprinkle', 'mint'])),
    cell('小尺寸：120px 成品', `<div style="position:absolute;left:0;top:0;width:${S}px;height:${S}px;transform:scale(0.6);transform-origin:0 0">${layer('s1.kitchen.vessel.plate', 0, 0, S, S)}${layer('s1.kitchen.dish.cake.base', 0, 0, S, S)}${topped(['strawberry', 'candle'])}</div>`),
  ];
  const oven = ['tool.oven', 'tool.oven-hot', 'tool.oven-done'].map((n) => `<figure><img src="${rel(by[`s1.kitchen.${n}`])}" style="width:200px;height:200px;object-fit:contain"><figcaption>${esc(n)}</figcaption></figure>`).join('');
  return `<!doctype html><meta charset="utf-8"><style>body{margin:8px;font:12px/1.35 system-ui,"Microsoft YaHei",sans-serif;color:#5D4037;background:#FBE4ED}figure{display:inline-block;margin:4px;padding:6px;border-radius:10px;text-align:center;vertical-align:top;background:#FFF7EC}figcaption{margin-top:4px}</style><h2>蛋糕的合成（和运行时同一个叠法）</h2>${cells.join('')}<h2>烤箱的三个状态</h2>${oven}`;
}

/** 角色的图层叠成完整的人物：三种表情，每种看三种大小 */
function charactersSheet(assets, rel) {
  const by = Object.fromEntries(assets.map((a) => [a.id, a]));
  const one = (who, expr, k) => {
    const w = CHARACTER.width * k;
    const h = CHARACTER.height * k;
    const layers = [`ears.${expr}`, 'body', `face.${expr}`, `arms.${expr}`].map((id) => `<img src="${rel(by[`s1.char.${who}.${id}`])}" style="position:absolute;left:0;top:0;width:${w}px;height:${h}px">`).join('');
    return `<div style="position:relative;width:${w}px;height:${h}px">${layers}</div>`;
  };
  const sections = CHARACTERS.map((who) => {
    const cells = EXPRESSIONS.map((expr) => `<figure>${one(who, expr, 0.5)}${one(who, expr, 0.34)}${one(who, expr, 0.24)}<figcaption>${esc(EXPRESSION_LABEL[expr])}　大 0.5 / 中 0.34 / 小 0.24</figcaption></figure>`).join('');
    return `<h3>${esc(CHARACTER_LABEL[who])}</h3>${cells}`;
  }).join('');
  return `<!doctype html><meta charset="utf-8"><style>body{margin:8px;font:13px/1.4 system-ui,"Microsoft YaHei",sans-serif;color:#5D4037;background:#F3D7EE}figure{display:inline-flex;align-items:flex-end;gap:14px;margin:8px 18px 8px 0;padding:12px 16px 8px;border-radius:14px;background:#FFF4E9}figcaption{align-self:flex-start;margin-top:6px}</style>${sections}`;
}

/** 底纹按平铺规则铺开的样子 */
function tilesSheet(assets, rel) {
  const by = Object.fromEntries(assets.map((a) => [a.id, a]));
  const t = (name) => rel(by[`s1.tile.${name}`]);
  const row = (label, css, h) => `<div style="font:12px system-ui;margin:8px 0 2px;color:#5D4037">${esc(label)}</div><div style="height:${h}px;border-radius:8px;${css}"></div>`;
  return `<!doctype html><meta charset="utf-8"><body style="margin:8px;background:#fff">${row('墙（竖条 64px）', `background:url(${t('wall')}) repeat;background-size:128px 128px`, 160)}${row('护墙板 + 木条', `background:url(${t('beadboard')}) repeat;background-size:96px 100%`, 90)}<div style="height:18px;background:url(${t('rail')}) repeat-x;background-size:64px 18px"></div>${row('台面板 + 垂幔', `background:url(${t('counter')}) repeat-x;background-size:150px 36px`, 36)}<div style="height:22px;background:url(${t('valance')}) repeat-x;background-size:34px 22px"></div>${row('柜身', `background:url(${t('panel')}) repeat;background-size:56px 100%`, 120)}${row('食材格（border-image，中间拉伸）', `width:140px;height:72px;border-style:solid;border-width:10px;border-image:url(${t('pit')}) 20 fill / 10px / 0 round`, 72)}</body>`;
}

async function makeSheets(browser, assets, rel) {
  fs.mkdirSync(SHEET_DIR, { recursive: true });
  const ctx = await browser.newContext({ viewport: { width: 1380, height: 800 }, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  const open = async (name, html, width = 1380) => {
    if (!html) return;
    const file = path.join(SHEET_DIR, name);
    fs.writeFileSync(file, html);
    await page.setViewportSize({ width, height: 800 });
    await page.goto(`file:///${file.replace(/\\/g, '/')}`);
    await page.waitForFunction(() => [...document.images].every((i) => i.complete && i.naturalWidth > 0), null, { timeout: 15000 });
    await page.screenshot({ path: file.replace(/\.html$/, '.png'), fullPage: true });
  };
  await open('sprites.html', sheetHtml(assets, rel));
  await open('cake.html', cakeSheet(assets, rel), 1700);
  await open('characters.html', charactersSheet(assets, rel), 900);
  await open('tiles.html', tilesSheet(assets, rel), 700);
  await ctx.close();
}

// ───────────────────── 主流程 ─────────────────────

async function main() {
  const assets = collect();
  for (const a of assets) {
    resetSvgKit();
    const style = a.group === 'ing' || a.group === 'top' ? S1_INGREDIENT_STYLE : S1;
    const painter = createPainter(style);
    const body = a.draw(painter, style);
    a.svg = wrapSvg(a.logical[0], a.logical[1], body, painter, { scale: SCALE });
  }
  fs.mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  const ctx = await browser.newContext({ deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  try {
    for (const a of assets) {
      const out = await rasterize(page, a).catch((e) => {
        fs.mkdirSync(path.join(SHEET_DIR, 'failed'), { recursive: true });
        const file = path.join(SHEET_DIR, 'failed', `${a.id}.svg`);
        fs.writeFileSync(file, a.svg ?? '');
        throw new Error(`${a.id} 栅格化失败（SVG 已存到 ${path.relative(GAME, file)}）：${e.message.split('\n')[0]}`);
      });
      const target = path.join(OUT, a.file);
      fs.mkdirSync(path.dirname(target), { recursive: true });
      const buffer = Buffer.from(out.data, 'base64');
      fs.writeFileSync(target, buffer);
      a.width = out.width;
      a.height = out.height;
      a.bytes = buffer.length;
      a.sha256 = crypto.createHash('sha256').update(buffer).digest('hex');
    }
    if (wantSheet) await makeSheets(browser, assets, (a) => path.relative(SHEET_DIR, path.join(OUT, a.file)).replace(/\\/g, '/'));
  } finally {
    await browser.close();
  }

  // 清单：只留运行时要用的字段
  const entries = assets.map((a) => ({
    id: a.id,
    file: a.file,
    group: a.group,
    label: a.label,
    purpose: a.purpose,
    logical: a.logical,
    width: a.width,
    height: a.height,
    anchor: a.anchor,
    ...(a.repeat ? { repeat: a.repeat, tile: a.tile } : {}),
    ...(a.slice ? { slice: a.slice } : {}),
    type: a.type,
    bytes: a.bytes,
    sha256: a.sha256,
    source: SOURCE,
    license: LICENSE,
  }));
  const list = {
    version: 1,
    generator: 'game-s1/art-src/s1/build.mjs',
    source: SOURCE,
    license: LICENSE,
    note: 'S1「精致柔和绘本」的运行素材：本项目原创、程序绘制的矢量图，用本机 Chrome 栅格化。不是 AI 生成图，也不是第三方素材。logical 是设计尺寸（CSS 像素），width / height 是输出像素（2 倍），anchor 是归一化的锚点 [x, y]。由 art-src/s1/build.mjs 生成，不要手改。',
    scale: SCALE,
    characters: {
      canvas: [CHARACTER.width, CHARACTER.height],
      anchor: [CHARACTER.footX / CHARACTER.width, CHARACTER.footY / CHARACTER.height],
      ids: Object.fromEntries(CHARACTERS.map((who) => [who, CHARACTER_LAYERS.map((l) => `s1.char.${who}.${l.id}`)])),
      expressions: EXPRESSIONS,
      species: Object.fromEntries(CHARACTERS.map((who) => [SPECIES_OF[who], who])),
    },
    /** 食谱的合成规则：每种 S1 画全了的甜品一条 */
    recipes: {
      cake: {
        vessel: ['s1.kitchen.vessel.plate'],
        stages: { batter: 's1.kitchen.dish.cake.batter', base: 's1.kitchen.dish.cake.base' },
        /** 没搅拌之前，材料直接堆在容器里：每个材料一份小图，按加的先后落在这些位置 */
        pileSpots: CAKE_PILE_SPOTS,
        pileScale: CAKE_PILE_SCALE,
        /** 顶料的位置（容器画布上的坐标）和每种的显示比例 */
        toppingSpots: CAKE_TOPPING_SPOTS,
        toppings: Object.fromEntries(Object.entries(TOPPINGS).map(([id, t]) => [id, { asset: `s1.top.${id}`, scale: t.k, anchor: t.anchor, flat: !!t.flat }])),
      },
    },
    /** 原版三种容器各自的图层（没有 S1 甜品图的食谱只用得到容器） */
    vessels: {
      plate: ['s1.kitchen.vessel.plate'],
      cup: ['s1.kitchen.vessel.cup-back', 's1.kitchen.vessel.cup-front'],
      glass: ['s1.kitchen.vessel.glass-back', 's1.kitchen.vessel.glass-front'],
    },
    assets: entries,
  };
  const listFile = arg('out') ? path.join(OUT, 's1-assets.json') : LIST_OUT;
  fs.writeFileSync(listFile, JSON.stringify(list, null, 1) + '\n', 'utf8');

  // 生成到正式位置时，public/assets/s1 里清单上没有的旧文件一并删掉（这个目录只归这个脚本管）
  if (!arg('out')) {
    const dir = path.join(OUT, 'assets', 's1');
    const known = new Set(entries.map((a) => path.normalize(path.join(OUT, a.file))));
    for (const full of walk(dir)) if (!known.has(path.normalize(full))) fs.unlinkSync(full);
  }
  const total = entries.reduce((sum, a) => sum + a.bytes, 0);
  const biggest = [...entries].sort((a, b) => b.bytes - a.bytes).slice(0, 4).map((a) => `${a.id} ${(a.bytes / 1024).toFixed(0)}KB`);
  console.log(`S1 素材：生成 ${entries.length} 个（${(total / 1024).toFixed(0)} KB）→ ${path.relative(GAME, OUT) || '.'}`);
  console.log(`清单：${path.relative(GAME, listFile)}；最大的几个：${biggest.join('，')}`);
  if (wantSheet) console.log(`检查用的拼图：${path.relative(GAME, SHEET_DIR)}`);
}

function* walk(dir) {
  if (!fs.existsSync(dir)) return;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) yield* walk(full);
    else yield full;
  }
}

main().catch((e) => {
  console.error(e?.stack || e);
  process.exit(1);
});
