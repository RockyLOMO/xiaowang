/**
 * 带边框的关键画面页：顶上切换风格、视口、显示比例，下面是 1:1 排版的真实画面（按需要缩放着看）。
 */
import { STYLE_IDS, type StyleId } from '../shared/palette.ts';
import { VIEW_NAMES, computeStage, type ViewName } from '../shared/layout.ts';
import type { AssetRegistry } from '../shared/assetRegistry.ts';
import { make, segment } from '../shared/dom.ts';
import { mountShell, ROUTES, VIEW_LABEL } from './shell.ts';
import { mountScene } from './scene.ts';

const STYLE_SHORT: Record<StyleId, string> = { s1: 'S1 柔和绘本', s2: 'S2 玩具盒' };
/** 顶栏 + 工具条 + 留白的大致高度 */
const HEADER_SLACK = 190;

export function mountFrame(root: HTMLElement, registry: AssetRegistry, style: StyleId, view: ViewName): () => void {
  const main = mountShell(root, 'scene');
  const toolbar = make('div', 'toolbar', main);
  toolbar.style.top = `${root.querySelector('.shell-header')?.getBoundingClientRect().height ?? 60}px`;

  segment(toolbar, '风格', STYLE_IDS.map((id) => [id, STYLE_SHORT[id]] as const), style, (id) => {
    window.location.hash = ROUTES.scene(id, view);
  });
  segment(toolbar, '画面', VIEW_NAMES.map((v) => [v, VIEW_LABEL[v]] as const), view, (v) => {
    window.location.hash = ROUTES.scene(style, v);
  });
  let zoom: 'fit' | 'real' = 'fit';
  segment(
    toolbar,
    '显示',
    [
      ['fit', '适应窗口'],
      ['real', '1:1'],
    ] as const,
    zoom,
    (value) => {
      zoom = value;
      layout();
    },
  );
  const zoomLabel = make('span', 'zoom-label', toolbar);

  const area = make('div', 'frame-area', main);
  const device = make('div', 'device', area);
  const zoomer = make('div', 'zoom', device);
  const handle = mountScene(zoomer, registry, { style, view });
  const { width, height } = computeStage(view).size;

  const layout = (): void => {
    const fit = Math.min(1, (window.innerWidth - 96) / width, (window.innerHeight - HEADER_SLACK) / height);
    const scale = zoom === 'real' ? 1 : fit;
    zoomer.style.width = `${width}px`;
    zoomer.style.height = `${height}px`;
    zoomer.style.transform = `scale(${scale})`;
    device.style.width = `${width * scale}px`;
    device.style.height = `${height * scale}px`;
    zoomLabel.textContent = scale === 1 ? '显示比例 100%（1:1，真实的 CSS 像素）' : `显示比例 ${Math.round(scale * 100)}%（窗口放不下 1:1；切到 1:1 可以滚动看）`;
  };
  const onResize = (): void => layout();
  window.addEventListener('resize', onResize);
  layout();

  return () => {
    window.removeEventListener('resize', onResize);
    handle.dispose();
  };
}
