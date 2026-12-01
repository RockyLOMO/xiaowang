// 素材流水线入口（docs/9 §10.3、§11.6；docs/10 §6）。
//   node scripts/assets-build.mjs --rig-only    只生成 public/content/characters.json（不碰图片）
//   node scripts/assets-build.mjs --import       从旧工程 game/src/renderers 导入独立的 SVG 源文件到 art-src/imported
//   node scripts/assets-build.mjs                完整构建：展开模板 → 系统 Chrome 栅格化 → 裁透明边 → 打包图集 → 音效 → manifest
//   node scripts/assets-build.mjs --no-sfx       完整构建，但不重新合成音效（保留已有的）
//
// 图集、manifest、characters.json 都是产物，随时可以重新生成；源文件在 art-src/。
// 常规构建只需要 art-src/，不需要旧工程的源码（导入是一次性的）。
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildCharacterSpec } from './lib/character-spec.mjs';
import { collectFrames, rasterizeAndPack, writeAssets, creditsMarkdown } from './lib/assets-build-lib.mjs';
import { importOldArt, makeTempDir, oldProjectAvailable } from './lib/old-art.mjs';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = new Set(process.argv.slice(2));

async function writeJson(file, value) {
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, `${JSON.stringify(value, null, 2)}\n`, 'utf8');
}

async function findFfmpeg() {
  if (args.has('--no-sfx')) return null;
  try {
    const { execFileSync } = await import('node:child_process');
    execFileSync('ffmpeg', ['-version'], { stdio: 'ignore' });
    return 'ffmpeg';
  } catch {
    console.warn('没有找到 ffmpeg：保留已有的音效文件，不重新合成。');
    return null;
  }
}

async function main() {
  if (args.has('--import')) {
    if (!(await oldProjectAvailable(ROOT))) throw new Error('找不到旧工程 game/src/renderers，无法导入。请确认仓库里的 game/ 目录还在。');
    const count = await importOldArt(ROOT, makeTempDir('xiaowang-assets'));
    console.log(`已从旧工程导入 ${count} 个 SVG 源文件到 art-src/imported/`);
    return;
  }

  const spec = await buildCharacterSpec(ROOT);
  if (spec.problems.length) {
    console.error('角色部件清单有问题：');
    for (const problem of spec.problems) console.error(`  - ${problem}`);
    process.exit(1);
  }
  await writeJson(path.join(ROOT, 'public', 'content', 'characters.json'), spec.rigJson);
  console.log(`characters.json：${spec.rigJson.parts.length} 个部件，${spec.frames.length} 帧`);
  if (args.has('--rig-only')) return;

  const { frames, problems } = await collectFrames(ROOT, spec);
  if (problems.length) {
    console.error('素材源文件有问题：');
    for (const problem of problems) console.error(`  - ${problem}`);
    process.exit(1);
  }
  const { atlases, empty, stats } = await rasterizeAndPack(frames);
  if (empty.length) console.warn(`这些帧是全透明的（渲染函数可能画到了画布外）：${empty.join('、')}`);
  const manifest = await writeAssets(ROOT, atlases, { ffmpeg: await findFfmpeg() });
  const { writeFile: writeText } = await import('node:fs/promises');
  await writeText(path.join(ROOT, 'public', 'assets', 'CREDITS.md'), creditsMarkdown(manifest), 'utf8');

  console.log(`栅格化 ${frames.length} 帧，打出 ${atlases.length} 张图集：`);
  for (const pack of manifest.packs) {
    const fill = stats[pack.id] ? (stats[pack.id].contentPixels / stats[pack.id].atlasPixels) * 100 : 0;
    console.log(`  ${pack.id.padEnd(8)} ${String(pack.assets.length).padStart(3)} 帧  ${pack.atlases.map((atlas) => `${atlas.width}×${atlas.height}`).join(' + ')}  解码后 ${(pack.decodedBytes / 1048576).toFixed(1)} MiB  装满 ${fill.toFixed(0)}%`);
  }
  console.log(`SVG（给界面用）${manifest.svg.length} 个，音效 ${manifest.audio.length} 个`);
  const download = manifest.packs.flatMap((pack) => pack.atlases).reduce((sum, atlas) => sum + atlas.size, 0);
  console.log(`图集下载体积合计 ${(download / 1024).toFixed(0)} KiB`);
}

main().catch((error) => {
  console.error(error instanceof Error ? error.stack ?? error.message : error);
  process.exit(1);
});
