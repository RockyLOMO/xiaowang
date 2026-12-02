/**
 * 关键画面的版式，在真实浏览器里量（docs/13 §6.2、§6.3、§7.1）：
 * 两套风格 × 三个评审视口，画面按 1:1 显示。单测（tests/unit/layout.test.ts）核对了算出来的数，
 * 这里核对页面上真实渲染出来的尺寸、字号、图片、层次和文字对比度。
 */
import type { Page } from '@playwright/test';
import { expect, test } from './helpers';
import { FOOD_SELECTORS, GIVE, ROOT, UNDO, food, openScene, pointerOf, resolvedColors, tap } from './helpers';
import { FOODS } from '../../src/shared/prototypeState';
import { GAP_MIN, HIT_MIN, TOP_BAR_HEIGHT, UI_SHARE_MAX, VIEWPORTS, VIEW_NAMES, computeStage, gapBetween, inside, overlaps, type Rect } from '../../src/shared/layout';
import { STYLE_IDS } from '../../src/shared/palette';
import { TEXT_CONTRAST_MIN, contrastRgb } from '../contrast';

/** 画面里所有能点的东西：顶栏两个按钮、金币栏、两个动作按钮、每个食材格 */
const TARGETS: ReadonlyArray<readonly [string, string]> = [
  ['返回', '.top.back'],
  ['静音', '.top.mute'],
  ['金币', '.top.coins'],
  ['撤销', UNDO],
  ['送出', GIVE],
  ...FOOD_SELECTORS,
];
/** 顶栏上的三个控件 + 订单气泡 + 两个动作按钮：这些算「界面」，其余都归游戏世界 */
const UI_PARTS: readonly string[] = ['.top.back', '.top.mute', '.top.coins', '.bubble', UNDO, GIVE];
/** 第一份演示订单「莓莓小蛋糕」 */
const FIRST_ORDER: readonly string[] = ['strawberry', 'strawberry', 'blueberry', 'cream'];

interface Measured {
  viewport: { width: number; height: number };
  scroll: { width: number; height: number };
  stage: Rect;
  targets: Array<{ name: string; rect: Rect }>;
  ui: Rect[];
  bubble: Rect;
  bowl: Rect;
  plate: Rect;
  /** 顶栏那一条里的全部按钮 */
  buttonsInTopBar: string[];
  /** 当前耳朵那张图里最上面一个不透明像素在页面上的 y */
  earTop: number | null;
  imagesNotShown: string[];
  /** 画面里的文字和它的字号 */
  fontSizes: Array<[string, number]>;
  orderLines: number;
  /** 中心点被别的东西盖住了的可点元素 */
  covered: string[];
}

const measure = (page: Page): Promise<Measured> =>
  page.evaluate(
    ({ targets, uiParts, topBarHeight }) => {
      const stage = document.querySelector('.stage');
      if (!stage) throw new Error('页面上没有画面');
      const rectOf = (element: Element): Rect => {
        const rect = element.getBoundingClientRect();
        return { x: rect.left, y: rect.top, width: rect.width, height: rect.height };
      };
      const pick = (selector: string): Element => {
        const found = stage.querySelector(selector);
        if (!found) throw new Error(`画面里找不到 ${selector}`);
        return found;
      };

      // 文字：走一遍文字节点，记下每段文字的字号（藏起来的不算）
      const walker = document.createTreeWalker(stage, NodeFilter.SHOW_TEXT);
      const fontSizes: Array<[string, number]> = [];
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        const text = node.textContent?.trim();
        const parent = node.parentElement;
        if (!text || !parent || parent.closest('[hidden]')) continue;
        fontSizes.push([text.slice(0, 10), parseFloat(getComputedStyle(parent).fontSize)]);
      }

      // 耳朵尖：把耳朵那张图原样画到画布上，从上往下找到第一行不透明的像素
      const ears = stage.querySelector('.customer img:first-child') as HTMLImageElement;
      const canvas = document.createElement('canvas');
      canvas.width = ears.naturalWidth;
      canvas.height = ears.naturalHeight;
      const context = canvas.getContext('2d', { willReadFrequently: true });
      if (!context) throw new Error('浏览器不支持 2D 画布');
      context.drawImage(ears, 0, 0);
      const pixels = context.getImageData(0, 0, canvas.width, canvas.height).data;
      let row = -1;
      for (let y = 0; y < canvas.height && row < 0; y++) {
        for (let x = 0; x < canvas.width; x++) {
          if (pixels[(y * canvas.width + x) * 4 + 3] > 128) {
            row = y;
            break;
          }
        }
      }
      const earsRect = rectOf(ears);

      // 没被盖住：每个能点的东西，中心点上的元素就是它自己
      const covered = targets
        .filter(([, selector]) => {
          const element = pick(selector);
          const rect = element.getBoundingClientRect();
          const hit = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
          return !(hit && (hit === element || element.contains(hit)));
        })
        .map(([name]) => name);

      return {
        viewport: { width: innerWidth, height: innerHeight },
        scroll: { width: document.documentElement.scrollWidth, height: document.documentElement.scrollHeight },
        stage: rectOf(stage),
        targets: targets.map(([name, selector]) => ({ name, rect: rectOf(pick(selector)) })),
        ui: uiParts.map((selector) => rectOf(pick(selector))),
        bubble: rectOf(pick('.bubble')),
        bowl: rectOf(pick('.bowl')),
        plate: rectOf(pick('.plate')),
        buttonsInTopBar: [...stage.querySelectorAll('button')]
          .filter((button) => button.getBoundingClientRect().top < topBarHeight)
          .map((button) => button.className),
        earTop: row < 0 ? null : earsRect.y + (row / canvas.height) * earsRect.height,
        imagesNotShown: [...stage.querySelectorAll('img')].filter((img) => !img.complete || !img.naturalWidth).map((img) => img.currentSrc || img.src),
        fontSizes,
        orderLines: stage.querySelectorAll('.order-line').length,
        covered,
      };
    },
    { targets: TARGETS, uiParts: UI_PARTS, topBarHeight: TOP_BAR_HEIGHT },
  );

const near = (actual: number, expected: number): void => expect(Math.abs(actual - expected), `${actual} 应该约等于 ${expected}`).toBeLessThanOrEqual(1);

/** 一种「字压在底色上」的组合：说明、文字的选择器、底色所在元素的选择器 */
type ColorPair = readonly [string, string, string];

/** 读页面上真实的颜色并比较：每一种都不低于 4.5:1 */
const checkContrast = async (page: Page, pairs: ReadonlyArray<ColorPair>): Promise<void> => {
  for (const pair of await resolvedColors(page, pairs)) {
    if (!pair.text || !pair.background) throw new Error(`${pair.label}：页面上找不到这对元素`);
    expect(pair.textAlpha, `${pair.label}：文字是实色（半透明的字量不准，也不该有）`).toBe(255);
    expect(pair.backgroundAlpha, `${pair.label}：底色是实色`).toBe(255);
    expect(contrastRgb(pair.text, pair.background), `${pair.label} 的对比度`).toBeGreaterThanOrEqual(TEXT_CONTRAST_MIN);
  }
};

for (const style of STYLE_IDS) {
  for (const view of VIEW_NAMES) {
    const touch = view !== 'desktop';

    test.describe(`${style.toUpperCase()} / ${view}`, () => {
      test.use({ viewport: VIEWPORTS[view], hasTouch: touch });

      test('刚进店：画面 1:1、不用滚动；能点的东西 ≥ 48×48、间隔 ≥ 8、没被盖住；文字 16–22 像素；界面 ≤ 35%', async ({ page }) => {
        await openScene(page, ROOT, style, view);
        const layout = computeStage(view);
        const m = await measure(page);

        // 画面就是评审视口本身，1:1，不用滚动
        expect(m.viewport).toEqual(VIEWPORTS[view]);
        near(m.stage.x, 0);
        near(m.stage.y, 0);
        near(m.stage.width, layout.size.width);
        near(m.stage.height, layout.size.height);
        expect(m.scroll.width, '不用左右滚动').toBeLessThanOrEqual(m.viewport.width);
        expect(m.scroll.height, '不用上下滚动').toBeLessThanOrEqual(m.viewport.height);

        // 能点的东西：够大、在画面里、互相离得够开、没被盖住
        expect(m.targets.map((t) => t.name)).toEqual(['返回', '静音', '金币', '撤销', '送出', ...FOODS.map((id) => `食材-${id}`)]);
        for (const { name, rect } of m.targets) {
          expect(rect.width, `${name} 的宽`).toBeGreaterThanOrEqual(HIT_MIN);
          expect(rect.height, `${name} 的高`).toBeGreaterThanOrEqual(HIT_MIN);
          expect(inside(rect, m.stage), `${name} 在画面内`).toBe(true);
        }
        for (const a of m.targets) {
          for (const b of m.targets) {
            if (a === b) continue;
            expect(gapBetween(a.rect, b.rect), `${a.name} 和 ${b.name} 的间隔`).toBeGreaterThanOrEqual(GAP_MIN);
          }
        }
        expect(m.covered, '能点的东西没被别的东西盖住').toEqual([]);

        // 真实摆出来的位置和版式算出来的一致
        const byName = Object.fromEntries(m.targets.map((t) => [t.name, t.rect])) as Record<string, Rect>;
        near(byName['返回'].x, layout.topItems.back.x);
        near(byName['金币'].x, layout.topItems.coins.x);
        near(byName['静音'].y, layout.topItems.mute.y);
        near(byName['撤销'].y, layout.actions.undo.y);
        near(byName['送出'].x, layout.actions.give.x);
        near(byName['送出'].width, layout.actions.give.width);
        near(m.bowl.x, layout.bowl.x - layout.bowl.size / 2);
        near(m.plate.y, layout.plate.y - layout.plate.size / 2);
        layout.slots.forEach((slot, index) => {
          const rect = byName[`食材-${FOODS[index]}`];
          near(rect.x, slot.x);
          near(rect.y, slot.y);
          near(rect.width, slot.width);
        });

        // 顶部极简：那一条里只有返回、静音两个按钮（金币栏是显示，不是按钮），三个控件都在这条里
        expect([...m.buttonsInTopBar].sort()).toEqual(['top back', 'top mute']);
        const topRects = m.ui.filter((rect) => rect.y < TOP_BAR_HEIGHT);
        expect(topRects).toHaveLength(3);
        for (const rect of topRects) expect(rect.y + rect.height, '顶栏控件不出这条').toBeLessThanOrEqual(TOP_BAR_HEIGHT);

        // 界面（顶栏控件 + 订单气泡 + 动作按钮）占的地方不超过 35%，其余都留给游戏世界
        const total = m.viewport.width * m.viewport.height;
        const uiArea = m.ui.reduce((sum, rect) => sum + rect.width * rect.height, 0);
        expect(Math.round((uiArea / total) * 100)).toBeLessThanOrEqual(UI_SHARE_MAX);

        // 订单通过顾客的气泡显示；气泡不挡头；碗和盘子不叠在一起；耳朵不伸进顶栏
        expect(m.orderLines).toBe(3);
        const head: Rect = { x: layout.head.x + m.stage.x, y: layout.head.y + m.stage.y, width: layout.head.width, height: layout.head.height };
        expect(overlaps(m.bubble, head), '气泡不挡顾客的头').toBe(false);
        expect(gapBetween(m.bubble, head)).toBeGreaterThanOrEqual(GAP_MIN);
        expect(overlaps(m.bowl, m.plate)).toBe(false);
        if (m.earTop === null) throw new Error('读不到耳朵的位置');
        expect(m.earTop, '耳朵尖在顶栏下面').toBeGreaterThan(TOP_BAR_HEIGHT);

        // 主要文字 16–22 CSS 像素
        expect(m.fontSizes.length).toBeGreaterThan(8);
        for (const [text, size] of m.fontSizes) {
          expect(size, `「${text}」的字号`).toBeGreaterThanOrEqual(16);
          expect(size, `「${text}」的字号`).toBeLessThanOrEqual(22);
        }

        // 图都显示出来了
        expect(m.imagesNotShown).toEqual([]);
      });

      test('高对比文字：每一种「字压在底色上」都不低于 4.5:1', async ({ page, context }) => {
        await openScene(page, ROOT, style, view);
        const pointer = await pointerOf(context, page, touch);

        // 刚进店：还不能送
        await checkContrast(page, [
          ['气泡里的提示字', '.bubble-hint', '.bubble'],
          ['气泡里的订单名', '.bubble-title b', '.bubble'],
          ['订单行里的食材名', '.order-name', '.order-line'],
          ['订单行里的数量', '.order-count', '.order-line'],
          ['金币数', '.coins-value', '.top.coins'],
          ['还不能送时的按钮文字', '.action.primary span', '.action.primary'],
        ]);

        // 连续点错两次：出现手势提示
        await tap(page, pointer, page.locator(food('egg')));
        await page.waitForTimeout(160);
        await tap(page, pointer, page.locator(food('dough')));
        await expect(page.locator('.gesture-hint')).toHaveText('点草莓放进碗里');
        await checkContrast(page, [['手势提示（连续点错后）', '.gesture-hint', '.gesture-hint']]);

        // 做好了：订单行打勾，按钮亮起来
        for (const id of FIRST_ORDER) {
          await tap(page, pointer, page.locator(food(id)));
          await page.waitForTimeout(280);
        }
        await expect(page.locator('.order-line.is-done')).toHaveCount(3);
        await expect(page.locator('.action.primary')).toHaveAttribute('aria-disabled', 'false');
        await expect(page.locator('.gesture-hint')).toHaveCount(0);
        await checkContrast(page, [
          ['做完那一行的食材名', '.order-line.is-done .order-name', '.order-line.is-done'],
          ['做完那一行的数量', '.order-line.is-done .order-count', '.order-line.is-done'],
          ['可以送时的按钮文字', '.action.primary span', '.action.primary'],
          ['气泡里的「做好啦」', '.bubble-hint', '.bubble'],
        ]);
      });
    });
  }
}
