import { defineConfig } from '@playwright/test';

/**
 * 端到端测试（核心短测）：用本机安装的 Chrome 打开构建产物 dist/，模拟真实静态托管。
 *   npm run test:e2e              核对素材 → 构建 → 全部用例
 *   npm run test:e2e -- --headed  观察整个过程
 *
 * 只证明技术行为（版式尺寸、点击 / 拖动 / 键盘、状态和金币、不访问外部地址、不写任何存档）；
 * 画面好不好看、方向选哪个，由人看过截图后决定（G1），测试不替人打勾。
 *
 * 浏览器：默认用本机安装的 Chrome（channel = 'chrome'）。没有 Chrome 的环境可以：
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

// 和开发服务器（4180）、game-next 的端到端服务（也是 4180）、截图脚本的临时服务（4189）错开
const PORT = Number(process.env.E2E_PORT ?? 4187);
const channel = process.env.E2E_CHANNEL?.trim();
const ORIGIN = `http://127.0.0.1:${PORT}`;

export default defineConfig({
  testDir: './tests/e2e',
  timeout: 60_000,
  expect: { timeout: 10_000 },
  // 用例之间不共享浏览器状态；串行执行，输出好读，也不会几个画面抢着出声
  fullyParallel: false,
  workers: 1,
  reporter: [['list']],
  use: {
    baseURL: ORIGIN,
    channel: channel && channel !== 'bundled' ? channel : undefined,
    headless: true,
    locale: 'zh-CN',
    // 找不到控件时 15 秒就报错，不用等到整个用例超时
    actionTimeout: 15_000,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  webServer: {
    command: `node tests/e2e/static-server.mjs ${PORT} dist`,
    url: `${ORIGIN}/`,
    // 端口上已经有别的服务时直接报错，不去接管（可能是别的项目的服务，或者一份过期的构建）
    reuseExistingServer: false,
    timeout: 30_000,
  },
});
