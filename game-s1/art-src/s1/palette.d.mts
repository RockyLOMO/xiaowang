/** `palette.mjs` 的类型声明（S1 调色板；生成脚本和场景运行时共用）。改了 palette.mjs 的结构要同步改这里。 */

export interface S1Palette {
  main: { cream: string; pink: string; mint: string };
  accent: { berry: string; butter: string };
  ink: string;
  inkSoft: string;
  inkAccent: string;
  paper: string;
  wood: { light: string; base: string; dark: string };
  sky: { top: string; bottom: string; cloud: string };
  scene: { wall: string; wallStripe: string; wainscot: string; panel: string; trim: string };
  bunny: { fur: string; light: string; dark: string; innerEar: string };
  bear: { fur: string; light: string; dark: string; muzzle: string };
  food: {
    strawberry: string; strawberryLight: string; strawberryDark: string; leaf: string; leafDark: string;
    blueberry: string; blueberryLight: string; blueberryDark: string;
    cream: string; creamLight: string; creamDark: string;
    egg: string; eggLight: string; eggDark: string;
    sponge: string; spongeLight: string; spongeDark: string;
  };
  pantry: {
    flour: string; flourLight: string; flourDark: string;
    milk: string; milkLight: string; milkDark: string; milkLabel: string;
    sugar: string; sugarDark: string; sugarLid: string; sugarLidDark: string;
    peach: string; peachLight: string; peachDark: string; peachBlush: string;
    cherry: string; cherryLight: string; cherryDark: string;
    choco: string; chocoLight: string; chocoDark: string;
    pearl: string; pearlLight: string; pearlDark: string;
    mint: string; mintLight: string; mintDark: string;
    rose: string; roseLight: string; roseDark: string;
    honey: string; honeyLight: string; honeyDark: string;
    glass: string; glassDark: string;
    flame: string; flameLight: string;
    batter: string; batterLight: string; batterDark: string;
  };
  oven: { body: string; bodyLight: string; bodyDark: string; door: string; dark: string; glow: string };
}

export interface S1Style {
  readonly id: 's1';
  readonly name: string;
  readonly tagline: string;
  readonly shading: 'soft';
  readonly outlineWidth: number;
  readonly outlineWidthLarge: number;
  readonly puff: number;
  readonly palette: S1Palette;
}

export const S1: S1Style;
export const EXPRESSIONS: readonly ['happy', 'expectant', 'confused'];
export type S1Expression = (typeof EXPRESSIONS)[number];
export const EXPRESSION_LABEL: Readonly<Record<S1Expression, string>>;
export const CHARACTERS: readonly ['bunny', 'bear'];
export type S1CharacterId = (typeof CHARACTERS)[number];
export const CHARACTER_LABEL: Readonly<Record<S1CharacterId, string>>;

/** 把调色板摊平成「CSS 变量名 → 颜色」：main.cream → --s1-main-cream */
export function flattenPalette(palette: unknown, prefix?: string): Record<string, string>;
