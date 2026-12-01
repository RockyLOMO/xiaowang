/**
 * 日常委托的规则在真实浏览器里的验证（docs/9 §9.2、§11.5、§12.2、§14.2）：
 * 提示阶梯、跳过、取消、数物、画布上的点选、点得很快也不丢。
 */
import type { Page } from '@playwright/test';
import {
  acceptOffer,
  clickDock,
  createCharacter,
  currentChallenge,
  deliverAndRead,
  enterFromTown,
  expect,
  open,
  readCoins,
  readDebug,
  solveCount,
  solveListen,
  tapHit,
  test,
  waitDebug,
} from './helpers';

/** 甜品屋的委托按模板接：心愿板上每张卡片用模板 ID 标注 */
async function acceptTemplate(page: Page, templateId: string): Promise<void> {
  await clickDock(page, 'bakery-offers');
  await page.getByTestId(`offer-${templateId}`).getByTestId('offer-accept').click();
  await expect(page.getByTestId('task-board')).toBeVisible();
}

test('请提示到第 3 级（看到中文意思）之后做对：算提示后完成，只拿基础工资 6 币', async ({ page }, testInfo) => {
  await open(page, '/');
  await createCharacter(page);
  await enterFromTown(page, 'salon');
  await acceptOffer(page, 'salon-offers');
  await expect(page.locator('.xw-prompt')).toBeVisible({ timeout: 12_000 });
  for (let level = 1; level <= 3; level++) await page.getByTestId('task-hint').click();
  expect((await currentChallenge(page)).steps[0]?.hidden).toEqual([]);
  // 第 3 级：中文意思显示出来
  await expect(page.locator('.xw-bubble')).toContainText('客人想要');
  expect(await readCoins(page), '请提示不扣钱').toBe(25);
  await page.screenshot({ path: testInfo.outputPath('hint-3.png') });
  await solveListen(page);
  const text = await deliverAndRead(page);
  expect(text).toContain('下次可以试着自己想一想');
  expect(text).toContain('+6 个星星币');
  expect(await readCoins(page)).toBe(31);
});

test('提示阶梯一共 5 级：第 4 级划掉一个错误选项，第 5 级一起完成', async ({ page }) => {
  await open(page, '/');
  await createCharacter(page);
  await enterFromTown(page, 'salon');
  await acceptOffer(page, 'salon-offers');
  await expect(page.locator('.xw-prompt')).toBeVisible({ timeout: 12_000 });
  for (let level = 1; level <= 4; level++) await page.getByTestId('task-hint').click();
  const middle = await currentChallenge(page);
  expect(middle.steps[0]?.hidden).toHaveLength(1);
  expect(middle.steps[0]?.status).toBe('active');
  const removed = middle.steps[0]!.hidden![0]!;
  const hidden = page.locator(`[data-testid="task-candidate"][data-value="${removed}"]`);
  await expect(hidden).toBeDisabled();
  await expect(hidden).toContainText('排除了');
  // 划掉的不可能是正确答案
  expect(middle.steps[0]!.correct).not.toContain(removed);
  await page.getByTestId('task-hint').click();
  expect((await currentChallenge(page)).steps[0]?.status).toBe('solved');
  await expect(page.getByTestId('task-deliver')).toBeVisible();
  await page.getByTestId('task-deliver').click();
  await expect(page.getByTestId('settle-gains')).toContainText('+6 个星星币');
  expect(await readCoins(page)).toBe(31);
});

test('跳过这一步再交付：只拿 2 个币的生活感谢', async ({ page }) => {
  await open(page, '/');
  await createCharacter(page);
  await enterFromTown(page, 'salon');
  await acceptOffer(page, 'salon-offers');
  await page.getByTestId('task-skip').click();
  await expect(page.getByTestId('task-board')).toContainText('这一步跳过了');
  const text = await deliverAndRead(page);
  expect(text).toContain('+2 个星星币');
  expect(await readCoins(page)).toBe(27);
});

test('取消委托不扣钱，取消后可以重新接', async ({ page }) => {
  await open(page, '/');
  await createCharacter(page);
  await enterFromTown(page, 'bakery');
  await acceptTemplate(page, 'bakery.count.place');
  const first = await currentChallenge(page);
  await page.getByTestId('task-cancel').click();
  await page.getByTestId('task-cancel-confirm').click();
  await expect(page.getByTestId('task-board')).toBeHidden();
  expect(await readCoins(page)).toBe(25);
  expect((await readDebug(page)).challenge).toBeNull();
  await acceptTemplate(page, 'bakery.count.place');
  const second = await currentChallenge(page);
  expect(second.id).not.toBe(first.id);
});

test('甜品屋「按数量装盘」：按数量点「多放一个」，做对了拿 8 币；点得很快也不丢', async ({ page }, testInfo) => {
  await open(page, '/');
  await createCharacter(page);
  await enterFromTown(page, 'bakery');
  await acceptTemplate(page, 'bakery.count.place');
  const step = (await currentChallenge(page)).steps[0]!;
  expect(step.prePlaced).toEqual([]);
  await page.screenshot({ path: testInfo.outputPath('bakery-order.png') });
  await solveCount(page);
  expect((await currentChallenge(page)).steps[0]?.status).toBe('solved');
  await page.screenshot({ path: testInfo.outputPath('bakery-solved.png') });
  const text = await deliverAndRead(page);
  expect(text).toContain('全部自己做出来的');
  expect(text).toContain('+8 个星星币');
  expect(await readCoins(page)).toBe(33);
});

test('甜品屋「添满」：数量不对时不算完成，也不扣钱；添到目标再做', async ({ page }) => {
  await open(page, '/');
  await createCharacter(page);
  await enterFromTown(page, 'bakery');
  await acceptTemplate(page, 'bakery.count.top_up');
  const step = (await currentChallenge(page)).steps[0]!;
  expect(step.prePlaced).toHaveLength(1);
  // 盘子里一开始就有的数量要显示出来
  await expect(page.locator('.xw-count-value').first()).toHaveText(String(step.prePlaced![0]!.count));
  // 一个都不添就说做好了：不对，还在进行中，钱不变
  await page.getByTestId('task-submit').click();
  await waitDebug(page, (d) => (d.challenge?.steps[0]?.status === 'active'), '还在进行中');
  expect(await readCoins(page)).toBe(25);
  await solveCount(page);
  const text = await deliverAndRead(page);
  expect(text).toContain('+6 个星星币');
  expect(await readCoins(page)).toBe(31);
});

test('甜品屋：直接点画布上的食材碗也能放，点盘子能拿走', async ({ page }) => {
  await open(page, '/');
  await createCharacter(page);
  await enterFromTown(page, 'bakery');
  await acceptTemplate(page, 'bakery.count.place');
  const step = (await currentChallenge(page)).steps[0]!;
  const target = step.targets![0]!;
  const row = step.targets!.findIndex((entry) => entry.item === target.item);
  const counter = page.locator('.xw-count-value').nth(row);
  await expect(counter).toHaveText('0');
  // 点两下食材碗
  await tapHit(page, `bowl:${target.item}`);
  await tapHit(page, `bowl:${target.item}`);
  await expect(counter).toHaveText('2');
  // 点一下盘子：拿走最后放的一个
  await tapHit(page, `tray:${target.tray}`);
  await expect(counter).toHaveText('1');
});
