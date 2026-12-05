import { defineConfig } from 'vitest/config';

// 纯静态部署：相对路径 base + Hash 路由，站点根目录与子路径（如 /xiaowang/）均可直接托管 dist。
export default defineConfig({
  base: './',
  server: {
    // 开发时把同源的 /api 转发给账号与存档服务端（npm run dev:server，默认 127.0.0.1:4180）
    proxy: { '/api': { target: process.env.API_PROXY_TARGET || 'http://127.0.0.1:4180', changeOrigin: false } },
  },
  build: {
    outDir: 'dist',
    target: 'es2020',
    sourcemap: false,
    // 语音目录（几千条片段的名单）单独打一个分包，和主包并行加载：主包保持在 500 kB 以下
    rolldownOptions: { output: { codeSplitting: { groups: [{ name: 'voice-catalog', test: /voice-catalog/ }] } } },
  },
  test: {
    environment: 'node',
    include: ['tests/unit/**/*.test.ts'],
    setupFiles: ['tests/setup.ts'],
  },
});
