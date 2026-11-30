import { test, expect, openApp, createCharacter, dismissGuide, closeCelebrations } from './helpers';

test('照顾猫咪：听懂心愿才执行动作，重复打开后释放菜单', async ({ page }) => {
  await openApp(page);
  await createCharacter(page, { pet: /小猫咪/ });
  await dismissGuide(page);
  const open = page.getByRole('button', { name: /^照顾小伙伴/ });
  const dialog = page.getByRole('dialog', { name: '我的小伙伴' });
  const client = await page.context().newCDPSession(page);
  const heap = async () => {
    await client.send('HeapProfiler.collectGarbage');
    return (await client.send('Runtime.getHeapUsage')).usedSize;
  };
  const baseline = await heap();
  for (let i = 0; i < 30; i++) {
    await open.click();
    await dialog.getByRole('button', { name: '听英语照顾它' }).click();
    await dialog.getByRole('button', { name: /摸摸/ }).click();
    await expect(dialog).toContainText('再听听');
    await dialog.getByRole('button', { name: /喂食/ }).click();
    await closeCelebrations(page);
    await expect(dialog).toContainText('做对啦');
    await dialog.getByRole('button', { name: /抱抱/ }).click();
    await expect(dialog).toHaveCount(0);
  }
  const delta = await heap() - baseline;
  console.log('Cat care retained JS heap delta (bytes):', delta);
  expect(delta).toBeLessThan(8 * 1024 * 1024);
});
