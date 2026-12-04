import { projectOrigin } from '../tools/playwright/projects.mjs';
import { defineSharedConfig } from '../tools/playwright/shared-config';

/**
 * 端到端测试：用本机安装的 Chrome 打开构建产物，模拟真实静态托管。
 *   npm run test:e2e              正式构建 → 核对无调试入口 → 测试构建（dist-e2e）→ 全部用例
 *   npm run test:e2e -- --headed  观察整个过程
 *
 * 公共选项（浏览器选择、代理绕过、超时、串行执行、失败产物）和 Playwright 本体都在仓库根目录
 * （tools/playwright/）；这里只声明本工程的目录、端口和静态服务。
 * 本工程已冻结：只在显式指定时才安装、启动或验证。
 */

const { origin, port, basePath, timeout } = projectOrigin('game-next');

export default defineSharedConfig({
  testDir: './tests/e2e',
  baseURL: origin,
  timeout,
  webServer: {
    command: `node tests/e2e/static-server.mjs ${port} dist-e2e`,
    url: `${origin}${basePath}`,
    timeout: 30_000,
  },
});
