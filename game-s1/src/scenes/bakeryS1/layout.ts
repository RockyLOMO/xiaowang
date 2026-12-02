/**
 * S1 甜品店场景的版式（纯函数，单位都是 CSS 像素）。
 *
 * 和 E1 小样不一样：E1 是三个固定视口各算一套位置；这里按场景实际的宽高现算，
 * 桌面、平板、手机、窗口拉大缩小用的都是这几条规则。页面里负责摆放的部分在 stageS1.ts。
 *
 * 竖着分三段：
 *   墙   （吊旗、橱窗、置物架、顾客、订单气泡）
 *   台面 （柜台板；托盘、正在做的容器、工具摆在板上，会高出板面一截，伸进「墙」那一段的下方）
 *   柜身 （制作步骤、食材格、提示和按钮；窄屏时勺子和烤箱也在这里）
 *
 * 按宽度分三档：
 *   窄屏   宽度 ≤ 719（手机竖屏）：顾客贴着左边、占得小；工具挪到柜身最下面一行；台面上只有托盘和容器
 *   中等   720 ≤ 宽度 < 960（平板竖屏）：顾客和气泡左右排；工具同样在柜身里（台面右端站不下工具还得放下气泡）
 *   宽屏   宽度 ≥ 960（桌面、平板横屏）：工具站在台面右端，墙上多一个置物架
 */

/** 窗口宽度到这个数为止算窄屏（手机竖屏） */
export const NARROW_MAX = 719;
/** 台面右端站得下勺子和烤箱、还给订单气泡留得出地方的最小宽度：比这窄就把工具挪到柜身的最下面一行
 *  （1024 宽的平板横屏去掉外框是 990 多，算这一档：台面上摆得下，柜身就不用多一行） */
export const TOOLS_ON_COUNTER_MIN = 960;
/** 吊旗占的高度，也是顾客耳朵尖、订单气泡离墙顶的距离 */
export const BUNTING_H = 40;
export const WALL_TOP_PAD = 8;
/** 台面板的厚度（含下面露出的一截垂幔） */
export const BOARD_H = 34;
/** 台面上的东西的底边落在台面板的什么位置（离柜台线多深） */
export const BOARD_SEAT = 26;

/** 角色原图：440×600，耳朵尖在最上面约 9 格，脚点在离底 15 格处（见 art-src/s1/subjects-characters.mjs） */
export const CHAR_ASPECT = 440 / 600;
export const CHAR_EAR_TOP = 9 / 600;
export const CHAR_FOOT = 585 / 600;
/** 脚在柜台线以下多少（占角色图高度的比例）：顾客站在柜台后面，腿被柜台挡住 */
export const FOOT_SINK = 0.26;

export const isNarrow = (width: number): boolean => width <= NARROW_MAX;
/** 勺子和烤箱站在台面右端（true），还是挪到柜身最下面一行（false） */
export const toolsOnCounter = (width: number): boolean => width >= TOOLS_ON_COUNTER_MIN;

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));

/**
 * 台面上的东西高出柜台线多少：订单气泡的底边要让开这一截。
 * 窄屏台面上只有托盘和容器；中等宽度工具也不在台面上；宽屏台面右端站着勺子和烤箱（比较高）。
 */
export function overhang(narrow: boolean, width = 0): number {
  if (narrow) return 60;
  return width > 0 && width < TOOLS_ON_COUNTER_MIN ? 95 : 100;
}

/** 顾客最多占舞台多宽（比例）：右边还得留给订单气泡。台面上有工具的宽屏要给工具让地方，所以更窄 */
export const NARROW_CUSTOMER_SHARE = 0.45;
export const WIDE_CUSTOMER_SHARE = 0.3;
const customerShare = (narrow: boolean, width: number): number => (narrow || width < TOOLS_ON_COUNTER_MIN ? NARROW_CUSTOMER_SHARE : WIDE_CUSTOMER_SHARE);

/**
 * 顾客角色图的高度：耳朵尖刚好在吊旗下面，脚被柜台挡住一小截。
 * 给了场景宽度就再按宽度封顶（同高度的墙，窗口越窄顾客越小，不把气泡挤没）。
 */
export function customerHeight(wallHeight: number, narrow: boolean, width = 0): number {
  const visible = Math.max(0, wallHeight - BUNTING_H - WALL_TOP_PAD);
  let height = visible / (CHAR_FOOT - FOOT_SINK - CHAR_EAR_TOP);
  if (width > 0) height = Math.min(height, (width * customerShare(narrow, width)) / CHAR_ASPECT);
  return Math.round(clamp(height, narrow ? 150 : 240, narrow ? 440 : 760));
}

/** 顾客角色图左上角的 x（y 由页面按柜台线算，不用在这里定）：窄屏贴着左边，其余留出橱窗的地方 */
export function customerLeft(width: number, _customerH: number, narrow: boolean): number {
  if (narrow) return 4;
  return Math.max(16, Math.round(width * 0.12));
}

export interface Box {
  left: number;
  top: number;
  width: number;
  height: number;
}

/** 宽屏台面右端留给工具的宽度：勺子 + 烤箱 + 间隔一共 244，再留一点空。订单气泡最宽到这里为止 */
export const TOOLS_W = 250;
/** 气泡从角色图宽度的哪里开始（0.8 = 头的外沿再过去一点） */
export const BUBBLE_GAP = 0.8;
/** 气泡最窄到多少就不再让：比这还窄的话字会一行一两个字地断 */
const MIN_BUBBLE = { narrow: 140, wide: 200 } as const;
const BUBBLE_SIDE = 12;

/**
 * 订单气泡：在顾客脸的右边，尾巴指向顾客。maxWidth 是它最多能有多宽——
 * 台面上有工具的话，右边要让开它们。
 */
export function bubbleBox(width: number, customerLeft: number, customerH: number, narrow: boolean): { left: number; top: number; maxWidth: number } {
  // 从头的外沿开始（角色的图左右各有一条透明边）：气泡不压在顾客的脸上
  const customerW = customerH * CHAR_ASPECT;
  const left = Math.round(customerLeft + customerW * BUBBLE_GAP);
  const room = width - left - BUBBLE_SIDE - (toolsOnCounter(width) ? TOOLS_W : 0);
  return { left, top: BUNTING_H + 4, maxWidth: Math.round(Math.max(narrow ? MIN_BUBBLE.narrow : MIN_BUBBLE.wide, Math.min(narrow ? width : 540, room))) };
}

/**
 * 橱窗：窄屏挂在顾客身后（右边藏在脑袋后面，左边伸出舞台一点）；宽屏贴着左墙。
 * 宽屏时顾客站在它前面：窗口窄的时候橱窗跟着变窄，最多让顾客挡住它右边四分之一；再窄就不摆了。
 */
export function windowBox(_width: number, customerLeft: number, customerH: number, wallHeight: number, narrow: boolean): Box | null {
  const aspect = 260 / 340;
  if (narrow) {
    if (wallHeight < 170) return null;
    const height = Math.round(clamp(wallHeight - 58, 110, 190));
    const width = Math.round(height * aspect);
    // 右边到顾客脑袋的正中为止
    const right = Math.round(customerLeft + customerH * CHAR_ASPECT * 0.5);
    return { left: right - width, top: 46, width, height };
  }
  const left = 18;
  const top = 54;
  // 下沿不能被台面上的东西挡住；比最矮的橱窗还矮、或者被顾客挡掉大半，就不摆
  const fit = Math.min(wallHeight - top - 8 - overhang(false), Math.max(0, customerLeft + customerH * CHAR_ASPECT * 0.25 - left - 8) / aspect);
  if (wallHeight < 220 || fit < 120) return null;
  const height = Math.round(clamp(fit, 120, 330));
  return { left, top, width: Math.round(height * aspect), height };
}

/** 放得下置物架（按最小 0.6 倍）的最矮的墙：48（离墙顶）+ 216 × 0.6 + 100（台面上高出来的那一截）+ 26（勺子烤箱整个站在台面板上面，名字牌不被板子压住） */
export const SHELF_MIN_WALL = 304;
/** 置物架：挂在右墙、气泡的旁边（台面上的工具的上面）。台面上没有工具的宽度不放；墙太矮放不下整排也不放 */
export function shelfBox(width: number, wallHeight: number, narrow: boolean): Box | null {
  if (narrow || !toolsOnCounter(width) || wallHeight < SHELF_MIN_WALL) return null;
  const scale = clamp((wallHeight - 48 - overhang(false) - BOARD_SEAT) / 216, 0.6, 1);
  return { left: width - 16 - Math.round(204 * scale), top: 48, width: Math.round(204 * scale), height: Math.round(216 * scale) };
}

/** 食材格的顺序：这一份要用的排在前面（按配方里的顺序），其余按 recipes.json 原来的顺序。id 不重复 */
export function tileOrder(all: readonly string[], first: readonly string[]): string[] {
  const out: string[] = [];
  for (const id of first) if (all.includes(id) && !out.includes(id)) out.push(id);
  for (const id of all) if (!out.includes(id)) out.push(id);
  return out;
}

/** 食材格一格的宽度（像素）：最窄 min、最宽 max；格子之间隔 gap，正好排满一排的时候隔 fitGap（挨得紧一点，排得下更多） */
export const TILE = { min: 64, max: 84, narrow: 72, gap: 6, fitGap: 4 } as const;

const tileFit = (rowWidth: number, count: number): number => (rowWidth - (count - 1) * TILE.fitGap) / count;

/** 食材这一排放得下吗（不用滚动；放得下时格子之间按 fitGap 算）。窄屏永远是滚动的一排：格子不为了「一屏」缩小 */
export const tilesFit = (rowWidth: number, count: number, narrow: boolean): boolean => !narrow && count > 0 && tileFit(rowWidth, count) >= TILE.min;

/**
 * 食材格一格多宽。窄屏固定 72（手指好点；配方要用的最多 4 样，一排里都看得见）；
 * 宽屏能一排排下就正好排满一排（64–84 之间，向下取整到一定排得下），排不下就用 84 横向滚动。
 * rowWidth 是食材托盘里面能放东西的宽度，count 是这一排有几格。
 */
export function tileWidth(rowWidth: number, count: number, narrow: boolean): number {
  if (!tilesFit(rowWidth, count, narrow)) return narrow ? TILE.narrow : TILE.max;
  return Math.floor(clamp(tileFit(rowWidth, count), TILE.min, TILE.max));
}

/** 吊旗：一面旗多宽、一共几面 */
export const buntingFlags = (width: number): { count: number; flag: number } => {
  const flag = clamp(width / 13, 22, 38);
  return { count: Math.max(4, Math.round(width / (flag * 2.3))), flag: Math.round(flag) };
};

/** 墙至少要多高：吊旗 + 气泡 + 台面上高出来的那一截 */
export const wallMinHeight = (bubbleHeight: number, narrow: boolean, width = 0): number => BUNTING_H + 4 + bubbleHeight + overhang(narrow, width) + 6;

/** 一屏放得下（单测和截图脚本用）：墙、台面、柜身三段加起来不超过场景高度就不用滚动 */
export function fitsStage(stageHeight: number, bubbleHeight: number, benchHeight: number, narrow: boolean, width = 0): boolean {
  return wallMinHeight(bubbleHeight, narrow, width) + BOARD_H + benchHeight <= stageHeight + 0.5;
}
