/**
 * 把一张固定尺寸的画面放进当前窗口：等比缩小到放得下为止，居中，不放大（放大会把位图拉糊）。
 * 窗口正好等于画面尺寸（评审用的三个视口、嵌入预览的 iframe）时就是 1:1。
 */
import { computeStage, type ViewName } from '../shared/layout.ts';
import { make } from '../shared/dom.ts';

export function mountFitted<T extends { dispose(): void }>(parent: HTMLElement, view: ViewName, mount: (host: HTMLElement) => T): { value: T; dispose(): void } {
  const { width, height } = computeStage(view).size;
  const box = make('div', 'fit-box', parent);
  const zoom = make('div', 'fit-zoom', box);
  const value = mount(zoom);
  const layout = (): void => {
    const scale = Math.min(1, window.innerWidth / width, window.innerHeight / height);
    zoom.style.width = `${width}px`;
    zoom.style.height = `${height}px`;
    zoom.style.transform = `scale(${scale})`;
    box.style.width = `${width * scale}px`;
    box.style.height = `${height * scale}px`;
  };
  window.addEventListener('resize', layout);
  layout();
  return {
    value,
    dispose() {
      window.removeEventListener('resize', layout);
      value.dispose();
      box.remove();
    },
  };
}
