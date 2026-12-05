/**
 * 测试公共部分：每个用例一个临时数据目录、一份独立的数据库和一个 Fastify 实例（用 app.inject 发请求，不占端口）。
 */
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { FastifyInstance } from 'fastify';
import { CSRF_HEADER, CSRF_VALUE, type ApiErrorBody, type ApiErrorCode } from '../../shared/protocol.ts';
import { buildApp } from '../src/app.ts';
import { loadConfig, type ServerConfig } from '../src/config.ts';
import { openDb } from '../src/db.ts';

export interface TestApp {
  app: FastifyInstance;
  config: ServerConfig;
  dir: string;
  /** 重新打开同一个数据库文件（模拟服务器重启） */
  reopen(): Promise<TestApp>;
  cleanup(): Promise<void>;
}

export async function createTestApp(overrides: Partial<ServerConfig> = {}): Promise<TestApp> {
  const dir = mkdtempSync(join(tmpdir(), 'dreamtown-server-'));
  const base = loadConfig({ PORT: '0', DATA_DIR: dir, STATIC_DIR: '0', INVITE_CODE: 'test-invite', LOG_LEVEL: 'silent' });
  const config: ServerConfig = { ...base, ...overrides };
  const make = async (): Promise<TestApp> => {
    const app = await buildApp({ config, db: openDb(config.dbFile) });
    await app.ready();
    const self: TestApp = {
      app,
      config,
      dir,
      reopen: async () => {
        await app.close();
        return make();
      },
      cleanup: async () => {
        await app.close();
        rmSync(dir, { recursive: true, force: true });
      },
    };
    return self;
  };
  return make();
}

/** app.inject 的响应（只用到这几项） */
export interface InjectResult {
  statusCode: number;
  body: string;
  headers: Record<string, string | string[] | undefined>;
  json<T = unknown>(): T;
}

/** 带安全标记的 JSON 请求 */
export function send(
  app: FastifyInstance,
  method: 'GET' | 'POST' | 'PUT' | 'DELETE',
  url: string,
  payload?: unknown,
  extra: { cookie?: string; headers?: Record<string, string> } = {},
): Promise<InjectResult> {
  const headers: Record<string, string> = { [CSRF_HEADER]: CSRF_VALUE, ...(extra.headers ?? {}) };
  if (extra.cookie) headers.cookie = extra.cookie;
  const options: { method: 'GET' | 'POST' | 'PUT' | 'DELETE'; url: string; headers: Record<string, string>; payload?: string } = { method, url, headers };
  if (payload !== undefined) {
    options.payload = JSON.stringify(payload);
    if (!Object.keys(headers).some((name) => name.toLowerCase() === 'content-type')) headers['content-type'] = 'application/json';
  }
  return app.inject(options) as unknown as Promise<InjectResult>;
}

export function errorOf(body: unknown): { code: ApiErrorCode; message: string; details?: Record<string, unknown> } {
  const parsed = (typeof body === 'string' ? JSON.parse(body) : body) as ApiErrorBody;
  return parsed.error;
}

/** 从 set-cookie 响应头里取出 dt_session 的值 */
export function sessionCookieOf(setCookie: string | string[] | undefined): string {
  const list = Array.isArray(setCookie) ? setCookie : setCookie ? [setCookie] : [];
  const found = list.map((line) => /^dt_session=([^;]*)/.exec(line)).find((m) => m);
  if (!found) throw new Error('响应里没有会话 Cookie');
  return `dt_session=${found[1]}`;
}
