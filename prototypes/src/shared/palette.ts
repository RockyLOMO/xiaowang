/**
 * 两套美术方向（S1 / S2）的调色板和上色参数。
 *
 * 这是唯一的颜色来源：`art-src/working/build-art.mjs` 生成图片时读它，
 * 预览页运行时也读它来设置界面颜色，保证图片和界面用同一套色。
 *
 * 每套：主色 3 个、强调色 2 个（docs/13 §6.3）；其余是中性色和主体专用色。
 */

export type StyleId = 's1' | 's2';

export interface Palette {
  /** 主色：奶白 / 粉 / 薄荷 */
  main: { cream: string; pink: string; mint: string };
  /** 强调色：莓红 / 奶油黄 */
  accent: { berry: string; butter: string };
  /** 描边和文字 */
  ink: string;
  inkSoft: string;
  /** 强调文字（订单名、数量、提示里的重点）：莓红加深一档，在纸面和订单行底色上对比度 ≥ 4.5:1。装饰用的莓红是 accent.berry */
  inkAccent: string;
  paper: string;
  wood: { light: string; base: string; dark: string };
  sky: { top: string; bottom: string; cloud: string };
  /** 甜品店场景专用：墙、墙上的竖条、护墙板、柜身、台面板下的垂幔 */
  scene: { wall: string; wallStripe: string; wainscot: string; panel: string; trim: string };
  bunny: { fur: string; light: string; dark: string; innerEar: string };
  bear: { fur: string; light: string; dark: string; muzzle: string };
  food: {
    strawberry: string; strawberryLight: string; strawberryDark: string; leaf: string; leafDark: string;
    blueberry: string; blueberryLight: string; blueberryDark: string;
    cream: string; creamLight: string; creamDark: string;
    dough: string; doughLight: string; doughDark: string;
    egg: string; eggLight: string; eggDark: string;
    sponge: string; spongeLight: string; spongeDark: string;
  };
}

export interface ArtStyle {
  id: StyleId;
  name: string;
  tagline: string;
  palette: Palette;
  /** 上色方式：soft = 柔和渐变阴影；bold = 硬边三层色阶 + 亮斑 */
  shading: 'soft' | 'bold';
  /** 角色等大图（画布是 200 的 2 倍）的描边宽度，仍按 200 画布计：比小图略细，免得线条吃掉脸 */
  outlineWidthLarge: number;
  /** 描边宽度，按「200 单位画布」计 */
  outlineWidth: number;
  /** 形体鼓起系数：S2 略饱满（姿态和构图不变） */
  puff: number;
}

const S1: ArtStyle = {
  id: 's1',
  name: 'S1 精致柔和绘本',
  tagline: '明亮、奶油色 / 粉紫 / 薄荷，细腻阴影，轮廓清楚',
  shading: 'soft',
  outlineWidth: 3,
  outlineWidthLarge: 3,
  puff: 1,
  palette: {
    main: { cream: '#FFF7EC', pink: '#FFD5E2', mint: '#CFEEE2' },
    accent: { berry: '#F2698C', butter: '#FFD36E' },
    ink: '#5D4037',
    inkSoft: '#8D6E63',
    inkAccent: '#C22E5A',
    paper: '#FFFFFF',
    wood: { light: '#F6DDBE', base: '#EBBE8E', dark: '#C98F5D' },
    sky: { top: '#D8EFFB', bottom: '#F4FBFF', cloud: '#FFFFFF' },
    scene: { wall: '#FBE4ED', wallStripe: '#F3D7EE', wainscot: '#FFF4E9', panel: '#FFF7EC', trim: '#FFD5E2' },
    bunny: { fur: '#FFF9F2', light: '#FFFFFF', dark: '#EFD9CC', innerEar: '#FFC2D4' },
    bear: { fur: '#E3AE7E', light: '#F6CBA3', dark: '#BF8553', muzzle: '#FFF1DF' },
    food: {
      strawberry: '#F86A84', strawberryLight: '#FFA9BA', strawberryDark: '#D4426A', leaf: '#6CC394', leafDark: '#3F9C6C',
      blueberry: '#7389DB', blueberryLight: '#B0BCF5', blueberryDark: '#4A5DB0',
      // 奶油带一点香草黄：和鸡蛋（更白）、兔兔的白毛区分得开，拖着从顾客身上经过时也看得见
    cream: '#FFF3DD', creamLight: '#FFFFFF', creamDark: '#E6C9A3',
      dough: '#F3DFC0', doughLight: '#FCEFD9', doughDark: '#D8B989',
      egg: '#FFF6E9', eggLight: '#FFFFFF', eggDark: '#E7CDAE',
      sponge: '#F5D9AC', spongeLight: '#FDEBCB', spongeDark: '#DCB276',
    },
  },
};

const S2: ArtStyle = {
  id: 's2',
  name: 'S2 卡通玩具盒',
  tagline: '形体饱满、色彩清晰、较强边缘和立体感，便于低龄孩子辨识',
  shading: 'bold',
  outlineWidth: 7,
  outlineWidthLarge: 4.5,
  puff: 1.04,
  palette: {
    main: { cream: '#FFF0D4', pink: '#FF9CCB', mint: '#8CE6C6' },
    accent: { berry: '#FF4F70', butter: '#FFCB2E' },
    ink: '#3A2340',
    inkSoft: '#6B4A70',
    inkAccent: '#B3123B',
    paper: '#FFFFFF',
    wood: { light: '#E8B071', base: '#D4924D', dark: '#9C5F2A' },
    sky: { top: '#6FC4FF', bottom: '#D6F1FF', cloud: '#FFFFFF' },
    scene: { wall: '#8FE7C9', wallStripe: '#ABF1DB', wainscot: '#FFF0D4', panel: '#FF9CCB', trim: '#FFF0D4' },
    bunny: { fur: '#FFF4E6', light: '#FFFFFF', dark: '#E3C3A0', innerEar: '#FF8DB4' },
    bear: { fur: '#D9934F', light: '#F7BC78', dark: '#A5601F', muzzle: '#FFEFD2' },
    food: {
      strawberry: '#FF4D6D', strawberryLight: '#FF93AA', strawberryDark: '#C41846', leaf: '#4FCB7F', leafDark: '#1E9B57',
      blueberry: '#4E78EA', blueberryLight: '#A6BDFF', blueberryDark: '#2742B0',
      cream: '#FFF3DF', creamLight: '#FFFFFF', creamDark: '#DDBE93',
      dough: '#F3CD96', doughLight: '#FFE8C0', doughDark: '#CB9553',
      egg: '#FFE8C4', eggLight: '#FFF9EE', eggDark: '#D8A567',
      sponge: '#F0C079', spongeLight: '#FFDFA6', spongeDark: '#C98B3F',
    },
  },
};

export const ART_STYLES: Record<StyleId, ArtStyle> = { s1: S1, s2: S2 };
export const STYLE_IDS: StyleId[] = ['s1', 's2'];

export function isStyleId(value: unknown): value is StyleId {
  return value === 's1' || value === 's2';
}

/** 三种表情：开心 / 期待 / 困惑 */
export type Expression = 'happy' | 'expectant' | 'confused';
export const EXPRESSIONS: Expression[] = ['happy', 'expectant', 'confused'];
export const EXPRESSION_LABEL: Record<Expression, string> = { happy: '开心', expectant: '期待', confused: '困惑' };

/** 两个角色 */
export type CharacterId = 'bunny' | 'bear';
export const CHARACTERS: CharacterId[] = ['bunny', 'bear'];
export const CHARACTER_LABEL: Record<CharacterId, string> = { bunny: '兔兔', bear: '小熊' };

/** 把调色板摊平成「CSS 变量名 → 颜色」：main.cream → --c-main-cream。预览页用它把同一套颜色交给界面 */
export function flattenPalette(palette: Palette): Record<string, string> {
  const out: Record<string, string> = {};
  const walk = (value: unknown, path: string[]): void => {
    if (typeof value === 'string') {
      out[`--c-${path.map((part) => part.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)).join('-')}`] = value;
      return;
    }
    for (const [key, child] of Object.entries(value as Record<string, unknown>)) walk(child, [...path, key]);
  };
  walk(palette, []);
  return out;
}
