// 素材流水线的主体（docs/9 §10.3、§11.6；docs/10 §6.3）：
//   1. 展开模板：纸娃娃的每个部件、每个颜色变体各生成一张 SVG（源）
//   2. 栅格化：用系统 Chrome 把每张 SVG 画成透明背景的位图，量出内容的外接矩形（裁掉透明边）
//   3. 打包：按素材包装箱成图集（最大 2048×2048，间距 2 像素，外扩 1 像素防止采样串色）
//   4. 写出图集、Phaser 的图集数据、给 DOM 界面用的 SVG、音效，以及 manifest.json
//
// 用到的工具都是项目里已经有的：Playwright（驱动系统 Chrome）、ffmpeg。没有新增依赖。
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { copyFile, mkdir, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { TEMPLATES } from '../../art-src/character/templates/index.mjs';
import { svgSize } from './old-art.mjs';
import { generateSfx, readSfx } from './sfx.mjs';

export const MANIFEST_VERSION = 3;
/** 图集的最大边长：按移动端 GPU 的纹理上限取的保守值 */
export const MAX_ATLAS_SIDE = 2048;
/** 图集里每帧四周留的空白 */
export const PADDING = 2;
/** 把每帧最外面一圈像素往外复制一层，线性采样时不会采到隔壁的帧 */
export const EXTRUDE = 1;
const TEMPLATE_WIDTH = 1024;
const TEMPLATE_HEIGHT = 1536;
/** 透明度低于这个值的像素不算内容 */
const ALPHA_THRESHOLD = 8;

export const LICENSES = {
  original: { name: '本项目原创素材', note: '纸娃娃的分层图由 art-src/character/templates 里的矢量模板生成。' },
  legacy: { name: '来自旧工程的矢量图（本项目原创）', source: 'game/src/renderers', note: 'art-src/imported 里是从旧工程导出的独立 SVG 源文件。' },
  synthesized: { name: '本项目用 ffmpeg 合成的音效', note: '定义在 art-src/audio/sfx.json，没有使用任何第三方音频。' },
};

/** 导入的素材目录 → 所在的素材包 */
const IMPORTED_PACKS = { furniture: 'home', food: 'bakery', pets: 'common', npcs: 'common', town: 'town' };
/** 要拷到 public/assets/svg 给 DOM 界面直接用的目录 */
const DOM_SVG_GROUPS = ['items', 'npcs', 'pets', 'furniture', 'food'];

const sha256 = (buffer) => createHash('sha256').update(buffer).digest('hex');

async function exists(file) {
  try {
    await stat(file);
    return true;
  } catch {
    return false;
  }
}

/** 第 1 步：把所有要栅格化的源凑齐 */
export async function collectFrames(root, spec) {
  const frames = [];
  const problems = [];
  for (const frame of spec.frames) {
    const render = TEMPLATES[frame.template];
    if (!render) {
      problems.push(`没有渲染函数 ${frame.template}`);
      continue;
    }
    frames.push({
      assetId: frame.assetId,
      pack: 'common',
      licenseId: 'original',
      source: 'character',
      svg: render(frame.vars),
      width: Math.round(TEMPLATE_WIDTH * frame.scale),
      height: Math.round(TEMPLATE_HEIGHT * frame.scale),
    });
  }
  // 导入的素材：家具按「摆在小屋还是摆在甜品屋」分到各自的素材包，其余按目录
  const items = JSON.parse(await readFile(path.join(root, 'public', 'content', 'items.json'), 'utf8'));
  const packOfFurniture = new Map(items.furniture.map((def) => [`furn.${def.id}`, def.rooms?.includes('bakery') ? 'bakery' : 'home']));
  for (const [group, defaultPack] of Object.entries(IMPORTED_PACKS)) {
    const dir = path.join(root, 'art-src', 'imported', group);
    if (!(await exists(dir))) {
      problems.push(`art-src/imported/${group} 不存在：先运行 node scripts/assets-build.mjs --import`);
      continue;
    }
    for (const name of (await readdir(dir)).filter((file) => file.endsWith('.svg')).sort()) {
      const svg = await readFile(path.join(dir, name), 'utf8');
      const size = svgSize(svg);
      if (!size) {
        problems.push(`${group}/${name} 的根元素没有 width / height`);
        continue;
      }
      const assetId = name.slice(0, -4);
      frames.push({ assetId, pack: packOfFurniture.get(assetId) ?? defaultPack, licenseId: 'legacy', source: group, svg, width: size.width, height: size.height });
    }
  }
  const ids = new Set(frames.map((frame) => frame.assetId));
  if (ids.size !== frames.length) problems.push('素材 ID 有重复');
  return { frames, problems };
}

/** 第 2、3 步：在系统 Chrome 里栅格化并打包。每帧返回它在图集里的位置和裁切信息 */
export async function rasterizeAndPack(frames) {
  const { chromium } = await import('@playwright/test');
  const channel = process.env.E2E_CHANNEL?.trim();
  const browser = await chromium.launch(channel && channel !== 'bundled' ? { channel } : { headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 800, height: 600 }, deviceScaleFactor: 1 });
    await page.setContent('<!doctype html><html><body></body></html>');
    return await page.evaluate(
      async ({ frames, options }) => {
        const { alphaThreshold, extrude, maxSide, padding } = options;
        const load = (frame) =>
          new Promise((resolve, reject) => {
            const image = new Image();
            image.onload = () => resolve(image);
            image.onerror = () => reject(new Error(`栅格化失败：${frame.assetId}`));
            image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(frame.svg)}`;
          });
        const canvasOf = (width, height) => {
          const canvas = document.createElement('canvas');
          canvas.width = width;
          canvas.height = height;
          return canvas;
        };
        const decoded = [];
        const empty = [];
        for (const frame of frames) {
          if (frame.width > maxSide || frame.height > maxSide) throw new Error(`帧 ${frame.assetId} 比图集还大（${frame.width}×${frame.height}）`);
          const image = await load(frame);
          const full = canvasOf(frame.width, frame.height);
          const context = full.getContext('2d', { willReadFrequently: true });
          context.drawImage(image, 0, 0, frame.width, frame.height);
          const pixels = context.getImageData(0, 0, frame.width, frame.height).data;
          let x0 = frame.width;
          let y0 = frame.height;
          let x1 = -1;
          let y1 = -1;
          for (let y = 0; y < frame.height; y++) {
            for (let x = 0; x < frame.width; x++) {
              if (pixels[(y * frame.width + x) * 4 + 3] > alphaThreshold) {
                if (x < x0) x0 = x;
                if (x > x1) x1 = x;
                if (y < y0) y0 = y;
                if (y > y1) y1 = y;
              }
            }
          }
          if (x1 < 0) {
            empty.push(frame.assetId);
            continue;
          }
          const width = x1 - x0 + 1;
          const height = y1 - y0 + 1;
          const trimmed = canvasOf(width, height);
          trimmed.getContext('2d').drawImage(full, x0, y0, width, height, 0, 0, width, height);
          decoded.push({ assetId: frame.assetId, pack: frame.pack, sourceWidth: frame.width, sourceHeight: frame.height, trimX: x0, trimY: y0, image: trimmed });
        }

        const ceilTo = (value, step) => Math.ceil(Math.max(1, value) / step) * step;
        // 图集的边长取 256 的整数倍就够了：Phaser 默认用线性采样、边缘钳制，不需要 2 的幂。比向上取 2 的幂省显存。
        const ceilSize = (value) => Math.min(maxSide, Math.max(256, ceilTo(value, 256)));
        const result = [];
        const stats = {};
        // 逐包装箱
        for (const pack of [...new Set(decoded.map((item) => item.pack))]) {
          const items = decoded.filter((item) => item.pack === pack);
          items.sort((a, b) => b.image.height - a.image.height || b.image.width - a.image.width || (a.assetId < b.assetId ? -1 : 1));
          const sizeOf = (item) => ({ width: item.image.width + 2 * (padding + extrude), height: item.image.height + 2 * (padding + extrude) });
          // 首适应货架：每层货架的高度固定，后来的帧放进修完之后第一层「高度够、宽度也还够」的货架；都放不下才新开一层。
          // 比一行放满再换行要省得多（小帧会去填大帧留下的空当）。
          const shelves = [];
          let bottom = 0;
          let contentPixels = 0;
          for (const item of items) {
            const size = sizeOf(item);
            if (size.width > maxSide || size.height > maxSide) throw new Error(`帧 ${item.assetId} 加上间距后比图集还大`);
            contentPixels += item.image.width * item.image.height;
            let shelf = shelves.find((entry) => entry.height >= size.height && entry.x + size.width <= maxSide);
            if (!shelf) {
              shelf = { y: bottom, height: size.height, x: 0, usedWidth: 0, placed: [] };
              shelves.push(shelf);
              bottom += size.height;
            }
            shelf.placed.push({ item, x: shelf.x, y: shelf.y });
            shelf.x += size.width;
            shelf.usedWidth = Math.max(shelf.usedWidth, shelf.x);
          }
          // 把货架从上到下叠进图集：一张叠满（最高 2048）就换下一张。
          // 每个包的第一张用满宽度；后面的按实际用到的宽度和高度收窄，省显存。
          const atlases = [];
          let atlas = null;
          const flush = () => {
            if (!atlas || atlas.placed.length === 0) return;
            atlas.height = ceilSize(atlas.usedHeight);
            if (atlas.index > 0) atlas.width = ceilSize(atlas.usedWidth);
            atlases.push(atlas);
            atlas = null;
          };
          for (const shelf of shelves) {
            if (!atlas || atlas.usedHeight + shelf.height > maxSide) {
              flush();
              atlas = { pack, index: atlases.length, width: maxSide, height: 0, usedHeight: 0, usedWidth: 0, placed: [] };
            }
            const shelfTop = atlas.usedHeight;
            atlas.usedHeight += shelf.height;
            atlas.usedWidth = Math.max(atlas.usedWidth, shelf.usedWidth);
            // entry.y 是货架在整个包里的高度；叠进这一张图集时要换成相对图集顶部的位置
            for (const entry of shelf.placed) {
              if (entry.y !== shelf.y) throw new Error(`帧 ${entry.item.assetId} 不在它自己的货架上`);
              atlas.placed.push({ item: entry.item, x: entry.x + padding + extrude, y: shelfTop + padding + extrude });
            }
          }
          flush();
          stats[pack] = { frames: items.length, contentPixels, atlasPixels: atlases.reduce((sum, entry) => sum + entry.width * entry.height, 0) };

          for (const atlas of atlases) {
            const index = atlas.index;
            const canvas = canvasOf(atlas.width, atlas.height);
            const context = canvas.getContext('2d');
            const framesOut = {};
            for (const { item, x, y } of atlas.placed) {
              const { image } = item;
              // 先把最外面一圈像素往外复制一层（外扩），再画本体
              context.drawImage(image, 0, 0, 1, image.height, x - 1, y, 1, image.height);
              context.drawImage(image, image.width - 1, 0, 1, image.height, x + image.width, y, 1, image.height);
              context.drawImage(image, 0, 0, image.width, 1, x, y - 1, image.width, 1);
              context.drawImage(image, 0, image.height - 1, image.width, 1, x, y + image.height, image.width, 1);
              context.drawImage(image, 0, 0, 1, 1, x - 1, y - 1, 1, 1);
              context.drawImage(image, image.width - 1, 0, 1, 1, x + image.width, y - 1, 1, 1);
              context.drawImage(image, 0, image.height - 1, 1, 1, x - 1, y + image.height, 1, 1);
              context.drawImage(image, image.width - 1, image.height - 1, 1, 1, x + image.width, y + image.height, 1, 1);
              context.drawImage(image, x, y);
              framesOut[item.assetId] = {
                frame: { x, y, w: image.width, h: image.height },
                // 裁掉透明边之前的完整尺寸（= 模板画布），以及裁下来的那块在完整画布上的位置
                sourceSize: { w: item.sourceWidth, h: item.sourceHeight },
                spriteSourceSize: { x: item.trimX, y: item.trimY, w: image.width, h: image.height },
              };
            }
            result.push({ pack: atlas.pack, index, width: atlas.width, height: atlas.height, png: canvas.toDataURL('image/png').slice('data:image/png;base64,'.length), frames: framesOut });
          }
        }
        return { atlases: result, empty, stats };
      },
      { frames, options: { alphaThreshold: ALPHA_THRESHOLD, extrude: EXTRUDE, maxSide: MAX_ATLAS_SIDE, padding: PADDING } },
    );
  } finally {
    await browser.close();
  }
}

/** 第 4 步：把图集、SVG、音效和 manifest 写到 public/assets */
export async function writeAssets(root, atlases, options = {}) {
  const assetsDir = path.join(root, 'public', 'assets');
  const packsDir = path.join(assetsDir, 'packs');
  const svgDir = path.join(assetsDir, 'svg');
  const sfxDir = path.join(assetsDir, 'audio', 'sfx');
  await mkdir(packsDir, { recursive: true });
  await mkdir(svgDir, { recursive: true });

  const manifest = { version: MANIFEST_VERSION, generatedBy: 'scripts/assets-build.mjs', licenses: LICENSES, packs: [], audio: [], svg: [] };

  // 图集：先把旧的清掉，免得改名之后留下没人用的文件
  for (const name of await readdir(packsDir)) await rm(path.join(packsDir, name), { recursive: true, force: true });
  for (const atlas of atlases) {
    const name = `${atlas.pack}-${atlas.index}`;
    const json = {
      frames: Object.fromEntries(
        Object.entries(atlas.frames).map(([assetId, frame]) => [
          assetId,
          { frame: frame.frame, rotated: false, trimmed: true, spriteSourceSize: frame.spriteSourceSize, sourceSize: frame.sourceSize },
        ]),
      ),
      meta: { image: `${name}.png`, format: 'RGBA8888', size: { w: atlas.width, h: atlas.height }, scale: '1' },
    };
    await writeFile(path.join(packsDir, `${name}.png`), Buffer.from(atlas.png, 'base64'));
    await writeFile(path.join(packsDir, `${name}.json`), `${JSON.stringify(json)}\n`, 'utf8');
  }
  // PNG → 无损 WebP（逐像素一致，体积小一半以上）。tools 里的 Python 环境不可用时保留 PNG
  const extension = options.webp === false ? 'png' : (await convertAtlasesToWebp(root) ? 'webp' : 'png');
  const packs = new Map();
  for (const atlas of atlases) {
    const name = `${atlas.pack}-${atlas.index}`;
    const jsonFile = path.join(packsDir, `${name}.json`);
    const imageFile = path.join(packsDir, `${name}.${extension}`);
    const json = JSON.parse(await readFile(jsonFile, 'utf8'));
    json.meta.image = `${name}.${extension}`;
    await writeFile(jsonFile, `${JSON.stringify(json)}\n`, 'utf8');
    const image = await readFile(imageFile);
    if (!packs.has(atlas.pack)) packs.set(atlas.pack, { id: atlas.pack, atlases: [], assets: [], decodedBytes: 0 });
    const pack = packs.get(atlas.pack);
    pack.decodedBytes += atlas.width * atlas.height * 4;
    pack.atlases.push({ name, image: `packs/${name}.${extension}`, json: `packs/${name}.json`, width: atlas.width, height: atlas.height, sha256: sha256(image), size: image.length });
    for (const assetId of Object.keys(atlas.frames)) pack.assets.push({ assetId, kind: 'frame', atlas: name, frame: assetId, licenseId: licenseOfAsset(assetId) });
  }
  manifest.packs = [...packs.values()];

  // 给 DOM 界面用的 SVG：物品图标、居民头像、宠物、家具和甜品的小图
  for (const name of await readdir(svgDir)) await rm(path.join(svgDir, name), { recursive: true, force: true });
  for (const group of DOM_SVG_GROUPS) {
    const dir = path.join(root, 'art-src', 'imported', group);
    if (!(await exists(dir))) continue;
    for (const file of (await readdir(dir)).filter((name) => name.endsWith('.svg')).sort()) {
      await copyFile(path.join(dir, file), path.join(svgDir, file));
      const buffer = await readFile(path.join(dir, file));
      manifest.svg.push({ assetId: file.slice(0, -4), path: `svg/${file}`, sha256: sha256(buffer), size: buffer.length, licenseId: 'legacy' });
    }
  }

  // 音效：给了 ffmpeg 就重新合成；没给就保留已有的文件
  await mkdir(sfxDir, { recursive: true });
  if (options.ffmpeg) {
    for (const name of await readdir(sfxDir)) await rm(path.join(sfxDir, name), { force: true });
    generateSfx(options.ffmpeg, await readSfx(root), sfxDir);
  }
  for (const file of (await readdir(sfxDir)).filter((name) => name.endsWith('.mp3')).sort()) {
    const buffer = await readFile(path.join(sfxDir, file));
    manifest.audio.push({ assetId: `sfx.${file.slice(0, -4)}`, kind: 'sfx', path: `audio/sfx/${file}`, sha256: sha256(buffer), size: buffer.length, licenseId: 'synthesized' });
  }

  await writeFile(path.join(assetsDir, 'manifest.json'), `${JSON.stringify(manifest, null, 1)}\n`, 'utf8');
  return manifest;
}

/** 用 tools 里的 Pillow（uv 管理）把刚写出的 PNG 图集转成无损 WebP。成功返回 true；环境不可用时返回 false 并保留 PNG */
async function convertAtlasesToWebp(root) {
  try {
    const output = execFileSync('uv', ['run', '--locked', 'python', 'png_to_webp.py', path.join(root, 'public', 'assets', 'packs')], {
      cwd: path.join(root, 'tools'),
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    return Number(output.trim()) > 0;
  } catch (error) {
    console.warn(`图集没有转成 WebP，保留 PNG：${error instanceof Error ? error.message.split('\n')[0] : String(error)}`);
    return false;
  }
}

/** 素材属于哪一种许可：纸娃娃是本项目模板生成的，其余是从旧工程导出的 */
function licenseOfAsset(assetId) {
  return assetId.startsWith('char.') ? 'original' : 'legacy';
}

/** 许可说明（public/assets/CREDITS.md） */
export function creditsMarkdown(manifest) {
  const lines = ['# 素材来源与许可', '', '运行时用到的每一个素材在 `manifest.json` 里都有一行记录：素材 ID、文件、SHA-256、许可代号。', '', '## 许可', ''];
  for (const [id, license] of Object.entries(manifest.licenses)) {
    lines.push(`- **${license.name}**（\`${id}\`）${license.source ? `，来源 \`${license.source}\`` : ''}。${license.note ?? ''}`);
  }
  lines.push('', '## 各素材包', '', '| 包 | 图集 | 帧数 | 解码后占用 |', '|---|---|---|---|');
  for (const pack of manifest.packs) {
    lines.push(`| ${pack.id} | ${pack.atlases.map((atlas) => `${atlas.width}×${atlas.height}`).join('、')} | ${pack.assets.length} | ${(pack.decodedBytes / 1048576).toFixed(1)} MiB |`);
  }
  lines.push('', '解码后占用 = 图集宽 × 高 × 4 字节，是显存里实际占的大小，不是下载大小。', '', '## 还没有的素材', '', '- **英语语音**：还没有放进任何语音文件。英语题在没有语音时显示英文文字，并按「阅读」记证据。旧工程的微软语音分发授权未确认，Piper 语音的权利也要逐个核对，所以都没有带进来。', '- **背景音乐**：还没有。', '', '由 `scripts/assets-build.mjs` 生成，不要手改。');
  return `${lines.join('\n')}\n`;
}
