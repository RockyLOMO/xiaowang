/**
 * 分层约束的静态检查（AGENTS.md §2、docs/9 §11.8）。
 * 这些规则靠人记住不可靠，所以写成测试：
 * 1. domain 不 import Phaser、DOM、IndexedDB、网络，也不依赖 domain 之外的任何模块；
 * 2. storage 不 import Phaser；
 * 3. 单测的依赖图里不能出现 Phaser（单测要能在 Node 里独立运行）。
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const SRC = path.join(process.cwd(), 'src');
const TESTS = path.join(process.cwd(), 'tests', 'unit');

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) walk(full, out);
    else if (/\.(ts|mts|tsx)$/.test(name) && !/\.d\.ts$/.test(name)) out.push(full);
  }
  return out;
}

/** 去掉注释，避免注释里的字样触发检查 */
function stripComments(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`])\/\/.*$/gm, '$1');
}

/** 取出一个模块里全部 import / export ... from 的说明符 */
function importSpecifiers(file: string): string[] {
  const source = stripComments(readFileSync(file, 'utf8'));
  const specifiers: string[] = [];
  const pattern = /(?:import|export)\s+(type\s+)?(?:[^'"`;]*?\s+from\s+)?['"]([^'"]+)['"]/g;
  // match[1] 是可选的 type，match[2] 才是模块说明符
  for (const match of source.matchAll(pattern)) specifiers.push(match[2]!);
  for (const match of source.matchAll(/import\(\s*['"]([^'"]+)['"]\s*\)/g)) specifiers.push(match[1]!);
  return specifiers;
}

function resolveSpecifier(fromFile: string, specifier: string): string | null {
  if (!specifier.startsWith('.')) return null;
  const base = path.resolve(path.dirname(fromFile), specifier);
  const candidates = [base, `${base}.ts`, `${base}.mts`, path.join(base, 'index.ts'), base.replace(/\.js$/, '.ts')];
  return candidates.find((candidate) => {
    try {
      return statSync(candidate).isFile();
    } catch {
      return false;
    }
  }) ?? null;
}

/** 从一个文件出发，沿相对 import 走到底，收集遇到的所有外部包名和文件 */
function reach(fromFile: string): { packages: Set<string>; files: Set<string> } {
  const packages = new Set<string>();
  const files = new Set<string>();
  const queue = [fromFile];
  while (queue.length) {
    const file = queue.pop()!;
    if (files.has(file)) continue;
    files.add(file);
    for (const specifier of importSpecifiers(file)) {
      const target = resolveSpecifier(file, specifier);
      if (target) queue.push(target);
      else if (!specifier.startsWith('.') && !specifier.startsWith('node:')) packages.add(specifier.split('/')[0]!);
    }
  }
  return { packages, files };
}

const DOMAIN_FORBIDDEN_GLOBALS = /\b(document|window|navigator|localStorage|sessionStorage|indexedDB|fetch|XMLHttpRequest|HTMLElement|requestAnimationFrame|speechSynthesis|BroadcastChannel)\b/;

describe('分层：domain 不依赖任何外部环境', () => {
  const domainFiles = walk(path.join(SRC, 'domain'));

  it('domain 目录里有代码', () => {
    expect(domainFiles.length).toBeGreaterThan(10);
  });

  it.each(domainFiles.map((file) => [path.relative(SRC, file), file] as const))('%s 只 import domain 内部的相对模块', (_name, file) => {
    for (const specifier of importSpecifiers(file)) {
      const target = resolveSpecifier(file, specifier);
      expect(specifier.startsWith('.'), `不应 import 外部包 ${specifier}`).toBe(true);
      expect(target, `相对 import ${specifier} 要能解析`).not.toBeNull();
      expect(target!.startsWith(path.join(SRC, 'domain') + path.sep), `不能依赖 domain 之外的模块：${specifier}`).toBe(true);
    }
  });

  it.each(domainFiles.map((file) => [path.relative(SRC, file), file] as const))('%s 不使用浏览器或 Node 的全局对象', (_name, file) => {
    const source = stripComments(readFileSync(file, 'utf8'));
    const match = source.match(DOMAIN_FORBIDDEN_GLOBALS);
    expect(match?.[0] ?? '', `出现了浏览器全局对象 ${match?.[0]}`).toBe('');
    expect(source, 'domain 不能用 any 掩盖类型').not.toMatch(/:\s*any\b|as\s+any\b/);
    expect(source, 'domain 不能用枚举以外的非可擦除语法（enum）').not.toMatch(/^\s*enum\s+\w+/m);
    expect(source, '构造函数不能用参数属性（不方便 Node 直接运行）').not.toMatch(/constructor\s*\([^)]*\b(readonly|private|public|protected)\s+\w+\s*[:=]/);
  });
});

describe('分层：storage 不依赖 Phaser', () => {
  it.each(walk(path.join(SRC, 'storage')).map((file) => [path.relative(SRC, file), file] as const))('%s 的依赖里没有 Phaser', (_name, file) => {
    expect(reach(file).packages.has('phaser')).toBe(false);
    const reachFiles = [...reach(file).files];
    expect(reachFiles.some((entry) => entry.startsWith(path.join(SRC, 'engine') + path.sep) || entry.startsWith(path.join(SRC, 'ui') + path.sep))).toBe(false);
  });
});

describe('分层：单测不 import Phaser', () => {
  const testFiles = walk(TESTS).filter((file) => !file.endsWith('helpers.ts'));

  it.each(testFiles.map((file) => [path.relative(process.cwd(), file), file] as const))('%s 的依赖里没有 Phaser', (_name, file) => {
    expect(reach(file).packages.has('phaser'), '单测的依赖图里出现了 Phaser').toBe(false);
  });
});
