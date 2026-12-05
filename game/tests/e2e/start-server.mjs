// 端到端测试用的服务器：跑的就是正式的服务端（server/src/main.ts，同时提供 /api/v1 和 game/dist），
// 数据放在 server/.tmp/e2e-<端口>/（每次整套测试开始时清空，结束时删除；不会碰到任何真实存档）。
//
//   node tests/e2e/start-server.mjs <port> [distDir]      由 Playwright 的 webServer 启动
//
// 也导出几个函数给用例自己用（模拟「服务器停掉 / 重启」）：
//   killServer(port) / startServer(port, dist) / waitForHealth(port)
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';import { fileURLToPath, pathToFileURL } from 'node:url';

export const repoRoot = resolve(fileURLToPath(new URL('../../..', import.meta.url)));
export const defaultDist = join(repoRoot, 'game', 'dist');
export const dataDirFor = (port) => join(repoRoot, 'server', '.tmp', `e2e-${port}`);
const pidFileFor = (port) => join(repoRoot, 'server', '.tmp', `e2e-${port}.pid`);
const killedFileFor = (port) => join(repoRoot, 'server', '.tmp', `e2e-${port}.killed`);

/** 启动一个服务端进程（不等待）；数据目录沿用 dataDirFor(port)，不会清空 */
export function startServer(port, dist = defaultDist, extraEnv = {}) {
  const dataDir = dataDirFor(port);
  mkdirSync(dataDir, { recursive: true });
  const child = spawn(process.execPath, ['src/main.ts'], {
    cwd: join(repoRoot, 'server'),
    stdio: 'inherit',
    env: {
      ...process.env,
      PORT: String(port),
      HOST: '127.0.0.1',
      DATA_DIR: dataDir,
      STATIC_DIR: resolve(dist),
      INVITE_CODE: process.env.E2E_INVITE_CODE ?? 'e2e-invite',
      // 限流本身由服务端的单测覆盖；端到端整套用例要从同一个回环地址注册几十个账号，这里放宽
      REGISTER_PER_HOUR: '10000',
      LOGIN_PER_QUARTER_HOUR: '10000',
      LOGIN_FAILURES_PER_QUARTER_HOUR: '10000',
      TAKEOVER_PER_QUARTER_HOUR: '10000',
      LOG_LEVEL: 'warn',
      NO_PROXY: '127.0.0.1,localhost',
      no_proxy: '127.0.0.1,localhost',
      ...extraEnv,
    },
  });
  writeFileSync(pidFileFor(port), String(child.pid));
  return child;
}

/** 按端口找到正在跑的服务端进程并请它退出；返回是否找到了进程 */
export function killServer(port) {
  const file = pidFileFor(port);
  if (!existsSync(file)) return false;
  const pid = Number(readFileSync(file, 'utf8').trim());
  try {
    // Windows 上 SIGTERM 走 TerminateProcess：子进程退出码不是 null，主进程分不清「用例停的」和「自己退的」。
    // 先留一个标记文件：主进程看到它就知道数据目录要留给「重启」，不能清掉
    writeFileSync(killedFileFor(port), String(Date.now()));
    process.kill(pid, 'SIGTERM');
    return true;
  } catch {
    rmSync(killedFileFor(port), { force: true });
    return false; // 已经不在了
  }
}

export async function waitForHealth(port, timeoutMs = 20_000) {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    try {
      const res = await fetch(`http://127.0.0.1:${port}/healthz`);
      if (res.ok) return;
    } catch {
      /* 还没起来 */
    }
    if (Date.now() > deadline) throw new Error(`server on port ${port} did not become healthy`);
    await new Promise((r) => setTimeout(r, 200));
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const port = Number(process.argv[2] ?? 4179);
  const dist = resolve(process.argv[3] ?? defaultDist);
  const dataDir = dataDirFor(port);
  rmSync(dataDir, { recursive: true, force: true });
  const child = startServer(port, dist);
  const stop = () => child.kill();
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
  child.on('exit', (code) => {
    // 被用例主动停掉（killServer，留有 .killed 标记）或被信号停掉时保留数据目录：后面还要用同一个数据库把服务器「重启」回来
    const keep = code === null || existsSync(killedFileFor(port));
    rmSync(killedFileFor(port), { force: true });
    if (!keep) {
      try {
        rmSync(dataDir, { recursive: true, force: true });
        rmSync(pidFileFor(port), { force: true });
      } catch {
        /* 临时目录删不掉不影响结果 */
      }
    }
    process.exit(code ?? 0);
  });
}
