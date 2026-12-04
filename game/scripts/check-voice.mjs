// 核对语音目录、磁盘上的音频和素材清单是否一致。
// 用法（在 game/ 下）：
//   npm run voice:check             人读的表格
//   npm run voice:check -- --json   机器读
//   npm run voice:check -- --tier 2 只查第二批（默认两批都查）
//   npm run voice:check -- --strict 第二批也必须齐全
// 退出码：0 = 通过；1 = 主声音有缺失或过期的片段，或任何声音有过期 / 清单外的条目 / 清单外的文件。
// 「缺失」= 语音目录里有、这套声音还没有音频；「过期」= 文本或生成参数变了，音频和清单对不上。
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { catalogEntries, textHash } from '../src/core/voice-catalog.mjs';
import { VOICES, voiceSignature } from './voices.mjs';

const root = new URL('../public/', import.meta.url);
const readJson = (relative) => JSON.parse(readFileSync(new URL(relative, root), 'utf8'));
const argv = process.argv.slice(2);
const asJson = argv.includes('--json');
const strict = argv.includes('--strict');
const tierArg = argv.indexOf('--tier');
const tiers = tierArg >= 0 ? [Number(argv[tierArg + 1])] : [1, 2];

const raw = {
  items: readJson('content/items.json'), skills: readJson('content/skills.json'), recipes: readJson('content/recipes.json'),
  npcs: readJson('content/npcs.json'), economy: readJson('content/economy.json'), scenes: readJson('content/scenes.json'), quests: readJson('content/quests.json'),
};
const catalog = catalogEntries(raw).filter((entry) => tiers.includes(entry.tier));
const byId = new Map(catalog.map((entry) => [entry.id, entry]));
const manifest = readJson('assets/manifest.json');
const listed = new Map();
for (const asset of manifest.assets ?? []) {
  if (asset.type !== 'audio') continue;
  const voice = asset.voice ?? asset.assetId.split('.')[1];
  listed.set(`${voice}/${asset.assetId.slice(`voice.${voice}.`.length)}`, asset);
}

const report = [];
let failed = false;
for (const voice of VOICES) {
  const signature = voiceSignature(voice);
  const dir = new URL(`assets/audio/voice/${voice.id}/`, root);
  const onDisk = existsSync(dir) ? readdirSync(dir).filter((name) => name.endsWith('.mp3')) : [];
  const diskIds = new Set(onDisk.map((name) => name.slice(0, -4)));
  const mine = [...listed.entries()].filter(([key]) => key.startsWith(`${voice.id}/`));
  const ready = new Set();
  const stale = [];
  const unknown = [];
  let bytes = 0;
  for (const [key, asset] of mine) {
    const id = key.slice(voice.id.length + 1);
    const entry = byId.get(id);
    if (!entry) { unknown.push(id); continue; }
    if (asset.hash !== textHash(entry.text) || asset.gen !== signature) { stale.push(id); continue; }
    ready.add(id);
    bytes += asset.bytes ?? (existsSync(new URL(asset.path, root)) ? statSync(new URL(asset.path, root)).size : 0);
  }
  const missing = catalog.filter((entry) => !ready.has(entry.id)).map((entry) => entry.id);
  // 默认只要求第一批发行的片段齐全；--strict 才要求第二批也齐全
  const enforcedTiers = strict ? tiers : tiers.filter((tier) => tier === 1);
  const missingEnforced = catalog.filter((entry) => enforcedTiers.includes(entry.tier) && !ready.has(entry.id)).length;
  const diskOnly = [...diskIds].filter((id) => !ready.has(id) && !stale.includes(id));
  const enforced = voice.role === 'main';
  if (enforced && missingEnforced) failed = true;
  if (stale.length || unknown.length || diskOnly.length) failed = true;
  const total = catalog.length;
  report.push({
    voice: voice.id,
    role: voice.role,
    tiers: tiers.join('+'),
    expected: total,
    ready: ready.size,
    coverage: total ? Math.round((ready.size / total) * 1000) / 10 : 100,
    missing: missing.length,
    missingEnforced,
    stale: stale.length,
    unknown: unknown.length,
    diskOnly: diskOnly.length,
    files: onDisk.length,
    bytes,
    enforced,
    missingSample: missing.slice(0, 20),
    staleSample: stale.slice(0, 20),
  });
}

if (asJson) {
  console.log(JSON.stringify({ generatedAt: new Date().toISOString(), tiers, catalog: { entries: catalog.length }, voices: report, ok: !failed }, null, 1));
} else {
  console.log(`语音目录（${tiers.join(' + ')} 批）：${catalog.length} 段`);
  for (const row of report) {
    console.log(
      `${row.voice.padEnd(12)} ${row.role.padEnd(8)} 应有 ${String(row.expected).padStart(5)}  已入库 ${String(row.ready).padStart(5)}（${row.coverage}%）  缺失 ${row.missing}${row.missing !== row.missingEnforced ? `（其中第一批 ${row.missingEnforced}）` : ''}  过期 ${row.stale}  清单外条目 ${row.unknown}  清单外文件 ${row.diskOnly}  磁盘 ${row.files} 个 / ${(row.bytes / 1048576).toFixed(2)} MiB${row.enforced ? '  ← 主声音，第一批必须齐全' : ''}`,
    );
    if (row.missingSample.length) console.log(`    缺失示例：${row.missingSample.join('、')}${row.missing > row.missingSample.length ? ` …共 ${row.missing} 段` : ''}`);
    if (row.staleSample.length) console.log(`    过期示例：${row.staleSample.join('、')}${row.stale > row.staleSample.length ? ` …共 ${row.stale} 段` : ''}`);
  }
  console.log(failed ? '没有通过：主声音有缺失，或有片段和清单对不上。' : '通过。');
}
process.exit(failed ? 1 : 0);
