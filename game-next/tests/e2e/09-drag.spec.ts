/**
 * 拖动家具（docs/9 §13 P0-R 门槛里的「家具拖动」，§14.3「拖放失败时可点选替代」）。
 * 鼠标和触摸各拖一次：按住台灯，拖到另一个格子，松手；再「点一下选中、点一下空地」挪一次。
 * 默认房间里台灯在 (10,3)；(5,3) 和 (7,3) 是空格子。
 */
import type { Page } from '@playwright/test';
import { continueAfterReload, createCharacter, enterFromTown, expect, gamePoint, open, readDebug, tapHit, tapRoomCell, test, trackInto } from './helpers';

/** 房间是 12 列 8 行，等比放进世界区域并居中 */
function cellCenter(debug: Awaited<ReturnType<typeof readDebug>>, col: number, row: number): { x: number; y: number } {
  const tile = Math.min(debug.world.width / 12, debug.world.height / 8);
  const originX = debug.world.x + (debug.world.width - tile * 12) / 2;
  const originY = debug.world.y + (debug.world.height - tile * 8) / 2;
  return { x: originX + (col + 0.5) * tile, y: originY + (row + 0.5) * tile };
}

/** 等到某个可点的东西落在第 col 列、第 row 行的格子中心（2 个逻辑像素以内） */
async function expectHitAt(page: Page, name: string, col: number, row: number): Promise<void> {
  const centered = async (): Promise<boolean> => {
    const debug = await readDebug(page);
    const center = cellCenter(debug, col, row);
    const hit = debug.hitAreas[name];
    return hit !== undefined && Math.abs(hit.x - center.x) < 2 && Math.abs(hit.y - center.y) < 2;
  };
  await expect.poll(centered, { message: `${name} 在第 ${col} 列、第 ${row} 行` }).toBe(true);
}

/** 进小屋、把开头的故事对话点完；确认台灯还在默认的位置 */
async function enterHomeWithLamp(page: Page): Promise<void> {
  await open(page, '/');
  await createCharacter(page);
  await enterFromTown(page, 'home');
  await expect(page.getByTestId('story-next')).toBeVisible();
  await page.getByTestId('story-next').click();
  await page.getByTestId('story-next').click();
  await expectHitAt(page, 'furniture:f_lamp', 10, 3);
}

/** 台灯热区中心的页面坐标 */
async function lampPoint(page: Page): Promise<{ x: number; y: number }> {
  const hit = (await readDebug(page)).hitAreas['furniture:f_lamp'];
  expect(hit).toBeDefined();
  return gamePoint(page, hit!.x, hit!.y);
}

test('鼠标拖动家具：松手后待在新格子，不会当成点选；点一下空地也能挪过去；刷新后还在', async ({ page }) => {
  await enterHomeWithLamp(page);

  // 按住台灯，拖到 (5,3)，松手
  const from = await lampPoint(page);
  const target = cellCenter(await readDebug(page), 5, 3);
  const to = await gamePoint(page, target.x, target.y);
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(to.x, to.y, { steps: 12 });
  await page.mouse.up();
  await expectHitAt(page, 'furniture:f_lamp', 5, 3);
  // 拖动不是点选：不弹出家具的操作面板
  await page.waitForTimeout(150);
  await expect(page.getByTestId('panel-furniture')).toBeHidden();
  // 挪了一件家具，新手故事往前走了一步
  await expect(page.locator('.xw-story')).toContainText('摸摸你的小伙伴');

  // 点选替代：点一下台灯选中，再点一下空地 (7,3)
  await tapHit(page, 'furniture:f_lamp');
  await expect(page.getByTestId('panel-furniture')).toBeVisible();
  await tapRoomCell(page, 7, 3);
  await expectHitAt(page, 'furniture:f_lamp', 7, 3);

  // 刷新之后还在最后的位置
  await page.reload();
  await continueAfterReload(page, 'Home');
  await expectHitAt(page, 'furniture:f_lamp', 7, 3);
});

test('手机上用手指拖动家具：真实的触摸按下、移动、抬起', async ({ browser, baseURL, issues }) => {
  // 另开一个带触摸的浏览器环境（系统 Chrome，390×844，两倍像素）
  const context = await browser.newContext({ baseURL, viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true, locale: 'zh-CN' });
  const page = await context.newPage();
  trackInto(issues, page);
  try {
    await enterHomeWithLamp(page);
    expect((await readDebug(page)).mode).toBe('portrait');

    // 手指按住台灯，拖到 (5,3)，抬起
    const from = await lampPoint(page);
    const target = cellCenter(await readDebug(page), 5, 3);
    const to = await gamePoint(page, target.x, target.y);
    const cdp = await context.newCDPSession(page);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: from.x, y: from.y }] });
    for (let step = 1; step <= 12; step++) {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: from.x + ((to.x - from.x) * step) / 12, y: from.y + ((to.y - from.y) * step) / 12 }] });
    }
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await expectHitAt(page, 'furniture:f_lamp', 5, 3);
    await page.waitForTimeout(150);
    await expect(page.getByTestId('panel-furniture')).toBeHidden();
    await expect(page.locator('.xw-story')).toContainText('摸摸你的小伙伴');

    // 点选替代：手指点一下台灯，再点一下空地 (7,3)
    const lamp = await lampPoint(page);
    await page.touchscreen.tap(lamp.x, lamp.y);
    await expect(page.getByTestId('panel-furniture')).toBeVisible();
    const empty = cellCenter(await readDebug(page), 7, 3);
    const emptyPoint = await gamePoint(page, empty.x, empty.y);
    await page.touchscreen.tap(emptyPoint.x, emptyPoint.y);
    await expectHitAt(page, 'furniture:f_lamp', 7, 3);
  } finally {
    await context.close();
  }
});
