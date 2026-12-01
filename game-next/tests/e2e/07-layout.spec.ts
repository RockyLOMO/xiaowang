/**
 * 界面布局在真实浏览器里的检查（docs/9 §11.2）：面板不超出屏幕和画布、世界区域不被面板挡住、面板的滚动位置。
 * 电脑横屏（1280×720）和手机竖屏（390×844）各量一遍。量的是页面上实际的 CSS 尺寸。
 */
import type { Page } from '@playwright/test';
import { createCharacter, enterFromTown, expect, open, playStoryToShop, readDebug, tapHit, test } from './helpers';

const LANDSCAPE = { width: 1280, height: 720 };
const PHONE = { width: 390, height: 844 };

interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
  width: number;
  height: number;
}

interface Measured {
  viewport: { width: number; height: number };
  canvas: Box;
  panel: Box;
  /** 世界区域（只读调试快照里的游戏逻辑坐标）换算成页面坐标 */
  world: Box;
}

/** 量面板、画布和世界区域在页面上的位置 */
async function measure(page: Page): Promise<Measured> {
  const debug = await readDebug(page);
  return page.evaluate(
    ({ world, gameWidth }) => {
      const box = (element: Element): Box => {
        const rect = element.getBoundingClientRect();
        return { left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom, width: rect.width, height: rect.height };
      };
      const canvas = box(document.querySelector('#game-root canvas')!);
      const unit = canvas.width / gameWidth;
      return {
        viewport: { width: innerWidth, height: innerHeight },
        canvas,
        panel: box(document.querySelector('.xw-panel')!),
        world: {
          left: canvas.left + world.x * unit,
          top: canvas.top + world.y * unit,
          right: canvas.left + (world.x + world.width) * unit,
          bottom: canvas.top + (world.y + world.height) * unit,
          width: world.width * unit,
          height: world.height * unit,
        },
      };
    },
    { world: debug.world, gameWidth: debug.width },
  );
}

/** 面板完整地落在屏幕里、横向不超出画布 */
function expectPanelInside(result: Measured): void {
  expect(result.panel.width, '面板有宽度').toBeGreaterThan(100);
  expect(result.panel.height, '面板有高度').toBeGreaterThan(100);
  expect(result.panel.left, '面板不超出屏幕左边').toBeGreaterThanOrEqual(0);
  expect(result.panel.right, '面板不超出屏幕右边').toBeLessThanOrEqual(result.viewport.width);
  expect(result.panel.top, '面板不超出屏幕上边').toBeGreaterThanOrEqual(0);
  expect(result.panel.bottom, '面板不超出屏幕下边').toBeLessThanOrEqual(result.viewport.height);
  expect(result.panel.left, '面板不超出画布左边').toBeGreaterThanOrEqual(result.canvas.left - 0.5);
  expect(result.panel.right, '面板不超出画布右边').toBeLessThanOrEqual(result.canvas.right + 0.5);
}

/** 进小屋并把开头的故事对话点完，停在「挪一件家具」那一步 */
async function enterHome(page: Page): Promise<void> {
  await createCharacter(page);
  await enterFromTown(page, 'home');
  await expect(page.getByTestId('story-next')).toBeVisible();
  await page.getByTestId('story-next').click();
  await page.getByTestId('story-next').click();
}

const scrollTop = (page: Page): Promise<number> => page.locator('.xw-panel').evaluate((element) => Math.round(element.scrollTop));

test('电脑横屏：家具面板和衣柜面板在画布右边，不压住世界，不超出屏幕', async ({ page }) => {
  await page.setViewportSize(LANDSCAPE);
  await open(page, '/');
  await enterHome(page);
  const panels = [
    { show: async (): Promise<void> => tapHit(page, 'furniture:f_lamp'), panelId: 'panel-furniture' },
    { show: async (): Promise<void> => page.getByTestId('home-wardrobe').click(), panelId: 'panel-wardrobe' },
  ];
  for (const { show, panelId } of panels) {
    await show();
    await expect(page.getByTestId(panelId)).toBeVisible();
    // 面板出现后布局要再量一次，世界才让开
    await expect.poll(async () => (await measure(page)).world.right, '世界的右边让到面板左边').toBeLessThanOrEqual((await measure(page)).panel.left + 1);
    const result = await measure(page);
    expectPanelInside(result);
    expect(result.panel.left, '面板在世界右边').toBeGreaterThan(result.world.right - 1);
    expect(result.world.height, '横屏的面板不占用世界的高度').toBeGreaterThan(400);
    expect(result.world.width, '世界没有被挤成半宽').toBeGreaterThan(500);
  }
});

test('手机竖屏：家具面板在画布下方，不超出屏幕；世界占满宽度，整个在面板上方', async ({ page }) => {
  await page.setViewportSize(PHONE);
  await open(page, '/');
  await enterHome(page);
  await tapHit(page, 'furniture:f_lamp');
  await expect(page.getByTestId('panel-furniture')).toBeVisible();
  await expect.poll(async () => (await measure(page)).world.bottom, '世界的底边让到面板顶边').toBeLessThanOrEqual((await measure(page)).panel.top + 1);
  const result = await measure(page);
  // 回归：以前面板比屏幕宽 12 像素（右边被切掉），世界被挤成左半边、藏在了面板后面
  expectPanelInside(result);
  expect(result.world.left, '世界从画布左边开始').toBeCloseTo(result.canvas.left, 0);
  expect(result.world.right, '世界到画布右边为止').toBeCloseTo(result.canvas.right, 0);
  expect(result.world.height, '世界还留着看得见的一块').toBeGreaterThan(150);
  expect(result.world.top, '世界在故事提示条下面').toBeGreaterThanOrEqual(170);
  expect(await page.evaluate(() => document.documentElement.scrollWidth), '页面不出现横向滚动').toBe(PHONE.width);
});

test('面板的滚动位置：重画时保住；收起再打开、换成别的面板时从头看起', async ({ page }) => {
  await page.setViewportSize(PHONE);
  await open(page, '/');
  await enterHome(page);
  await tapHit(page, 'furniture:f_lamp');
  await expect(page.getByTestId('panel-furniture')).toBeVisible();
  // 竖屏里家具面板比可视高度长：把它滚到底
  await page.getByTestId('furniture-rotate').scrollIntoViewIfNeeded();
  const bottom = await scrollTop(page);
  expect(bottom, '面板确实滚动过').toBeGreaterThan(0);
  // 点方向键会让场景重画、面板重新生成：滚动位置不该跳回顶部，否则孩子每按一下都要重新滚
  await page.getByTestId('furniture-right').click();
  await expect(page.getByTestId('furniture-rotate')).toBeInViewport();
  expect(await scrollTop(page), '重画之后还在底部').toBe(bottom);
  await page.getByTestId('furniture-rotate').click();
  await expect(page.getByTestId('furniture-rotate')).toBeInViewport();
  expect(await scrollTop(page), '再重画一次也还在底部').toBe(bottom);
  // 收起以后再打开：从头看起
  await page.locator('.xw-panel button[aria-label="收起"]').click();
  await expect(page.getByTestId('panel-furniture')).toBeHidden();
  await tapHit(page, 'furniture:f_lamp');
  await expect(page.getByTestId('panel-furniture')).toBeVisible();
  expect(await scrollTop(page), '重新打开的面板从顶部开始').toBe(0);
  // 滚到底以后换一种面板：新面板从顶部开始，不带上一面板的滚动位置
  await page.getByTestId('furniture-rotate').scrollIntoViewIfNeeded();
  expect(await scrollTop(page)).toBeGreaterThan(0);
  await page.getByTestId('home-wardrobe').click();
  await expect(page.getByTestId('panel-wardrobe')).toBeVisible();
  expect(await scrollTop(page), '换了一种面板，从顶部开始').toBe(0);
});

test('手机竖屏：从滚过的任务板来到精品店，精品店列表从顶部开始，角色完整地在面板上方', async ({ page }) => {
  test.setTimeout(120_000);
  await page.setViewportSize(PHONE);
  await open(page, '/');
  await createCharacter(page);
  await playStoryToShop(page);
  await expect(page.getByTestId('shop')).toBeVisible();
  // 回归：任务板为了点「交付」被滚下去过，这段滚动位置曾被带进精品店，把标题和分类标签顶出了可视区
  expect(await scrollTop(page), '精品店从顶部开始').toBe(0);
  await expect(page.getByTestId('shop-coins')).toBeInViewport();
  await expect.poll(async () => (await measure(page)).world.bottom, '世界的底边让到面板顶边').toBeLessThanOrEqual((await measure(page)).panel.top + 1);
  const result = await measure(page);
  expectPanelInside(result);
  expect(result.world.height, '放得下整个角色').toBeGreaterThan(200);
  expect(result.world.left).toBeCloseTo(result.canvas.left, 0);
  expect(result.world.right).toBeCloseTo(result.canvas.right, 0);
});
