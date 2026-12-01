/**
 * 稳定性（docs/9 §11.2、§11.6、§14.4）：
 * 反复进出场景不泄漏；素材加载失败时留在原地并能重试。
 */
import { createCharacter, enterFromTown, expect, open, readDebug, backToTown, tapHit, test, waitScene } from './helpers';

test('进出场景 20 次：纹理、补间、定时器、作用域、订阅和界面节点数都不持续增长', async ({ page }) => {
  // 40 次场景切换，每次都要等加载和布局稳定，给足时间
  test.setTimeout(240_000);
  await open(page, '/');
  await createCharacter(page);
  // 第一次进小屋会弹出故事对话（不能关掉）：先把两句台词点完
  await enterFromTown(page, 'home');
  await expect(page.getByTestId('story-next')).toBeVisible();
  await page.getByTestId('story-next').click();
  await page.getByTestId('story-next').click();
  await backToTown(page);
  const baseline = (await readDebug(page)).resources;
  expect(baseline.textures, '只留下常驻的素材').toBeLessThanOrEqual(4);

  for (let round = 0; round < 20; round++) {
    await enterFromTown(page, round % 2 === 0 ? 'home' : 'salon');
    await backToTown(page);
  }
  await page.waitForTimeout(600);
  const after = (await readDebug(page)).resources;
  expect(after.textures, '纹理数').toBe(baseline.textures);
  expect(after.textureBytes, '纹理解码后的字节数').toBe(baseline.textureBytes);
  expect(after.tweens, '补间数').toBeLessThanOrEqual(baseline.tweens);
  expect(after.timers, '定时器数').toBeLessThanOrEqual(baseline.timers);
  expect(after.scopes, '作用域数').toBe(baseline.scopes);
  expect(after.listeners, '订阅数').toBeLessThanOrEqual(baseline.listeners);
  expect(after.domNodes, '界面节点数').toBeLessThanOrEqual(baseline.domNodes + 2);
});

test('素材加载失败：留在原来的场景并给出重试；重试成功后才进入', async ({ page, issues }) => {
  await open(page, '/');
  await createCharacter(page);
  const pattern = '**/assets/packs/home-0.*';
  // 从这里开始出现的 404 是本用例故意制造的
  const mark = issues.length;
  await page.route(pattern, (route) => route.fulfill({ status: 404, body: 'not found' }));
  await tapHit(page, 'building:home');
  await expect(page.getByTestId('loading-retry'), '出现「再试一次」').toBeVisible({ timeout: 15_000 });
  expect((await readDebug(page)).scene, '还在小镇').toBe('Town');
  await page.unroute(pattern);
  await page.getByTestId('loading-retry').click();
  await waitScene(page, 'Home');
  // 把故意制造的 404 从问题列表里去掉；其它问题照常检查
  for (let index = issues.length - 1; index >= mark; index--) {
    if (/404|home-0/.test(issues[index]!)) issues.splice(index, 1);
  }
});
