/**
 * 版式（src/shared/layout.ts）：三个评审视口里，关键画面的位置要满足 docs/13 §6.2、§6.3、§7.1 的硬规定。
 * 这里只看算出来的数；真实浏览器里量出来的尺寸由 tests/e2e 再对一遍。
 */
import { describe, expect, it } from 'vitest';
import {
  ACTION_HEIGHT,
  CHARACTER,
  CHARACTER_HEAD,
  CHARACTER_PAD,
  GAP_MIN,
  HIT_MIN,
  TOP_BAR_HEIGHT,
  TOP_ITEM_HEIGHT,
  UI_SHARE_MAX,
  VIEWPORTS,
  VIEW_NAMES,
  bubbleTailTarget,
  computeStage,
  customerTop,
  gapBetween,
  inside,
  overlaps,
  square,
  targetsOf,
  uiShare,
  type Rect,
  type StageLayout,
} from '../../src/shared/layout.ts';
import { FOODS } from '../../src/shared/prototypeState.ts';

const fullscreen = (layout: StageLayout): Rect => ({ x: 0, y: 0, width: layout.size.width, height: layout.size.height });
/** 不够大就返回它现在的尺寸，够大返回 null（expect 的第二个参数用） */
const tooSmall = (rect: Rect): string | null => (rect.width >= HIT_MIN && rect.height >= HIT_MIN ? null : `现在 ${rect.width}×${rect.height}`);
const bottom = (rect: Rect): number => rect.y + rect.height;

describe.each(VIEW_NAMES)('%s 画面', (view) => {
  const layout = computeStage(view);
  const targets = targetsOf(layout);
  const { bubble, head, customer, counterY } = layout;
  const bowl = square(layout.bowl);
  const plate = square(layout.plate);
  const actions = Object.values(layout.actions);

  it('尺寸就是评审视口', () => {
    expect(layout.size).toEqual(VIEWPORTS[view]);
    expect(layout.orientation).toBe(VIEWPORTS[view].width >= VIEWPORTS[view].height ? 'landscape' : 'portrait');
  });

  it('同样的输入每次算出来都一样', () => {
    expect(computeStage(view)).toEqual(layout);
  });

  it('能点的东西都不小于 48×48', () => {
    expect(targets.map((t) => t.name)).toEqual(['返回', '静音', '金币', '撤销', '送出', ...FOODS.map((_, i) => `食材格${i + 1}`)]);
    for (const { name, rect } of targets) expect(tooSmall(rect), `${name} 太小`).toBeNull();
    expect(ACTION_HEIGHT).toBeGreaterThanOrEqual(HIT_MIN);
    expect(TOP_ITEM_HEIGHT).toBeGreaterThanOrEqual(HIT_MIN);
  });

  it('能点的东西都在首屏内，互相之间至少隔 8 像素', () => {
    const screen = fullscreen(layout);
    for (const { name, rect } of targets) expect(inside(rect, screen), `${name} 跑出画面`).toBe(true);
    for (const a of targets) {
      for (const b of targets) {
        if (a === b) continue;
        expect(gapBetween(a.rect, b.rect), `${a.name} 和 ${b.name} 离得太近`).toBeGreaterThanOrEqual(GAP_MIN);
      }
    }
  });

  it('界面（顶栏控件 + 订单气泡 + 动作按钮）不超过 35%，其余留给游戏世界', () => {
    expect(uiShare(layout)).toBeLessThanOrEqual(UI_SHARE_MAX);
  });

  it('订单气泡不挡顾客的头、不压操作台和任何能点的东西', () => {
    expect(overlaps(bubble, head)).toBe(false);
    for (const thing of [bowl, plate, ...targets.map((t) => t.rect)]) {
      expect(gapBetween(bubble, thing), '气泡离别的东西至少 8 像素').toBeGreaterThanOrEqual(GAP_MIN);
    }
    // 气泡按最高的可能算也在首屏内：字再长一点只会换行到这个高度以内
    expect(inside(bubble, fullscreen(layout))).toBe(true);
  });

  it('气泡在顾客头的右边，尾巴指着头', () => {
    const target = bubbleTailTarget(layout);
    expect(inside({ x: target.x - 1, y: target.y - 1, width: 2, height: 2 }, head)).toBe(true);
    expect(bubble.x).toBeGreaterThan(target.x);
  });

  it('操作台：碗和盘子并排摆在柜台上，食材格在它们下面，动作按钮不压着它们', () => {
    expect(overlaps(bowl, plate)).toBe(false);
    for (const item of [bowl, plate]) {
      expect(item.y, '立在柜台前沿的上面').toBeLessThan(counterY);
      expect(bottom(item), '是站在柜台上，不是悬空').toBeGreaterThan(counterY);
      expect(bottom(item), '压进柜台前沿不超过自身高度的 45%').toBeLessThanOrEqual(counterY + item.height * 0.45);
    }
    for (const slot of layout.slots) expect(slot.y, '食材格在碗和盘子下面').toBeGreaterThanOrEqual(Math.max(bottom(bowl), bottom(plate)));
    for (const button of actions) {
      expect(overlaps(button, bowl), '动作按钮不压碗').toBe(false);
      expect(overlaps(button, plate), '动作按钮不压盘子').toBe(false);
    }
    // 碗口在柜台上方的部分要放得下手指：碗够大
    expect(bowl.width).toBeGreaterThanOrEqual(HIT_MIN);
  });

  it('顾客：头整个在柜台上面，身子在柜台后面，耳朵不伸进顶栏', () => {
    expect(inside(head, fullscreen(layout))).toBe(true);
    expect(bottom(head), '头在柜台上面').toBeLessThan(counterY);
    // 胸口（领结的位置，绘图坐标 y = 338）也要露在柜台上面：顾客是画面的核心，不能只剩个头
    const chest = customer.y - (CHARACTER.footY - (338 + CHARACTER_PAD.y)) * customer.scale;
    expect(chest).toBeLessThan(counterY);
    expect(customer.y, '脚在柜台后面（下半身被柜台挡住）').toBeGreaterThan(counterY);
    expect(customerTop(layout), '耳朵尖在顶栏下面').toBeGreaterThan(TOP_BAR_HEIGHT);
    // 顾客是画面里最大的东西之一：头比最大的食材格还宽
    expect(head.width).toBeGreaterThan(layout.slots[0].width * 1.5);
  });

  it(view === 'desktop' ? '横屏：顶部一条不超过 64 像素的极简栏，动作按钮在右下角' : '竖屏：顾客和短气泡在上，工作台居中，食材在下，底部动作按钮 2 个', () => {
    expect(TOP_BAR_HEIGHT).toBeGreaterThanOrEqual(48);
    expect(TOP_BAR_HEIGHT).toBeLessThanOrEqual(64);
    expect(actions.length).toBe(2);
    for (const button of actions) expect(bottom(button), '动作按钮离画面底边至少 8 像素').toBeLessThanOrEqual(layout.size.height - GAP_MIN);
    if (view === 'desktop') {
      const give = layout.actions.give;
      expect(give.x + give.width, '动作按钮靠右').toBeGreaterThanOrEqual(layout.size.width - 48);
      expect(give.y).toBeGreaterThan(counterY);
    } else {
      // 从上到下：顶栏控件和气泡 → 顾客、工作台 → 食材格 → 动作按钮
      const workTop = Math.min(bowl.y, plate.y);
      expect(bottom(bubble), '气泡在最上面').toBeLessThan(workTop);
      for (const item of Object.values(layout.topItems)) expect(bottom(item)).toBeLessThan(workTop);
      expect(bottom(layout.slots[0]), '食材格在动作按钮上面').toBeLessThanOrEqual(actions[0].y);
      // 竖屏里顾客不能被挤小：头要占画面宽度的三成以上
      expect(head.width).toBeGreaterThanOrEqual(layout.size.width * 0.3);
    }
  });
});

describe('小工具', () => {
  it('square：以中心点摆出正方形', () => {
    expect(square({ x: 100, y: 50, size: 40 })).toEqual({ x: 80, y: 30, width: 40, height: 40 });
  });

  it('overlaps / inside / gapBetween', () => {
    const a: Rect = { x: 0, y: 0, width: 50, height: 50 };
    expect(overlaps(a, { x: 49, y: 49, width: 10, height: 10 })).toBe(true);
    expect(overlaps(a, { x: 50, y: 0, width: 10, height: 10 })).toBe(false);
    expect(inside({ x: 1, y: 1, width: 48, height: 48 }, a)).toBe(true);
    expect(inside({ x: 1, y: 1, width: 50, height: 48 }, a)).toBe(false);
    expect(gapBetween(a, { x: 60, y: 0, width: 10, height: 10 })).toBe(10);
    expect(gapBetween(a, { x: 30, y: 40, width: 10, height: 10 }), '压在一起是 0').toBe(0);
    expect(gapBetween(a, { x: 30, y: 45, width: 10, height: 20 }), '跨过边界也是 0').toBe(0);
    // 斜对角：水平差 10、垂直差 6。按较大的那条轴算（10）：真实的直线距离是斜边，只会比它大，所以这个数偏保守
    expect(gapBetween(a, { x: 60, y: 56, width: 10, height: 10 })).toBe(10);
  });

  it('角色画布：脚点和头心按同一份偏移算，画布装得下 400×540 的绘图区和四周的透明边', () => {
    expect(CHARACTER.footX).toBe(200 + CHARACTER_PAD.x);
    expect(CHARACTER.footY).toBe(545 + CHARACTER_PAD.y);
    expect(CHARACTER_HEAD.x).toBe(200 + CHARACTER_PAD.x);
    expect(CHARACTER_HEAD.y).toBe(206 + CHARACTER_PAD.y);
    expect(CHARACTER.width).toBeGreaterThanOrEqual(400 + CHARACTER_PAD.x * 2);
    expect(CHARACTER.height).toBeGreaterThanOrEqual(545 + CHARACTER_PAD.y);
  });
});
