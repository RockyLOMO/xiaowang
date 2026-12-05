import { h } from './dom';
import type { LoaderProgress } from './preload';

export function downloadStatus() {
  const summary = h('summary', null, '下载资源中');
  const percent = h('span', null, '0%');
  const bar = h('progress', { max: 100, value: 0, 'aria-label': '资源下载进度' }) as HTMLProgressElement;
  const retry = h('button', { type: 'button', class: 'candy-btn btn-cream', hidden: true }, '重试下载');
  const panel = h('details', { class: 'resource-download', hidden: true }, summary, h('div', { class: 'resource-download-body' }, bar, percent, retry)) as HTMLDetailsElement;
  document.body.appendChild(panel);

  return {
    update(progress: LoaderProgress): void {
      if (!progress.total) return;
      const ratio = progress.bytesTotal ? progress.bytesDone / progress.bytesTotal : progress.done / progress.total;
      const value = Math.min(progress.failed ? 99 : 100, Math.round(ratio * 100));
      if (bar.value !== value) {
        bar.value = value;
        percent.textContent = `${value}%`;
      }
      if (panel.hidden || !retry.hidden) {
        summary.textContent = '下载资源中';
        retry.hidden = true;
        panel.hidden = false;
      }
    },
    fail(onRetry: () => void): void {
      summary.textContent = '部分资源下载失败';
      retry.hidden = false;
      retry.onclick = onRetry;
    },
    hide(): void {
      panel.hidden = true;
      panel.open = false;
    },
  };
}
