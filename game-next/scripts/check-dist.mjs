// 正式构建（npm run build → dist/）里不应残留调试入口（docs/9 §14.4：生产构建剔除调试入口）。
// npm run test:e2e 会在正式构建之后、测试构建之前运行它。
// 用法：node scripts/check-dist.mjs [distDir]
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

const DIST = process.argv[2] ?? 'dist';
/**
 * 调试桥的全局名字和只给测试用的地址栏参数。以后新增别的调试入口时，把名字加到这里。
 * xwTimeScale 是休息提醒时钟的倍速（GameApp 只在调试构建里读它），正式构建里不能残留。
 */
const MARKERS = ['__xiaowangDebug', 'xwTimeScale'];

function walk(dir) {
  const out = [];
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) out.push(...walk(path));
    else out.push(path);
  }
  return out;
}

let files;
try {
  files = walk(DIST);
} catch {
  console.error(`check-dist: 找不到构建产物目录 ${DIST}，先运行 npm run build`);
  process.exit(1);
}

const scripts = files.filter((file) => /\.(js|mjs|cjs|html)$/.test(file));
const offenders = [];
for (const file of scripts) {
  const text = readFileSync(file, 'utf8');
  for (const marker of MARKERS) {
    if (text.includes(marker)) offenders.push(`${file} 含有 ${marker}`);
  }
}

if (offenders.length > 0) {
  console.error(`check-dist: 正式构建里发现了调试入口（共 ${offenders.length} 处）：`);
  for (const line of offenders) console.error(`  ${line}`);
  process.exit(1);
}
console.log(`check-dist: ${DIST} 的 ${scripts.length} 个脚本/页面文件里没有调试入口`);
