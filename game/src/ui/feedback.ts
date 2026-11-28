/**
 * 弹窗、轻提示、粒子特效。
 */
import { Child, h, mount } from './dom';

export type ToastKind = 'info' | 'gentle' | 'success';

let toastTimer: number | null = null;
export function toast(message: string, kind: ToastKind = 'info', ms = 2400): void {
  const el = document.getElementById('toast');
  if (!el) return;
  el.textContent = message;
  el.setAttribute('class', `toast-pill show toast-${kind}`);
  if (toastTimer !== null) window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => {
    el.classList.remove('show');
    toastTimer = null;
  }, ms);
}

// ───────────────────── 弹窗 ─────────────────────
export type ButtonVariant = 'pink' | 'purple' | 'gold' | 'mint' | 'cream';
export interface ModalAction {
  label: string;
  variant?: ButtonVariant;
  onClick?: () => void;
  /** 点击后保持弹窗打开 */
  keepOpen?: boolean;
}
export interface ModalOptions {
  title?: string;
  content: Child | Child[];
  actions?: ModalAction[];
  closable?: boolean;
  onClose?: () => void;
  className?: string;
}
export interface ModalHandle {
  el: HTMLElement;
  body: HTMLElement;
  setActions: (actions: ModalAction[]) => void;
  close: () => void;
}

const stack: ModalHandle[] = [];
const changeListeners = new Set<() => void>();

export function hasOpenModal(): boolean {
  return stack.length > 0;
}
export function onModalChange(fn: () => void): () => void {
  changeListeners.add(fn);
  return () => changeListeners.delete(fn);
}

export function candyBtn(label: string, variant: ButtonVariant = 'cream', onClick?: (event: MouseEvent) => void, extra: PropsLike = {}): HTMLButtonElement {
  const { class: extraClass, ...rest } = extra;
  const classes = ['candy-btn', `btn-${variant}`, ...(typeof extraClass === 'string' ? extraClass.split(/\s+/) : [])].filter(Boolean).join(' ');
  const el = h('button', { type: 'button', ...rest, class: classes, onclick: onClick }, label) as HTMLButtonElement;
  return el;
}
type PropsLike = Record<string, unknown>;

export function openModal(opts: ModalOptions): ModalHandle {
  const backdrop = document.createElement('div');
  backdrop.className = 'modal-backdrop open';
  const actions: ModalAction[] = opts.actions ? [...opts.actions] : [];
  const handle: ModalHandle = {
    el: backdrop,
    body: undefined as unknown as HTMLElement,
    setActions: (next) => {
      actions.length = 0;
      actions.push(...next);
      renderActions();
    },
    close: () => closeModal(handle),
  };
  const box = h(`div`, { class: `modal-box ${opts.className ?? ''}`, role: 'dialog', 'aria-modal': 'true', 'aria-label': opts.title ?? '对话框' });
  const header = h('div', { class: 'modal-header' },
    h('div', { class: 'modal-title' }, opts.title ?? ''),
    opts.closable === false ? null : h('button', { type: 'button', class: 'icon-pill-btn', 'aria-label': '关闭', onclick: () => handle.close() }, '✕ 关闭'),
  );
  const body = h('div', { class: 'modal-body' });
  mount(body, ...(Array.isArray(opts.content) ? opts.content : [opts.content]));
  const footer = h('div', { class: 'modal-actions' });
  const renderActions = () => {
    mount(footer);
    for (const a of actions) {
      footer.appendChild(
        candyBtn(a.label, a.variant ?? 'cream', () => {
          a.onClick?.();
          if (!a.keepOpen) handle.close();
        }),
      );
    }
  };
  renderActions();
  handle.body = body;
  mount(box, header, body, footer);
  backdrop.appendChild(box);
  backdrop.addEventListener('pointerdown', (e) => {
    if (e.target === backdrop && opts.closable !== false) handle.close();
  });
  const root = document.getElementById('modal-root');
  root?.appendChild(backdrop);
  const prevFocus = document.activeElement as HTMLElement | null;
  stack.push(handle);
  changeListeners.forEach((fn) => fn());
  window.setTimeout(() => {
    const first = box.querySelector<HTMLElement>('.modal-actions button, button, input, [tabindex="0"]');
    first?.focus({ preventScroll: true });
  }, 30);
  const onKey = (e: KeyboardEvent) => {
    if (stack[stack.length - 1] !== handle) return;
    if (e.key === 'Escape' && opts.closable !== false) {
      e.preventDefault();
      handle.close();
    } else if (e.key === 'Tab') {
      // 焦点留在弹窗里
      const focusable = [...box.querySelectorAll<HTMLElement>('button, input, select, [tabindex="0"]')].filter((n) => !n.hasAttribute('disabled'));
      if (!focusable.length) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    }
  };
  document.addEventListener('keydown', onKey);
  (backdrop as HTMLElement & { _cleanup?: () => void })._cleanup = () => {
    document.removeEventListener('keydown', onKey);
    opts.onClose?.();
    prevFocus?.focus?.({ preventScroll: true });
  };
  return handle;
}

export function closeModal(handle?: ModalHandle): void {
  const target = handle ?? stack[stack.length - 1];
  if (!target || !stack.includes(target)) return;
  stack.splice(stack.indexOf(target), 1);
  (target.el as HTMLElement & { _cleanup?: () => void })._cleanup?.();
  target.el.remove();
  changeListeners.forEach((fn) => fn());
}

export function closeAllModals(): void {
  while (stack.length) closeModal(stack[stack.length - 1]);
}

// ───────────────────── 粒子特效 ─────────────────────
const DEFAULT_SYMBOLS = ['✨', '⭐️', '💖', '🌸', '🌟'];

const systemReducedMotion = (): boolean =>
  typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/** 是否播放粒子特效：系统开了「减少动效」或家长在设置里关掉动效时都不播 */
export function motionOn(): boolean {
  return document.documentElement.dataset.motion !== 'off' && !systemReducedMotion();
}

/** 在某个元素（或页面坐标）周围绽开一圈星光 */
export function burst(target: Element | { x: number; y: number }, symbols: string[] = DEFAULT_SYMBOLS, count = 14): void {
  if (!motionOn()) return;
  const layer = document.getElementById('fx-layer');
  if (!layer) return;
  let x: number;
  let y: number;
  if (target instanceof Element) {
    const r = target.getBoundingClientRect();
    x = r.left + r.width / 2;
    y = r.top + r.height / 2;
  } else {
    x = target.x;
    y = target.y;
  }
  if (layer.childElementCount > 140) return; // 低端设备保护：太多了就不再加
  for (let i = 0; i < count; i++) {
    const p = document.createElement('div');
    p.className = 'fx-particle';
    p.textContent = symbols[i % symbols.length];
    const angle = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.4;
    const dist = 55 + Math.random() * 95;
    p.style.left = `${x}px`;
    p.style.top = `${y}px`;
    p.style.setProperty('--dx', `${Math.cos(angle) * dist}px`);
    p.style.setProperty('--dy', `${Math.sin(angle) * dist - 30}px`);
    p.style.setProperty('--rot', `${Math.random() * 140 - 70}deg`);
    layer.appendChild(p);
    window.setTimeout(() => p.remove(), 1150);
  }
}

export function celebrate(): void {
  if (!motionOn()) return;
  burst({ x: window.innerWidth * 0.5, y: window.innerHeight * 0.42 }, ['✨', '🎉', '⭐️', '💖', '👑', '🌸'], 24);
}
