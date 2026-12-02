/**
 * 很小的动效工具：飞过去的副本、弹一下、晃一下、飘字。
 * 都用 Web Animations API，离开画面时取消；系统开了「减少动效」就改成瞬时完成。
 */

export interface Rect {
  left: number;
  top: number;
  width: number;
  height: number;
}

export const rectOf = (el: Element): Rect => {
  const r = el.getBoundingClientRect();
  return { left: r.left, top: r.top, width: r.width, height: r.height };
};
export const centerOf = (r: Rect): { x: number; y: number } => ({ x: r.left + r.width / 2, y: r.top + r.height / 2 });

/** 用户有没有要求减少动效 */
export const prefersReducedMotion = (): boolean => typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/** 实际用的时长：要求减少动效时一律 0 */
export const duration = (ms: number): number => (prefersReducedMotion() ? 0 : ms);

const EASE = 'cubic-bezier(0.3, 0.7, 0.3, 1)';

/** 取消一个元素上正在跑的动效（结束在初始状态由调用方负责恢复类名） */
export const cancelAnimations = (el: Element, animationName?: string): void => {
  for (const animation of el.getAnimations()) if (!animationName || animation.id === animationName) animation.cancel();
};

/**
 * 把 source 的一个副本从 from 飞到 to（都是屏幕坐标），到了以后删掉副本。
 * 副本挂在 parent（一个不接收指针事件的浮层）下面，不会挡住下面的放置区；画面卸载时把 parent 删掉就行。
 */
export function flyGhost(source: HTMLElement, from: Rect, to: Rect, ms: number, parent: HTMLElement = document.body, className = 'ghost'): Promise<void> {
  const ghost = source.cloneNode(true) as HTMLElement;
  ghost.removeAttribute('id');
  ghost.classList.remove('is-pressed', 'is-lifted', 'is-dragging', 'bowl-item');
  ghost.classList.add(className);
  // inset 要写在 left / top 前面：inset 是上右下左的简写，写在后面会把刚设的 left / top 重置成 auto
  Object.assign(ghost.style, { position: 'fixed', inset: 'auto', left: `${from.left}px`, top: `${from.top}px`, width: `${from.width}px`, height: `${from.height}px`, margin: '0', translate: 'none', pointerEvents: 'none' });
  parent.appendChild(ghost);
  const dx = to.left + to.width / 2 - (from.left + from.width / 2);
  const dy = to.top + to.height / 2 - (from.top + from.height / 2);
  const time = duration(ms);
  if (!time) {
    ghost.remove();
    return Promise.resolve();
  }
  const animation = ghost.animate(
    [
      { transform: 'translate(0, 0) scale(1)', opacity: 1 },
      { transform: `translate(${dx * 0.5}px, ${dy * 0.5 - 28}px) scale(1.08)`, opacity: 1, offset: 0.55 },
      { transform: `translate(${dx}px, ${dy}px) scale(${Math.min(1, to.width / from.width)})`, opacity: 0.9 },
    ],
    { duration: time, easing: EASE, fill: 'forwards' },
  );
  return animation.finished.catch(() => undefined).then(() => ghost.remove());
}
/** 弹一下（放大再回弹） */
export function pop(el: HTMLElement, ms = 360): void {
  const time = duration(ms);
  if (!time) return;
  cancelAnimations(el, 'pop');
  el.animate([{ scale: '1' }, { scale: '1.16', offset: 0.35 }, { scale: '0.95', offset: 0.7 }, { scale: '1' }], { duration: time, easing: EASE, id: 'pop' });
}

/** 左右晃一下（点错时的轻微反馈） */
export function wobble(el: HTMLElement, ms = 320): void {
  const time = duration(ms);
  if (!time) return;
  cancelAnimations(el, 'wobble');
  el.animate([{ rotate: '0deg' }, { rotate: '-7deg', offset: 0.2 }, { rotate: '6deg', offset: 0.45 }, { rotate: '-3deg', offset: 0.7 }, { rotate: '0deg' }], { duration: time, easing: EASE, id: 'wobble' });
}

/** 从某个位置往上飘一行字，然后消失。rise 是飘多高（像素） */
export function floatText(text: string, x: number, y: number, parent: HTMLElement, className = 'float-text', ms = 1000, rise = 52): void {
  const node = document.createElement('span');
  node.className = className;
  node.textContent = text;
  Object.assign(node.style, { left: `${x}px`, top: `${y}px` });
  parent.appendChild(node);
  const time = duration(ms);
  if (!time) {
    node.remove();
    return;
  }
  const animation = node.animate([{ translate: '0 0', opacity: 1 }, { translate: `0 -${rise}px`, opacity: 0 }], { duration: time, easing: EASE, fill: 'forwards' });
  animation.finished.catch(() => undefined).then(() => node.remove());
}

/** 下一帧之后再下一帧：等浏览器把刚改的样式画出来，再加会触发过渡的类名 */
export const nextFrame = (): Promise<void> => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
