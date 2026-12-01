/**
 * 物品的小图：有 SVG 图标就用图标，没有就用一个颜色小圆点。
 * DOM 界面里的按钮都用它（衣柜、商店、候选），画布里的用素材帧。
 */
import type { AppServices } from '../app/services';
import { el } from './dom';

export function itemThumb(services: AppServices, assetId: string | undefined, fallback: { swatch?: string; label: string }): HTMLElement {
  const image = assetId ? services.assets.svgImage(assetId) : null;
  if (image) {
    image.className = 'xw-thumb';
    image.alt = fallback.label;
    return image;
  }
  const dot = el('span', { class: 'xw-thumb xw-thumb-dot', attrs: { 'aria-hidden': 'true' } });
  if (fallback.swatch && fallback.swatch !== 'none') dot.style.background = fallback.swatch;
  return dot;
}
