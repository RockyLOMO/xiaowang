import { defineConfig } from 'vitest/config';

// docs/13 §5.3：纯静态部署（相对路径 base，dist 可放在站点根目录或任意子目录）；
// 只监听回环地址。本机防火墙没有启用，未经用户同意绝不监听 0.0.0.0。
// 端口固定 4180：strictPort 让端口被占时直接报错退出，由启动脚本提示换端口，
// 不自动漂移到别的端口，更不去接管 4173 / 4176 / 5200 这些正式工程的预览服务。
const PORT = 4180;

export default defineConfig({
  base: './',
  server: {
    host: '127.0.0.1',
    port: PORT,
    strictPort: true,
  },
  preview: {
    host: '127.0.0.1',
    port: PORT,
    strictPort: true,
  },
  build: {
    outDir: 'dist',
    target: 'es2020',
    sourcemap: false,
  },
  test: {
    environment: 'node',
    include: ['tests/unit/**/*.test.ts'],
  },
});
