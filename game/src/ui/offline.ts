/**
 * 离线外壳（Service Worker）的注册和版本更新：只在正式构建里启用，并且要等它真正接管页面才算「可以离线重开」。
 * 开发服务器没有 sw.js（也不该有，否则会挡住热更新）；不支持 Service Worker、不是安全上下文（HTTPS 或 localhost）
 * 或注册失败时 ready 为 false，界面会说明这里不能离线重开。
 *
 * 更新：新版本由浏览器在后台整套装好（预缓存）后进入等待，不打断正在游玩的页面；
 * 页面发现后提示「有新版本」（showUpdatePill），刷新之后才切换过去。
 */
const env = (import.meta as unknown as { env?: Record<string, unknown> }).env;
const CHECK_INTERVAL_MS = 10 * 60_000;

export interface OfflineShell {
  /** SW 已经接管页面：断网也能重新打开 */
  ready: boolean;
  /** 有新版本装好并在等待：刷新页面后生效 */
  onUpdate: (callback: () => void) => void;
  /** 主动检查有没有新版本（回到前台时调用；十分钟内不重复查） */
  check: () => void;
}

/** 正式构建（vite build）才是 true；端到端测试直接加载源码时没有 import.meta.env，按 false 处理 */
export function isProductionBuild(): boolean {
  return env?.PROD === true;
}

export async function registerOfflineShell(base: string, timeoutMs = 8000): Promise<OfflineShell> {
  const listeners = new Set<() => void>();
  let waiting = false;
  let registration: ServiceWorkerRegistration | null = null;
  let lastCheck = 0;
  const notify = () => {
    waiting = true;
    for (const listener of [...listeners]) listener();
  };
  const shell: OfflineShell = {
    ready: false,
    onUpdate: (callback) => {
      listeners.add(callback);
      if (waiting) callback();
    },
    check: () => {
      if (!registration || Date.now() - lastCheck < CHECK_INTERVAL_MS) return;
      lastCheck = Date.now();
      void registration.update().catch(() => undefined);
    },
  };  if (!isProductionBuild() || typeof navigator === 'undefined' || !('serviceWorker' in navigator) || !window.isSecureContext) return shell;
  try {
    registration = await navigator.serviceWorker.register(new URL('sw.js', base).href, { scope: base });
    const track = (worker: ServiceWorker | null): void => {
      if (!worker) return;
      const installed = () => {
        // 已经有旧版本在管着页面时又装好了一个：这是更新，不是首次安装
        if (worker.state === 'installed' && navigator.serviceWorker.controller) notify();
      };
      installed();
      worker.addEventListener('statechange', installed);
    };
    if (registration.waiting) notify();
    registration.addEventListener('updatefound', () => track(registration?.installing ?? null));
    track(registration.installing);

    if (navigator.serviceWorker.controller) {
      shell.ready = true;
      return shell;
    }
    // 第一次安装：等它接管页面（activate 里的 clients.claim）。
    // 预缓存装不上（某个文件被拦、配额不够）时 ready 永远不会来：不能卡住启动，按「不能离线重开」处理
    const becameActive = await Promise.race([
      navigator.serviceWorker.ready.then(() => true),
      new Promise<false>((resolve) => window.setTimeout(() => resolve(false), timeoutMs)),
    ]);
    if (!becameActive) return shell;
    shell.ready = await new Promise<boolean>((resolve) => {
      const done = (value: boolean) => {
        window.clearTimeout(timer);
        resolve(value);
      };
      const timer = window.setTimeout(() => done(false), timeoutMs);
      navigator.serviceWorker.addEventListener('controllerchange', () => done(true), { once: true });
      if (navigator.serviceWorker.controller) done(true);
    });
    return shell;
  } catch {
    return shell;
  }
}
