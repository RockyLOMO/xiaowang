/**
 * 内容包的读取与校验。
 * 读取方式由调用方提供（浏览器里是 fetch，构建脚本和单测里是读文件），这里只负责拼装和校验。
 */
import { GENERATOR_IDS } from '../domain/generators/registry';
import { ContentCatalog } from '../domain/content/catalog';
import { validateContent } from '../domain/content/validate';
import type { ContentIssue } from '../domain/content/schema';
import type { ContentBundle, ContentFileKey } from '../domain/content/types';

/** 每个内容文件在 public/content 下的文件名 */
export const CONTENT_FILES: Record<ContentFileKey, string> = {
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

export const CONTENT_KEYS = Object.keys(CONTENT_FILES) as ContentFileKey[];

/** 内容有问题时抛出的错误，带着完整的问题列表 */
export class ContentError extends Error {
  readonly issues: readonly ContentIssue[];

  constructor(issues: readonly ContentIssue[]) {
    super(`内容校验没有通过：\n${issues.map((issue) => `  ${issue.path}: ${issue.message}`).join('\n')}`);
    this.name = 'ContentError';
    this.issues = issues;
  }
}

/**
 * 读入全部内容文件并校验。reader 负责把一个文件名读成解析好的 JSON。
 * 校验时把生成器清单也带上：委托模板引用的生成器必须在代码里真的存在。
 */
export async function loadContentBundle(read: (fileName: string) => Promise<unknown>): Promise<ContentCatalog> {
  const entries = await Promise.all(
    CONTENT_KEYS.map(async (key) => [key, await read(CONTENT_FILES[key])] as const),
  );
  const bundle = Object.fromEntries(entries) as unknown as ContentBundle;
  const issues = validateContent(bundle, { generators: GENERATOR_IDS });
  if (issues.length > 0) throw new ContentError(issues);
  return new ContentCatalog(bundle, issues);
}

/** 浏览器里：从站点的内容目录逐个取 JSON。路径用 document.baseURI 解析，根路径和子路径部署都能用。 */
export function createFetchReader(baseUrl: string, fetchImpl: typeof fetch = fetch): (fileName: string) => Promise<unknown> {
  return async (fileName) => {
    const url = new URL(`${baseUrl}content/${fileName}.json`, document.baseURI).href;
    const response = await fetchImpl(url, { cache: 'no-cache' });
    if (!response.ok) throw new Error(`内容文件读取失败：${fileName}.json（HTTP ${response.status}）`);
    return response.json();
  };
}
