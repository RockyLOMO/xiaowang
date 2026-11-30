import { expect, test as base, type Page } from '@playwright/test';
import type { DebugSnapshot } from '../../src/app/debugSnapshot';

export { expect };

/** 静态服务器把同一份构建同时挂在根路径和子路径下，验证相对路径 base */
export const ROOT = '/';
export const SUB = '/sub/';

// ───────────────────── 页面错误收集 ─────────────────────

/** 把页面的脚本错误、失败的网络请求和 4xx/5xx 响应记到 issues 里 */
export function trackInto(issues: string[], page: Page): void {
  page.on('console', (message) => {
    if (message.type() === 'error') issues.push(`console.error: ${message.text()}`);
  });
  page.on('pageerror', (error) => issues.push(`pageerror: ${error.message}`));
  page.on('requestfailed', (request) => {
    // 页面跳转 / 关闭时被浏览器主动取消的请求不算故障
    if (request.failure()?.errorText !== 'net::ERR_ABORTED') issues.push(`requestfailed: ${request.url()} ${request.failure()?.errorText}`);
  });
  page.on('response', (response) => {
    if (response.status() >= 400) issues.push(`http ${response.status()}: ${response.url()}`);
  });
}

/**
 * 每个用例自带一个 `issues` 数组；用例结束时它必须是空的——
 * 整个过程中页面没有脚本错误，也没有加载失败的资源。
 */
export const test = base.extend<{ issues: string[] }>({
  issues: [
    async ({ page }, use) => {
      const issues: string[] = [];
      trackInto(issues, page);
      await use(issues);
      expect(issues, '页面不应有脚本错误、失败的请求或 4xx/5xx 响应').toEqual([]);
    },
    { auto: true },
  ],
});

// ───────────────────── 只读调试快照与画布 ─────────────────────

/** 等到页面发布调试快照（只有开发服务器和测试构建才有）并返回它 */
export async function readDebug(page: Page): Promise<DebugSnapshot> {
  await page.waitForFunction(() => Boolean(window.__xiaowangDebug));
  return page.evaluate(() => window.__xiaowangDebug!);
}

/** 元素在页面上的位置和大小（CSS 像素） */
export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Phaser 画布在页面上的位置和大小（CSS 像素） */
export async function canvasBox(page: Page): Promise<Box> {
  const canvas = page.locator('#game-root canvas');
  await expect(canvas).toHaveCount(1);
  const box = await canvas.boundingBox();
  if (!box) throw new Error('画布没有尺寸');
  return box;
}

/** 打开页面并等到调试快照出现 */
export async function open(page: Page, url: string): Promise<DebugSnapshot> {
  await page.goto(url);
  return readDebug(page);
}
