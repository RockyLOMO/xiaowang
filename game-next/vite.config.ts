import { defineConfig } from 'vitest/config';

// 纯静态部署：相对路径 base，站点根目录与任意子路径都能直接托管 dist（docs/9 §11.1、§12.4）。
export default defineConfig(({ mode }) => ({
  base: './',
  // 调试桥开关：开发服务器和测试构建（vite build --mode test）为 true，正式构建为 false。
  // 正式构建里它是字面量 false，相关代码被整体剔除；scripts/check-dist.mjs 负责核对。
  define: {
    __XW_DEBUG__: JSON.stringify(mode !== 'production'),
  },
  server: {
    // 只监听回环地址（docs/9 §7.1）；局域网真机测试时显式 `npm run dev -- --host`
    host: '127.0.0.1',
    port: 5173,
    strictPort: true,
  },
  build: {
    outDir: 'dist',
    target: 'es2020',
    sourcemap: false,
    // Phaser 自身约 1.2 MB；首屏预算见 docs/9 §11.6
    chunkSizeWarningLimit: 1600,
  },
  test: {
    environment: 'node',
    include: ['tests/unit/**/*.test.ts'],
  },
}));
