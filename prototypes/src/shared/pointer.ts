/**
 * 按下 / 拖动 / 点按的统一处理（鼠标、触摸、笔都走 Pointer Events）。
 *
 * 规则（docs/13 §7.1）：
 *   - 点一下就有效果；拖拽是等价的另一种办法，不是必须的。
 *   - 拖动时用 pointer capture，指针跑出元素也跟得住。
 *   - pointercancel、窗口失焦这类打断一律走 onCancel：东西回到原处，不丢内容。
 *   - 拖不拖由移动距离决定，手指稍微抖一下仍然算点击。
 */

export interface Point {
  x: number;
  y: number;
}

export interface PressDragHandlers {
  /** 按下之后允不允许开始拖；不给就是允许 */
  canDrag?: (event: PointerEvent) => boolean;
  onStart?: (event: PointerEvent, point: Point) => void;
  onMove?: (event: PointerEvent, point: Point) => void;
  /** 松手。droppedOn 是指针下面带 data-drop 的元素，不在任何放置区上就是 null */
  onEnd?: (event: PointerEvent, point: Point, droppedOn: HTMLElement | null) => void;
  /** 被打断（系统取消指针、窗口失焦、屏幕旋转）：东西要回去 */
  onCancel?: () => void;
  /** 没有拖动，就是点一下 */
  onTap?: (event: PointerEvent) => void;
}

/** 指针下面带 data-drop 的放置区 */
export function dropTargetAt(x: number, y: number): HTMLElement | null {
  const hit = document.elementFromPoint(x, y);
  return hit ? (hit.closest<HTMLElement>('[data-drop]') ?? null) : null;
}

/** 给一个元素绑上按下 / 拖动 / 点按。返回解绑函数。 */
export function bindPressDrag(el: HTMLElement, handlers: PressDragHandlers, threshold = 8): () => void {
  let active: { id: number; x0: number; y0: number; dragging: boolean } | null = null;

  const down = (event: PointerEvent) => {
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    if (active) return;
    active = { id: event.pointerId, x0: event.clientX, y0: event.clientY, dragging: false };
    el.setPointerCapture(event.pointerId);
    el.classList.add('is-pressed');
  };

  const move = (event: PointerEvent) => {
    if (!active || event.pointerId !== active.id) return;
    if (!active.dragging) {
      if (Math.hypot(event.clientX - active.x0, event.clientY - active.y0) < threshold) return;
      if (handlers.canDrag && !handlers.canDrag(event)) return;
      active.dragging = true;
      handlers.onStart?.(event, { x: event.clientX, y: event.clientY });
    }
    handlers.onMove?.(event, { x: event.clientX, y: event.clientY });
  };

  const finish = (event: PointerEvent, interrupted: boolean) => {
    if (!active || event.pointerId !== active.id) return;
    const wasDragging = active.dragging;
    active = null;
    el.classList.remove('is-pressed');
    if (el.hasPointerCapture(event.pointerId)) el.releasePointerCapture(event.pointerId);
    if (!wasDragging) {
      if (!interrupted) handlers.onTap?.(event);
    } else if (interrupted) handlers.onCancel?.();
    else handlers.onEnd?.(event, { x: event.clientX, y: event.clientY }, dropTargetAt(event.clientX, event.clientY));
  };

  const blur = () => {
    if (!active) return;
    const wasDragging = active.dragging;
    active = null;
    el.classList.remove('is-pressed');
    if (wasDragging) handlers.onCancel?.();
  };

  // 键盘（Enter / 空格）触发的是没有坐标的 click
  const click = (event: MouseEvent) => {
    if (event.detail === 0) handlers.onTap?.(event as unknown as PointerEvent);
  };

  el.addEventListener('pointerdown', down);
  el.addEventListener('pointermove', move);
  el.addEventListener('pointerup', (e) => finish(e, false));
  el.addEventListener('pointercancel', (e) => finish(e, true));
  el.addEventListener('lostpointercapture', (e) => finish(e, true));
  el.addEventListener('click', click);
  window.addEventListener('blur', blur);
  return () => {
    el.removeEventListener('pointerdown', down);
    el.removeEventListener('pointermove', move);
    el.removeEventListener('pointerup', (e) => finish(e, false));
    el.removeEventListener('pointercancel', (e) => finish(e, true));
    el.removeEventListener('lostpointercapture', (e) => finish(e, true));
    el.removeEventListener('click', click);
    window.removeEventListener('blur', blur);
  };
}
