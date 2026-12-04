import { expect as rawExpect, test as rawTest } from '@playwright/test';
import { content, createCharacter, dismissGuide, expect, gotoScene, lastClipAfter, openApp, openParentCenter, passStartGate, SUB, test } from './helpers';

/**
 * 28 号方案 §6、§9：离线外壳（Service Worker）的实测。
 * - 正常加载之后断网：刷新能重新打开，所有已解锁的场景（包括按需加载的分包）和语音都照常；
 * - 关掉原来的窗口后新开标签页（这一页里还没点过「开始游戏」）：断网也能打开，资源全部命中缓存；
 * - 第一次就断网、没有任何缓存：打不开，并说明原因（不伪造成功）。
 */
test('正常加载后断网：刷新、新标签页都能进游戏，所有已解锁场景和语音照常', async ({ page, context }) => {
  test.setTimeout(300_000);
  await page.setViewportSize({ width: 1366, height: 768 });
  await openApp(page);
  await createCharacter(page);
  await dismissGuide(page);
  // 离线外壳已经接管页面
  await expect.poll(() => page.evaluate(() => Boolean(navigator.serviceWorker?.controller)), { timeout: 20_000, message: 'Service Worker 没有接管页面' }).toBe(true);
  // 花园要先去美妆间和甜品屋才开放
  await gotoScene(page, 'salon');
  await page.getByRole('tab', { name: /自由装扮/ }).click();
  await gotoScene(page, 'bakery');
  await gotoScene(page, 'town');

  await context.setOffline(true);
  try {
    // 断网刷新：app shell、内容、分包和语音全部来自缓存
    await page.reload();
    await expect(page.locator('.town-canvas')).toBeVisible({ timeout: 60_000 });
    await expect(page.locator('#loading-root')).toBeHidden();
    for (const [scene, selector] of [['home', '.room-editor'], ['salon', '.salon'], ['bakery', '.bakery'], ['english', '.english-room'], ['album', '.album'], ['garden', '.garden']] as const) {
      await gotoScene(page, scene);
      await expect(page.locator(selector), `断网后进入 ${scene}`).toBeVisible({ timeout: 30_000 });
    }
    // 家长中心：长按加乘法题验证之后才显示（它的分包同样来自缓存）
    await openParentCenter(page);
    await page.getByRole('button', { name: '回到小镇地图' }).click();
    await expect(page.locator('.town-canvas')).toBeVisible();
    // 语音照常：从缓存播放
    await gotoScene(page, 'salon');
    await page.getByRole('tab', { name: /自由装扮/ }).click();
    const clip = await lastClipAfter(page, () => page.locator('.salon-side .item-tile', { hasText: 'blue dress' }).first().click());
    expect(clip).toBe(`voice.${content.defaultVoice()}.blue-dress`);

    // 同一个角色同一时间只能在一个窗口里玩（Web Locks，页签关掉就释放）：先关掉第一个窗口，再开新的
    await page.close();
    const second = await context.newPage();
    await second.setViewportSize({ width: 1366, height: 768 });
    await second.goto(SUB);
    await expect(second.locator('.profile-card[data-profile]')).toHaveCount(1);
    await second.getByRole('button', { name: /继续/ }).first().click();
    await passStartGate(second);
    // 「继续」回到这个角色上次所在的场景（这里停在美妆间），加载界面已经收起
    await expect(second.locator('#loading-root')).toBeHidden();
    await expect(second.locator('#app[data-game-scene="salon"] .salon')).toBeVisible({ timeout: 30_000 });
    await second.close();
  } finally {
    await context.setOffline(false);
  }
});

// 第一次就断网、没有任何缓存：连 index.html 都取不到，浏览器直接显示自己的断网页（应用没有机会显示任何东西）。
// 这一条会有意失败的网络请求，所以不用带「零错误」断言的 test。
rawTest('第一次就断网、没有任何缓存：打不开（浏览器报断网），不会假装成功', async ({ browser, baseURL }) => {
  const context = await browser.newContext({ viewport: { width: 1366, height: 768 } });
  try {
    await context.setOffline(true);
    const page = await context.newPage();
    await rawExpect(page.goto(`${baseURL}${SUB}`)).rejects.toThrow(/ERR_INTERNET_DISCONNECTED/);
  } finally {
    await context.close();
  }
});
