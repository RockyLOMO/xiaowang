/**
 * 账号：注册、登录、接管、注销和会话校验。
 *
 * - 密码用 Node 内置异步 scrypt（随机盐）哈希，不存明文，也不可逆；
 * - 会话是随机的高熵 token：浏览器拿 HttpOnly Cookie，数据库只存它的 SHA-256；
 * - 一个账号同一时刻只有一个有效会话：登录 / 接管在同一个事务里吊销旧会话并把 users.session_version 加一；
 * - 别的设备已经登录时，密码验证通过后只发一次性、5 分钟有效的接管确认，不会直接顶掉对方。
 */
import { createHash, randomBytes, scrypt as scryptCallback, timingSafeEqual, type ScryptOptions } from 'node:crypto';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { SESSION_COOKIE, type LoginResult, type SessionDto } from '../../shared/protocol.ts';
import type { ServerConfig } from './config.ts';
import type { Db } from './db.ts';
import { AppError, authRequired, sessionRevoked, validationFailed } from './errors.ts';
import { RateLimiter } from './security.ts';

function deriveKey(password: string, salt: Buffer, keyLength: number, options: ScryptOptions): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scryptCallback(password, salt, keyLength, options, (error, key) => (error ? reject(error) : resolve(key)));
  });
}
/** 本机实测约 110 ms（Node 24.22.2）。maxmem 要够 128 × N × r ≈ 33.5 MB */
const SCRYPT = { N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };
const KEY_LEN = 64;
const TAKEOVER_TTL_MS = 5 * 60_000;
const USERNAME_RE = /^[a-z0-9][a-z0-9_.-]{2,23}$/;

export interface Session {
  tokenHash: string;
  userId: string;
  username: string;
  createdAt: string;
  generation: number;
  remember: boolean;
  expiresAt: string;
}

interface UserRow {
  id: string;
  username_display: string;
  password_hash: string;
  created_at: string;
  session_version: number;
}

const sha256 = (text: string): string => createHash('sha256').update(text, 'utf8').digest('hex');
const newToken = (): string => randomBytes(32).toString('base64url');
const nowIso = (): string => new Date().toISOString();
const rateLimited = (): AppError => new AppError('RATE_LIMITED', 429, '尝试太多次了，请过一会儿再试');
const invalidCredentials = (): AppError => new AppError('INVALID_CREDENTIALS', 401, '用户名或密码不对');

/** 用户名标准化后唯一：NFKC、去首尾空白、转小写；只允许字母、数字、下划线、点、减号，3–24 个字符 */
export function normalizeUsername(input: unknown): string | null {
  if (typeof input !== 'string') return null;
  const normalized = input.normalize('NFKC').trim().toLowerCase();
  return USERNAME_RE.test(normalized) ? normalized : null;
}

export function passwordProblem(input: unknown): string | null {
  if (typeof input !== 'string' || !input.length) return '请输入密码';
  if (input.length < 8) return '密码至少 8 个字符';
  if (input.length > 128) return '密码最多 128 个字符';
  if (/[\u0000-\u001f\u007f]/.test(input)) return '密码里不能有控制字符';
  if (!input.trim()) return '密码不能只有空格';
  return null;
}

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const key = await deriveKey(password, salt, KEY_LEN, SCRYPT);
  return `scrypt$${SCRYPT.N}$${SCRYPT.r}$${SCRYPT.p}$${salt.toString('hex')}$${key.toString('hex')}`;
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const parts = stored.split('$');
  if (parts.length !== 6 || parts[0] !== 'scrypt') return false;
  const N = Number(parts[1]);
  const r = Number(parts[2]);
  const p = Number(parts[3]);
  if (!Number.isInteger(N) || !Number.isInteger(r) || !Number.isInteger(p) || N > 1 << 20 || r > 32 || p > 16) return false;
  const salt = Buffer.from(parts[4], 'hex');
  const expected = Buffer.from(parts[5], 'hex');
  if (salt.length < 8 || expected.length < 32) return false;
  const key = await deriveKey(password, salt, expected.length, { N, r, p, maxmem: 256 * 1024 * 1024 });
  return key.length === expected.length && timingSafeEqual(key, expected);
}

/** 两个字符串是否相同（不泄漏长度和内容） */
function sameSecret(a: string, b: string): boolean {
  return timingSafeEqual(Buffer.from(sha256(a), 'hex'), Buffer.from(sha256(b), 'hex'));
}

export class Auth {
  private readonly db: Db;
  private readonly config: ServerConfig;
  private readonly loginByIp: RateLimiter;
  private readonly loginByUser: RateLimiter;
  private readonly registerByIp: RateLimiter;
  private readonly takeoverByIp: RateLimiter;

  constructor(db: Db, config: ServerConfig) {
    this.db = db;
    this.config = config;
    this.loginByIp = new RateLimiter(15 * 60_000, config.loginPerQuarterHour);
    this.loginByUser = new RateLimiter(15 * 60_000, config.loginFailuresPerQuarterHour);
    this.registerByIp = new RateLimiter(60 * 60_000, config.registerPerHour);
    this.takeoverByIp = new RateLimiter(15 * 60_000, config.takeoverPerQuarterHour);
  }

  /** 当前请求的会话；没有 Cookie、查不到或已过期返回 null；被吊销 / 被接管抛 SESSION_REVOKED */
  sessionOf(request: FastifyRequest): Session | null {
    const token = request.cookies[SESSION_COOKIE];
    if (typeof token !== 'string' || token.length < 16 || token.length > 200) return null;
    const row = this.db.raw
      .prepare(
        `SELECT s.token_hash, s.user_id, s.generation, s.remember, s.expires_at, s.revoked_at,
                u.session_version, u.username_display, u.created_at
         FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ?`,
      )
      .get(sha256(token)) as
      | {
          token_hash: string;
          user_id: string;
          generation: number;
          remember: number;
          expires_at: string;
          revoked_at: string | null;
          session_version: number;
          username_display: string;
          created_at: string;
        }
      | undefined;
    if (!row) return null;
    if (row.revoked_at || row.generation !== row.session_version) throw sessionRevoked();
    if (row.expires_at <= nowIso()) return null;
    return {
      tokenHash: row.token_hash,
      userId: row.user_id,
      username: row.username_display,
      createdAt: row.created_at,
      generation: row.generation,
      remember: row.remember === 1,
      expiresAt: row.expires_at,
    };
  }

  require(request: FastifyRequest): Session {
    const session = this.sessionOf(request);
    if (!session) throw authRequired();
    return session;
  }

  /** 在写事务里再确认一次：会话没有被吊销、没有被新设备接管、没有过期 */
  assertCurrent(session: Session): void {
    const user = this.db.raw.prepare('SELECT session_version FROM users WHERE id = ?').get(session.userId) as { session_version: number } | undefined;
    if (!user || user.session_version !== session.generation) throw sessionRevoked();
    const live = this.db.raw
      .prepare('SELECT 1 AS ok FROM sessions WHERE token_hash = ? AND revoked_at IS NULL AND expires_at > ?')
      .get(session.tokenHash, nowIso());
    if (!live) throw sessionRevoked();
  }

  /** 吊销这个账号的全部会话（注销、重置密码） */
  revokeAll(userId: string): number {
    const now = nowIso();
    const result = this.db.raw.prepare('UPDATE sessions SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL').run(now, userId);
    this.db.raw.prepare('DELETE FROM takeovers WHERE user_id = ?').run(userId);
    return Number(result.changes);
  }

  /** 轮换代际并建立新会话；只能在事务里调用。返回给浏览器的 token 和会话信息 */
  startSession(userId: string, remember: boolean, now: string): { token: string; dto: SessionDto } {
    const user = this.db.raw.prepare('SELECT id, username_display, created_at, session_version FROM users WHERE id = ?').get(userId) as Omit<UserRow, 'password_hash'>;
    const generation = user.session_version + 1;
    this.db.raw.prepare('UPDATE users SET session_version = ?, updated_at = ? WHERE id = ?').run(generation, now, userId);
    this.revokeAll(userId);
    const token = newToken();
    const ttl = remember ? this.config.rememberTtlMs : this.config.sessionTtlMs;
    const expiresAt = new Date(Date.now() + ttl).toISOString();
    this.db.raw
      .prepare('INSERT INTO sessions (token_hash, user_id, generation, remember, created_at, last_seen_at, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .run(sha256(token), userId, generation, remember ? 1 : 0, now, now, expiresAt);
    return { token, dto: { user: { id: user.id, username: user.username_display, createdAt: user.created_at }, expiresAt, remember } };
  }

  setSessionCookie(request: FastifyRequest, reply: FastifyReply, token: string, remember: boolean): void {
    const ttl = remember ? this.config.rememberTtlMs : this.config.sessionTtlMs;
    reply.setCookie(SESSION_COOKIE, token, {
      path: '/',
      httpOnly: true,
      sameSite: 'lax',
      secure: this.config.cookieSecure === 'auto' ? request.protocol === 'https' : this.config.cookieSecure,
      maxAge: Math.floor(ttl / 1000),
    });
  }

  clearSessionCookie(reply: FastifyReply): void {
    reply.clearCookie(SESSION_COOKIE, { path: '/' });
  }

  async register(request: FastifyRequest, body: { username?: unknown; password?: unknown; inviteCode?: unknown }): Promise<{ dto: SessionDto; token: string }> {
    if (!this.registerByIp.hit(`ip:${request.ip}`)) throw rateLimited();
    const username = normalizeUsername(body.username);
    if (!username) throw validationFailed('用户名需要 3–24 个字母、数字、下划线、点或减号');
    const problem = passwordProblem(body.password);
    if (problem) throw validationFailed(problem);
    if (!this.config.allowOpenRegister) {
      if (!this.config.inviteCode) throw new AppError('REGISTRATION_CLOSED', 403, '这台服务器没有开放注册，请让管理员给你邀请码');
      if (typeof body.inviteCode !== 'string' || !sameSecret(body.inviteCode, this.config.inviteCode)) {
        throw new AppError('INVALID_INVITE', 403, '邀请码不对');
      }
    }
    const display = (body.username as string).normalize('NFKC').trim().slice(0, 24);
    const hash = await hashPassword(body.password as string);
    const id = `u_${randomBytes(16).toString('hex')}`;
    try {
      return this.db.tx(() => {
        const now = nowIso();
        this.db.raw
          .prepare('INSERT INTO users (id, username_normalized, username_display, password_hash, session_version, created_at, updated_at) VALUES (?, ?, ?, ?, 0, ?, ?)')
          .run(id, username, display, hash, now, now);
        const started = this.startSession(id, false, now);
        return { dto: started.dto, token: started.token };
      });
    } catch (e) {
      if (e instanceof Error && /UNIQUE constraint failed: users\.username_normalized/.test(e.message)) {
        throw new AppError('USERNAME_TAKEN', 409, '这个用户名已经被用了，换一个吧');
      }
      throw e;
    }
  }

  async login(request: FastifyRequest, body: { username?: unknown; password?: unknown; remember?: unknown }): Promise<{ result: LoginResult; token?: string }> {
    if (!this.loginByIp.hit(`ip:${request.ip}`)) throw rateLimited();
    const username = normalizeUsername(body.username);
    if (!username || typeof body.password !== 'string' || !body.password || body.password.length > 256) throw invalidCredentials();
    if (!this.loginByUser.hit(`user:${username}`)) throw rateLimited();
    const user = this.db.raw.prepare('SELECT id, username_display, password_hash, created_at, session_version FROM users WHERE username_normalized = ?').get(username) as UserRow | undefined;
    // 账号不存在时也做一次哈希，避免通过响应时间猜出账号是否存在
    const ok = user ? await verifyPassword(body.password, user.password_hash) : (await hashPassword(body.password), false);
    if (!user || !ok) throw invalidCredentials();
    this.loginByUser.reset(`user:${username}`);
    let current: Session | null = null;
    try {
      current = this.sessionOf(request);
    } catch {
      current = null; // 自己手里的旧会话已经失效：当作没有
    }
    const remember = body.remember === true;
    return this.db.tx(() => {
      const now = nowIso();
      const active = this.db.raw
        .prepare('SELECT token_hash, last_seen_at FROM sessions WHERE user_id = ? AND revoked_at IS NULL AND expires_at > ?')
        .all(user.id, now) as Array<{ token_hash: string; last_seen_at: string }>;
      const others = active.filter((s) => s.token_hash !== current?.tokenHash);
      if (others.length) {
        const takeoverToken = newToken();
        this.db.raw
          .prepare('INSERT INTO takeovers (token_hash, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)')
          .run(sha256(takeoverToken), user.id, now, new Date(Date.now() + TAKEOVER_TTL_MS).toISOString());
        const lastSeen = others.map((s) => s.last_seen_at).sort().pop() ?? null;
        return { result: { status: 'takeover_required', takeoverToken, otherDeviceLastSeenAt: lastSeen } as LoginResult };
      }
      const started = this.startSession(user.id, remember, now);
      return { result: { status: 'ok', session: started.dto } as LoginResult, token: started.token };
    });
  }

  takeover(request: FastifyRequest, body: { takeoverToken?: unknown; remember?: unknown }): { dto: SessionDto; token: string } {
    if (!this.takeoverByIp.hit(`ip:${request.ip}`)) throw rateLimited();
    if (typeof body.takeoverToken !== 'string' || body.takeoverToken.length < 16 || body.takeoverToken.length > 200) {
      throw new AppError('TAKEOVER_INVALID', 409, '接管确认已经过期或用过，请重新登录');
    }
    const hash = sha256(body.takeoverToken);
    return this.db.tx(() => {
      const now = nowIso();
      const row = this.db.raw.prepare('SELECT user_id, expires_at, used_at FROM takeovers WHERE token_hash = ?').get(hash) as
        | { user_id: string; expires_at: string; used_at: string | null }
        | undefined;
      if (!row || row.used_at || row.expires_at <= now) throw new AppError('TAKEOVER_INVALID', 409, '接管确认已经过期或用过，请重新登录');
      this.db.raw.prepare('UPDATE takeovers SET used_at = ? WHERE token_hash = ?').run(now, hash);
      const started = this.startSession(row.user_id, body.remember === true, now);
      return { dto: started.dto, token: started.token };
    });
  }

  /** 续期：记录活动；剩余时间不到一半时把到期时间往后推 */
  touch(session: Session): Session {
    const now = Date.now();
    const remaining = new Date(session.expiresAt).getTime() - now;
    const ttl = session.remember ? this.config.rememberTtlMs : this.config.sessionTtlMs;
    if (remaining < ttl / 2) {
      const expiresAt = new Date(now + ttl).toISOString();
      this.db.raw.prepare('UPDATE sessions SET last_seen_at = ?, expires_at = ? WHERE token_hash = ?').run(new Date(now).toISOString(), expiresAt, session.tokenHash);
      return { ...session, expiresAt };
    }
    this.db.raw.prepare('UPDATE sessions SET last_seen_at = ? WHERE token_hash = ?').run(new Date(now).toISOString(), session.tokenHash);
    return session;
  }

  logout(request: FastifyRequest): void {
    const token = request.cookies[SESSION_COOKIE];
    if (typeof token !== 'string' || token.length < 16 || token.length > 200) return;
    this.db.raw.prepare('UPDATE sessions SET revoked_at = ? WHERE token_hash = ? AND revoked_at IS NULL').run(nowIso(), sha256(token));
  }
}

const credentialsSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['username', 'password'],
  properties: {
    username: { type: 'string', maxLength: 64 },
    password: { type: 'string', maxLength: 256 },
    inviteCode: { type: 'string', maxLength: 128 },
    remember: { type: 'boolean' },
  },
} as const;

const takeoverSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['takeoverToken'],
  properties: { takeoverToken: { type: 'string', maxLength: 200 }, remember: { type: 'boolean' } },
} as const;

/** 账号接口。注册 / 登录 / 接管 / 注销之外，都要求已有有效会话。 */
export function authRoutes(app: FastifyInstance, auth: Auth): void {
  app.post<{ Body: { username: string; password: string; inviteCode?: string } }>(
    '/auth/register',
    { schema: { body: credentialsSchema } },
    async (request, reply) => {
      // 注册成功就直接是登录状态
      const { dto, token } = await auth.register(request, request.body);
      auth.setSessionCookie(request, reply, token, false);
      return reply.status(201).send({ session: dto });
    },
  );

  app.post<{ Body: { username: string; password: string; remember?: boolean } }>(
    '/auth/login',
    { schema: { body: credentialsSchema } },
    async (request, reply) => {
      const { result, token } = await auth.login(request, request.body);
      if (result.status === 'ok' && token) auth.setSessionCookie(request, reply, token, result.session.remember);
      return reply.send(result);
    },
  );

  app.post<{ Body: { takeoverToken: string; remember?: boolean } }>('/auth/takeover', { schema: { body: takeoverSchema } }, async (request, reply) => {
    const { dto, token } = auth.takeover(request, request.body);
    auth.setSessionCookie(request, reply, token, dto.remember);
    return reply.send({ status: 'ok', session: dto });
  });

  // 启动时用来确认「这台设备上有没有登录」：没有会话也是 200（session: null），不会在浏览器控制台留下 401
  app.get('/auth/session', async (request) => {
    let session: Session | null = null;
    let revoked = false;
    try {
      session = auth.sessionOf(request);
    } catch (e) {
      if (e instanceof AppError && e.code === 'SESSION_REVOKED') revoked = true;
      else throw e;
    }
    if (!session) return { session: null, revoked };
    const touched = auth.touch(session);
    return {
      session: { user: { id: touched.userId, username: touched.username, createdAt: touched.createdAt }, expiresAt: touched.expiresAt, remember: touched.remember },
      revoked: false,
    };
  });

  app.post('/auth/logout', async (request, reply) => {
    auth.logout(request);
    auth.clearSessionCookie(reply);
    return reply.status(204).send();
  });
}
