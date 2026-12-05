/**
 * Fastify 应用：安全头、统一错误、接口（/api/v1 和子路径下的同一份）、健康检查、游戏的静态文件。
 * 同一个 buildApp 既用于正式运行（main.ts），也用于测试（app.inject）。
 */
import { existsSync } from 'node:fs';
import fastifyCookie from '@fastify/cookie';
import fastifyStatic from '@fastify/static';
import Fastify, { type FastifyInstance, type FastifyPluginAsync } from 'fastify';
import type { ServerConfig } from './config.ts';
import type { Db } from './db.ts';
import { AppError } from './errors.ts';
import { checkCsrf, securityHeaders } from './security.ts';

export interface AppDeps {
  config: ServerConfig;
  db: Db;
  /** 是否输出请求日志（测试里关掉） */
  logger?: boolean;
}

const MUTATING = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

export async function buildApp({ config, db, logger = false }: AppDeps): Promise<FastifyInstance> {
  const app = Fastify({
    logger: logger
      ? { level: config.logLevel, redact: ['req.headers.cookie', 'req.headers.authorization', 'res.headers["set-cookie"]'] }
      : false,
    trustProxy: config.trustProxy,
    bodyLimit: 1024 * 1024,
  });
  await app.register(fastifyCookie);

  app.setErrorHandler((error, request, reply) => {
    if (error instanceof AppError) {
      return reply.status(error.status).send({ error: { code: error.code, message: error.message, ...(error.details ? { details: error.details } : {}) } });
    }
    const fe = error as { validation?: unknown; statusCode?: number; code?: string; message?: string };
    if (fe.validation) return reply.status(400).send({ error: { code: 'VALIDATION_FAILED', message: '提交的内容不正确' } });
    if (fe.statusCode === 413) return reply.status(413).send({ error: { code: 'SAVE_TOO_LARGE', message: '内容太大，超出了服务器允许的大小' } });
    if (fe.statusCode && fe.statusCode < 500) {
      return reply.status(fe.statusCode).send({ error: { code: 'VALIDATION_FAILED', message: fe.message ?? '请求不正确' } });
    }
    request.log.error({ err: error }, 'unhandled error');
    return reply.status(500).send({ error: { code: 'TEMPORARY_UNAVAILABLE', message: '服务器暂时出错了，请稍后再试' } });
  });

  const headers = securityHeaders();
  app.addHook('onSend', async (request, reply) => {
    for (const [name, value] of Object.entries(headers)) reply.header(name, value);
    // 账号、会话、存档接口的响应永远不缓存
    if (request.url.includes('/api/')) reply.header('cache-control', 'no-store');
  });

  // 不接受压缩的请求体（没有解压，也就没有压缩炸弹）
  app.addHook('onRequest', async (request) => {
    const encoding = request.headers['content-encoding'];
    if (encoding && encoding !== 'identity') throw new AppError('VALIDATION_FAILED', 415, '不支持压缩的请求内容');
  });

  // 照片按原始字节上传
  app.addContentTypeParser('image/png', { parseAs: 'buffer' }, (_request, body, done) => done(null, body));

  const api: FastifyPluginAsync = async (scope) => {
    scope.addHook('preHandler', async (request) => {
      if (MUTATING.has(request.method)) checkCsrf(request);
    });
    scope.get('/healthz', async () => {
      db.raw.prepare('SELECT 1 AS ok').get();
      return { ok: true };
    });
  };
  await app.register(api, { prefix: '/api/v1' });
  if (config.basePath) await app.register(api, { prefix: `${config.basePath}/api/v1` });

  const health = async (): Promise<{ ok: boolean }> => {
    db.raw.prepare('SELECT 1 AS ok').get();
    return { ok: true };
  };
  app.get('/healthz', health);
  if (config.basePath) app.get(`${config.basePath}/healthz`, health);

  // 游戏的静态文件：根路径一份，配置的子路径再一份。找不到文件就是 404，不会拿 HTML 冒充 JS
  if (config.staticDir && existsSync(config.staticDir)) {
    const staticOptions = {
      root: config.staticDir,
      index: ['index.html'],
      decorateReply: false,
      redirect: true,
      setHeaders: (reply: { header: (name: string, value: string) => unknown }, filePath: string) => {
        if (/[\\/](index\.html|sw\.js)$/.test(filePath)) reply.header('cache-control', 'no-cache');
        else if (/[\\/]assets[\\/][^\\/]+\.(js|css)$/.test(filePath)) reply.header('cache-control', 'public, max-age=31536000, immutable');
        else reply.header('cache-control', 'no-cache');
      },
    };
    await app.register(fastifyStatic, { ...staticOptions, prefix: '/' });
    if (config.basePath) await app.register(fastifyStatic, { ...staticOptions, prefix: `${config.basePath}/` });
  }

  app.setNotFoundHandler((request, reply) => {
    if (request.url.includes('/api/')) return reply.status(404).send({ error: { code: 'NOT_FOUND', message: '接口不存在' } });
    return reply.status(404).type('text/plain; charset=utf-8').send('404 Not Found');
  });

  app.addHook('onClose', async () => {
    db.close();
  });
  return app;
}
