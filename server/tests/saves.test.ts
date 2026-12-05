import { afterEach, describe, expect, it } from 'vitest';
import { createTestApp, errorOf, send, sessionCookieOf, type InjectResult, type TestApp } from './helpers.ts';
import { OUTFIT, PNG_1X1, makeBundle, pngWith, sha256Hex } from './fixtures.ts';

const WIDE = { registerPerHour: 1000, loginPerQuarterHour: 1000, loginFailuresPerQuarterHour: 1000, takeoverPerQuarterHour: 1000 };
const PASSWORD = 'correct horse battery';
let ctx: TestApp | null = null;
afterEach(async () => {
  await ctx?.cleanup();
  ctx = null;
});

let counter = 0;
const rid = (): string => `req_${(counter++).toString(36).padStart(8, '0')}`;

async function account(app: TestApp['app'], username: string): Promise<string> {
  const res = await send(app, 'POST', '/api/v1/auth/register', { username, password: PASSWORD, inviteCode: 'test-invite' });
  expect(res.statusCode, `注册 ${username}`).toBe(201);
  return sessionCookieOf(res.headers['set-cookie']);
}

const put = (
  app: TestApp['app'],
  cookie: string,
  id: string,
  bundle: unknown,
  expected: number | null,
  extra: { requestId?: string; reason?: 'manual' | 'overwrite' } = {},
): Promise<InjectResult> =>
  send(app, 'PUT', `/api/v1/saves/${id}`, { requestId: extra.requestId ?? rid(), expectedServerRevision: expected, bundle, ...(extra.reason ? { reason: extra.reason } : {}) }, { cookie });

const photo = (characterId: string, extra: Record<string, unknown> = {}): Record<string, unknown> => ({
  photoId: 'p1',
  characterId,
  sceneId: 'salon',
  createdAt: 1,
  background: 'castle',
  expression: 'smile',
  pose: 'stand',
  look: { appearance: { skin: 'peach', eyes: 'violet' }, outfit: { ...OUTFIT } },
  subjectName: '小莓',
  stickers: [],
  svg: '<svg xmlns="http://www.w3.org/2000/svg"><rect width="1" height="1"/></svg>',
  ...extra,
});

async function uploadPhoto(app: TestApp['app'], cookie: string, id: string, data: Buffer = PNG_1X1, hash = sha256Hex(data)): Promise<InjectResult> {
  return app.inject({
    method: 'PUT',
    url: `/api/v1/saves/${id}/photos/${hash}`,
    headers: { 'x-dreamtown-request': '1', 'content-type': 'image/png', cookie },
    payload: data,
  }) as unknown as Promise<InjectResult>;
}

describe('云存档：读取和上传', () => {
  it('没有登录：读不到任何东西；写请求没有安全标记：403', async () => {
    ctx = await createTestApp(WIDE);
    expect(errorOf((await send(ctx.app, 'GET', '/api/v1/saves')).body).code).toBe('AUTH_REQUIRED');
    expect((await send(ctx.app, 'GET', '/api/v1/saves/c1')).statusCode).toBe(401);
    expect((await put(ctx.app, '', 'c1', makeBundle(), null)).statusCode).toBe(401); // 带了安全标记，但没有会话
    const noHeader = await ctx.app.inject({ method: 'PUT', url: '/api/v1/saves/c1', payload: { requestId: rid(), expectedServerRevision: null, bundle: makeBundle() } });
    expect(noHeader.statusCode).toBe(403);
    expect(errorOf(noHeader.body).code).toBe('CSRF_FAILED');
  });

  it('新角色上传后能列出来、能读回去；再上传版本加一', async () => {
    ctx = await createTestApp(WIDE);
    const cookie = await account(ctx.app, 'alice');
    const created = await put(ctx.app, cookie, 'c1', makeBundle(), null);
    expect(created.statusCode).toBe(200);
    expect(created.json()).toMatchObject({ serverRevision: 1, created: true });

    const list = await send(ctx.app, 'GET', '/api/v1/saves', undefined, { cookie });
    expect(list.json<{ saves: Array<{ characterId: string; nickname: string; coins: number; serverRevision: number }> }>().saves).toEqual([
      expect.objectContaining({ characterId: 'c1', nickname: '小莓', coins: 25, serverRevision: 1 }),
    ]);
    const read = await send(ctx.app, 'GET', '/api/v1/saves/c1', undefined, { cookie });
    expect(read.statusCode).toBe(200);
    expect(read.json<{ serverRevision: number; bundle: { profiles: Array<{ inventory: { coins: number } }> } }>()).toMatchObject({ serverRevision: 1 });
    expect(read.json<{ bundle: { profiles: Array<{ inventory: { coins: number } }> } }>().bundle.profiles[0].inventory.coins).toBe(25);

    const updated = await put(ctx.app, cookie, 'c1', makeBundle('c1', (p) => { p.inventory.coins = 40; }), 1);
    expect(updated.json()).toMatchObject({ serverRevision: 2, created: false });
    expect((await send(ctx.app, 'GET', '/api/v1/saves', undefined, { cookie })).json<{ saves: Array<{ coins: number; serverRevision: number }> }>().saves[0]).toMatchObject({ coins: 40, serverRevision: 2 });
    // 读接口不缓存
    expect((await send(ctx.app, 'GET', '/api/v1/saves/c1', undefined, { cookie })).headers['cache-control']).toBe('no-store');
  });

  it('版本不一致（CAS）：409 + 云端版本，云端数据一个字节都没变', async () => {
    ctx = await createTestApp(WIDE);
    const cookie = await account(ctx.app, 'alice');
    await put(ctx.app, cookie, 'c1', makeBundle(), null);
    await put(ctx.app, cookie, 'c1', makeBundle('c1', (p) => { p.inventory.coins = 40; }), 1);

    const stale = await put(ctx.app, cookie, 'c1', makeBundle('c1', (p) => { p.inventory.coins = 999; }), 1);
    expect(stale.statusCode).toBe(409);
    expect(errorOf(stale.body)).toMatchObject({ code: 'SAVE_CONFLICT', details: { serverRevision: 2, deleted: false } });
    const current = await send(ctx.app, 'GET', '/api/v1/saves/c1', undefined, { cookie });
    expect(current.json<{ serverRevision: number; bundle: { profiles: Array<{ inventory: { coins: number } }> } }>()).toMatchObject({ serverRevision: 2 });
    expect(current.json<{ bundle: { profiles: Array<{ inventory: { coins: number } }> } }>().bundle.profiles[0].inventory.coins).toBe(40);

    // 以为云端有这个角色，其实没有：也是冲突，不当成空存档
    const ghost = await put(ctx.app, cookie, 'c_nope', makeBundle('c_nope'), 5);
    expect(ghost.statusCode).toBe(409);
    expect(errorOf(ghost.body).details).toMatchObject({ serverRevision: 0 });
    expect((await send(ctx.app, 'GET', '/api/v1/saves/c_nope', undefined, { cookie })).statusCode).toBe(404);
  });

  it('requestId 幂等：同样的请求重试得到同一个版本；同一个编号带不同内容被拒绝', async () => {
    ctx = await createTestApp(WIDE);
    const cookie = await account(ctx.app, 'alice');
    const requestId = rid();
    const bundle = makeBundle();
    const first = await put(ctx.app, cookie, 'c1', bundle, null, { requestId });
    const retry = await put(ctx.app, cookie, 'c1', bundle, null, { requestId });
    expect(retry.statusCode).toBe(200);
    expect(retry.json()).toMatchObject({ serverRevision: 1, created: false });
    expect(first.json<{ serverRevision: number }>().serverRevision).toBe(1);

    const changed = await put(ctx.app, cookie, 'c1', makeBundle('c1', (p) => { p.inventory.coins = 1; }), null, { requestId });
    expect(changed.statusCode).toBe(409);
    expect(errorOf(changed.body).code).toBe('REQUEST_ID_REUSED');
    expect((await send(ctx.app, 'GET', '/api/v1/saves/c1', undefined, { cookie })).json<{ serverRevision: number }>().serverRevision).toBe(1);
  });

  it('角色数有上限', async () => {
    ctx = await createTestApp({ ...WIDE, maxCharacters: 2 });
    const cookie = await account(ctx.app, 'alice');
    expect((await put(ctx.app, cookie, 'c1', makeBundle('c1'), null)).statusCode).toBe(200);
    expect((await put(ctx.app, cookie, 'c2', makeBundle('c2'), null)).statusCode).toBe(200);
    const third = await put(ctx.app, cookie, 'c3', makeBundle('c3'), null);
    expect(third.statusCode).toBe(409);
    expect(errorOf(third.body).code).toBe('SAVE_LIMIT');
  });

  it('不合法的存档一律拒绝：多余字段、id 对不上、危险键、多个角色、比当前新的版本', async () => {
    ctx = await createTestApp(WIDE);
    const cookie = await account(ctx.app, 'alice');
    // 期望的状态码、错误码
    const cases: Array<[string, unknown, number, string]> = [
      ['多余字段', makeBundle('c1', (p) => { p.inventory.hack = 1; }), 422, 'INVALID_SAVE'],
      ['地址和存档里的 id 不一致', makeBundle('c2'), 422, 'INVALID_SAVE'],
      ['各集合的 characterId 不一致', makeBundle('c1', (p) => { p.inventory.characterId = 'c9'; }), 422, 'INVALID_SAVE'],
      ['多个角色', { ...makeBundle('c1'), profiles: [makeBundle('c1').profiles[0], makeBundle('c2').profiles[0]] }, 422, 'INVALID_SAVE'],
      ['版本太新', { ...makeBundle('c1'), formatVersion: 99 }, 422, 'SAVE_TOO_NEW'],
      ['结构版本太新', { ...makeBundle('c1'), app: { schemaVersion: 99, contentVersion: 'x' } }, 422, 'SAVE_TOO_NEW'],
      ['不是对象', 'hello', 400, 'VALIDATION_FAILED'],
      // __proto__ 在解析请求体时就被拒绝（Fastify 的安全 JSON 解析器），到不了存档校验
      ['危险键', JSON.parse(JSON.stringify(makeBundle('c1')).replace('"storyFlags":{}', '"storyFlags":{"__proto__":{"x":1}}')), 400, 'VALIDATION_FAILED'],
      ['原型链上的键', makeBundle('c1', (p) => { p.progress.storyFlags = { constructor: true }; }), 422, 'INVALID_SAVE'],
    ];
    for (const [label, bundle, status, code] of cases) {
      const res = await put(ctx.app, cookie, 'c1', bundle, null);
      expect(res.statusCode, label).toBe(status);
      expect(errorOf(res.body).code, label).toBe(code);
    }
    expect((await send(ctx.app, 'GET', '/api/v1/saves', undefined, { cookie })).json<{ saves: unknown[] }>().saves).toEqual([]);
  });

  it('请求格式不对（requestId、角色 id、多余字段）直接 400', async () => {
    ctx = await createTestApp(WIDE);
    const cookie = await account(ctx.app, 'alice');
    expect((await put(ctx.app, cookie, 'c1', makeBundle(), null, { requestId: 'short' })).statusCode).toBe(400);
    expect((await send(ctx.app, 'GET', '/api/v1/saves/not%20an%20id', undefined, { cookie })).statusCode).toBe(400);
    const extra = await send(ctx.app, 'PUT', '/api/v1/saves/c1', { requestId: rid(), expectedServerRevision: null, bundle: makeBundle(), sneaky: true }, { cookie });
    expect(extra.statusCode).toBe(400);
  });

  it('超过体积上限：413 SAVE_TOO_LARGE', async () => {
    ctx = await createTestApp(WIDE);
    const cookie = await account(ctx.app, 'alice');
    const huge = makeBundle('c1', (p) => { p.learning.skills = { big: { independent: 1, hinted: 0, skipped: 0 } }; p.rooms[0].furniture = [{ instanceId: 'x', furnitureId: 'bed', x: 0, y: 0, rotation: 0, z: 0, state: {}, placedAt: 1, pad: 'x'.repeat(25 * 1024 * 1024) }]; });
    const res = await put(ctx.app, cookie, 'c1', huge, null);
    expect(res.statusCode).toBe(413);
    expect(errorOf(res.body).code).toBe('SAVE_TOO_LARGE');
  });

  it('服务器重启后存档还在', async () => {
    ctx = await createTestApp(WIDE);
    const cookie = await account(ctx.app, 'alice');
    await put(ctx.app, cookie, 'c1', makeBundle(), null);
    ctx = await ctx.reopen();
    const read = await send(ctx.app, 'GET', '/api/v1/saves/c1', undefined, { cookie });
    expect(read.json<{ serverRevision: number }>().serverRevision).toBe(1);
  });
});

describe('云存档：删除和防复活', () => {
  it('删除要带对版本；删除后读不到；旧缓存不能让它复活', async () => {
    ctx = await createTestApp(WIDE);
    const cookie = await account(ctx.app, 'alice');
    await put(ctx.app, cookie, 'c1', makeBundle(), null);
    await put(ctx.app, cookie, 'c1', makeBundle(), 1);

    const stale = await send(ctx.app, 'DELETE', '/api/v1/saves/c1', { requestId: rid(), expectedServerRevision: 1 }, { cookie });
    expect(stale.statusCode).toBe(409);
    expect(errorOf(stale.body).details).toMatchObject({ serverRevision: 2, deleted: false });

    const deleted = await send(ctx.app, 'DELETE', '/api/v1/saves/c1', { requestId: rid(), expectedServerRevision: 2 }, { cookie });
    expect(deleted.statusCode).toBe(200);
    expect(deleted.json()).toEqual({ serverRevision: 3, deleted: true });
    expect((await send(ctx.app, 'GET', '/api/v1/saves', undefined, { cookie })).json<{ saves: unknown[] }>().saves).toEqual([]);
    expect((await send(ctx.app, 'GET', '/api/v1/saves/c1', undefined, { cookie })).statusCode).toBe(404);

    // 断网很久的旧设备拿着版本 2 的缓存回来上传：拒绝，并告诉它云端已删除
    const zombie = await put(ctx.app, cookie, 'c1', makeBundle('c1', (p) => { p.inventory.coins = 999; }), 2);
    expect(zombie.statusCode).toBe(409);
    expect(errorOf(zombie.body).details).toMatchObject({ serverRevision: 3, deleted: true });
    expect((await send(ctx.app, 'GET', '/api/v1/saves/c1', undefined, { cookie })).statusCode).toBe(404);

    // 家长明确知道墓碑版本（3）并选择恢复：才允许重新写入
    const revived = await put(ctx.app, cookie, 'c1', makeBundle(), 3, { reason: 'overwrite' });
    expect(revived.json()).toMatchObject({ serverRevision: 4, created: false });
    expect((await send(ctx.app, 'GET', '/api/v1/saves/c1', undefined, { cookie })).statusCode).toBe(200);
    // 删除之前的那份存档留在历史备份里
    expect((await send(ctx.app, 'GET', '/api/v1/saves/c1/backups', undefined, { cookie })).json<{ backups: Array<{ reason: string }> }>().backups.map((b) => b.reason)).toContain('delete');
  });

  it('删除请求同样幂等', async () => {
    ctx = await createTestApp(WIDE);
    const cookie = await account(ctx.app, 'alice');
    await put(ctx.app, cookie, 'c1', makeBundle(), null);
    const requestId = rid();
    const first = await send(ctx.app, 'DELETE', '/api/v1/saves/c1', { requestId, expectedServerRevision: 1 }, { cookie });
    const again = await send(ctx.app, 'DELETE', '/api/v1/saves/c1', { requestId, expectedServerRevision: 1 }, { cookie });
    expect(first.json()).toEqual({ serverRevision: 2, deleted: true });
    expect(again.json()).toEqual({ serverRevision: 2, deleted: true });
  });
});

describe('云存档：历史备份和恢复', () => {
  it('手动保存留恢复点；普通保存不留；从备份恢复要带对版本', async () => {
    ctx = await createTestApp(WIDE);
    const cookie = await account(ctx.app, 'alice');
    await put(ctx.app, cookie, 'c1', makeBundle('c1', (p) => { p.inventory.coins = 10; }), null); // v1
    await put(ctx.app, cookie, 'c1', makeBundle('c1', (p) => { p.inventory.coins = 20; }), 1); // v2，普通保存
    await put(ctx.app, cookie, 'c1', makeBundle('c1', (p) => { p.inventory.coins = 30; }), 2, { reason: 'manual' }); // v3，手动：备份 v2
    await put(ctx.app, cookie, 'c1', makeBundle('c1', (p) => { p.inventory.coins = 40; }), 3); // v4

    const list = await send(ctx.app, 'GET', '/api/v1/saves/c1/backups', undefined, { cookie });
    const backups = list.json<{ backups: Array<{ id: string; serverRevision: number; reason: string; sizeBytes: number }> }>().backups;
    // v2 覆盖 v1 时当天还没有备份，自动留了一份「每日备份」；v3 是家长手动保存，留了 v2；v4 普通保存不留
    expect(backups.map((b) => `${b.reason}@${b.serverRevision}`).sort()).toEqual(['daily@1', 'manual@2']);
    const manual = backups.find((b) => b.reason === 'manual')!;
    expect(manual.sizeBytes).toBeGreaterThan(100);

    // 版本不对：拒绝，当前存档不变
    const stale = await send(ctx.app, 'POST', '/api/v1/saves/c1/restore', { backupId: manual.id, requestId: rid(), expectedServerRevision: 3 }, { cookie });
    expect(stale.statusCode).toBe(409);
    expect(errorOf(stale.body).code).toBe('SAVE_CONFLICT');

    const restored = await send(ctx.app, 'POST', '/api/v1/saves/c1/restore', { backupId: manual.id, requestId: rid(), expectedServerRevision: 4 }, { cookie });
    expect(restored.statusCode).toBe(200);
    expect(restored.json<{ serverRevision: number; bundle: { profiles: Array<{ inventory: { coins: number } }> } }>()).toMatchObject({ serverRevision: 5 });
    expect(restored.json<{ bundle: { profiles: Array<{ inventory: { coins: number } }> } }>().bundle.profiles[0].inventory.coins).toBe(20);
    // 恢复前的那份（v4）也自动留了一份备份
    const reasons = (await send(ctx.app, 'GET', '/api/v1/saves/c1/backups', undefined, { cookie })).json<{ backups: Array<{ reason: string; serverRevision: number }> }>().backups;
    expect(reasons.map((b) => `${b.reason}@${b.serverRevision}`).sort()).toEqual(['daily@1', 'manual@2', 'restore@4']);

    // 别人的备份 id、别人的角色：404
    expect((await send(ctx.app, 'POST', '/api/v1/saves/c1/restore', { backupId: 'b_nope', requestId: rid(), expectedServerRevision: 5 }, { cookie })).statusCode).toBe(404);
  });

  it('备份只保留最近几份', async () => {
    ctx = await createTestApp({ ...WIDE, backupKeep: 2 });
    const cookie = await account(ctx.app, 'alice');
    let revision = 0;
    for (let i = 0; i < 4; i++) {
      const res = await put(ctx.app, cookie, 'c1', makeBundle('c1', (p) => { p.inventory.coins = i; }), revision, { reason: 'manual' });
      revision = res.json<{ serverRevision: number }>().serverRevision;
    }
    const backups = (await send(ctx.app, 'GET', '/api/v1/saves/c1/backups', undefined, { cookie })).json<{ backups: Array<{ serverRevision: number }> }>().backups;
    expect(backups.map((b) => b.serverRevision)).toEqual([3, 2]);
  });
});

describe('云存档：照片图片', () => {
  it('按哈希上传和取回；内容对不上哈希、不是 PNG、太大都拒绝', async () => {
    ctx = await createTestApp(WIDE);
    const cookie = await account(ctx.app, 'alice');
    const hash = sha256Hex(PNG_1X1);
    const up = await uploadPhoto(ctx.app, cookie, 'c1');
    expect(up.statusCode).toBe(201);
    expect(up.json()).toEqual({ sha256: hash, bytes: PNG_1X1.length });
    // 同一张图再传一次：幂等，返回 200
    expect((await uploadPhoto(ctx.app, cookie, 'c1')).statusCode).toBe(200);

    const get = await ctx.app.inject({ method: 'GET', url: `/api/v1/saves/c1/photos/${hash}`, headers: { cookie } });
    expect(get.statusCode).toBe(200);
    expect(get.headers['content-type']).toContain('image/png');
    expect(Buffer.from(get.rawPayload).equals(PNG_1X1)).toBe(true);

    expect((await uploadPhoto(ctx.app, cookie, 'c1', PNG_1X1, 'a'.repeat(64))).statusCode).toBe(400);
    expect((await uploadPhoto(ctx.app, cookie, 'c1', Buffer.from('<html>not a png</html>'))).statusCode).toBe(400);
    const big = Buffer.concat([PNG_1X1, Buffer.alloc(5 * 1024 * 1024)]);
    expect((await uploadPhoto(ctx.app, cookie, 'c1', big)).statusCode).toBe(413);
    expect((await ctx.app.inject({ method: 'GET', url: `/api/v1/saves/c1/photos/${'b'.repeat(64)}`, headers: { cookie } })).statusCode).toBe(404);
  });

  it('存档引用没上传的图片：整次保存拒绝，不会悄悄丢照片', async () => {
    ctx = await createTestApp(WIDE);
    const cookie = await account(ctx.app, 'alice');
    const hash = sha256Hex(PNG_1X1);
    const withRef = makeBundle('c1', (p) => { p.album = [photo('c1', { pngRef: { sha256: hash, bytes: PNG_1X1.length } })]; });
    const missing = await put(ctx.app, cookie, 'c1', withRef, null);
    expect(missing.statusCode).toBe(422);
    expect(errorOf(missing.body).code).toBe('INVALID_SAVE');
    expect((await send(ctx.app, 'GET', '/api/v1/saves', undefined, { cookie })).json<{ saves: unknown[] }>().saves).toEqual([]);

    await uploadPhoto(ctx.app, cookie, 'c1');
    expect((await put(ctx.app, cookie, 'c1', withRef, null)).statusCode).toBe(200);
    const read = await send(ctx.app, 'GET', '/api/v1/saves/c1', undefined, { cookie });
    const album = read.json<{ bundle: { profiles: Array<{ album: Array<{ pngRef: { sha256: string } }> }> } }>().bundle.profiles[0].album;
    expect(album[0].pngRef.sha256).toBe(hash);

    // 换一张图：旧图还被每天自动留的那份备份（v1）引用着，所以仍然取得到；没有任何存档或备份引用的图片才会被回收
    const other = pngWith(2, 1);
    const otherHash = sha256Hex(other);
    await uploadPhoto(ctx.app, cookie, 'c1', other);
    await put(ctx.app, cookie, 'c1', makeBundle('c1', (p) => { p.album = [photo('c1', { pngRef: { sha256: otherHash, bytes: other.length } })]; }), 1);
    expect((await ctx.app.inject({ method: 'GET', url: `/api/v1/saves/c1/photos/${hash}`, headers: { cookie } })).statusCode).toBe(200);
    expect((await ctx.app.inject({ method: 'GET', url: `/api/v1/saves/c1/photos/${otherHash}`, headers: { cookie } })).statusCode).toBe(200);

    // 传了却没有任何存档引用的图片：下一次保存时回收
    const unused = pngWith(3, 3);
    const unusedHash = sha256Hex(unused);
    await uploadPhoto(ctx.app, cookie, 'c1', unused);
    await put(ctx.app, cookie, 'c1', makeBundle('c1'), 2);
    expect((await ctx.app.inject({ method: 'GET', url: `/api/v1/saves/c1/photos/${unusedHash}`, headers: { cookie } })).statusCode).toBe(404);

    // 内嵌的图片也必须是真 PNG
    const inline = makeBundle('c2', (p) => { p.album = [photo('c2', { pngDataUrl: `data:image/png;base64,${Buffer.from('hello').toString('base64')}` })]; });
    expect((await put(ctx.app, cookie, 'c2', inline, null)).statusCode).toBe(422);
    const goodInline = makeBundle('c2', (p) => { p.album = [photo('c2', { pngDataUrl: `data:image/png;base64,${PNG_1X1.toString('base64')}` })]; });
    expect((await put(ctx.app, cookie, 'c2', goodInline, null)).statusCode).toBe(200);
  });
});

describe('云存档：账号隔离和接管', () => {
  it('另一个账号读不到、删不掉、恢复不了这个角色', async () => {
    ctx = await createTestApp(WIDE);
    const alice = await account(ctx.app, 'alice');
    const bob = await account(ctx.app, 'bob');
    await put(ctx.app, alice, 'c1', makeBundle(), null, { reason: 'manual' });
    await put(ctx.app, alice, 'c1', makeBundle(), 1, { reason: 'manual' });
    const backupId = (await send(ctx.app, 'GET', '/api/v1/saves/c1/backups', undefined, { cookie: alice })).json<{ backups: Array<{ id: string }> }>().backups[0].id;
    await uploadPhoto(ctx.app, alice, 'c1');

    expect((await send(ctx.app, 'GET', '/api/v1/saves', undefined, { cookie: bob })).json<{ saves: unknown[] }>().saves).toEqual([]);
    expect((await send(ctx.app, 'GET', '/api/v1/saves/c1', undefined, { cookie: bob })).statusCode).toBe(404);
    expect((await send(ctx.app, 'GET', '/api/v1/saves/c1/backups', undefined, { cookie: bob })).json<{ backups: unknown[] }>().backups).toEqual([]);
    expect((await put(ctx.app, bob, 'c1', makeBundle('c1', (p) => { p.inventory.coins = 1; }), 2)).statusCode).toBe(409); // bob 自己的命名空间里没有 c1
    expect((await send(ctx.app, 'DELETE', '/api/v1/saves/c1', { requestId: rid(), expectedServerRevision: 2 }, { cookie: bob })).statusCode).toBe(404);
    expect((await send(ctx.app, 'POST', '/api/v1/saves/c1/restore', { backupId, requestId: rid(), expectedServerRevision: 2 }, { cookie: bob })).statusCode).toBe(404);
    expect((await ctx.app.inject({ method: 'GET', url: `/api/v1/saves/c1/photos/${sha256Hex(PNG_1X1)}`, headers: { cookie: bob } })).statusCode).toBe(404);
    // alice 的数据没有被动过
    expect((await send(ctx.app, 'GET', '/api/v1/saves/c1', undefined, { cookie: alice })).json<{ serverRevision: number }>().serverRevision).toBe(2);
  });

  it('设备被接管后：旧设备的上传、重试、删除全部被拒绝，新设备的进度不受影响', async () => {
    ctx = await createTestApp(WIDE);
    const deviceA = await account(ctx.app, 'alice');
    const requestId = rid();
    await put(ctx.app, deviceA, 'c1', makeBundle(), null, { requestId });

    // 设备 B 登录 → 接管
    const attempt = await send(ctx.app, 'POST', '/api/v1/auth/login', { username: 'alice', password: PASSWORD });
    const token = attempt.json<{ takeoverToken: string }>().takeoverToken;
    const taken = await send(ctx.app, 'POST', '/api/v1/auth/takeover', { takeoverToken: token });
    const deviceB = sessionCookieOf(taken.headers['set-cookie']);

    // 设备 A 以为自己在离线时改了东西，现在想上传（新的 requestId）和重试（原来的 requestId）：都拒绝
    const upload = await put(ctx.app, deviceA, 'c1', makeBundle('c1', (p) => { p.inventory.coins = 999; }), 1);
    expect(upload.statusCode).toBe(401);
    expect(errorOf(upload.body).code).toBe('SESSION_REVOKED');
    const retry = await put(ctx.app, deviceA, 'c1', makeBundle(), null, { requestId });
    expect(retry.statusCode).toBe(401);
    expect((await send(ctx.app, 'DELETE', '/api/v1/saves/c1', { requestId: rid(), expectedServerRevision: 1 }, { cookie: deviceA })).statusCode).toBe(401);
    expect((await uploadPhoto(ctx.app, deviceA, 'c1')).statusCode).toBe(401);

    // 设备 B 看到的是设备 A 最后一次成功上传的版本，并可以继续保存
    const seen = await send(ctx.app, 'GET', '/api/v1/saves/c1', undefined, { cookie: deviceB });
    expect(seen.json<{ serverRevision: number; bundle: { profiles: Array<{ inventory: { coins: number } }> } }>().bundle.profiles[0].inventory.coins).toBe(25);
    expect((await put(ctx.app, deviceB, 'c1', makeBundle('c1', (p) => { p.inventory.coins = 50; }), 1)).json()).toMatchObject({ serverRevision: 2 });
  });
});
