import { existsSync } from 'node:fs';
import { join } from 'node:path';
import {
  closeAllDialogs, createCharacter, downloadText, expect, gotoScene, openApp, openParentCenter,
  parentTab, playIntroStory, readSave, saveUntil, SUB, test, trackInto, passStartGate,
} from './helpers';

const p1Dist = process.env.P1_DIST;

test('旧 P1 正式构建的 IndexedDB 和导出文件均能延续到 P2', async ({ page, browser, baseURL, issues }) => {
  test.skip(!p1Dist, '用 P1_DIST 指定原版 P1 构建目录');
  expect(existsSync(join(p1Dist!, 'index.html'))).toBe(true);
  // 同一测试 origin 下先运行旧构建，再撤下旧构建。存档始终由旧游戏真实操作产生。
  await page.route('**/xiaowang/**', (route) => {
    const relative = new URL(route.request().url()).pathname.slice(SUB.length);
    return route.fulfill({ path: join(p1Dist!, relative || 'index.html') });
  });
  await openApp(page);
  await createCharacter(page, { nickname: '旧档小莓' });
  await playIntroStory(page, 'dress');
  await gotoScene(page, 'bakery');
  await expect(page.locator('.bakery')).toBeVisible();
  await gotoScene(page, 'salon');
  await page.getByRole('tab', { name: /拍照/ }).click();
  await page.getByRole('button', { name: /咔嚓！保存到相册/ }).click();
  await saveUntil(page, (s) => s.album.length === 1 && s.album[0].hasPng);
  await closeAllDialogs(page);
  await gotoScene(page, 'garden');
  await expect(page.locator('.seed-chip')).toHaveCount(4);
  const first = page.locator('.plot-tile[data-plot="0"]');
  const second = page.locator('.plot-tile[data-plot="1"]');
  for (const step of [/该浇水/, /该晒太阳/, /快来采摘/]) {
    await first.click();
    await expect(first).toHaveAccessibleName(step);
  }
  await first.click();
  await page.getByRole('button', { name: /^粉郁金香的种子/ }).click();
  await second.click();
  await expect(second).toHaveAccessibleName(/该浇水/);
  await second.click();
  await expect(second).toHaveAccessibleName(/该晒太阳/);
  await openParentCenter(page);
  await parentTab(page, /数据/);
  const backup = await downloadText(page, /导出（含照片图片）/);
  const old = (await readSave(page))!;
  expect(old.garden?.flowers).toEqual({ rose: 2, tulip: 0, sunflower: 0, lily: 0 });

  await page.unrouteAll({ behavior: 'wait' });
  await page.goto(SUB);
  await page.getByRole('button', { name: '继续扮演旧档小莓' }).click();
  await passStartGate(page);
  await expect(page.locator('.garden')).toBeVisible();
  await expect(page.locator('.seed-chip')).toHaveCount(8);
  await expect(second).toHaveAccessibleName(/粉郁金香，该晒太阳/);
  await second.click();
  await expect(second).toHaveAccessibleName(/快来采摘/);
  const updated = await saveUntil(page, (s) => (s.garden?.flowers as Record<string, number>).daisy === 0);
  expect(updated.garden?.flowers).toEqual({ ...old.garden?.flowers as object, daisy: 0, lavender: 0, carnation: 0, bluebell: 0 });
  expect(updated.inventory).toEqual(old.inventory);
  expect(updated.album).toEqual(old.album);
  expect(updated.rooms).toEqual(old.rooms);
  expect(updated.learning).toEqual(old.learning);

  const context = await browser.newContext({ baseURL });
  try {
    const imported = await context.newPage();
    trackInto(issues, imported);
    await openApp(imported);
    const chooser = imported.waitForEvent('filechooser');
    await imported.getByRole('button', { name: /选择存档文件/ }).first().click();
    await (await chooser).setFiles({ name: backup.name, mimeType: 'application/json', buffer: Buffer.from(backup.text) });
    await imported.getByRole('button', { name: /全部作为新角色加入/ }).click();
    const id = String(old.profile?.characterId);
    await expect(imported.locator('.profile-card[data-profile]')).toHaveCount(1);
    const fromBackup = (await readSave(imported, id))!;
    expect(fromBackup.inventory).toEqual(old.inventory);
    expect(fromBackup.rooms).toEqual(old.rooms);
    expect(fromBackup.album).toEqual(old.album);
    expect(fromBackup.learning).toEqual(old.learning);
    expect(fromBackup.garden?.plots).toEqual(old.garden?.plots);
    expect(fromBackup.garden?.flowers).toEqual(updated.garden?.flowers);
  } finally {
    await context.close();
  }
});
