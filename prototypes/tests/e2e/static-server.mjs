// 端到端测试用的静态服务器：模拟真实静态托管，只监听 127.0.0.1（本机防火墙没开，绝不监听 0.0.0.0）。
//   /        → dist（放在站点根目录）
//   /sub/    → dist（放在子目录：docs/13 §5.3 要求构建产物用相对路径，放哪都能开）
// 用法：node tests/e2e/static-server.mjs <port> [distDir]
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, resolve, sep } from 'node:path';

const PORT = Number(process.argv[2] ?? 4187);
const DIST = resolve(process.argv[3] ?? 'dist');
const SUB = '/sub';

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
};

async function serveFile(res, file) {
  try {
    const body = await readFile(file);
    res.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream', 'cache-control': 'no-store' });
    res.end(body);
    return true;
  } catch {
    return false;
  }
}

const server = createServer(async (req, res) => {
  let pathname;
  try {
    pathname = decodeURIComponent(new URL(req.url ?? '/', 'http://localhost').pathname);
  } catch {
    res.writeHead(400).end('bad request');
    return;
  }
  let rel = pathname;
  if (rel === SUB || rel.startsWith(`${SUB}/`)) rel = rel.slice(SUB.length) || '/';
  // 不允许路径穿越
  const target = resolve(DIST, '.' + rel);
  if (target !== DIST && !target.startsWith(DIST + sep)) {
    res.writeHead(403).end('forbidden');
    return;
  }
  if (rel === '/' || rel === '') {
    await serveFile(res, resolve(DIST, 'index.html'));
    return;
  }
  if (await serveFile(res, target)) return;
  // 没有扩展名的路径回到首页（Hash 路由下刷新任何页面都不该 404）
  if (!extname(rel)) {
    if (await serveFile(res, resolve(DIST, 'index.html'))) return;
  }
  res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' }).end(`404 ${pathname}`);
});

server.on('error', (error) => {
  console.error(`端口 ${PORT} 用不了（${error.code}）。不去接管别人的服务：换一个 E2E_PORT 再试。`);
  process.exit(1);
});
server.listen(PORT, '127.0.0.1', () => {
  console.log(`static server on http://127.0.0.1:${PORT}/ and http://127.0.0.1:${PORT}${SUB}/`);
});
