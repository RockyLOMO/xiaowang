/**
 * 手机竖屏（390×844）下的真实流程（docs/9 §11.2、§14.3）：
 * 整条新手故事在竖屏里走通；所有可见按钮的触控热区都不小于 48 个 CSS 像素。
 */
import type { Page } from '@playwright/test';
import {
  continueAfterReload,
  createCharacter,
  currentChallenge,
  enterFromTown,
  expect,
  open,
  readCoins,
  readDebug,
  tapHit,
  test,
  waitScene,
} from './helpers';

const PHONE = { width: 390, height: 844 };

/** 量一遍界面上所有看得见的按钮：在屏幕上的实际尺寸都要不小于 48 像素 */
async function expectTouchTargets(page: Page, where: string): Promise<void> {
  const small = await page.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>('.xw-ui button')]
      .filter((button) => button.getClientRects().length > 0)
      .map((button) => {
        const rect = button.getBoundingClientRect();
        return { label: button.getAttribute('aria-label') ?? button.textContent ?? '', width: Math.round(rect.width * 10) / 10, height: Math.round(rect.height * 10) / 10 };
      })
      .filter((button) => button.width < 47.5 || button.height < 47.5),
  );
  expect(small, `${where}：所有可见按钮的触控热区都不小于 48 像素`).toEqual([]);
}

test('手机竖屏：建角色 → 小镇 → 小屋 → 衣帽间 → 精品店，一路都能点', async ({ page }, testInfo) => {
  await page.setViewportSize(PHONE);
  await open(page, '/');
  await expect(page.getByTestId('wizard')).toBeVisible();
  await page.getByTestId('wizard-nickname').fill('小莓');
  await expectTouchTargets(page, '创建向导');
  for (let step = 0; step < 6; step++) {
    await expectTouchTargets(page, `创建向导第 ${step + 1} 步`);
    await page.getByTestId('wizard-next').click();
  }
  await page.getByTestId('wizard-done').click();
  await waitScene(page, 'Town');
  expect((await readDebug(page)).mode).toBe('portrait');
  await expectTouchTargets(page, '小镇');
  await page.screenshot({ path: testInfo.outputPath('phone-town.png') });

  await enterFromTown(page, 'home');
  await expect(page.getByTestId('story-next')).toBeVisible();
  await expectTouchTargets(page, '故事对话');
  await page.screenshot({ path: testInfo.outputPath('phone-home.png') });
  await page.getByTestId('story-next').click();
  await page.getByTestId('story-next').click();
  await tapHit(page, 'furniture:f_lamp');
  await expect(page.getByTestId('panel-furniture')).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath('phone-furniture.png') });
  await page.getByTestId('furniture-left').click();
  await page.getByTestId('home-pet').click();
  await page.getByTestId('pet-pet').click();
  await expect(page.getByTestId('story-option').first()).toBeVisible();
  await expectTouchTargets(page, '故事选择');
  await page.locator('[data-testid="story-option"][data-value="0"]').click();
  await page.getByTestId('story-go').click();
  await waitScene(page, 'Salon');
  await page.getByTestId('salon-offers').click();
  await page.getByTestId('offer-story').getByTestId('offer-accept').click();
  await expect(page.locator('.xw-prompt')).toBeVisible({ timeout: 12_000 });
  await expectTouchTargets(page, '任务板');
  await page.screenshot({ path: testInfo.outputPath('phone-task.png') });
  for (const step of (await currentChallenge(page)).steps) {
    await page.locator(`[data-testid="task-candidate"][data-value="${step.correct?.[0]}"]`).click();
  }
  await expect(page.getByTestId('task-deliver')).toBeVisible();
  await page.getByTestId('task-deliver').click();
  await expect(page.getByTestId('settle-gains')).toBeVisible();
  await expectTouchTargets(page, '结算弹窗');
  await page.getByTestId('settle-stay').click();
  await page.getByTestId('story-go').click();
  await waitScene(page, 'Shop');
  await expect(page.getByTestId('shop')).toBeVisible();
  await expectTouchTargets(page, '精品店');
  await page.screenshot({ path: testInfo.outputPath('phone-shop.png') });
  expect(await readCoins(page)).toBe(52);
});

test('手机竖屏刷新后回到原场景', async ({ page }) => {
  await page.setViewportSize(PHONE);
  await open(page, '/');
  await createCharacter(page);
  await enterFromTown(page, 'salon');
  await page.reload();
  const debug = await continueAfterReload(page, 'Salon');
  expect(debug.mode).toBe('portrait');
  expect(debug.width).toBe(640);
});
