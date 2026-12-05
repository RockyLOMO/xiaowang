import { projectOrigin } from '../tools/playwright/projects.mjs';
import { defineSharedConfig } from '../tools/playwright/shared-config';

/**
 * 端到端测试：用真实的 Chrome 打开构建产物（game/dist），服务器就是正式的服务端（账号、存档接口 + 静态文件），
 * 数据放在一次性的临时目录里。
 *   npm run test:e2e              先构建，再跑全部用例
 *   npm run test:e2e -- --headed  观察整个过程
 *
 * 公共选项（浏览器选择、代理绕过、超时、串行执行、失败截图和 trace）在 tools/playwright/shared-config.ts，
 * Playwright 本身只在仓库根目录安装一份；这里只声明本工程的目录、端口和测试服务器。
 *   端口：默认 4179，E2E_PORT 可以换一个
 *   浏览器：默认本机 Chrome；E2E_CHANNEL=bundled 用配套 Chromium（先 npx playwright install chromium）
 *   端口上已有服务时不会复用；确认那是本工程自己的服务后，设 E2E_REUSE_SERVER=1 才复用
 *   注册用的邀请码：默认 e2e-invite，E2E_INVITE_CODE 可以换（测试服务器自己会带上）
 */

const { origin, port, basePath, timeout } = projectOrigin('game');

export default defineSharedConfig({
  testDir: './tests/e2e',
  baseURL: origin,
  timeout,
  webServer: {
    command: `node tests/e2e/start-server.mjs ${port}`,
    url: `${origin}${basePath}`,
    timeout: 30_000,
  },
});
