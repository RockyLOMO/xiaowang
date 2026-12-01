/**
 * 加载遮罩：加载资源时盖在最上面（原来的场景保持可见），失败时给出重试。
 */
import { button, el, emojiSafe, show } from './dom';

export class LoadingOverlay {
  readonly element: HTMLElement;
  private readonly card: HTMLElement;
  private readonly status: HTMLElement;
  private readonly bar: HTMLElement;
  private readonly actions: HTMLElement;

  constructor(parent: HTMLElement) {
    this.element = el('div', { class: 'xw-loading', attrs: { role: 'status', 'aria-live': 'polite' } });
    this.card = el('div', { class: 'xw-loading-card' });
    const spinner = el('div', { class: 'xw-spinner', attrs: { 'aria-hidden': 'true' } });
    this.status = el('p', { class: 'xw-loading-status', text: '正在准备…' });
    const track = el('div', { class: 'xw-loading-track' });
    this.bar = el('div', { class: 'xw-loading-bar' });
    track.append(this.bar);
    this.actions = el('div', { class: 'xw-loading-actions' });
    this.card.append(spinner, this.status, track, this.actions);
    this.element.append(this.card);
    this.element.hidden = true;
    parent.append(this.element);
  }

  get visible(): boolean {
    return !this.element.hidden;
  }

  show(message = '正在准备…'): void {
    this.status.textContent = message;
    this.bar.style.width = '4%';
    this.actions.replaceChildren();
    show(this.element, true);
  }

  progress(value: number): void {
    if (this.element.hidden) this.show();
    this.bar.style.width = `${Math.round(4 + Math.max(0, Math.min(1, value)) * 96)}%`;
  }

  /** 加载失败：保留在原地，给出原因和重试按钮 */
  fail(failed: readonly string[], onRetry: () => void, onCancel?: () => void): void {
    this.status.textContent = emojiSafe(`有一块内容没加载出来（${failed.join('、')}）。检查一下网络，再试一次就好。`);
    this.actions.replaceChildren();
    this.actions.append(button('再试一次', onRetry, { primary: true, testId: 'loading-retry' }));
    if (onCancel) this.actions.append(button('先不去了', onCancel, { testId: 'loading-cancel' }));
  }

  hide(): void {
    this.actions.replaceChildren();
    show(this.element, false);
  }
}
