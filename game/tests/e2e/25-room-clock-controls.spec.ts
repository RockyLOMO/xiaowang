import { expect, test } from '@playwright/test';
import { openApp, passStartGate } from './helpers';

test('桌面端 1280x720：创建角色、房间时钟、3类互动与房间分页均无滚动条', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await openApp(page);

  await page.getByRole('button', { name: /开始创建我的角色/ }).click();
  await page.getByRole('button', { name: '下一步 →' }).click();
  await expect(page.locator('.step-grid-2x2')).toBeVisible();

  const createScroll = await page.evaluate(() => ({
    doc: document.documentElement.scrollHeight > document.documentElement.clientHeight,
    steps: (() => {
      const el = document.querySelector('.create-steps');
      return el ? el.scrollHeight > el.clientHeight : false;
    })(),
  }));
  expect(createScroll).toEqual({ doc: false, steps: false });
  await page.screenshot({ path: 'test-results/verify-create-step2.png' });

  for (let i = 0; i < 4; i++) {
    await page.getByRole('button', { name: '下一步 →' }).click();
  }
  await page.getByRole('button', { name: /拿到钥匙/ }).click();
  await passStartGate(page);

  const guide = page.getByRole('dialog', { name: '新家的钥匙' });
  await guide.waitFor({ state: 'visible', timeout: 2500 }).catch(() => {});
  if (await guide.isVisible()) {
    await guide.getByRole('button', { name: /你好呀/ }).click();
    await guide.getByRole('button', { name: /去我的秘密小屋/ }).click();
    await expect(guide).toBeHidden();
  }

  await expect(page.locator('.room-editor')).toBeVisible({ timeout: 15_000 });
  await expect(page.locator('[data-def="clock"]')).toBeVisible();
  await expect(page.locator('[data-character="1"]')).toBeVisible();
  await expect(page.locator('.room-controls-3')).toBeVisible();

  // 测试切换：雪天、跳舞、傍晚
  await page.getByRole('button', { name: /下雪/ }).click();
  await expect(page.locator('.room-svg.is-snowy')).toBeVisible();
  await page.getByRole('button', { name: /跳舞/ }).click();
  await expect(page.locator('.room-character.char-action-dance')).toBeVisible();
  await page.getByRole('button', { name: /傍晚/ }).click();
  await expect(page.locator('.room-svg.is-evening')).toBeVisible();

  const playScroll = await page.evaluate(() => {
    const tray = document.querySelector('.room-tray');
    return {
      doc: document.documentElement.scrollHeight > document.documentElement.clientHeight,
      tray: tray ? tray.scrollHeight > tray.clientHeight : false,
    };
  });
  expect(playScroll).toEqual({ doc: false, tray: false });
  await page.screenshot({ path: 'test-results/verify-home-play.png' });

  // 切换到房间模式，验证分页无滚动条
  await page.getByRole('tab', { name: /房间/ }).click();
  await expect(page.locator('.room-themes-grid')).toBeVisible();
  const roomScroll = await page.evaluate(() => {
    const tray = document.querySelector('.room-tray');
    return {
      doc: document.documentElement.scrollHeight > document.documentElement.clientHeight,
      tray: tray ? tray.scrollHeight > tray.clientHeight : false,
      themes: document.querySelectorAll('.room-themes-grid .theme-option').length,
    };
  });
  expect(roomScroll.doc).toBe(false);
  expect(roomScroll.tray).toBe(false);
  expect(roomScroll.themes).toBeLessThanOrEqual(4);
  await page.screenshot({ path: 'test-results/verify-home-room.png' });
});
