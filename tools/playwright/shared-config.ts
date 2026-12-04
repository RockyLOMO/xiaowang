import { defineConfig, type PlaywrightTestConfig } from '@playwright/test';
import { withLoopbackNoProxy } from './no-proxy.mjs';

/**
 * Playwright Test 的公共配置（26 号方案 §5.1）。
 * 四个工程共用：浏览器选择、无头、语言和时区、代理绕过、超时、串行执行、失败截图和 trace。
 * 各工程的 playwright.config.ts 只声明自己的目录、端口、URL 和超时。
 */

export { withLoopbackNoProxy };

/**
 * 浏览器选择：默认用本机安装的 Chrome。
 *   E2E_CHANNEL=bundled  用 Playwright 配套的 Chromium（没有 Chrome 的环境，例如 CI，需要先 npx playwright install chromium）
 *   E2E_CHANNEL=msedge   等其他浏览器只能显式指定
 */
export function resolveChannel(env: NodeJS.ProcessEnv = process.env): string | undefined {
  const requested = env.E2E_CHANNEL?.trim();
  if (!requested) return 'chrome';
  return requested === 'bundled' ? undefined : requested;
}

export interface SharedConfigOptions {
  /** 测试目录，相对配置文件所在目录 */
  testDir?: string;
  /** 只跑这些文件（相对 testDir 的正则或通配） */
  testMatch?: PlaywrightTestConfig['testMatch'];
  /** 静态服务的地址，例如 http://127.0.0.1:4179 */
  baseURL?: string;
  /** 单条用例的超时（毫秒） */
  timeout?: number;
  /** 失败产物目录；不填用 Playwright 默认的 test-results/ */
  outputDir?: string;
  /** 工程的静态服务：启动命令和健康检查 URL。是否复用已有服务由公共规则决定（见下） */
  webServer?: PlaywrightTestConfig['webServer'];
}

/**
 * 不复用端口上已有的服务：占用端口的可能是别的工程、别的 Agent 或用户自己的进程，
 * 静默连上去会测到不是本工程的东西。要复用必须显式设 E2E_REUSE_SERVER=1（确认那是本工程自己的服务），
 * 否则换一个端口（E2E_PORT）或者先停掉占用的进程。
 */
export function reuseExistingServer(env: NodeJS.ProcessEnv = process.env): boolean {
  return env.E2E_REUSE_SERVER === '1';
}

export function defineSharedConfig(options: SharedConfigOptions = {}): PlaywrightTestConfig {
  withLoopbackNoProxy();
  return defineConfig({
    testDir: options.testDir ?? './tests/e2e',
    testMatch: options.testMatch,
    outputDir: options.outputDir,
    timeout: options.timeout ?? 60_000,
    expect: { timeout: 10_000 },
    // 用例之间不共享浏览器状态；为了输出好读，串行执行
    fullyParallel: false,
    workers: 1,
    reporter: [['list']],
    use: {
      baseURL: options.baseURL,
      channel: resolveChannel(),
      headless: true,
      locale: 'zh-CN',
      timezoneId: 'Asia/Shanghai',
      // 找不到控件时 15 秒就报错，不用等到整个用例超时
      actionTimeout: 15_000,
      trace: 'retain-on-failure',
      screenshot: 'only-on-failure',
    },
    webServer: options.webServer ? { ...options.webServer, reuseExistingServer: reuseExistingServer() } : undefined,
  });
}
