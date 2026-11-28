import { defineConfig } from 'vitest/config';

// 纯静态部署：相对路径 base + Hash 路由，站点根目录与子路径（如 /xiaowang/）均可直接托管 dist。
export default defineConfig({
  base: './',
  build: {
    outDir: 'dist',
    target: 'es2020',
    sourcemap: false,
  },
  test: {
    environment: 'node',
    include: ['tests/unit/**/*.test.ts'],
    setupFiles: ['tests/setup.ts'],
  },
});
