/**
 * S1「精致柔和绘本」的调色板和上色参数 —— 唯一的颜色来源。
 *
 * 生成图片时读它（`art-src/s1/build.mjs`），甜品店场景运行时也读它（`src/renderers/s1/`），
 * 所以图片和界面用的是同一套颜色。
 *
 * 来源：prototypes/src/shared/palette.ts 里的 S1（E1 小样，2026-12-02 按需迁入 game-s1/，见 art-src/s1/README.md）。
 * 迁入后只在这里改；prototypes 里的那一份是冻结的历史参考。
 * S2「卡通玩具盒」已暂停，没有迁入。
 *
 * 每套：主色 3 个、强调色 2 个；其余是中性色和主体专用色。
 */

const S1_PALETTE = {
  /** 主色：奶白 / 粉 / 薄荷 */
  main: { cream: '#FFF7EC', pink: '#FFD5E2', mint: '#CFEEE2' },
  /** 强调色：莓红（只做装饰）/ 奶油黄 */
  accent: { berry: '#F2698C', butter: '#FFD36E' },
  /** 描边和正文 */
  ink: '#5D4037',
  inkSoft: '#8D6E63',
  /** 强调文字（订单名、数量、提示里的重点）：莓红加深一档，在纸面和订单行底色上对比度 ≥ 4.5:1 */
  inkAccent: '#C22E5A',
  paper: '#FFFFFF',
  wood: { light: '#F6DDBE', base: '#EBBE8E', dark: '#C98F5D' },
  sky: { top: '#D8EFFB', bottom: '#F4FBFF', cloud: '#FFFFFF' },
  /** 甜品店场景专用：墙、墙上的竖条、护墙板、柜身、台面板下的垂幔 */
  scene: { wall: '#FBE4ED', wallStripe: '#F3D7EE', wainscot: '#FFF4E9', panel: '#FFF7EC', trim: '#FFD5E2' },
  bunny: { fur: '#FFF9F2', light: '#FFFFFF', dark: '#EFD9CC', innerEar: '#FFC2D4' },
  bear: { fur: '#E3AE7E', light: '#F6CBA3', dark: '#BF8553', muzzle: '#FFF1DF' },
  food: {
    strawberry: '#F86A84', strawberryLight: '#FFA9BA', strawberryDark: '#D4426A', leaf: '#6CC394', leafDark: '#3F9C6C',
    blueberry: '#7389DB', blueberryLight: '#B0BCF5', blueberryDark: '#4A5DB0',
    // 奶油带一点香草黄：和鸡蛋（更白）、兔兔的白毛区分得开
    cream: '#FFF3DD', creamLight: '#FFFFFF', creamDark: '#E6C9A3',
    egg: '#FFF6E9', eggLight: '#FFFFFF', eggDark: '#E7CDAE',
    sponge: '#F5D9AC', spongeLight: '#FDEBCB', spongeDark: '#DCB276',
  },
  /** R1-A 按原版 recipes.json 的配料 id 补画的部分（基础材料、水果、装饰） */
  pantry: {
    flour: '#F8ECDD', flourLight: '#FFFAF2', flourDark: '#DCBF9F',
    milk: '#F4FAFF', milkLight: '#FFFFFF', milkDark: '#C6DEEC', milkLabel: '#9CCDEB',
    sugar: '#FFFFFF', sugarDark: '#DCE4EE', sugarLid: '#F7B3C9', sugarLidDark: '#D9829F',
    peach: '#FFC09A', peachLight: '#FFE4CE', peachDark: '#F0906E', peachBlush: '#F98BA3',
    cherry: '#E8506C', cherryLight: '#FF93A6', cherryDark: '#B8324F',
    choco: '#8A5636', chocoLight: '#B5805A', chocoDark: '#5B3220',
    pearl: '#6B4430', pearlLight: '#A57A5C', pearlDark: '#43261A',
    mint: '#6FCB98', mintLight: '#B6EBD0', mintDark: '#3F9F6E',
    rose: '#F79DB6', roseLight: '#FFCBDA', roseDark: '#DB6B8E',
    honey: '#F8BE4E', honeyLight: '#FFE094', honeyDark: '#DC9522',
    glass: '#FDF9FC', glassDark: '#E4D5E0',
    flame: '#FFB24A', flameLight: '#FFF3B0',
    /** 搅好的面糊（蛋糕胚烤之前） */
    batter: '#F6E3C4', batterLight: '#FFF4E2', batterDark: '#DFC09A',
  },
  /** 烤箱 */
  oven: { body: '#FFE9D6', bodyLight: '#FFF7EC', bodyDark: '#EBBE8E', door: '#FFF7EC', dark: '#8D6E63', glow: '#FFCB6B' },
};

/** 给画笔（svgkit.createPainter）用的风格定义。只有 S1；描边按「200 单位画布」计。 */
export const S1 = Object.freeze({
  id: 's1',
  name: 'S1 精致柔和绘本',
  tagline: '明亮、奶油色 / 粉紫 / 薄荷，细腻阴影，轮廓清楚',
  shading: 'soft',
  outlineWidth: 3,
  /** 角色等大图（画布是 200 的 2 倍）的描边宽度，仍按 200 画布计：不跟着变粗，免得线条吃掉脸 */
  outlineWidthLarge: 3,
  /** 形体鼓起系数（S1 不鼓） */
  puff: 1,
  palette: S1_PALETTE,
});

/** 白色食材卡的小图专用色，保留布景（例如置物架的蓝莓罐）的原配色。 */
export const S1_INGREDIENT_STYLE = {
  ...S1,
  palette: {
    ...S1_PALETTE,
    food: {
      ...S1_PALETTE.food,
      strawberry: '#F43F5E', strawberryLight: '#FF91AB', strawberryDark: '#C92B54',
      blueberry: '#6366E9', blueberryLight: '#A0AAF5', blueberryDark: '#4548AB',
    },
    pantry: {
      ...S1_PALETTE.pantry,
      peach: '#FFA05F', peachLight: '#FFDBBA', peachDark: '#E27046',
      cherry: '#E33858', cherryLight: '#FA829A', cherryDark: '#B02A48',
      mint: '#39BC78', mintLight: '#A0E5BF', mintDark: '#288658',
    },
  },
};

/** 三种表情：开心 / 期待 / 困惑 */
export const EXPRESSIONS = Object.freeze(['happy', 'expectant', 'confused']);
export const EXPRESSION_LABEL = Object.freeze({ happy: '开心', expectant: '期待', confused: '困惑' });

/** 已经有 S1 图层的两个角色。游戏里其它居民（小公主、小猫咪、小狐狸、小绵羊）暂时走原版头像 */
export const CHARACTERS = Object.freeze(['bunny', 'bear']);
export const CHARACTER_LABEL = Object.freeze({ bunny: '兔兔', bear: '小熊' });

/** 把调色板摊平成「CSS 变量名 → 颜色」：main.cream → --s1-main-cream。场景挂载时用它把同一套颜色交给界面 */
export function flattenPalette(palette, prefix = '--s1') {
  const out = {};
  const visit = (node, path) => {
    if (typeof node === 'string') {
      out[`${prefix}-${path.map((part) => part.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)).join('-')}`] = node;
      return;
    }
    for (const [key, child] of Object.entries(node)) visit(child, [...path, key]);
  };
  visit(palette, []);
  return out;
}
