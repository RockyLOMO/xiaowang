/**
 * 本地备份与恢复走一遍真实的界面（docs/9 §12.3、§13 任务 8）：
 * 家长中心里导出（真的触发浏览器下载）→ 删掉角色 → 把文件导回来，昵称、装扮、金币都在；
 * 同一份文件再导一次，本机已有的角色默认跳过。
 */
import type { Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { createCharacter, enterFromTown, expect, open, readCoins, readDebug, test, waitDebug } from './helpers';

/** 等某个角色进入游戏。刷新之后会回到地址栏里记着的场景，不一定是小镇 */
function inGameAs(page: Page, nickname: string): Promise<void> {
  return waitDebug(page, (debug) => debug.scene !== 'Boot' && debug.character?.nickname === nickname, `「${nickname}」进入游戏`).then(() => undefined);
}

test('备份与恢复：导出的文件在删掉角色之后能导回来，昵称、装扮、金币都在', async ({ page }) => {
  await open(page, '/');
  await createCharacter(page, '小莓');
  // 玩出一点进度：在小屋的衣柜里换上蓝裙子
  await enterFromTown(page, 'home');
  await expect(page.getByTestId('story-next')).toBeVisible();
  await page.getByTestId('story-next').click();
  await page.getByTestId('story-next').click();
  await page.getByTestId('home-wardrobe').click();
  await page.locator('[data-testid="wardrobe-pick"][data-value="dress_blue"]').click();
  await expect.poll(async () => (await readDebug(page)).character?.dress).toBe('dress_blue');

  // 导出：真的下载一个文件
  await page.getByTestId('hud-parent').click();
  await page.getByTestId('parent-tab-data').click();
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByTestId('parent-export').click()]);
  expect(download.suggestedFilename()).toMatch(/^xiaowang-backup-\d{4}-\d{2}-\d{2}\.json$/);
  const downloaded = await download.path();
  expect(downloaded).not.toBeNull();
  const buffer = await readFile(downloaded!);
  const backup = JSON.parse(buffer.toString('utf8')) as { format: string; version: number; characters: { profiles: { nickname: string; look: { outfit: { dress: string } } } }[] };
  expect(backup.format).toBe('xw-dreamtown-backup');
  expect(backup.version).toBe(1);
  expect(backup.characters.map((record) => record.profiles.nickname)).toEqual(['小莓']);
  expect(backup.characters[0]!.profiles.look.outfit.dress, '文件里记着刚换上的裙子').toBe('dress_blue');
  const file = { name: download.suggestedFilename(), mimeType: 'application/json', buffer };

  // 家长删掉了这个角色：设备上又变成空的
  await page.getByTestId('parent-delete').click();
  await page.getByTestId('parent-delete-confirm').click();
  await expect(page.getByTestId('wizard-nickname'), '删掉之后回到创建向导').toBeVisible();

  // 另一个孩子先建了自己的角色，然后家长把备份导回来
  await page.getByTestId('wizard-nickname').fill('小糖');
  for (let step = 0; step < 6; step++) await page.getByTestId('wizard-next').click();
  await page.getByTestId('wizard-done').click();
  await inGameAs(page, '小糖');
  // 新角色进小屋时，米米兔会先自动说两句
  await expect(page.getByTestId('story-next')).toBeVisible();
  await page.getByTestId('story-next').click();
  await page.getByTestId('story-next').click();
  await page.getByTestId('hud-parent').click();
  await page.getByTestId('parent-tab-data').click();
  await page.getByTestId('parent-import-file').setInputFiles(file);
  await expect(page.getByTestId('parent-import-confirm'), '先给家长预览，确认了才写入').toBeVisible();
  // 预览弹窗叠在家长中心上面：取最上面那一个
  const preview = page.locator('.xw-modal-body').last();
  await expect(preview).toContainText('这个备份里有 1 个角色');
  await expect(preview, '预览里是备份里真实的昵称').toContainText('小莓');
  await expect(preview).toContainText('新的角色');
  await page.getByTestId('parent-import-confirm').click();
  await expect(page.locator('.xw-toast')).toContainText('导入了 1 个角色');

  // 刷新之后两个角色都在；选回小莓，装扮和金币和备份时一样
  await page.reload();
  await expect(page.getByTestId('character-pick')).toHaveCount(2);
  await page.locator('.xw-list li', { hasText: '小莓' }).getByTestId('character-pick').click();
  await inGameAs(page, '小莓');
  expect((await readDebug(page)).character).toMatchObject({ nickname: '小莓', dress: 'dress_blue', coins: 25 });
  expect(await readCoins(page)).toBe(25);

  // 同一份文件再导一次：本机已经有这个角色，默认跳过，不动现在的进度
  await page.getByTestId('hud-parent').click();
  await page.getByTestId('parent-tab-data').click();
  await page.getByTestId('parent-import-file').setInputFiles(file);
  await expect(page.locator('.xw-modal-body').last()).toContainText('本机已经有这个角色');
  await expect(page.getByTestId('parent-import-overwrite-ask'), '覆盖是收不回来的，要另外明确选').toBeVisible();
  await page.getByTestId('parent-import-confirm').click();
  await expect(page.locator('.xw-toast')).toContainText('导入了 0 个角色');
  await page.reload();
  await page.locator('.xw-list li', { hasText: '小莓' }).getByTestId('character-pick').click();
  await inGameAs(page, '小莓');
  expect((await readDebug(page)).character).toMatchObject({ nickname: '小莓', dress: 'dress_blue' });
});
