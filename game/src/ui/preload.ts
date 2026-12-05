/**
 * 资源加载器：预加载当前游玩要用到的文件（选中声音包的全部音频、清单里其他有路径的素材）。
 *
 * - 任务按 URL 去重，同一个地址正在请求时共用一个 Promise；并发固定（默认 6，低配设备 3）；
 * - 每个文件有超时（默认 15 秒）和有限重试（默认 2 次，带退避）；失败按原因分类记录；
 * - 进度优先按字节数（清单里有 bytes），未知体积的按完成的任务数；重试不重复计数；
 * - 浏览器支持 Cache Storage 时，下载的响应按「地址 + 版本」存进本游戏自己的缓存：
 *   之后播放音频直接读缓存（clipUrl 返回 object URL），热启动不再联网；内容或生成参数变了（版本变了）才会重新下载；
 * - 不支持 Cache Storage（或配额不足）时退化成普通 fetch 预热，播放时仍走原来的地址；
 * - 取消：外部 signal 触发后不再发起新请求，正在进行的请求被中止，结果里 cancelled = true。
 *
 * 不做的事：不解码音频、不把整个声包留在 JS 内存里、不申请 Service Worker。
 */

export interface LoadTask {
  /** 相对部署根目录的路径，例如 assets/audio/voice/cori-bright/apple.mp3 */
  path: string;
  /** 已知字节数（清单里的 bytes）；未知时传 0 */
  bytes: number;
  /** 资源版本：内容或生成参数变了才换（语音片段用文本哈希 + 生成签名，其他素材用清单版本） */
  version: string;
  kind: 'voice' | 'file';
}

export interface LoaderProgress {
  total: number;
  done: number;
  failed: number;
  bytesTotal: number;
  bytesDone: number;
}

export type FailureReason = 'http' | 'network' | 'timeout' | 'cache';
export interface LoadFailure {
  path: string;
  reason: FailureReason;
  status?: number;
}

export interface LoadResult {
  failures: LoadFailure[];
  cancelled: boolean;
  /** 命中缓存、没有联网的任务数 */
  cached: number;
  /** 实际下载的任务数 */
  fetched: number;
}

export interface LoaderOptions {
  /** 部署根目录（以 / 结尾的绝对地址） */
  base: string;
  concurrency?: number;
  timeoutMs?: number;
  retries?: number;
  /** 注入便于单测；默认用全局 fetch */
  fetchImpl?: typeof fetch;
  /** 注入便于单测；默认用全局 caches，没有（或不可用）就是 null */
  cacheStorage?: CacheStorage | null;
  cacheName?: string;
}

const DEFAULT_CACHE = 'dreamtown-assets-v1';

function defaultCacheStorage(): CacheStorage | null {
  try {
    if (typeof caches !== 'undefined' && caches) return caches;
  } catch {
    // 不安全上下文里访问 caches 会抛错：按不支持处理
  }
  return null;
}

export class ResourceLoader {
  private readonly base: string;
  private readonly concurrency: number;
  private readonly timeoutMs: number;
  private readonly retries: number;
  private readonly fetchImpl: typeof fetch;
  private readonly storage: CacheStorage | null;
  private readonly cacheName: string;
  private readonly cachePromise: Promise<Cache | null>;
  private readonly objectUrls = new Set<string>();
  /** 写入缓存失败（配额不足等）之后不再用缓存：预加载退化成普通 fetch，播放走原地址 */
  private cacheFailed = false;

  constructor(options: LoaderOptions) {
    this.base = options.base;
    const cores = typeof navigator !== 'undefined' ? navigator.hardwareConcurrency || 4 : 4;
    // 下载和账号 / 存档接口同一个源：留两条连接给接口，不把 6 条全占满
    this.concurrency = Math.max(1, options.concurrency ?? (cores <= 4 ? 3 : 4));
    this.timeoutMs = options.timeoutMs ?? 15_000;
    this.retries = Math.max(0, options.retries ?? 2);
    this.fetchImpl = options.fetchImpl ?? ((...args) => fetch(...args));
    this.storage = options.cacheStorage === undefined ? defaultCacheStorage() : options.cacheStorage;
    this.cacheName = options.cacheName ?? DEFAULT_CACHE;
    this.cachePromise = this.storage ? this.storage.open(this.cacheName).catch(() => null) : Promise.resolve(null);
  }

  /** 缓存实际能不能用：cache-storage = 读写缓存；none = 退化成普通预加载 */
  get cacheKind(): 'cache-storage' | 'none' {
    return this.storage && !this.cacheFailed ? 'cache-storage' : 'none';
  }

  /** 缓存键：地址 + 版本。同一个文件内容变了（版本变了）就是另一个键，旧键由 prune 清理 */
  keyOf(path: string, version: string): string {
    return `${new URL(path, this.base).href}?v=${encodeURIComponent(version)}`;
  }

  async load(tasks: LoadTask[], onProgress?: (progress: LoaderProgress) => void, signal?: AbortSignal): Promise<LoadResult> {
    const unique = new Map<string, LoadTask>();
    for (const task of tasks) if (!unique.has(task.path)) unique.set(task.path, task);
    const list = [...unique.values()];
    const progress: LoaderProgress = { total: list.length, done: 0, failed: 0, bytesTotal: list.reduce((sum, task) => sum + task.bytes, 0), bytesDone: 0 };
    const report = () => onProgress?.({ ...progress });
    report();

    const failures: LoadFailure[] = [];
    let cached = 0;
    let fetched = 0;
    let cancelled = false;
    let next = 0;
    const cache = await this.cachePromise;

    const worker = async (): Promise<void> => {
      while (next < list.length) {
        if (signal?.aborted) { cancelled = true; return; }
        const task = list[next++];
        const key = this.keyOf(task.path, task.version);
        try {
          const hit = cache && !this.cacheFailed ? await cache.match(key).catch(() => undefined) : undefined;
          if (hit) {
            cached += 1;
          } else {
            const response = await this.fetchWithRetry(task.path, signal);
            if (cache && !this.cacheFailed) {
              try {
                // put 会把响应体读进缓存；之后这个响应不再需要
                await cache.put(key, response);
              } catch {
                // 配额不足等：之后不再用缓存
                this.cacheFailed = true;
                try { await response.body?.cancel(); } catch { /* 已经被 put 读掉或锁定 */ }
              }
            } else {
              await response.arrayBuffer();
            }
            fetched += 1;
          }
          progress.done += 1;
          progress.bytesDone += task.bytes;
        } catch (error) {
          if (signal?.aborted) { cancelled = true; return; }
          progress.failed += 1;
          failures.push({ path: task.path, ...classify(error) });
        }
        report();
      }
    };

    await Promise.all(Array.from({ length: Math.min(this.concurrency, list.length) }, worker));
    return { failures, cancelled, cached, fetched };
  }

  /**
   * 播放用：这段音频已经在缓存里就返回它的 object URL（用完调用 release 回收），否则返回 null，由调用方直接用原地址。
   */
  async clipUrl(path: string, version: string): Promise<string | null> {
    const cache = this.cacheFailed ? null : await this.cachePromise;
    if (!cache || typeof URL.createObjectURL !== 'function') return null;
    try {
      const hit = await cache.match(this.keyOf(path, version));
      if (!hit) return null;
      const url = URL.createObjectURL(await hit.blob());
      this.objectUrls.add(url);
      return url;
    } catch {
      return null;
    }
  }

  release(url: string): void {
    if (!this.objectUrls.delete(url)) return;
    try { URL.revokeObjectURL(url); } catch { /* 已经失效 */ }
  }

  /** 清理本游戏缓存里已经不在 keep 里的键（只动自己的缓存名，不碰别的应用）；返回删掉的数量 */
  async prune(keep: Set<string>): Promise<number> {
    const cache = await this.cachePromise;
    if (!cache || this.cacheFailed) return 0;
    let removed = 0;
    try {
      for (const request of await cache.keys()) {
        if (keep.has(request.url)) continue;
        if (await cache.delete(request.url)) removed += 1;
      }
    } catch {
      return removed;
    }
    return removed;
  }

  private async fetchWithRetry(path: string, signal?: AbortSignal): Promise<Response> {
    let lastError: unknown;
    for (let attempt = 0; attempt <= this.retries; attempt++) {
      if (signal?.aborted) throw new DOMException('aborted', 'AbortError');
      if (attempt > 0) await delay(300 * 3 ** (attempt - 1), signal);
      const controller = new AbortController();
      let timedOut = false;
      const onAbort = () => controller.abort();
      signal?.addEventListener('abort', onAbort, { once: true });
      const timer = setTimeout(() => { timedOut = true; controller.abort(); }, this.timeoutMs);
      try {
        const response = await this.fetchImpl(new URL(path, this.base).href, { signal: controller.signal, cache: 'reload' });
        if (!response.ok) throw new HttpError(response.status);
        return response;
      } catch (error) {
        lastError = timedOut ? new TimeoutError() : error;
        if (signal?.aborted) throw error;
        // 4xx（除了超时和限流）重试也没用，直接失败
        if (error instanceof HttpError && error.status >= 400 && error.status < 500 && error.status !== 408 && error.status !== 429) throw error;
      } finally {
        clearTimeout(timer);
        signal?.removeEventListener('abort', onAbort);
      }
    }
    throw lastError;
  }
}

class HttpError extends Error {
  constructor(readonly status: number) {
    super(`HTTP ${status}`);
    this.name = 'HttpError';
  }
}
class TimeoutError extends Error {
  constructor() {
    super('timeout');
    this.name = 'TimeoutError';
  }
}

function classify(error: unknown): { reason: FailureReason; status?: number } {
  if (error instanceof HttpError) return { reason: 'http', status: error.status };
  if (error instanceof TimeoutError || (error instanceof DOMException && error.name === 'TimeoutError')) return { reason: 'timeout' };
  if (error instanceof DOMException && error.name === 'QuotaExceededError') return { reason: 'cache' };
  return { reason: 'network' };
}

function delay(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => { signal?.removeEventListener('abort', onAbort); resolve(); }, ms);
    const onAbort = () => { clearTimeout(timer); reject(new DOMException('aborted', 'AbortError')); };
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}
