import { describe, expect, it, vi } from 'vitest';
import { ApiClient, ApiError, NetworkError } from '../../src/auth/api';
import { CSRF_HEADER, CSRF_VALUE } from '../../../shared/protocol';

const json = (status: number, body: unknown): Response =>
  new Response(body === undefined ? null : JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

describe('接口客户端', () => {
  it('接口地址从部署根目录解析：站点根目录和子路径都对', () => {
    expect(new ApiClient('http://127.0.0.1:4179/').root).toBe('http://127.0.0.1:4179/api/v1/');
    expect(new ApiClient('http://127.0.0.1:4179/xiaowang/').root).toBe('http://127.0.0.1:4179/xiaowang/api/v1/');
  });

  it('写请求带安全标记、JSON 类型、同源 Cookie，并且不读缓存', async () => {
    const fetchImpl = vi.fn(async () => json(200, { status: 'ok', session: { user: { id: 'u1' } } }));
    const api = new ApiClient('http://x/xiaowang/', { fetchImpl: fetchImpl as unknown as typeof fetch });
    await api.login({ username: 'alice', password: 'secret password' });
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('http://x/xiaowang/api/v1/auth/login');
    expect(init.method).toBe('POST');
    expect(init.credentials).toBe('same-origin');
    expect(init.cache).toBe('no-store');
    expect((init.headers as Record<string, string>)[CSRF_HEADER]).toBe(CSRF_VALUE);
    expect((init.headers as Record<string, string>)['content-type']).toBe('application/json');
    expect(init.body).toBe(JSON.stringify({ username: 'alice', password: 'secret password' }));
  });

  it('读请求不带请求体，但同样带安全标记', async () => {
    const fetchImpl = vi.fn(async () => json(200, { saves: [] }));
    const api = new ApiClient('http://x/', { fetchImpl: fetchImpl as unknown as typeof fetch });
    await api.listSaves();
    const [, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(init.body).toBeUndefined();
    expect((init.headers as Record<string, string>)[CSRF_HEADER]).toBe(CSRF_VALUE);
  });

  it('服务端的错误变成 ApiError：带错误码、说明和附加信息', async () => {
    const api = new ApiClient('http://x/', {
      fetchImpl: (async () => json(409, { error: { code: 'SAVE_CONFLICT', message: '云端有更新的版本', details: { serverRevision: 7, deleted: false } } })) as unknown as typeof fetch,
    });
    const error = await api.putSave('c1', { requestId: 'r1', expectedServerRevision: 3, bundle: {} }).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({ code: 'SAVE_CONFLICT', status: 409, message: '云端有更新的版本', details: { serverRevision: 7, deleted: false } });
    expect((error as ApiError).isAuth).toBe(false);
    expect(new ApiError('SESSION_REVOKED', 401, 'x').isAuth).toBe(true);
    expect(new ApiError('AUTH_REQUIRED', 401, 'x').isAuth).toBe(true);
  });

  it('没有登录时 /auth/session 也是 200：session 为 null，revoked 说明是不是被接管的', async () => {
    const api = new ApiClient('http://x/', { fetchImpl: (async () => json(200, { session: null, revoked: true })) as unknown as typeof fetch });
    await expect(api.session()).resolves.toEqual({ session: null, revoked: true });
    const html = new ApiClient('http://x/', { fetchImpl: (async () => new Response('<html>502</html>', { status: 502 })) as unknown as typeof fetch });
    await expect(html.session()).rejects.toMatchObject({ code: 'TEMPORARY_UNAVAILABLE', status: 502 });
  });

  it('连不上服务器是 NetworkError；204 没有内容', async () => {
    const offline = new ApiClient('http://x/', { fetchImpl: (async () => { throw new TypeError('Failed to fetch'); }) as unknown as typeof fetch });
    await expect(offline.session()).rejects.toBeInstanceOf(NetworkError);
    const empty = new ApiClient('http://x/', { fetchImpl: (async () => new Response(null, { status: 204 })) as unknown as typeof fetch });
    await expect(empty.logout()).resolves.toBeUndefined();
  });

  it('超时按连不上处理', async () => {
    const slow = new ApiClient('http://x/', {
      timeoutMs: 20,
      fetchImpl: ((_url: string, init: RequestInit) =>
        new Promise((_resolve, reject) => {
          init.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')));
        })) as unknown as typeof fetch,
    });
    await expect(slow.session()).rejects.toBeInstanceOf(NetworkError);
  });

  it('照片：按 sha256 上传原始 PNG，取回时是 Blob', async () => {
    const fetchImpl = vi.fn(async (_url: string, init: RequestInit) =>
      init.method === 'PUT' ? json(201, { sha256: 'a'.repeat(64), bytes: 3 }) : new Response(new Blob([new Uint8Array([1, 2, 3])], { type: 'image/png' }), { status: 200 }),
    );
    const api = new ApiClient('http://x/', { fetchImpl: fetchImpl as unknown as typeof fetch });
    const blob = new Blob([new Uint8Array([1, 2, 3])], { type: 'image/png' });
    await expect(api.putPhoto('c1', 'a'.repeat(64), blob)).resolves.toEqual({ sha256: 'a'.repeat(64), bytes: 3 });
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe(`http://x/api/v1/saves/c1/photos/${'a'.repeat(64)}`);
    expect((init.headers as Record<string, string>)['content-type']).toBe('image/png');
    const back = await api.getPhoto('c1', 'a'.repeat(64));
    expect(back.size).toBe(3);
  });
});
