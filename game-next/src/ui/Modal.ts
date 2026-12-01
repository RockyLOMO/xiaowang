/**
 * 统一的弹窗（docs/9 §10.3、§11.2）。
 * - 同时只处理最上面一个：打开时世界输入暂停、背景不可聚焦；关闭后焦点回到原来的位置。
 * - 焦点陷阱：Tab 只在弹窗里循环；Esc 关闭（允许关闭的弹窗）；右上角有关闭按钮。
 */
import { button, el, iconButton, show } from './dom';

export interface ModalOptions {
  title?: string;
  /** 右上角有关闭按钮、Esc 可以关。默认 true */
  closable?: boolean;
  className?: string;
  onClose?: () => void;
  /** 加到弹窗卡片上的额外样式类 */
  cardClass?: string;
}

const FOCUSABLE = 'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

export class Modal {
  readonly element: HTMLElement;
  readonly body: HTMLElement;
  private closed = false;

  constructor(
    private host: ModalHost,
    layer: HTMLElement,
    readonly options: ModalOptions,
  ) {
    const titleId = `xw-modal-title-${ModalHost.serial++}`;
    this.element = el('div', { class: `xw-modal${options.className ? ` ${options.className}` : ''}`, attrs: { role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': options.title ? titleId : undefined } });
    const card = el('div', { class: `xw-modal-card${options.cardClass ? ` ${options.cardClass}` : ''}`, attrs: { tabindex: '-1' } });
    if (options.title) {
      const head = el('header', { class: 'xw-modal-head' }, [el('h2', { id: titleId, class: 'xw-modal-title', text: options.title })]);
      if (options.closable !== false) head.append(iconButton('close', '关闭', () => this.close()));
      card.append(head);
    }
    this.body = el('div', { class: 'xw-modal-body' });
    card.append(this.body);
    this.element.append(card);
    this.element.addEventListener('keydown', (event) => this.onKeydown(event));
    layer.append(this.element);
  }

  get isClosed(): boolean {
    return this.closed;
  }

  /** 加一个操作按钮 */
  addButton(label: string, onClick: () => void, options: { primary?: boolean; autofocus?: boolean; testId?: string } = {}): HTMLButtonElement {
    const node = button(label, () => onClick(), { class: options.primary ? 'xw-btn-primary' : undefined, testId: options.testId });
    if (options.autofocus) node.setAttribute('autofocus', '');
    this.body.append(node);
    return node;
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    this.host.remove(this);
  }

  private onKeydown(event: KeyboardEvent): void {
    if (event.key === 'Escape' && this.options.closable !== false) {
      event.preventDefault();
      event.stopPropagation();
      this.close();
      return;
    }
    if (event.key !== 'Tab') return;
    const focusable = [...this.element.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((node) => node.offsetParent !== null);
    if (focusable.length === 0) {
      event.preventDefault();
      return;
    }
    const first = focusable[0]!;
    const last = focusable[focusable.length - 1]!;
    const active = document.activeElement;
    // 焦点已经在弹窗里：到头了就绕回另一端；不在弹窗里：拉回第一个
    if (event.shiftKey && (active === first || !this.element.contains(active))) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && (active === last || !this.element.contains(active))) {
      event.preventDefault();
      first.focus();
    }
  }
}

export class ModalHost {
  static serial = 0;
  private stack: Modal[] = [];
  private lastFocus: Element | null = null;

  constructor(
    private layer: HTMLElement,
    private onChange: (open: boolean) => void,
  ) {}

  get isOpen(): boolean {
    return this.stack.length > 0;
  }

  get count(): number {
    return this.stack.length;
  }

  /** 打开一个弹窗。build 负责往 modal.body 里放内容 */
  open(build: (modal: Modal) => void, options: ModalOptions = {}): Modal {
    if (this.stack.length === 0) this.lastFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const modal = new Modal(this, this.layer, options);
    this.stack.push(modal);
    show(this.layer, true);
    build(modal);
    if (!modal.isClosed) {
      // 焦点进弹窗：优先 build 指定的按钮，否则第一个可聚焦的元素，再否则弹窗卡片本身
      const target = modal.element.querySelector<HTMLElement>('[autofocus]') ?? modal.element.querySelector<HTMLElement>(FOCUSABLE) ?? modal.element.querySelector<HTMLElement>('.xw-modal-card');
      target?.focus({ preventScroll: true });
      this.onChange(true);
    }
    return modal;
  }

  /** 由 Modal 调用 */
  remove(modal: Modal): void {
    const index = this.stack.indexOf(modal);
    if (index < 0) return;
    this.stack.splice(index, 1);
    modal.element.remove();
    modal.options.onClose?.();
    if (this.stack.length > 0) {
      const top = this.stack[this.stack.length - 1]!;
      top.element.querySelector<HTMLElement>('[autofocus], .xw-modal-card')?.focus({ preventScroll: true });
      return;
    }
    show(this.layer, false);
    // 焦点回到打开之前的位置；那个元素已经不在页面上了就忽略
    if (this.lastFocus?.isConnected) (this.lastFocus as HTMLElement).focus?.({ preventScroll: true });
    this.lastFocus = null;
    this.onChange(false);
  }

  /** 关闭全部（切换角色、场景重建时） */
  closeAll(): void {
    for (const modal of [...this.stack].reverse()) modal.close();
  }
}
