/**
 * 休息提醒和「一次最多玩」在真实浏览器里的验证（docs/9 §9.3、任务 8）。
 *
 * 测试构建里用 ?xwTimeScale 让休息提醒的时钟走得快一些（120 = 1 秒算 2 分钟），不用真的等十几分钟。
 * 这个参数只有测试构建和开发服务器认识；正式构建里时钟恒为正常速度，scripts/check-dist.mjs 会核对它没有残留。
 * 记进存档的游戏时长始终按真实时间算，不受倍速影响。
 */
import { acceptOffer, continueAfterReload, createCharacter, deliverAndRead, enterFromTown, expect, open, readCoins, readDebug, solveListen, test } from './helpers';

/** 120 倍速：默认的 15 分钟提醒在 7.5 秒后到点 */
const FAST = '/?xwTimeScale=120';

test('休息提醒：玩满 15 分钟后先保存再提醒；提醒不能随手关掉；继续之后重新计时；去休息就回到选角色', async ({ page }, testInfo) => {
  await open(page, FAST);
  await createCharacter(page);
  const reminder = page.getByTestId('rest-reminder');
  await expect(reminder).toBeVisible({ timeout: 20_000 });
  await expect(reminder).toHaveAttribute('data-kind', 'rest');
  await expect(page.locator('.xw-modal-title')).toHaveText('休息一下眼睛吧');
  await expect(page.locator('.xw-dialog-speaker')).toHaveText('米米兔');
  await expect(reminder).toContainText('「小莓」玩了好一会儿啦');
  await expect(reminder).toContainText('进度都保存好了');
  await expect(reminder).toContainText('不会少');
  // 两个选择都是一整行的大按钮，文字都居中
  const choices = await reminder.locator('button').evaluateAll((buttons) =>
    buttons.map((node) => {
      const rect = node.getBoundingClientRect();
      const range = document.createRange();
      range.selectNodeContents(node);
      const text = range.getBoundingClientRect();
      return { height: rect.height, centered: Math.abs((text.left + text.right) / 2 - (rect.left + rect.right) / 2) < 3 };
    }),
  );
  expect(choices).toHaveLength(2);
  for (const choice of choices) {
    expect(choice.height, '触控热区不小于 48 像素').toBeGreaterThanOrEqual(48);
    expect(choice.centered, '按钮文字居中').toBe(true);
  }
  await page.screenshot({ path: testInfo.outputPath('rest-reminder-landscape.png') });
  // 竖屏再看一眼：提醒完整地落在屏幕里
  await page.setViewportSize({ width: 390, height: 844 });
  await expect.poll(async () => reminder.evaluate((node) => node.getBoundingClientRect().left)).toBeGreaterThanOrEqual(0);
  await page.screenshot({ path: testInfo.outputPath('rest-reminder-portrait.png') });
  const card = await page.locator('.xw-modal-card').boundingBox();
  expect(card).not.toBeNull();
  expect(card!.x).toBeGreaterThanOrEqual(0);
  expect(card!.x + card!.width, '竖屏下提醒不超出屏幕右边').toBeLessThanOrEqual(390);
  expect(card!.y + card!.height).toBeLessThanOrEqual(844);
  await page.setViewportSize({ width: 1280, height: 720 });
  // 不能随手关掉：没有关闭按钮，Esc 也不行；休息提醒里也没有「家长带我继续」
  await expect(page.locator('.xw-modal-layer button[aria-label="关闭"]')).toHaveCount(0);
  await expect(page.getByTestId('limit-continue')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(reminder).toBeVisible();
  // 弹提醒之前先把玩过的时间记进了存档（这时还不到每 30 秒一次的例行记录）
  await expect.poll(async () => (await readDebug(page)).character?.playMs, '提醒之前先保存了游戏时长').toBeGreaterThan(0);
  expect(await readCoins(page), '星星币没有被扣').toBe(25);

  // 休息好了，继续玩：提醒收起，画面回到原样
  await page.getByTestId('rest-continue').click();
  await expect(page.locator('.xw-modal-layer')).toBeHidden();
  expect(await readCoins(page)).toBe(25);

  // 重新计时：又玩满 15 分钟才会再提醒一次
  await expect(reminder).toBeVisible({ timeout: 20_000 });

  // 我去休息啦：进度都在，回到「今天谁来玩」
  await page.getByTestId('rest-leave').click();
  await expect(page.getByTestId('character-pick')).toBeVisible();
  await continueAfterReload(page);
  expect(await readCoins(page)).toBe(25);
  expect((await readDebug(page)).character?.playMs, '游戏时长也还在').toBeGreaterThan(0);
});

test('一次最多玩：时间到了要家长同意才能接着玩；家长中心开着的时候先不打扰', async ({ page }) => {
  await open(page, FAST);
  await createCharacter(page);
  // 家长设置：不提醒休息，一次最多玩 20 分钟（= 10 秒），再设一个 PIN
  await page.getByTestId('hud-parent').click();
  await page.getByTestId('parent-tab-media').click();
  await page.locator('[data-testid="parent-rest"][data-value="0"]').click();
  await page.locator('[data-testid="parent-session"][data-value="20"]').click();
  await page.getByTestId('parent-tab-data').click();
  await page.getByTestId('parent-pin-new').fill('1234');
  await page.getByTestId('parent-pin-save').click();
  await expect(page.getByTestId('parent-pin-clear'), 'PIN 保存好了').toBeVisible();
  // 家长中心还开着：时间早就到了，也先不打扰
  await page.waitForTimeout(11_000);
  await expect(page.getByTestId('rest-reminder')).toHaveCount(0);
  await page.locator('.xw-modal-layer button[aria-label="关闭"]').click();
  const reminder = page.getByTestId('rest-reminder');
  await expect(reminder).toBeVisible();
  await expect(reminder).toHaveAttribute('data-kind', 'limit');
  await expect(page.locator('.xw-modal-title')).toHaveText('今天玩够啦');
  await expect(reminder).toContainText('一次最多玩 20 分钟');
  await expect(page.getByTestId('rest-continue'), '时间到了，不是孩子自己点一下就能接着玩的').toHaveCount(0);
  await expect(page.locator('.xw-modal-layer button[aria-label="关闭"]')).toHaveCount(0);

  // 设了 PIN：要家长输对
  await page.getByTestId('limit-continue').click();
  await page.getByTestId('parent-pin').fill('0000');
  await page.getByTestId('parent-pin-submit').click();
  await expect(page.getByTestId('parent-pin')).toBeVisible();
  await expect(page.locator('.xw-modal-body').last()).toContainText('PIN 不对');
  // 把输 PIN 的框关掉也不行：提醒还在
  await page.locator('.xw-modal-layer button[aria-label="关闭"]').click();
  await expect(page.getByTestId('parent-pin')).toHaveCount(0);
  await expect(reminder).toBeVisible();
  // 家长输对了：接着玩
  await page.getByTestId('limit-continue').click();
  await page.getByTestId('parent-pin').fill('1234');
  await page.getByTestId('parent-pin-submit').click();
  await expect(page.locator('.xw-modal-layer')).toBeHidden();
  expect(await readCoins(page)).toBe(25);
});

test('提醒打断了做到一半的委托：点不穿提醒；继续之后接着做，奖励照拿', async ({ page }) => {
  // 60 倍速：15 分钟 = 15 秒，留出足够的余量走完后面的步骤
  await open(page, '/?xwTimeScale=60');
  await createCharacter(page);
  await enterFromTown(page, 'salon');
  await acceptOffer(page, 'salon-offers');
  const reminder = page.getByTestId('rest-reminder');
  await expect(reminder).toBeVisible({ timeout: 40_000 });
  // 委托没有被取消：任务板还在，只是被提醒罩住了、点不了
  await expect(page.getByTestId('task-board')).toBeAttached();
  await expect(page.getByTestId('task-board')).toHaveAttribute('inert', '');
  const before = (await readDebug(page)).challenge;
  expect(before).not.toBeNull();
  const candidate = await page.getByTestId('task-candidate').first().boundingBox();
  expect(candidate).not.toBeNull();
  await page.mouse.click(candidate!.x + candidate!.width / 2, candidate!.y + candidate!.height / 2);
  expect((await readDebug(page)).challenge, '隔着提醒点任务板，点不到').toEqual(before);

  // 休息好了，继续玩：接着做刚才那一步
  await page.getByTestId('rest-continue').click();
  await expect(page.getByTestId('task-board')).not.toHaveAttribute('inert', '');
  await expect(page.locator('.xw-prompt'), '没有声音时英文自己显示出来').toBeVisible({ timeout: 12_000 });
  await solveListen(page);
  const text = await deliverAndRead(page);
  expect(text).toContain('+8 个星星币');
  expect(await readCoins(page)).toBe(33);
});
