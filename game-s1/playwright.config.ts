import { projectOrigin } from '../tools/playwright/projects.mjs';
import { defineSharedConfig } from '../tools/playwright/shared-config';

/**
 * 端到端测试：用真实的 Chrome 打开构建产物（game-s1/dist），模拟真实的静态托管。
 *   npm run test:e2e            先构建，再跑全部用例
 *   npm run test:e2e -- --headed 观察整个过程
 *
 * 公共选项（浏览器选择、代理绕过、超时、串行执行、失败产物）和 Playwright 本体都在仓库根目录
 * （tools/playwright/）；这里只声明本工程的目录、端口和静态服务。
 * 端口默认 4182（原来和 game 共用 4179，改开避免两个工程同时跑时连到对方的服务）。
 * 本工程已冻结：只在显式指定时才安装、启动或验证。
 */

const { origin, port, basePath, timeout } = projectOrigin('game-s1');

export default defineSharedConfig({
  testDir: './tests/e2e',
  baseURL: origin,
  timeout,
  webServer: {
    command: `node tests/e2e/static-server.mjs ${port}`,
    url: `${origin}${basePath}`,
    timeout: 30_000,
  },
});
