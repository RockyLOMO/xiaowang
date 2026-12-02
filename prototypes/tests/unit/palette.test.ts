/**
 * 调色板（src/shared/palette.ts）：两套风格的颜色规定（docs/13 §6.1、§6.3），
 * 以及「高对比文字」——关键画面里每一种「字压在底色上」的组合，对比度都不低于 4.5:1（WCAG 对正文的要求）。
 * 图片和界面用的是同一份颜色（生成图片时读它，运行时也读它），所以在这里守住，两边都守住。
 */
import { describe, expect, it } from 'vitest';
import { ART_STYLES, CHARACTERS, CHARACTER_LABEL, EXPRESSIONS, EXPRESSION_LABEL, STYLE_IDS, flattenPalette, type Palette } from '../../src/shared/palette.ts';
import { TEXT_CONTRAST_MIN, contrastRgb, over, rgbOf, type Rgb } from '../contrast';

/** '#RRGGBB' → [r, g, b]，为了在报错信息里把颜色写出来 */
const asHex = (rgb: Rgb): string =>
  `#${rgb
    .map((v) => Math.round(Math.min(255, Math.max(0, v))).toString(16).padStart(2, '0'))
    .join('')
    .toUpperCase()}`;

/** 关键画面里所有的「文字 + 它压着的底色」，和 src/art-preview/scene.css 里写的一样 */
const TEXT_ON: ReadonlyArray<readonly [string, (p: Palette) => Rgb, (p: Palette) => Rgb]> = [
  ['正文：气泡、顶栏按钮、撤销按钮', (p) => rgbOf(p.ink), (p) => rgbOf(p.paper)],
  ['按钮文字：送给兔兔', (p) => rgbOf(p.ink), (p) => rgbOf(p.accent.butter)],
  ['还不能送时的按钮文字（底色：奶白 80% + 白）', (p) => rgbOf(p.ink), (p) => over(rgbOf(p.main.cream), rgbOf(p.paper), 0.8)],
  ['强调文字：订单名、提示里的重点', (p) => rgbOf(p.inkAccent), (p) => rgbOf(p.paper)],
  ['强调文字在订单行上（底色：粉 45% + 白）', (p) => rgbOf(p.inkAccent), (p) => over(rgbOf(p.main.pink), rgbOf(p.paper), 0.45)],
  ['强调文字在完成的订单行上（底色：薄荷 55% + 白）', (p) => rgbOf(p.inkAccent), (p) => over(rgbOf(p.main.mint), rgbOf(p.paper), 0.55)],
  ['数量在订单行上', (p) => rgbOf(p.ink), (p) => over(rgbOf(p.main.pink), rgbOf(p.paper), 0.45)],
  ['数量在完成的订单行上', (p) => rgbOf(p.ink), (p) => over(rgbOf(p.main.mint), rgbOf(p.paper), 0.55)],
  ['手势提示：白字压在深色上', (p) => rgbOf(p.paper), (p) => rgbOf(p.ink)],
];

/** 把嵌套的对象摊成「叶子路径 → 颜色」：main.cream、food.strawberryLight … */
const leavesOf = (value: unknown, path: string[] = []): Array<[string, string]> =>
  typeof value === 'string'
    ? [[path.join('.'), value]]
    : Object.entries(value as Record<string, unknown>).flatMap(([key, child]) => leavesOf(child, [...path, key]));
const leaves = (palette: Palette): Record<string, string> => Object.fromEntries(leavesOf(palette));

describe.each(STYLE_IDS)('%s 调色板', (id) => {
  const style = ART_STYLES[id];
  const palette = style.palette;

  it('主色 2–3 个、强调色 1–2 个', () => {
    expect(Object.keys(palette.main).length).toBeGreaterThanOrEqual(2);
    expect(Object.keys(palette.main).length).toBeLessThanOrEqual(3);
    expect(Object.keys(palette.accent).length).toBeGreaterThanOrEqual(1);
    expect(Object.keys(palette.accent).length).toBeLessThanOrEqual(2);
  });

  it('每个颜色都是 #RRGGBB', () => {
    for (const [path, color] of Object.entries(leaves(palette))) expect(color, path).toMatch(/^#[0-9A-F]{6}$/);
  });

  it('名字和方向说明写得出来，S2 的描边比 S1 粗、形体更鼓', () => {
    expect(style.id).toBe(id);
    expect(style.name.startsWith(id.toUpperCase())).toBe(true);
    expect(style.tagline.length).toBeGreaterThan(8);
    if (id === 's2') {
      expect(style.outlineWidth).toBeGreaterThan(ART_STYLES.s1.outlineWidth);
      expect(style.puff).toBeGreaterThan(ART_STYLES.s1.puff);
    }
  });

  it('高对比文字：每一种「字压在底色上」都不低于 4.5:1', () => {
    expect(TEXT_ON.length).toBeGreaterThanOrEqual(8);
    for (const [label, text, background] of TEXT_ON) {
      const ratio = contrastRgb(text(palette), background(palette));
      expect(ratio, `${label}：${asHex(text(palette))} 压在 ${asHex(background(palette))} 上`).toBeGreaterThanOrEqual(TEXT_CONTRAST_MIN);
    }
  });
});

describe('两套风格之间', () => {
  it('用的是同一套结构：颜色的键完全一样', () => {
    expect(Object.keys(leaves(ART_STYLES.s2.palette))).toEqual(Object.keys(leaves(ART_STYLES.s1.palette)));
    expect(STYLE_IDS).toEqual(['s1', 's2']);
  });

  it('颜色确实不同：每一种主色、强调色都不一样（是两个方向，不是同一套换了名字）', () => {
    const one = ART_STYLES.s1.palette;
    const two = ART_STYLES.s2.palette;
    for (const key of Object.keys(one.main) as (keyof Palette['main'])[]) expect(two.main[key], `main.${key}`).not.toBe(one.main[key]);
    for (const key of Object.keys(one.accent) as (keyof Palette['accent'])[]) expect(two.accent[key], `accent.${key}`).not.toBe(one.accent[key]);
  });

  it('flattenPalette：变量名是 --c-…，驼峰写成短横线，值原样带过去', () => {
    const flat = flattenPalette(ART_STYLES.s1.palette);
    expect(flat['--c-main-cream']).toBe(ART_STYLES.s1.palette.main.cream);
    expect(flat['--c-ink-accent']).toBe(ART_STYLES.s1.palette.inkAccent);
    expect(flat['--c-bunny-inner-ear']).toBe(ART_STYLES.s1.palette.bunny.innerEar);
    expect(flat['--c-food-strawberry-light']).toBe(ART_STYLES.s1.palette.food.strawberryLight);
    expect(Object.keys(flat).length).toBe(Object.keys(leaves(ART_STYLES.s1.palette)).length);
    for (const key of Object.keys(flat)) expect(key).toMatch(/^--c-[a-z0-9]+(-[a-z0-9]+)*$/);
  });

  it('三种表情、两个角色都有中文名', () => {
    expect(EXPRESSIONS).toEqual(['happy', 'expectant', 'confused']);
    for (const expression of EXPRESSIONS) expect(EXPRESSION_LABEL[expression].length).toBeGreaterThan(0);
    expect(CHARACTERS).toEqual(['bunny', 'bear']);
    for (const who of CHARACTERS) expect(CHARACTER_LABEL[who].length).toBeGreaterThan(0);
  });
});
