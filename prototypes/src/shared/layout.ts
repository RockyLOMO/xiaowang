/**
 * 关键画面的版式（纯函数，单位都是 CSS 像素）。
 *
 * 预览页按它摆放东西；`art-src/working/build-art.mjs` 生成背景图时也读同一份，
 * 这样背景里的橱窗、柜台、食材托盘一定给界面安全区和操作台留着位置。
 *
 * 横屏：顶部一条极简栏，左边顾客，中间操作台，下方食材。竖屏（docs/13 §7.1）：
 * 顾客和短气泡在上，工作台居中，食材在下，底部动作按钮 2 个。
 */

export interface Size {
  width: number;
  height: number;
}
export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}
export interface Placement {
  x: number;
  y: number;
  /** 图片显示宽度（正方形素材） */
  size: number;
}

export const VIEWPORTS = {
  desktop: { width: 1280, height: 800 },
  phone: { width: 390, height: 844 },
  small: { width: 360, height: 740 },
} as const satisfies Record<string, Size>;
export type ViewName = keyof typeof VIEWPORTS;
export const VIEW_NAMES: ViewName[] = ['desktop', 'phone', 'small'];

/**
 * 角色原图的逻辑画布；脚点（锚点）在画布里的位置。
 * 四周留了透明边（CHARACTER_PAD）：竖起来的耳朵尖、伸出去的胳膊和旁边的小记号都画得下，不会被画布边切掉。
 * 画的时候坐标仍按 400×560 写（art-src/working/subjects-characters.mjs），整体往右下挪一个 PAD。
 * 改这里的数要同时改下面头心的位置；`npm run assets:check` 会核对每张角色图的画布和锚点。
 */
export const CHARACTER_PAD = { x: 20, y: 40 } as const;
export const CHARACTER = { width: 440, height: 600, footX: 200 + CHARACTER_PAD.x, footY: 545 + CHARACTER_PAD.y } as const;
/** 头心在角色画布里的位置：用来判断脸有没有被挡住 */
export const CHARACTER_HEAD = { x: 200 + CHARACTER_PAD.x, y: 206 + CHARACTER_PAD.y, rx: 118, ry: 106 } as const;
/** 画得最高的部件（兔兔竖起的耳朵尖）离画布顶部多远（逻辑像素）。素材生成后量出来是 9；端到端测试会用真实图片再量一遍 */
export const CHARACTER_TOP = 9;

/** 顾客身上最高的一点（耳朵尖）在画面里的 y */
export const customerTop = (layout: StageLayout): number => layout.customer.y - (CHARACTER.footY - CHARACTER_TOP) * layout.customer.scale;

export const TOP_BAR_HEIGHT = 56;
export const ACTION_HEIGHT = 60;
/** 顶部栏上三个控件的高度 */
export const TOP_ITEM_HEIGHT = 48;
const TOP_COINS_WIDTH = 100;
const TOP_MUTE_WIDTH = 48;
const TOP_BACK_WIDTH = 48;
const TOP_GAP = 10;

export interface StageLayout {
  view: ViewName;
  size: Size;
  orientation: 'landscape' | 'portrait';
  /** 顶部栏：返回、静音、金币（只是浮在世界上的三个小控件，不是一整条不透明的栏） */
  topBar: Rect;
  topItems: { back: Rect; mute: Rect; coins: Rect };
  /** 顾客：脚点位置和缩放（原图见 CHARACTER） */
  customer: { x: number; y: number; scale: number };
  /** 顾客头的外接矩形 */
  head: Rect;
  /**
   * 订单气泡。height 是给背景留位用的上限（生成背景图时按它避开橱窗、置物架）；
   * 实际高度跟着文字走，只会更矮，不会更高——竖屏放不下时换更短的说法，不靠缩小字号。
   */
  bubble: Rect;
  /** 柜台台面上沿的 y */
  counterY: number;
  bowl: Placement;
  plate: Placement;
  /** 食材格（每格一个可点的食材） */
  slots: Rect[];
  actions: { undo: Rect; give: Rect };
}

interface Spec {
  counterY: number;
  customer: { x: number; y: number; scale: number };
  bubble: Rect;
  bowl: Placement;
  plate: Placement;
  slot: { size: number; gap: number; y: number };
  /** 动作按钮：横屏靠右下（离食材近又不挡盘子），竖屏居中 */
  actions: { y: number; giveWidth: number; undoWidth: number; gap: number; align: 'center' | 'right'; margin: number };
}

const SLOT_COUNT = 5;

const SPECS: Record<ViewName, Spec> = {
  desktop: {
    counterY: 560,
    customer: { x: 470, y: 812, scale: 1.3 },
    bubble: { x: 706, y: 124, width: 434, height: 190 },
    bowl: { x: 640, y: 512, size: 184 },
    plate: { x: 930, y: 520, size: 176 },
    slot: { size: 80, gap: 16, y: 628 },
    actions: { y: 630, giveWidth: 176, undoWidth: 60, gap: 12, align: 'right', margin: 48 },
  },
  phone: {
    counterY: 470,
    customer: { x: 106, y: 506, scale: 0.62 },
    bubble: { x: 200, y: 108, width: 182, height: 180 },
    bowl: { x: 186, y: 432, size: 116 },
    plate: { x: 310, y: 438, size: 112 },
    slot: { size: 64, gap: 12, y: 596 },
    actions: { y: 724, giveWidth: 182, undoWidth: 60, gap: 12, align: 'center', margin: 0 },
  },
  small: {
    counterY: 430,
    customer: { x: 98, y: 468, scale: 0.56 },
    bubble: { x: 184, y: 96, width: 168, height: 176 },
    bowl: { x: 176, y: 396, size: 108 },
    plate: { x: 292, y: 402, size: 104 },
    slot: { size: 60, gap: 10, y: 526 },
    actions: { y: 650, giveWidth: 176, undoWidth: 60, gap: 10, align: 'center', margin: 0 },
  },
};

const round = (n: number) => Math.round(n * 100) / 100;
export const square = (p: Placement): Rect => ({ x: p.x - p.size / 2, y: p.y - p.size / 2, width: p.size, height: p.size });

export function computeStage(view: ViewName): StageLayout {
  const size = VIEWPORTS[view];
  const s = SPECS[view];
  const rowWidth = SLOT_COUNT * s.slot.size + (SLOT_COUNT - 1) * s.slot.gap;
  const startX = round((size.width - rowWidth) / 2);
  const actionsWidth = s.actions.giveWidth + s.actions.gap + s.actions.undoWidth;
  const actionsX = s.actions.align === 'right' ? size.width - s.actions.margin - actionsWidth : round((size.width - actionsWidth) / 2);
  const c = s.customer;
  const edge = view === 'desktop' ? 16 : 12;
  const itemY = (TOP_BAR_HEIGHT - TOP_ITEM_HEIGHT) / 2;
  const coinsX = size.width - edge - TOP_COINS_WIDTH;
  const muteX = coinsX - TOP_GAP - TOP_MUTE_WIDTH;
  return {
    view,
    size: { width: size.width, height: size.height },
    orientation: size.width >= size.height ? 'landscape' : 'portrait',
    topBar: { x: 0, y: 0, width: size.width, height: TOP_BAR_HEIGHT },
    topItems: {
      back: { x: edge, y: itemY, width: TOP_BACK_WIDTH, height: TOP_ITEM_HEIGHT },
      mute: { x: muteX, y: itemY, width: TOP_MUTE_WIDTH, height: TOP_ITEM_HEIGHT },
      coins: { x: coinsX, y: itemY, width: TOP_COINS_WIDTH, height: TOP_ITEM_HEIGHT },
    },
    customer: { ...c },
    head: {
      x: round(c.x - CHARACTER_HEAD.rx * c.scale),
      y: round(c.y - (CHARACTER.footY - CHARACTER_HEAD.y + CHARACTER_HEAD.ry) * c.scale),
      width: round(CHARACTER_HEAD.rx * 2 * c.scale),
      height: round(CHARACTER_HEAD.ry * 2 * c.scale),
    },
    bubble: { ...s.bubble },
    counterY: s.counterY,
    bowl: { ...s.bowl },
    plate: { ...s.plate },
    slots: Array.from({ length: SLOT_COUNT }, (_, i) => ({ x: round(startX + i * (s.slot.size + s.slot.gap)), y: s.slot.y, width: s.slot.size, height: s.slot.size })),
    actions: {
      undo: { x: actionsX, y: s.actions.y, width: s.actions.undoWidth, height: ACTION_HEIGHT },
      give: { x: round(actionsX + s.actions.undoWidth + s.actions.gap), y: s.actions.y, width: s.actions.giveWidth, height: ACTION_HEIGHT },
    },
  };
}

/** 顶部小控件的推荐尺寸（给不依赖版式的页面用） */
export const TOP_ITEM = { back: TOP_BACK_WIDTH, mute: TOP_MUTE_WIDTH, coins: TOP_COINS_WIDTH, height: TOP_ITEM_HEIGHT } as const;

export const overlaps = (a: Rect, b: Rect): boolean => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
export const inside = (inner: Rect, outer: Rect): boolean =>
  inner.x >= outer.x && inner.y >= outer.y && inner.x + inner.width <= outer.x + outer.width && inner.y + inner.height <= outer.y + outer.height;

/** 气泡尾巴指向的位置：顾客头心 */
export function bubbleTailTarget(layout: StageLayout): { x: number; y: number } {
  return { x: layout.customer.x + 60 * layout.customer.scale, y: layout.customer.y - (CHARACTER.footY - CHARACTER_HEAD.y) * layout.customer.scale };
}

/** 界面（顶栏上的三个小控件 + 气泡 + 动作按钮）盖住首屏的百分比；其余都归游戏世界 */
export function uiShare(layout: StageLayout): number {
  const total = layout.size.width * layout.size.height;
  const area = (r: Rect) => r.width * r.height;
  const { back, mute, coins } = layout.topItems;
  const used = area(back) + area(mute) + area(coins) + area(layout.bubble) + area(layout.actions.undo) + area(layout.actions.give);
  return round((used / total) * 100);
}

// ───────────────────── 版式要满足的几条硬规定（docs/13 §6.3），单测和端到端测试共用 ─────────────────────

/** 主要可操作热区的最小边长（CSS 像素） */
export const HIT_MIN = 48;
/** 邻近热区之间建议留的间隔 */
export const GAP_MIN = 8;
/** 界面最多占首屏的百分比：其余归游戏世界，也就是游戏区域至少 65% */
export const UI_SHARE_MAX = 100 - 65;

export interface NamedRect {
  name: string;
  rect: Rect;
}

/** 画面里所有能点的东西和它们的位置：顶栏三个、动作按钮两个、每个食材格一个 */
export function targetsOf(layout: StageLayout): NamedRect[] {
  return [
    { name: '返回', rect: layout.topItems.back },
    { name: '静音', rect: layout.topItems.mute },
    { name: '金币', rect: layout.topItems.coins },
    { name: '撤销', rect: layout.actions.undo },
    { name: '送出', rect: layout.actions.give },
    ...layout.slots.map((rect, i) => ({ name: `食材格${i + 1}`, rect })),
  ];
}

/** 两个矩形的间隔（像素）。挨着或者压在一起是 0；斜对角的两块按差得较多的那条轴算（真实距离是斜边，只会更大），所以这个数偏保守 */
export function gapBetween(a: Rect, b: Rect): number {
  const dx = Math.max(b.x - (a.x + a.width), a.x - (b.x + b.width));
  const dy = Math.max(b.y - (a.y + a.height), a.y - (b.y + b.height));
  return Math.max(dx, dy, 0);
}
