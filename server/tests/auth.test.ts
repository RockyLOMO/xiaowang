import { afterEach, describe, expect, it } from 'vitest';
import { normalizeUsername, passwordProblem, verifyPassword } from '../src/auth.ts';
import { resetPassword } from '../src/admin.ts';
import { openDb } from '../src/db.ts';
import { createTestApp, errorOf, send, sessionCookieOf, type TestApp } from './helpers.ts';

let ctx: TestApp | null = null;
afterEach(async () => {
  await ctx?.cleanup();
  ctx = null;
});

const PASSWORD = 'correct horse battery';
const WIDE = { registerPerHour: 1000, loginPerQuarterHour: 1000, loginFailuresPerQuarterHour: 1000, takeoverPerQuarterHour: 1000 };

async function register(app: TestApp['app'], username = 'alice', password = PASSWORD, inviteCode: string | undefined = 'test-invite') {
  const res = await send(app, 'POST', '/api/v1/auth/register', { username, password, ...(inviteCode === undefined ? {} : { inviteCode }) });
  return { res, cookie: res.statusCode === 201 ? sessionCookieOf(res.headers['set-cookie']) : '' };
}

async function login(app: TestApp['app'], username = 'alice', password = PASSWORD, remember = false, cookie?: string) {
  const res = await send(app, 'POST', '/api/v1/auth/login', { username, password, remember }, { cookie });
  return { res, cookie: res.statusCode === 200 && res.json<{ status: string }>().status === 'ok' ? sessionCookieOf(res.headers['set-cookie']) : '' };
}

describe('用户名和密码的规则', () => {
  it('用户名：标准化后比较，3–24 个字母数字下划线点减号', () => {
    expect(normalizeUsername('  Alice_01 ')).toBe('alice_01');
    expect(normalizeUsername('ＢＯＢ')).toBe('bob'); // 全角字母经 NFKC 变成半角
    expect(normalizeUsername('ab')).toBeNull();
    expect(normalizeUsername('a'.repeat(25))).toBeNull();
    expect(normalizeUsername('has space')).toBeNull();
    expect(normalizeUsername('猫')).toBeNull();
    expect(normalizeUsername(42)).toBeNull();
  });

  it('密码：8–128 个字符，不能只有空格或带控制字符', () => {
    expect(passwordProblem('12345678')).toBeNull();
    expect(passwordProblem('a'.repeat(128))).toBeNull();
    expect(passwordProblem('1234567')).toMatch(/至少 8/);
    expect(passwordProblem('a'.repeat(129))).toMatch(/最多 128/);
    expect(passwordProblem('        ')).toMatch(/空格/);
    expect(passwordProblem('abcdefgh\u0000ij')).toMatch(/控制字符/);
    expect(passwordProblem(undefined)).toMatch(/请输入密码/);
  });
});

describe('注册', () => {
  it('需要邀请码；注册成功直接是登录状态，Cookie 是 HttpOnly + SameSite=Lax', async () => {
    ctx = await createTestApp(WIDE);
    const wrong = await register(ctx.app, 'alice', PASSWORD, 'nope');
    expect(wrong.res.statusCode).toBe(403);
    expect(errorOf(wrong.res.body).code).toBe('INVALID_INVITE');

    const { res, cookie } = await register(ctx.app);
    expect(res.statusCode).toBe(201);
    const setCookie = String(res.headers['set-cookie']);
    expect(setCookie).toMatch(/HttpOnly/i);
    expect(setCookie).toMatch(/SameSite=Lax/i);
    expect(setCookie).toMatch(/Path=\//i);
    expect(setCookie).not.toMatch(/Secure/i); // 本地 HTTP：auto 模式不加 Secure
    const session = res.json<{ session: { user: { username: string }; remember: boolean } }>().session;
    expect(session.user.username).toBe('alice');
    expect(session.remember).toBe(false);

    const me = await send(ctx.app, 'GET', '/api/v1/auth/session', undefined, { cookie });
    expect(me.statusCode).toBe(200);
    expect(me.json<{ session: { user: { username: string } } }>().session.user.username).toBe('alice');
  });

  it('密码只存 scrypt 哈希，不存明文', async () => {
    ctx = await createTestApp(WIDE);
    await register(ctx.app);
    const db = openDb(ctx.config.dbFile);
    try {
      const row = db.raw.prepare('SELECT password_hash FROM users WHERE username_normalized = ?').get('alice') as { password_hash: string };
      expect(row.password_hash).toMatch(/^scrypt\$32768\$8\$1\$[0-9a-f]{32}\$[0-9a-f]{128}$/);
      expect(row.password_hash).not.toContain(PASSWORD);
      expect(await verifyPassword(PASSWORD, row.password_hash)).toBe(true);
      expect(await verifyPassword(`${PASSWORD}x`, row.password_hash)).toBe(false);
    } finally {
      db.close();
    }
  });

  it('用户名标准化后唯一：Alice 和 alice 是同一个账号', async () => {
    ctx = await createTestApp(WIDE);
    expect((await register(ctx.app, 'Alice')).res.statusCode).toBe(201);
    const again = await register(ctx.app, 'alice');
    expect(again.res.statusCode).toBe(409);
    expect(errorOf(again.res.body).code).toBe('USERNAME_TAKEN');
    expect((await register(ctx.app, 'bob')).res.statusCode).toBe(201);
  });

  it('不合法的用户名、密码和多余字段都拒绝', async () => {
    ctx = await createTestApp(WIDE);
    expect(errorOf((await register(ctx.app, 'ab')).res.body).code).toBe('VALIDATION_FAILED');
    expect(errorOf((await register(ctx.app, 'carol', 'short')).res.body).code).toBe('VALIDATION_FAILED');
    const extra = await send(ctx.app, 'POST', '/api/v1/auth/register', { username: 'dave', password: PASSWORD, inviteCode: 'test-invite', role: 'admin' });
    expect(extra.statusCode).toBe(400);
    expect(errorOf(extra.body).code).toBe('VALIDATION_FAILED');
  });

  it('没有邀请码也没有开放注册：注册关闭', async () => {
    ctx = await createTestApp({ ...WIDE, inviteCode: null });
    const res = await register(ctx.app);
    expect(res.res.statusCode).toBe(403);
    expect(errorOf(res.res.body).code).toBe('REGISTRATION_CLOSED');
  });

  it('配置了开放注册：不需要邀请码', async () => {
    ctx = await createTestApp({ ...WIDE, inviteCode: null, allowOpenRegister: true });
    expect((await register(ctx.app, 'eve', PASSWORD, undefined)).res.statusCode).toBe(201);
  });

  it('限流：同一个 IP 一小时注册超过次数后拒绝', async () => {
    ctx = await createTestApp({ ...WIDE, registerPerHour: 2 });
    expect((await register(ctx.app, 'user1')).res.statusCode).toBe(201);
    expect((await register(ctx.app, 'user2')).res.statusCode).toBe(201);
    const third = await register(ctx.app, 'user3');
    expect(third.res.statusCode).toBe(429);
    expect(errorOf(third.res.body).code).toBe('RATE_LIMITED');
  });
});

describe('登录和注销', () => {
  it('密码对就登录；记住登录时 Cookie 的有效期更长', async () => {
    ctx = await createTestApp(WIDE);
    const registered = await register(ctx.app);
    // 带着注册时的 Cookie = 同一台设备重新登录，不需要接管确认
    const normal = await login(ctx.app, 'alice', PASSWORD, false, registered.cookie);
    expect(normal.res.statusCode).toBe(200);
    expect(normal.res.json<{ status: string }>().status).toBe('ok');
    const remember = await login(ctx.app, 'alice', PASSWORD, true, normal.cookie);
    const maxAge = (cookie: string): number => Number(/Max-Age=(\d+)/i.exec(String(cookie))?.[1] ?? 0);
    expect(maxAge(String(remember.res.headers['set-cookie']))).toBeGreaterThan(maxAge(String(normal.res.headers['set-cookie'])));
    expect(remember.res.json<{ session: { remember: boolean } }>().session.remember).toBe(true);
  });

  it('密码错、账号不存在：同一个错误，不泄露账号是否存在', async () => {
    ctx = await createTestApp(WIDE);
    await register(ctx.app);
    const wrong = await login(ctx.app, 'alice', 'wrong password!!');
    const unknown = await login(ctx.app, 'nobody', PASSWORD);
    expect(wrong.res.statusCode).toBe(401);
    expect(unknown.res.statusCode).toBe(401);
    expect(errorOf(wrong.res.body)).toEqual(errorOf(unknown.res.body));
    expect(errorOf(wrong.res.body).code).toBe('INVALID_CREDENTIALS');
  });

  it('同一个用户名连续失败太多次会被限流', async () => {
    ctx = await createTestApp({ ...WIDE, loginFailuresPerQuarterHour: 2 });
    await register(ctx.app);
    expect((await login(ctx.app, 'alice', 'bad password 1')).res.statusCode).toBe(401);
    expect((await login(ctx.app, 'alice', 'bad password 2')).res.statusCode).toBe(401);
    const third = await login(ctx.app, 'alice', 'bad password 3');
    expect(third.res.statusCode).toBe(429);
    expect(errorOf(third.res.body).code).toBe('RATE_LIMITED');
    // 密码是对的也进不去：限流按用户名算
    expect((await login(ctx.app, 'alice', PASSWORD)).res.statusCode).toBe(429);
  });

  it('注销：会话立即失效，Cookie 被清掉', async () => {
    ctx = await createTestApp(WIDE);
    const { cookie } = await register(ctx.app);
    const out = await send(ctx.app, 'POST', '/api/v1/auth/logout', undefined, { cookie });
    expect(out.statusCode).toBe(204);
    expect(String(out.headers['set-cookie'])).toMatch(/dt_session=;/);
    const after = await send(ctx.app, 'GET', '/api/v1/auth/session', undefined, { cookie });
    expect(after.statusCode).toBe(200);
    expect(after.json()).toEqual({ session: null, revoked: true });
    // 没有 Cookie 时注销也成功（幂等）
    expect((await send(ctx.app, 'POST', '/api/v1/auth/logout')).statusCode).toBe(204);
  });

  it('没有 Cookie、Cookie 无效、已过期：/auth/session 都是 200 + session: null（不是 401、不是 500）', async () => {
    ctx = await createTestApp(WIDE);
    expect((await send(ctx.app, 'GET', '/api/v1/auth/session')).json()).toEqual({ session: null, revoked: false });
    expect((await send(ctx.app, 'GET', '/api/v1/auth/session', undefined, { cookie: 'dt_session=not-a-real-token-value' })).json()).toEqual({ session: null, revoked: false });
    const { cookie } = await register(ctx.app);
    const db = openDb(ctx.config.dbFile);
    db.raw.prepare("UPDATE sessions SET expires_at = '2000-01-01T00:00:00.000Z'").run();
    db.close();
    const expired = await send(ctx.app, 'GET', '/api/v1/auth/session', undefined, { cookie });
    expect(expired.statusCode).toBe(200);
    expect(expired.json()).toEqual({ session: null, revoked: false });
  });

  it('登录接口同样受 CSRF 保护', async () => {
    ctx = await createTestApp(WIDE);
    await register(ctx.app);
    const noHeader = await ctx.app.inject({ method: 'POST', url: '/api/v1/auth/login', payload: { username: 'alice', password: PASSWORD } });
    expect(noHeader.statusCode).toBe(403);
    const evil = await send(ctx.app, 'POST', '/api/v1/auth/login', { username: 'alice', password: PASSWORD }, { headers: { origin: 'https://evil.example' } });
    expect(evil.statusCode).toBe(403);
    expect(errorOf(evil.body).code).toBe('CSRF_FAILED');
  });

  it('反代后面（信任回环代理 + X-Forwarded-Proto: https）：Cookie 带 Secure', async () => {
    ctx = await createTestApp({ ...WIDE, trustProxy: 'loopback' });
    const res = await send(ctx.app, 'POST', '/api/v1/auth/register', { username: 'alice', password: PASSWORD, inviteCode: 'test-invite' }, { headers: { 'x-forwarded-proto': 'https' } });
    expect(res.statusCode).toBe(201);
    expect(String(res.headers['set-cookie'])).toMatch(/Secure/i);
  });

  it('服务器重启后会话还在（存在数据库里，不是内存）', async () => {
    ctx = await createTestApp(WIDE);
    const { cookie } = await register(ctx.app);
    ctx = await ctx.reopen();
    const me = await send(ctx.app, 'GET', '/api/v1/auth/session', undefined, { cookie });
    expect(me.statusCode).toBe(200);
  });
});

describe('单账号单有效会话', () => {
  it('另一台设备登录：先要确认接管；接管后旧设备立刻失效', async () => {
    ctx = await createTestApp(WIDE);
    const deviceA = await register(ctx.app);

    // 设备 B 第一次登录：密码对，但发现设备 A 在线
    const attempt = await login(ctx.app);
    expect(attempt.res.statusCode).toBe(200);
    const body = attempt.res.json<{ status: string; takeoverToken: string; otherDeviceLastSeenAt: string | null }>();
    expect(body.status).toBe('takeover_required');
    expect(body.otherDeviceLastSeenAt).toBeTruthy();
    expect(attempt.res.headers['set-cookie']).toBeUndefined(); // 没确认之前不给会话
    // 设备 A 仍然有效
    expect((await send(ctx.app, 'GET', '/api/v1/auth/session', undefined, { cookie: deviceA.cookie })).statusCode).toBe(200);

    // 没拿到接管确认的人不能凭一个假的 token 接管
    const fake = await send(ctx.app, 'POST', '/api/v1/auth/takeover', { takeoverToken: 'a'.repeat(43) });
    expect(fake.statusCode).toBe(409);
    expect(errorOf(fake.body).code).toBe('TAKEOVER_INVALID');

    // 设备 B 确认接管
    const taken = await send(ctx.app, 'POST', '/api/v1/auth/takeover', { takeoverToken: body.takeoverToken, remember: true });
    expect(taken.statusCode).toBe(200);
    const deviceB = sessionCookieOf(taken.headers['set-cookie']);
    expect((await send(ctx.app, 'GET', '/api/v1/auth/session', undefined, { cookie: deviceB })).statusCode).toBe(200);

    // 设备 A 的会话立刻失效，而且明确告诉它是被接管的（200 + revoked，浏览器控制台不会多一条 401）
    const old = await send(ctx.app, 'GET', '/api/v1/auth/session', undefined, { cookie: deviceA.cookie });
    expect(old.statusCode).toBe(200);
    expect(old.json()).toEqual({ session: null, revoked: true });

    // 接管确认只能用一次
    const reuse = await send(ctx.app, 'POST', '/api/v1/auth/takeover', { takeoverToken: body.takeoverToken });
    expect(reuse.statusCode).toBe(409);
    expect(errorOf(reuse.body).code).toBe('TAKEOVER_INVALID');
  });

  it('同一台设备重新登录：不需要接管确认，但旧 Cookie 立刻作废', async () => {
    ctx = await createTestApp(WIDE);
    const first = await register(ctx.app);
    const second = await login(ctx.app, 'alice', PASSWORD, false, first.cookie);
    expect(second.res.json<{ status: string }>().status).toBe('ok');
    expect((await send(ctx.app, 'GET', '/api/v1/auth/session', undefined, { cookie: first.cookie })).json()).toEqual({ session: null, revoked: true });
    expect((await send(ctx.app, 'GET', '/api/v1/auth/session', undefined, { cookie: second.cookie })).statusCode).toBe(200);
  });

  it('只有一个账号在线时登录不弹接管；注销之后别的设备可以直接登录', async () => {
    ctx = await createTestApp(WIDE);
    const a = await register(ctx.app);
    await send(ctx.app, 'POST', '/api/v1/auth/logout', undefined, { cookie: a.cookie });
    const b = await login(ctx.app);
    expect(b.res.json<{ status: string }>().status).toBe('ok');
  });
});

describe('管理员重置密码', () => {
  it('旧密码失效、新密码可用，全部会话被吊销', async () => {
    ctx = await createTestApp(WIDE);
    const deviceA = await register(ctx.app);
    const db = openDb(ctx.config.dbFile);
    const result = await resetPassword(db, 'Alice', 'brand new password');
    db.close();
    expect(result).toMatchObject({ username: 'alice', revoked: 1 });
    expect((await send(ctx.app, 'GET', '/api/v1/auth/session', undefined, { cookie: deviceA.cookie })).json()).toEqual({ session: null, revoked: true });
    expect((await login(ctx.app, 'alice', PASSWORD)).res.statusCode).toBe(401);
    // 旧设备用旧密码重新登录成功后，它的旧会话也已经作废：这里登录成功拿到的是新会话
    expect((await login(ctx.app, 'alice', 'brand new password')).res.statusCode).toBe(200);
  });

  it('账号不存在、密码不合规则时报错，不改任何东西', async () => {
    ctx = await createTestApp(WIDE);
    const db = openDb(ctx.config.dbFile);
    let registered: Awaited<ReturnType<typeof register>>;
    try {
      await expect(resetPassword(db, 'nobody', PASSWORD)).rejects.toThrow(/没有这个账号/);
      registered = await register(ctx.app);
      await expect(resetPassword(db, 'alice', 'short')).rejects.toThrow(/至少 8/);
    } finally {
      db.close();
    }
    // 密码没有变：带着原来的 Cookie 在同一台设备上登录成功
    const { res, cookie } = await login(ctx.app, 'alice', PASSWORD, false, registered.cookie);
    expect(res.json<{ status: string }>().status).toBe('ok');
    expect(cookie).toBeTruthy();
  });
});
