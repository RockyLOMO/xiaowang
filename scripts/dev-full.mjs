// 同时起账号/存档服务端（server/，127.0.0.1:4180）和游戏开发服务器（game/，127.0.0.1:5173，/api 代理到服务端）。
// 用法：npm run dev:full      （在仓库根目录）
import { spawn } from 'node:child_process';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const children = [
  spawn(process.execPath, ['--watch', 'src/main.ts'], { cwd: join(root, 'server'), stdio: 'inherit' }),
  spawn(process.execPath, ['node_modules/vite/bin/vite.js'], { cwd: join(root, 'game'), stdio: 'inherit' }),
];

let alive = children.length;
const stopAll = () => {
  for (const child of children) child.kill();
};
process.on('SIGINT', () => {
  stopAll();
  process.exit(0);
});
process.on('SIGTERM', () => {
  stopAll();
  process.exit(0);
});
for (const child of children) {
  child.on('exit', (code) => {
    alive -= 1;
    // 有一个退出了就把另一个也停掉，避免只剩一半
    if (alive === 0) process.exit(code ?? 0);
    stopAll();
  });
}
