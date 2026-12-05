/**
 * Fastify 应用：安全头、统一错误、接口（/api/v1 和子路径下的同一份）、健康检查、游戏的静态文件。
 * 同一个 buildApp 既用于正式运行（main.ts），也用于测试（app.inject）。
 */
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import fastifyCookie from '@fastify/cookie';
import fastifyStatic from '@fastify/static';
import Fastify, { type FastifyInstance, type FastifyPluginAsync, type FastifyReply, type FastifyRequest } from 'fastify';
import type { ServerConfig } from './config.ts';
import type { Db } from './db.ts';
import { AppError } from './errors.ts';
import { Auth, authRoutes } from './auth.ts';
import { SaveStore, saveRoutes } from './saves.ts';
import { checkCsrf, securityHeaders } from './security.ts';

export interface AppDeps {
  config: ServerConfig;
  db: Db;
  /** 是否输出请求日志（测试里关掉） */
  logger?: boolean;
}

const MUTATING = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);
const AUDIO_FILE = /^[A-Za-z0-9_-]+\/[A-Za-z0-9_.-]+\.mp3$/;
const notFoundText = (reply: FastifyReply): FastifyReply => reply.status(404).type('text/plain; charset=utf-8').send('404 Not Found');

/**
 * 声音片段（主声音包有近 6000 个小文件）是进入游戏前预加载的大头。
 * 实测 @fastify/static 逐个请求的开销是「整文件读进内存再发」的 4 倍多（1000 个文件 2.6 秒对 0.55 秒），
 * 所以给它们一条快车道：只接受 `<声音包>/<文件名>.mp3`（没有 ..，不会穿越目录），支持 Range（音频播放会带）。
 */
async function sendVoiceClip(request: FastifyRequest, reply: FastifyReply, staticDir: string): Promise<FastifyReply> {
  const rel = decodeURIComponent((request.params as { '*': string })['*'] ?? '');
  if (!AUDIO_FILE.test(rel)) return notFoundText(reply);
  let body: Buffer;
  try {
    body = await readFile(join(staticDir, 'assets', 'audio', 'voice', rel));
  } catch {
    return notFoundText(reply);
  }
  const total = body.length;
  reply.header('cache-control', 'no-cache').type('audio/mpeg');
  const range = request.headers.range;
  if (!range) return reply.header('accept-ranges', 'bytes').header('content-length', String(total)).send(body);
  const match = /^bytes=(\d*)-(\d*)$/.exec(range.trim());
  const invalid = (): FastifyReply => reply.status(416).header('content-range', `bytes */${total}`).send();
  if (!match || (match[1] === '' && match[2] === '')) return invalid();
  const suffix = match[1] === '';
  const start = suffix ? Math.max(0, total - Number(match[2])) : Number(match[1]);
  const end = !suffix && match[2] !== '' ? Math.min(Number(match[2]), total - 1) : total - 1;
  if (start > end || start >= total) return invalid();
  const chunk = body.subarray(start, end + 1);
  return reply
    .status(206)
    .header('content-range', `bytes ${start}-${end}/${total}`)
    .header('accept-ranges', 'bytes')
    .header('content-length', String(chunk.length))
    .send(chunk);
}

export async function buildApp({ config, db, logger = false }: AppDeps): Promise<FastifyInstance> {
  const app = Fastify({
    logger: logger
      ? { level: config.logLevel, redact: ['req.headers.cookie', 'req.headers.authorization', 'res.headers["set-cookie"]'] }
      : false,
    trustProxy: config.trustProxy,
    bodyLimit: 1024 * 1024,
    // 多余的字段直接报错，而不是悄悄丢掉（Fastify 默认会删掉）
    ajv: { customOptions: { removeAdditional: false } },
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

  const auth = new Auth(db, config);
  const api: FastifyPluginAsync = async (scope) => {
    scope.addHook('preHandler', async (request) => {
      if (MUTATING.has(request.method)) checkCsrf(request);
    });
    scope.get('/healthz', async () => {
      db.raw.prepare('SELECT 1 AS ok').get();
      return { ok: true };
    });
    authRoutes(scope as FastifyInstance, auth);
    saveRoutes(scope as FastifyInstance, auth, new SaveStore(db, config));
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
    const clip = async (request: FastifyRequest, reply: FastifyReply): Promise<FastifyReply> => sendVoiceClip(request, reply, config.staticDir!);
    app.get('/assets/audio/voice/*', clip);
    if (config.basePath) app.get(`${config.basePath}/assets/audio/voice/*`, clip);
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
