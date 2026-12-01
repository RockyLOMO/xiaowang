/**
 * 单测共用的工具：读取真实的 public/content 内容、搭一个不碰浏览器的运行时。
 */
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import type { ContentCatalog } from '../../src/domain/content/catalog';
import { loadContentBundle } from '../../src/app/contentLoader';
import type { ContentBundle } from '../../src/domain/content/types';
import { fail, type Failed, type Result } from '../../src/domain/errors';
import type { Command, CommandReply } from '../../src/domain/api';
import { MemoryRepository } from '../../src/storage/memory';
import type { Repository } from '../../src/storage/repository';
import { AppRuntime } from '../../src/app/runtime';

/** game-next 目录（vitest 的工作目录） */
export const ROOT = process.cwd();
export const CONTENT_DIR = path.join(ROOT, 'public', 'content');

async function readRaw(fileName: string): Promise<unknown> {
  return JSON.parse(await readFile(path.join(CONTENT_DIR, `${fileName}.json`), 'utf8'));
}

let cached: Promise<ContentCatalog> | null = null;

/** 读入真实的内容并校验；同一个进程里只读一次 */
export function loadCatalog(): Promise<ContentCatalog> {
  cached ??= loadContentBundle(readRaw);
  return cached;
}

/** 读入一份可以随便改的内容副本（用来做「改坏内容能不能被发现」的测试） */
export async function loadRawBundle(): Promise<ContentBundle> {
  const files: Record<string, string> = {
    items: 'items',
    skills: 'skills',
    recipes: 'recipes',
    npcs: 'npcs',
    economy: 'economy',
    scenes: 'scenes',
    quests: 'quests',
    challenges: 'challenges',
    learning: 'learning-levels',
    professions: 'professions',
    characters: 'characters',
    stories: 'stories',
  };
  const entries = await Promise.all(Object.entries(files).map(async ([key, fileName]) => [key, await readRaw(fileName)] as const));
  return structuredClone(Object.fromEntries(entries)) as unknown as ContentBundle;
}

/** 命令必须成功，否则把错误码和说明直接报出来 */
export async function must<T>(result: Promise<Result<T>> | Result<T>): Promise<T> {
  const resolved = await result;
  if (!resolved.ok) throw new Error(`命令被拒绝：${resolved.code}（${resolved.message}）`);
  return resolved.value;
}

/** 命令必须被拒绝，并返回错误信息 */
export async function refused(result: Promise<Result<unknown>> | Result<unknown>): Promise<Failed> {
  const resolved = await result;
  if (resolved.ok) throw new Error('命令本该被拒绝，却成功了');
  return resolved;
}

export const rejected = fail('NOT_ALLOWED', 'rejected');

/** 搭一个运行时：内存存储、真实内容、固定时钟 */
export async function makeRuntime(options: { repository?: Repository; now?: number } = {}): Promise<AppRuntime> {
  const catalog = await loadCatalog();
  const runtime = new AppRuntime();
  let now = options.now ?? 1_700_000_000_000;
  runtime.now = () => now;
  runtime.seedSalt = 'test';
  const ready = await runtime.init({ openRepository: async () => options.repository ?? new MemoryRepository(), loadContent: async () => catalog });
  await must(Promise.resolve(ready));
  return runtime;
}

/** 新建一个角色并返回运行时 */
export async function makeCharacter(options: { repository?: Repository; nickname?: string } = {}): Promise<AppRuntime> {
  const runtime = await makeRuntime(options);
  await must(runtime.createCharacter({ nickname: options.nickname ?? '小莓', look: null, pet: { kind: 'cat', name: '咪咪' } }));
  return runtime;
}

export function dispatch(runtime: AppRuntime, command: Command): Promise<Result<CommandReply>> {
  return runtime.dispatch(command);
}

/** 当前快照里的视图；没有角色时直接报错 */
export function viewOf(runtime: AppRuntime) {
  const view = runtime.store.get().view;
  if (!view) throw new Error('当前没有角色');
  return view;
}
