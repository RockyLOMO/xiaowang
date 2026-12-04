/**
 * 离线外壳（Service Worker）的注册：只在正式构建里启用，并且要等它真正接管页面才算「可以离线重开」。
 * 开发服务器没有 sw.js（也不该有，否则会挡住热更新）；不支持 Service Worker、不是安全上下文（HTTPS 或 localhost）
 * 或注册失败时返回 false，界面会说明这里不能离线重开。
 */
const env = (import.meta as unknown as { env?: Record<string, unknown> }).env;

/** 正式构建（vite build）才是 true；端到端测试直接加载源码时没有 import.meta.env，按 false 处理 */
export function isProductionBuild(): boolean {
  return env?.PROD === true;
}

export async function registerOfflineShell(base: string, timeoutMs = 8000): Promise<boolean> {
  if (!isProductionBuild() || typeof navigator === 'undefined' || !('serviceWorker' in navigator) || !window.isSecureContext) return false;
  try {
    await navigator.serviceWorker.register(new URL('sw.js', base).href, { scope: base });
    if (navigator.serviceWorker.controller) return true;
    // 第一次安装：等它接管页面（clients.claim）
    await navigator.serviceWorker.ready;
    return await new Promise<boolean>((resolve) => {
      const done = (value: boolean) => { window.clearTimeout(timer); resolve(value); };
      const timer = window.setTimeout(() => done(false), timeoutMs);
      navigator.serviceWorker.addEventListener('controllerchange', () => done(true), { once: true });
      if (navigator.serviceWorker.controller) done(true);
    });
  } catch {
    return false;
  }
}
