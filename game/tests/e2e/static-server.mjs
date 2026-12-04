// 端到端测试用的静态服务器：模拟真实静态托管。
//   /            → game/dist（站点根目录部署）
//   /xiaowang/   → game/dist（子路径部署，验证相对路径 base）
//   /old/        → 仓库根目录下的旧原型（验证旧存档迁移）
// 用法：node tests/e2e/static-server.mjs <port> [distDir] [repoRoot]
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, resolve, sep } from 'node:path';

const PORT = Number(process.argv[2] ?? 4173);
const DIST = resolve(process.argv[3] ?? 'dist');
const REPO = resolve(process.argv[4] ?? '..');
const OLD_FILE = resolve(REPO, 'starlight_princess_dreamhouse.html');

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
  '.md': 'text/markdown; charset=utf-8',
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
  const url = new URL(req.url ?? '/', 'http://localhost');
  let pathname;
  try {
    pathname = decodeURIComponent(url.pathname);
  } catch {
    res.writeHead(400).end('bad request');
    return;
  }
  if (pathname === '/old/' || pathname === '/old/starlight_princess_dreamhouse.html') {
    if (!(await serveFile(res, OLD_FILE))) res.writeHead(404).end('old prototype not found');
    return;
  }
  let rel = pathname;
  let base = '/';
  if (rel === '/xiaowang' || rel.startsWith('/xiaowang/')) {
    rel = rel.slice('/xiaowang'.length) || '/';
    base = '/xiaowang/';
  }
  // 不允许路径穿越
  const target = resolve(DIST, '.' + rel);
  if (target !== DIST && !target.startsWith(DIST + sep)) {
    res.writeHead(403).end('forbidden');
    return;
  }
  if (rel === '/' || rel === '') {
    // 找不到首页就明确回 404：不能让请求一直挂着（健康检查会等到超时才报错，看不出原因）
    if (!(await serveFile(res, resolve(DIST, 'index.html')))) res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' }).end(`404 ${base}index.html`);
    return;
  }
  if (await serveFile(res, target)) return;
  // 没有扩展名的路径回退到首页（Hash 路由下刷新任何场景地址都不应 404）
  if (!extname(rel)) {
    if (await serveFile(res, resolve(DIST, 'index.html'))) return;
  }
  res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' }).end(`404 ${base}${rel}`);
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`static server on http://127.0.0.1:${PORT}/ and http://127.0.0.1:${PORT}/xiaowang/`);
});
