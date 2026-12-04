import { projectOrigin } from '../tools/playwright/projects.mjs';
import { defineSharedConfig } from '../tools/playwright/shared-config';

/**
 * 端到端测试（核心短测）：用本机安装的 Chrome 打开构建产物 dist/，模拟真实静态托管。
 *   npm run test:e2e              核对素材 → 构建 → 全部用例
 *   npm run test:e2e -- --headed  观察整个过程
 *
 * 只证明技术行为（版式尺寸、点击 / 拖动 / 键盘、状态和金币、不访问外部地址、不写任何存档）；
 * 画面好不好看、方向选哪个，由人看过截图后决定（G1），测试不替人打勾。
 *
 * 公共选项（浏览器选择、代理绕过、超时、串行执行、失败产物）和 Playwright 本体都在仓库根目录
 * （tools/playwright/）；这里只声明本工程的目录、端口和静态服务。
 * 端口 4187：和开发服务器（4180）、game-next 的端到端服务（4180）、截图脚本的临时服务（4189）错开。
 * 本工程已冻结：只在显式指定时才安装、启动或验证。
 */

const { origin, port, basePath, timeout } = projectOrigin('prototypes');

export default defineSharedConfig({
  testDir: './tests/e2e',
  baseURL: origin,
  timeout,
  webServer: {
    command: `node tests/e2e/static-server.mjs ${port} dist`,
    url: `${origin}${basePath}`,
    timeout: 30_000,
  },
});
