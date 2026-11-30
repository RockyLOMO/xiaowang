// 端到端测试用的静态服务器：模拟真实静态托管，只监听 127.0.0.1。
//   /        → dist-e2e（站点根目录部署）
//   /sub/    → dist-e2e（子路径部署，验证相对路径 base）
// 用法：node tests/e2e/static-server.mjs <port> [distDir]
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, resolve, sep } from 'node:path';

const PORT = Number(process.argv[2] ?? 4180);
const DIST = resolve(process.argv[3] ?? 'dist-e2e');
const SUB = '/sub';

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.mp3': 'audio/mpeg',
  '.ogg': 'audio/ogg',
  '.woff2': 'font/woff2',
  '.ico': 'image/x-icon',
};

async function serveFile(res, file, status = 200) {
  try {
    const body = await readFile(file);
    res.writeHead(status, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream', 'cache-control': 'no-store' });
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
  // 没有扩展名的路径回退到首页（Hash 路由下刷新任何场景地址都不应 404）
  if (!extname(rel)) {
    if (await serveFile(res, resolve(DIST, 'index.html'))) return;
  }
  res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' }).end(`404 ${pathname}`);
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`static server on http://127.0.0.1:${PORT}/ and http://127.0.0.1:${PORT}${SUB}/`);
});
