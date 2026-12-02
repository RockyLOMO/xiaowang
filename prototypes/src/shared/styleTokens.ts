/**
 * 把某一套风格的颜色交给界面：在元素上写 --c-* 变量，并标上 data-style。
 * tokens.css 里按 data-style 切换圆角、线宽等「手感」。
 */
import { ART_STYLES, flattenPalette, type StyleId } from './palette.ts';

export function applyStyle(element: HTMLElement, style: StyleId): void {
  element.dataset.style = style;
  for (const [name, value] of Object.entries(flattenPalette(ART_STYLES[style].palette))) element.style.setProperty(name, value);
}
