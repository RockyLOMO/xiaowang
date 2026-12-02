/**
 * WCAG 对比度的小算法：单测（调色板里的颜色）和端到端测试（真实页面上算出来的颜色）共用一份。
 * 颜色是 0–255 的 sRGB。透明度不在这里处理：半透明的字要先和底色混合，再拿来比。
 */
export type Rgb = readonly [number, number, number];

/** 正文文字要达到的最低对比度（WCAG AA） */
export const TEXT_CONTRAST_MIN = 4.5;

const channel = (value: number): number => {
  const c = value / 255;
  return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
};

/** WCAG 的相对亮度（0–1） */
export const luminance = ([r, g, b]: Rgb): number => 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);

/** 两个颜色的对比度（1–21） */
export const contrastRgb = (a: Rgb, b: Rgb): number => {
  const [high, low] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (high + 0.05) / (low + 0.05);
};

/** '#RRGGBB' → [r, g, b] */
export const rgbOf = (hex: string): Rgb => {
  const at = (offset: number): number => parseInt(hex.slice(offset, offset + 2), 16);
  return [at(1), at(3), at(5)];
};

/** 上面那份按 share 的比例盖在下面那份上（就是 CSS 的 color-mix(in srgb, …)） */
export const over = (top: Rgb, bottom: Rgb, share: number): Rgb => [0, 1, 2].map((i) => top[i] * share + bottom[i] * (1 - share)) as unknown as Rgb;
