/**
 * 建页面用的小工具（都是 DOM 操作，纯给界面用，不含规则）。
 */

/** 建一个元素并挂到 parent 下面；text 给了就当文字内容（用 textContent，不当 HTML 解析） */
export function make<K extends keyof HTMLElementTagNameMap>(tag: K, className: string, parent?: HTMLElement, text?: string): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  node.className = className;
  if (text !== undefined) node.textContent = text;
  parent?.appendChild(node);
  return node;
}

/** 建一张图：不能被拖走，默认没有替代文字（装饰图；有意义的图把 alt 写出来） */
export function picture(className: string, src: string, parent?: HTMLElement, alt = ''): HTMLImageElement {
  const node = make('img', className, parent);
  node.alt = alt;
  node.draggable = false;
  node.decoding = 'async';
  node.src = src;
  return node;
}

/** 页面内的链接（走 hash 路由，不整页刷新） */
export function link(className: string, text: string, hash: string, parent?: HTMLElement): HTMLAnchorElement {
  const node = make('a', className, parent, text);
  node.href = hash;
  return node;
}

/**
 * 嵌一个「只有画面」的预览：iframe 里是 1:1 的真实画面，外面用 CSS 缩放到父容器的宽度。
 * 宽度跟着父容器变（ResizeObserver），所以窗口大小变了也不会溢出。
 */
export function embedPreview(hash: string, width: number, height: number, parent?: HTMLElement, options: { interactive?: boolean; maxWidth?: number } = {}): HTMLElement {
  const box = make('div', `embed-box${options.interactive ? ' is-interactive' : ''}`, parent);
  const frame = make('div', 'embed', box);
  const iframe = make('iframe', 'embed-frame', frame);
  iframe.src = hash;
  iframe.title = '关键画面预览';
  iframe.tabIndex = options.interactive ? 0 : -1;
  const fit = (): void => {
    const room = (box.parentElement?.clientWidth ?? width) - 2;
    const shown = Math.max(200, Math.min(options.maxWidth ?? Infinity, room, width));
    const scale = shown / width;
    frame.style.width = `${width}px`;
    frame.style.height = `${height}px`;
    frame.style.transform = `scale(${scale})`;
    box.style.width = `${shown}px`;
    box.style.height = `${height * scale}px`;
  };
  const observer = new ResizeObserver(fit);
  if (box.parentElement) observer.observe(box.parentElement);
  fit();
  box.dataset.dispose = '';
  cleanup.set(box, () => observer.disconnect());
  return box;
}

/** 页面卸载时要收掉的观察器，按元素记着 */
const cleanup = new WeakMap<Element, () => void>();
export const releaseEmbeds = (root: Element): void => {
  for (const node of root.querySelectorAll('.embed-box')) cleanup.get(node)?.();
};

export const px = (n: number): string => `${n}px`;

/** 一组分段按钮（单选）。返回更新选中项的函数 */
export function segment<T extends string>(parent: HTMLElement, label: string, items: ReadonlyArray<readonly [T, string]>, current: T, onPick: (value: T) => void): (value: T) => void {
  const wrap = make('div', 'seg-wrap', parent);
  make('span', 'seg-label', wrap, label);
  const group = make('div', 'seg', wrap);
  group.setAttribute('role', 'group');
  group.setAttribute('aria-label', label);
  const buttons = new Map<T, HTMLButtonElement>();
  for (const [value, text] of items) {
    const button = make('button', '', group, text);
    button.type = 'button';
    button.addEventListener('click', () => onPick(value));
    buttons.set(value, button);
  }
  const select = (value: T): void => {
    for (const [key, button] of buttons) button.setAttribute('aria-pressed', key === value ? 'true' : 'false');
  };
  select(current);
  return select;
}
