/**
 * 「有新版本」提示条：页面底部的非阻塞提示。家长点「刷新」时才让新版本接管并重新加载；
 * 不点就一直用旧版本玩（新版已经在后台装好、等着）。
 */
import { h } from './dom';

/** 让等待中的新版本立刻接管，然后重新加载页面（这样导航请求由新版本处理，拿到新的 index.html） */
async function reloadIntoNewVersion(): Promise<void> {
  try {
    const registration = await navigator.serviceWorker?.getRegistration();
    const waiting = registration?.waiting;
    if (waiting) {
      await new Promise<void>((resolve) => {
        navigator.serviceWorker.addEventListener('controllerchange', () => resolve(), { once: true });
        waiting.postMessage({ type: 'SKIP_WAITING' });
        window.setTimeout(resolve, 3000);
      });
    }
  } catch {
    /* 拿不到注册信息：直接刷新 */
  }
  window.location.reload();
}

export function showUpdatePill(): void {
  if (document.getElementById('update-pill')) return;
  const pill = h(
    'div',
    { id: 'update-pill', class: 'update-pill', role: 'status' },
    h('span', null, '✨ 游戏有新版本，刷新后更新'),
    h('button', { type: 'button', class: 'candy-btn btn-pink', onclick: () => void reloadIntoNewVersion() }, '刷新'),
    h('button', { type: 'button', class: 'candy-btn btn-cream', onclick: () => pill.remove() }, '稍后'),
  );
  document.body.appendChild(pill);
}
