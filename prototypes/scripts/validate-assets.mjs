#!/usr/bin/env node
// 素材清单核对（npm run assets:check）。只读文件，不开浏览器，不联网。
//
//   1. manifest.json 的每一项：字段齐全；文件在；字节数、sha256 和文件对得上；文件头里的像素尺寸和清单一致
//   2. 小图（kind = sprite，PNG 无损）：必须带透明通道；四边都留了透明的边（描边没被画布切掉）；锚点落在图案上
//      背景（kind = background，WebP）：尺寸等于对应视口的两倍，锚点是左上角
//      角色图层：所有图层共用一张画布，锚点都是脚底那一点（和 src/shared/layout.ts 里的 CHARACTER 一致）
//   3. 代码 ↔ 清单：src/art-preview/assetIds.ts 列出的每个 id，两套风格里都要有；清单里也不能有代码用不到的
//   4. public/assets/ 里不能有清单之外的图片；CREDITS.md 里每个 id 都要出现
//
// 任何一条不对就列出来说明是哪一项，并以非 0 退出。
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { inflateSync } from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { STYLE_IDS } from '../src/shared/palette.ts';
import { CHARACTER, VIEWPORTS } from '../src/shared/layout.ts';
import { allAssetIds } from '../src/art-preview/assetIds.ts';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..'); // prototypes/
const ASSETS = path.join(ROOT, 'public', 'assets');
const REQUIRED_TEXT = ['file', 'label', 'purpose', 'source', 'license', 'sha256'];

// ───────────────────── 读图片文件头 ─────────────────────

function readPng(buffer) {
  if (buffer.subarray(0, 8).toString('hex') !== '89504e470d0a1a0a') throw new Error('不是 PNG 文件头');
  const png = { width: 0, height: 0, depth: 0, colorType: 0, interlace: 0, idat: [] };
  for (let off = 8; off + 12 <= buffer.length; ) {
    const length = buffer.readUInt32BE(off);
    const type = buffer.toString('latin1', off + 4, off + 8);
    const data = buffer.subarray(off + 8, off + 8 + length);
    if (type === 'IHDR') {
      png.width = data.readUInt32BE(0);
      png.height = data.readUInt32BE(4);
      png.depth = data[8];
      png.colorType = data[9];
      png.interlace = data[12];
    } else if (type === 'IDAT') png.idat.push(data);
    else if (type === 'IEND') break;
    off += length + 12;
  }
  return png;
}

function readWebP(buffer) {
  if (buffer.toString('latin1', 0, 4) !== 'RIFF' || buffer.toString('latin1', 8, 12) !== 'WEBP') throw new Error('不是 WebP 文件头');
  for (let off = 12; off + 8 <= buffer.length; ) {
    const type = buffer.toString('latin1', off, off + 4);
    const length = buffer.readUInt32LE(off + 4);
    const data = buffer.subarray(off + 8, off + 8 + length);
    if (type === 'VP8X') return { width: 1 + data.readUIntLE(4, 3), height: 1 + data.readUIntLE(7, 3), alpha: Boolean(data[0] & 0x10) };
    if (type === 'VP8L') {
      const bits = data.readUInt32LE(1);
      return { width: 1 + (bits & 0x3fff), height: 1 + ((bits >> 14) & 0x3fff), alpha: true };
    }
    if (type === 'VP8 ') return { width: data.readUInt16LE(6) & 0x3fff, height: data.readUInt16LE(8) & 0x3fff, alpha: false };
    off += 8 + length + (length & 1);
  }
  throw new Error('WebP 里没找到图像数据');
}

/**
 * 解开 PNG 的像素，量出图案占了哪一块（不透明像素的外接框）、四边各留了多少透明的边。
 * 只支持 8 位、不隔行、带 alpha 的 PNG——浏览器画布导出的就是这一种，别的格式直接报错。
 */
function measurePng(png) {
  const channels = { 6: 4, 4: 2 }[png.colorType];
  if (!channels || png.depth !== 8 || png.interlace) throw new Error(`不支持的 PNG 格式（位深 ${png.depth}，颜色类型 ${png.colorType}，隔行 ${png.interlace}）`);
  const raw = inflateSync(Buffer.concat(png.idat));
  const stride = png.width * channels;
  const lines = Buffer.alloc(png.height * stride);
  for (let y = 0; y < png.height; y++) {
    const filter = raw[y * (stride + 1)];
    const src = y * (stride + 1) + 1;
    const cur = y * stride;
    const prev = cur - stride;
    for (let x = 0; x < stride; x++) {
      const a = x >= channels ? lines[cur + x - channels] : 0;
      const b = y ? lines[prev + x] : 0;
      const c = y && x >= channels ? lines[prev + x - channels] : 0;
      let v = raw[src + x];
      if (filter === 1) v += a;
      else if (filter === 2) v += b;
      else if (filter === 3) v += (a + b) >> 1;
      else if (filter === 4) {
        const p = a + b - c;
        const pa = Math.abs(p - a);
        const pb = Math.abs(p - b);
        const pc = Math.abs(p - c);
        v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
      } else if (filter !== 0) throw new Error(`PNG 行滤镜 ${filter} 不认识`);
      lines[cur + x] = v & 255;
    }
  }
  let left = png.width;
  let top = png.height;
  let right = -1;
  let bottom = -1;
  let opaque = 0;
  for (let y = 0; y < png.height; y++) {
    for (let x = 0; x < png.width; x++) {
      if (lines[y * stride + x * channels + channels - 1] > 16) {
        if (x < left) left = x;
        if (x > right) right = x;
        if (y < top) top = y;
        if (y > bottom) bottom = y;
        opaque++;
      }
    }
  }
  return {
    opaque,
    bbox: right < 0 ? null : { left, top, right, bottom },
    margin: right < 0 ? null : { left, top, right: png.width - 1 - right, bottom: png.height - 1 - bottom },
  };
}

// ───────────────────── 逐项核对 ─────────────────────

const FOOT = [CHARACTER.footX / CHARACTER.width, CHARACTER.footY / CHARACTER.height];
const near = (a, b) => Math.abs(a - b) < 1e-9;

function checkAsset(styleId, id, asset, problems) {
  const say = (message) => problems.push(`${styleId} / ${id}：${message}`);
  if (typeof asset !== 'object' || asset === null) return say('不是一条记录');
  for (const key of REQUIRED_TEXT) if (typeof asset[key] !== 'string' || !asset[key].trim()) say(`${key} 缺失或为空`);
  if (!/^[0-9a-f]{64}$/.test(asset.sha256 ?? '')) say('sha256 不是 64 位十六进制');
  if (asset.kind !== 'sprite' && asset.kind !== 'background') return say(`kind 只能是 sprite / background，实际 ${asset.kind}`);
  for (const key of ['width', 'height', 'bytes']) if (!Number.isInteger(asset[key]) || asset[key] <= 0) say(`${key} 应为正整数，实际 ${asset[key]}`);
  if (!Array.isArray(asset.anchor) || asset.anchor.length !== 2 || asset.anchor.some((v) => typeof v !== 'number' || v < 0 || v > 1)) say('anchor 应是两个 0–1 之间的数');
  if (typeof asset.file !== 'string' || asset.file.includes('..') || path.isAbsolute(asset.file)) return say('file 路径不合法');
  if (asset.kind === 'background' && !id.startsWith('scene.')) say('背景的 id 应该以 scene. 开头');

  const file = path.join(ASSETS, asset.file);
  if (!fs.existsSync(file)) return say(`文件不在：${asset.file}`);
  const buffer = fs.readFileSync(file);
  if (buffer.length !== asset.bytes) say(`bytes 记的是 ${asset.bytes}，实际 ${buffer.length}`);
  const sha = crypto.createHash('sha256').update(buffer).digest('hex');
  if (sha !== asset.sha256) say(`sha256 对不上（实际 ${sha.slice(0, 12)}…）：文件在生成之后被改过，或者清单没更新`);
  const ext = path.extname(asset.file).toLowerCase();
  if (asset.kind === 'sprite' && ext !== '.png') say('小图必须是无损的 PNG');
  if (asset.kind === 'background' && ext !== '.webp' && ext !== '.png') say('背景只能是 WebP 或 PNG');

  const image = ext === '.png' ? readPng(buffer) : readWebP(buffer);
  if (image.width !== asset.width || image.height !== asset.height) say(`像素尺寸记的是 ${asset.width}×${asset.height}，文件里是 ${image.width}×${image.height}`);
  if (ext === '.png' && image.colorType !== 6) say(`PNG 颜色类型 ${image.colorType}，不是带透明通道的 RGBA（6）`);
  if (asset.kind === 'background') {
    const view = id.split('.').at(-1);
    const viewport = VIEWPORTS[view];
    if (!viewport) say(`背景 id 的最后一段应该是视口名（${Object.keys(VIEWPORTS).join(' / ')}），实际 ${view}`);
    else if (asset.width !== viewport.width * 2 || asset.height !== viewport.height * 2) say(`背景应该是 ${view} 视口（${viewport.width}×${viewport.height}）的 2 倍，实际 ${asset.width}×${asset.height}`);
    if (!(asset.anchor?.[0] === 0 && asset.anchor?.[1] === 0)) say('背景的锚点应该是左上角 [0, 0]');
    return { image, measure: null };
  }

  // 小图：量像素
  const measure = measurePng(image);
  if (!measure.bbox) return say('整张图都是透明的');
  const thin = Object.entries(measure.margin).filter(([, px]) => px < 2);
  if (thin.length) say(`图案贴到了画布边上，描边可能被切掉：${thin.map(([side, px]) => `${side} ${px}px`).join('，')}`);
  if (id.startsWith('character.')) {
    if (!(near(asset.anchor?.[0], FOOT[0]) && near(asset.anchor?.[1], FOOT[1]))) say(`角色图层的锚点应该是脚底 [${FOOT[0]}, ${FOOT[1].toFixed(4)}]（所有图层共用），实际 [${asset.anchor}]`);
    if (asset.width !== CHARACTER.width * 2 || asset.height !== CHARACTER.height * 2) say(`角色图层应该和别的图层共用一张 ${CHARACTER.width * 2}×${CHARACTER.height * 2} 的画布，实际 ${asset.width}×${asset.height}`);
  } else {
    const [ax, ay] = asset.anchor ?? [0.5, 0.5];
    const slack = Math.max(asset.width, asset.height) * 0.02;
    const px = ax * asset.width;
    const py = ay * asset.height;
    const { left, top, right, bottom } = measure.bbox;
    if (px < left - slack || px > right + slack || py < top - slack || py > bottom + slack) say(`锚点 (${px.toFixed(0)}, ${py.toFixed(0)}) 落在图案（${left},${top}–${right},${bottom}）外面`);
  }
  return { image, measure };
}

// ───────────────────── 主流程 ─────────────────────

const manifestFile = path.join(ASSETS, 'manifest.json');
if (!fs.existsSync(manifestFile)) {
  process.stderr.write(`读不到 ${path.relative(process.cwd(), manifestFile) || manifestFile}。先运行 npm run assets:build。\n`);
  process.exit(1);
}
const manifest = JSON.parse(fs.readFileSync(manifestFile, 'utf8'));
const problems = [];
const wanted = allAssetIds();
const credits = fs.readFileSync(path.join(ASSETS, 'CREDITS.md'), 'utf8');
const totals = [];

for (const styleId of STYLE_IDS) {
  const style = manifest.styles?.[styleId];
  if (!style) {
    problems.push(`清单里没有风格 ${styleId}`);
    continue;
  }
  const ids = Object.keys(style.assets);
  for (const id of wanted) if (!style.assets[id]) problems.push(`${styleId}：代码要用 ${id}，清单里没有`);
  for (const id of ids) if (!wanted.includes(id)) problems.push(`${styleId}：清单里的 ${id} 代码里已经用不到了（重新运行 npm run assets:build 会清掉）`);
  for (const [id, asset] of Object.entries(style.assets)) {
    try {
      checkAsset(styleId, id, asset, problems);
    } catch (error) {
      problems.push(`${styleId} / ${id}：${error?.message ?? error}`);
    }
    if (!credits.includes(`\`${id}\``)) problems.push(`${styleId} / ${id}：CREDITS.md 里没有这一条`);
  }
  const rows = Object.values(style.assets);
  const sum = (kind) => rows.filter((a) => a.kind === kind).reduce((out, a) => ({ count: out.count + 1, bytes: out.bytes + (Number(a.bytes) || 0) }), { count: 0, bytes: 0 });
  totals.push({ styleId, name: style.name, sprite: sum('sprite'), background: sum('background'), all: rows.length });
}
for (const styleId of Object.keys(manifest.styles ?? {})) if (!STYLE_IDS.includes(styleId)) problems.push(`清单里多出一种风格 ${styleId}（代码只认 ${STYLE_IDS.join(' / ')}）`);

// 清单之外的图片
const listed = new Set(Object.values(manifest.styles ?? {}).flatMap((s) => Object.values(s.assets).map((a) => a.file.replaceAll('\\', '/'))));
const walk = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => (entry.isDirectory() ? walk(path.join(dir, entry.name)) : [path.join(dir, entry.name)]));
for (const file of walk(ASSETS)) {
  const rel = path.relative(ASSETS, file).replaceAll('\\', '/');
  if (/\.(png|webp|jpe?g|gif|svg)$/i.test(rel) && !listed.has(rel)) problems.push(`public/assets/${rel} 不在清单里（删掉，或者把它登记进去）`);
}

const kb = (bytes) => `${(bytes / 1024).toFixed(0).padStart(5)} KB`;
process.stdout.write(`素材清单核对：${path.relative(process.cwd(), manifestFile) || 'manifest.json'}，代码要用 ${wanted.length} 个 id × ${STYLE_IDS.length} 套风格\n`);
for (const t of totals) {
  process.stdout.write(`  ${t.styleId} ${t.name}：小图 ${t.sprite.count} 个 ${kb(t.sprite.bytes)}，背景 ${t.background.count} 个 ${kb(t.background.bytes)}，合计 ${t.all} 个 ${kb(t.sprite.bytes + t.background.bytes)}\n`);
}
if (problems.length) {
  process.stdout.write(`\n有 ${problems.length} 处不对：\n${problems.map((p) => `  - ${p}`).join('\n')}\n`);
  process.exitCode = 1;
} else process.stdout.write('\n全部对得上：文件、字节数、sha256、像素尺寸、透明边、锚点、代码用到的 id、来源登记。\n');
