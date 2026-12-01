/**
 * 世界区域的几何计算，是布局的核心（docs/9 §11.2）。
 *
 * 画布按横屏 / 竖屏两个预设等比缩放。HUD、故事提示条、场景面板、操作栏这些 DOM 界面盖在画布上
 * （或者落在画布外的留白里）。世界区域 = 画布扣掉被这些界面盖住的部分，所以无论窗口多大、
 * 有没有留白，世界里的东西都不会被挡住。
 *
 * 纯计算，不依赖 Phaser 和 DOM，所以可以在 Node 里直接单测；LayoutEngine（layout.ts）负责量尺寸和广播。
 */

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * 界面元素离画布左右边缘留的缝（CSS 像素）。面板离边缘 8 像素，隔着这条缝也算贴着这条边。
 * 只用于左右两条边：贴着上下两边的界面（提示条、操作栏、竖屏 HUD）自己是不留缝的。
 */
export const EDGE_GAP = 8;
/** 判断「贴着上下边」时允许的误差（亚像素） */
const FLUSH = 1;

type Edge = 'left' | 'top' | 'right' | 'bottom';

/**
 * 算出世界区域：把每个界面元素算作「贴着画布某一条边」的一条边带，取它最窄的那条边。
 * 例如底部的一条 HUD 横带同时贴着左、右、下三条边，但只有「下」这条边带最窄（等于它的高度）。
 *
 * - 完全落在画布外（在留白里）的元素不占用世界；
 * - 四条边都不贴（悬在画布中间的元素，比如弹窗）：不改变世界区域，由弹窗机制暂停世界输入；
 * - 横贯左右的一整条只可能是上面或下面的边带。竖屏里的面板就是这样：它悬在中间、下面还有操作栏，
 *   按它在上半边还是下半边归到上面或下面，并把它到画布底（或顶）之间的其它界面一并算进去；
 * - 窗口很小、界面把画布占得只剩一点点时，给世界保底五分之一：相对的两条边带按比例一起让。
 *   正常布局走不到这一步（竖屏下面板加操作栏占到六成，也照常全部让开）。
 */
export function computeWorld(width: number, height: number, scale: number, canvas: Rect, obstacles: readonly Rect[]): Rect {
  let left = 0;
  let top = 0;
  let right = 0;
  let bottom = 0;
  for (const rect of obstacles) {
    if (rect.width <= 0 || rect.height <= 0) continue;
    const x0 = Math.max(rect.x, canvas.x);
    const x1 = Math.min(rect.x + rect.width, canvas.x + canvas.width);
    const y0 = Math.max(rect.y, canvas.y);
    const y1 = Math.min(rect.y + rect.height, canvas.y + canvas.height);
    if (x1 <= x0 || y1 <= y0) continue;
    const atTop = rect.y <= canvas.y + FLUSH;
    const atBottom = rect.y + rect.height >= canvas.y + canvas.height - FLUSH;
    const atLeft = rect.x <= canvas.x + EDGE_GAP;
    const atRight = rect.x + rect.width >= canvas.x + canvas.width - EDGE_GAP;
    const toBottom = (canvas.y + canvas.height - y0) / scale;
    const toTop = (y1 - canvas.y) / scale;
    const bands: Array<{ edge: Edge; size: number }> = [];
    if (atLeft && atRight) {
      if (atTop) bands.push({ edge: 'top', size: toTop });
      else if (atBottom) bands.push({ edge: 'bottom', size: toBottom });
      else if (y0 + y1 < canvas.y * 2 + canvas.height) bands.push({ edge: 'top', size: toTop });
      else bands.push({ edge: 'bottom', size: toBottom });
    } else {
      if (atTop) bands.push({ edge: 'top', size: toTop });
      if (atBottom) bands.push({ edge: 'bottom', size: toBottom });
      if (atLeft) bands.push({ edge: 'left', size: (x1 - canvas.x) / scale });
      if (atRight) bands.push({ edge: 'right', size: (canvas.x + canvas.width - x0) / scale });
    }
    if (bands.length === 0) continue;
    const narrowest = bands.reduce((best, band) => (band.size < best.size ? band : best));
    switch (narrowest.edge) {
      case 'left':
        left = Math.max(left, narrowest.size);
        break;
      case 'top':
        top = Math.max(top, narrowest.size);
        break;
      case 'right':
        right = Math.max(right, narrowest.size);
        break;
      default:
        bottom = Math.max(bottom, narrowest.size);
    }
  }
  // 两条相对的边带一共最多占掉五分之四，给世界保底五分之一；超出了就按比例一起让
  [left, right] = reserve(left, right, width);
  [top, bottom] = reserve(top, bottom, height);
  return { x: left, y: top, width: Math.max(0, width - left - right), height: Math.max(0, height - top - bottom) };
}

/** 世界至少保留的比例（长边的 1/5） */
const MIN_WORLD = 0.2;

/** 两条相对的边带各占多少。加起来不超过 total 的五分之四就照原样；超出了按同一个比例缩小 */
function reserve(first: number, second: number, total: number): [number, number] {
  const used = first + second;
  const room = total * (1 - MIN_WORLD);
  if (used <= room || used <= 0) return [first, second];
  const ratio = room / used;
  return [first * ratio, second * ratio];
}
