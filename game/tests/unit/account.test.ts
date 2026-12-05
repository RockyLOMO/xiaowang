import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AccountManager, profilePointer, readProfilePointer } from '../../src/auth/account';
import { NetworkError } from '../../src/auth/api';
import { LS_ACCOUNT, LS_CURRENT_PROFILE, accountDbName, readLocal, writeLocal } from '../../src/storage/db';
import type { Game } from '../../src/game';
import { loadContent } from '../helpers';

const content = loadContent();
const USER = { id: 'u_abc', username: 'alice', createdAt: '2026-12-05T00:00:00.000Z' };
const SESSION = { user: USER, expiresAt: '2026-12-06T00:00:00.000Z', remember: false };

/** Node 里没有 localStorage：给 window 挂一个只实现用到的方法的假对象 */
class FakeStorage {
  private data = new Map<string, string>();
  getItem(key: string): string | null {
    return this.data.get(key) ?? null;
  }
  setItem(key: string, value: string): void {
    this.data.set(key, String(value));
  }
  removeItem(key: string): void {
    this.data.delete(key);
  }
}

function fakeGame(): Game {
  return {
    base: 'http://127.0.0.1:4179/xiaowang/',
    content,
    repo: undefined,
    storageProblem: null,
    save: null,
    lock: { releaseAll: () => undefined },
    sync: { start: () => undefined, stop: () => undefined, flush: async () => undefined, reconcile: async () => undefined },
  } as unknown as Game;
}

type FakeApi = Record<'session' | 'login' | 'register' | 'takeover' | 'logout', ReturnType<typeof vi.fn>>;

function newAccount(): { account: AccountManager; game: Game; api: FakeApi } {
  const game = fakeGame();
  const account = new AccountManager(game);
  const api: FakeApi = { session: vi.fn(), login: vi.fn(), register: vi.fn(), takeover: vi.fn(), logout: vi.fn() };
  (account as unknown as { api: unknown }).api = api;
  return { account, game, api };
}

beforeEach(() => {
  (globalThis as unknown as { window: unknown }).window = { localStorage: new FakeStorage() };
});

describe('账号：启动时恢复', () => {
  it('服务器认这个会话：直接进入游戏，本机记下这个账号', async () => {
    const { account, game, api } = newAccount();
    api.session.mockResolvedValue({ session: SESSION });
    await account.restore();
    expect(account.status).toBe('online');
    expect(account.user).toEqual(USER);
    expect(game.repo?.kind).toBe('idb');
    expect(JSON.parse(readLocal(LS_ACCOUNT) ?? '{}')).toEqual({ userId: USER.id, username: 'alice' });
    const names = (await indexedDB.databases()).map((d) => d.name);
    expect(names).toContain(accountDbName(USER.id));
  });

  it('第一次来、服务器连不上：停在登录页，并说明连不上', async () => {
    const { account, api } = newAccount();
    api.session.mockRejectedValue(new NetworkError());
    await account.restore();
    expect(account.status).toBe('signed-out');
    expect(account.ready).toBe(false);
    expect(account.serverUnreachable).toBe(true);
  });

  it('以前在这台设备上登录过、现在断网：离线继续，用的是本机缓存的账号', async () => {
    writeLocal(LS_ACCOUNT, JSON.stringify({ userId: USER.id, username: 'alice' }));
    const { account, game, api } = newAccount();
    api.session.mockRejectedValue(new NetworkError());
    await account.restore();
    expect(account.status).toBe('offline');
    expect(account.ready).toBe(true);
    expect(account.canSync).toBe(false);
    expect(account.user?.id).toBe(USER.id);
    expect(game.repo?.kind).toBe('idb');
  });

  it('服务器说会话没了（被接管或过期）：进入「登录失效」，不自动抢回账号', async () => {
    writeLocal(LS_ACCOUNT, JSON.stringify({ userId: USER.id, username: 'alice' }));
    const { account, api } = newAccount();
    api.session.mockResolvedValue({ session: null, revoked: true });
    await account.restore();
    expect(account.status).toBe('revoked');
    expect(account.canSync).toBe(false);
    expect(account.serverUnreachable).toBe(false);
  });

  it('没有本机账号、服务器说没登录：登录页', async () => {
    const { account, api } = newAccount();
    api.session.mockResolvedValue({ session: null, revoked: false });
    await account.restore();
    expect(account.status).toBe('signed-out');
    expect(account.serverUnreachable).toBe(false);
  });
});

describe('账号：登录、接管、注册、退出', () => {
  it('别的设备在线：只返回接管确认，不直接登录', async () => {
    const { account, api } = newAccount();
    api.login.mockResolvedValue({ status: 'takeover_required', takeoverToken: 'tok', otherDeviceLastSeenAt: null });
    await expect(account.signIn('alice', 'pw', false)).resolves.toEqual({ status: 'takeover', takeoverToken: 'tok', otherDeviceLastSeenAt: null });
    expect(account.status).toBe('loading');
  });

  it('登录成功 / 确认接管 / 注册成功：都是在线状态', async () => {
    const a = newAccount();
    a.api.login.mockResolvedValue({ status: 'ok', session: SESSION });
    await expect(a.account.signIn('alice', 'pw', true)).resolves.toEqual({ status: 'ok' });
    expect(a.account.status).toBe('online');

    const b = newAccount();
    b.api.takeover.mockResolvedValue({ status: 'ok', session: SESSION });
    await b.account.takeover('tok', false);
    expect(b.account.status).toBe('online');

    const c = newAccount();
    c.api.register.mockResolvedValue({ session: SESSION });
    await c.account.register('alice', 'pw', 'invite');
    expect(c.account.status).toBe('online');
    expect(c.api.register).toHaveBeenCalledWith({ username: 'alice', password: 'pw', inviteCode: 'invite' });
  });

  it('退出登录：清掉本机记的账号和「上次玩的角色」，回到登录页', async () => {
    const { account, game, api } = newAccount();
    api.session.mockResolvedValue({ session: SESSION });
    await account.restore();
    writeLocal(LS_CURRENT_PROFILE, profilePointer(USER.id, 'c1'));
    api.logout.mockResolvedValue(undefined);
    await account.signOut();
    expect(account.status).toBe('signed-out');
    expect(account.user).toBeNull();
    expect(readLocal(LS_ACCOUNT)).toBeNull();
    expect(readLocal(LS_CURRENT_PROFILE)).toBeNull();
    expect(game.save).toBeNull();
  });

  it('断网时不能退出：抛出 NetworkError，本机记的账号不变', async () => {
    const { account, api } = newAccount();
    api.session.mockResolvedValue({ session: SESSION });
    await account.restore();
    api.logout.mockRejectedValue(new NetworkError());
    await expect(account.signOut()).rejects.toBeInstanceOf(NetworkError);
    expect(account.status).toBe('online');
    expect(readLocal(LS_ACCOUNT)).not.toBeNull();
  });
});

describe('账号：运行中重新确认会话', () => {
  it('会话被接管 → 失效；恢复联网 → 重新在线；服务器出错 → 离线', async () => {
    const { account, api } = newAccount();
    api.session.mockResolvedValue({ session: SESSION });
    await account.restore();

    api.session.mockResolvedValueOnce({ session: null, revoked: true });
    expect(await account.checkSession()).toBe(false);
    expect(account.status).toBe('revoked');

    api.session.mockResolvedValueOnce({ session: SESSION });
    expect(await account.checkSession()).toBe(true);
    expect(account.status).toBe('online');

    api.session.mockRejectedValueOnce(new NetworkError());
    expect(await account.checkSession()).toBe(false);
    expect(account.status).toBe('offline');
    expect(account.serverUnreachable).toBe(true);
  });
});

describe('「上次玩的角色」按账号隔离', () => {
  it('只认当前账号的指针；别的账号、没登录、坏数据都返回 null', () => {
    writeLocal(LS_CURRENT_PROFILE, profilePointer('u1', 'c1'));
    expect(readProfilePointer('u1')).toBe('c1');
    expect(readProfilePointer('u2')).toBeNull();
    expect(readProfilePointer(null)).toBeNull();
    writeLocal(LS_CURRENT_PROFILE, 'c1');
    expect(readProfilePointer('u1')).toBeNull();
    writeLocal(LS_CURRENT_PROFILE, null);
    expect(readProfilePointer('u1')).toBeNull();
  });
});
