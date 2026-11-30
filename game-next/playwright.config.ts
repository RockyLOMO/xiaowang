import { defineConfig } from '@playwright/test';

/**
 * 端到端测试：用本机安装的 Chrome 打开构建产物，模拟真实静态托管。
 *   npm run test:e2e              正式构建 → 核对无调试入口 → 测试构建（dist-e2e）→ 全部用例
 *   npm run test:e2e -- --headed  观察整个过程
 *
 * 浏览器：默认用本机安装的 Chrome（channel = 'chrome'）。没有 Chrome 的环境（例如 CI）可以：
 *   npx playwright install chromium
 *   E2E_CHANNEL=bundled npm run test:e2e
 */

// 端到端测试只访问本机静态服务器。开发机若配置了 HTTP(S)_PROXY，本机地址不应该经过代理
for (const key of ['NO_PROXY', 'no_proxy']) {
  const current = process.env[key];
  if (!current?.split(',').includes('127.0.0.1')) {
    process.env[key] = current ? `${current},127.0.0.1,localhost` : '127.0.0.1,localhost';
  }
}

const PORT = Number(process.env.E2E_PORT ?? 4180);
const channel = process.env.E2E_CHANNEL?.trim();
const ORIGIN = `http://127.0.0.1:${PORT}`;

export default defineConfig({
  testDir: './tests/e2e',
  timeout: 60_000,
  expect: { timeout: 10_000 },
  // 用例之间不共享浏览器状态；为了输出好读，串行执行
  fullyParallel: false,
  workers: 1,
  reporter: [['list']],
  use: {
    baseURL: ORIGIN,
    channel: channel && channel !== 'bundled' ? channel : undefined,
    headless: true,
    locale: 'zh-CN',
    timezoneId: 'Asia/Shanghai',
    // 找不到控件时 15 秒就报错，不用等到整个用例超时
    actionTimeout: 15_000,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  webServer: {
    command: `node tests/e2e/static-server.mjs ${PORT} dist-e2e`,
    url: `${ORIGIN}/sub/`,
    reuseExistingServer: !process.env.CI,
    timeout: 30_000,
  },
});
