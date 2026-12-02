/**
 * S1 场景里用到的几个小动效：飞过去的副本、弹一下、晃一下。
 * 都用 Web Animations API，离开画面时取消；系统要求减少动效、或家长在设置里关掉动效时改成瞬时完成
 * （和 ui/feedback.ts 的 motionOn() 是同一个判断）。思路迁自 E1 小样的 prototypes/src/shared/feedback.ts。
 */
import { motionOn } from '../../ui/feedback';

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

/** 实际用的时长：不该有动效时一律 0 */
export const duration = (ms: number): number => (motionOn() ? ms : 0);

const EASE = 'cubic-bezier(0.3, 0.7, 0.3, 1)';

/** 取消一个元素上正在跑的动效（结束在初始状态由调用方负责恢复类名） */
export const cancelAnimations = (el: Element, animationName?: string): void => {
  for (const animation of el.getAnimations()) if (!animationName || animation.id === animationName) animation.cancel();
};

/**
 * 把 source 的一个副本从 from 飞到 to（都是屏幕坐标），到了以后删掉副本。
 * 副本挂在 parent（一个不接收指针事件的浮层）下面，不会挡住下面的东西；画面卸载时把 parent 删掉就行。
 */
export function flyGhost(source: HTMLElement, from: Rect, to: Rect, ms: number, parent: HTMLElement = document.body, className = 's1-ghost'): Promise<void> {
  const ghost = source.cloneNode(true) as HTMLElement;
  ghost.removeAttribute('id');
  ghost.classList.remove('is-pressed', 'is-hinted');
  ghost.classList.add(className);
  // 位置都写明白：旧浏览器不认识 inset / translate 这类简写属性
  Object.assign(ghost.style, { position: 'fixed', left: `${from.left}px`, top: `${from.top}px`, right: 'auto', bottom: 'auto', width: `${from.width}px`, height: `${from.height}px`, margin: '0', pointerEvents: 'none' });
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
  el.animate([{ transform: 'scale(1)' }, { transform: 'scale(1.16)', offset: 0.35 }, { transform: 'scale(0.95)', offset: 0.7 }, { transform: 'scale(1)' }], { duration: time, easing: EASE, id: 'pop' });
}

/** 左右晃一下（点错时的轻微反馈） */
export function wobble(el: HTMLElement, ms = 320): void {
  const time = duration(ms);
  if (!time) return;
  cancelAnimations(el, 'wobble');
  el.animate(
    [{ transform: 'rotate(0deg)' }, { transform: 'rotate(-7deg)', offset: 0.2 }, { transform: 'rotate(6deg)', offset: 0.45 }, { transform: 'rotate(-3deg)', offset: 0.7 }, { transform: 'rotate(0deg)' }],
    { duration: time, easing: EASE, id: 'wobble' },
  );
}

/** 从某个位置往上飘一样东西（一行字或一张小图），然后消失 */
export function floatUp(node: HTMLElement, x: number, y: number, parent: HTMLElement, ms = 1000, rise = 52): void {
  Object.assign(node.style, { left: `${x}px`, top: `${y}px`, transform: 'translateX(-50%)' });
  parent.appendChild(node);
  const time = duration(ms);
  if (!time) {
    node.remove();
    return;
  }
  const animation = node.animate([{ transform: 'translate(-50%, 0)', opacity: 1 }, { transform: `translate(-50%, -${rise}px)`, opacity: 0 }], { duration: time, easing: 'ease-out', fill: 'forwards' });
  animation.finished.catch(() => undefined).then(() => node.remove());
}

/** 一组可以整体取消的延时器：画面卸载时 clear()，不留会在别的画面里冒出来的回调 */
export class Timers {
  private ids = new Set<number>();
  later(fn: () => void, ms: number): void {
    const id = window.setTimeout(() => {
      this.ids.delete(id);
      fn();
    }, duration(ms));
    this.ids.add(id);
  }
  clear(): void {
    for (const id of this.ids) window.clearTimeout(id);
    this.ids.clear();
  }
}
