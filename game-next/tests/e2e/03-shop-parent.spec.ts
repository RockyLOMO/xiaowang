/**
 * 精品店和家长中心在真实浏览器里的验证（docs/9 §6.5、§4.4、§9.3、§12.3）。
 */
import {
  acceptOffer,
  closeModal,
  continueAfterReload,
  createCharacter,
  currentChallenge,
  enterFromTown,
  expect,
  open,
  playStoryToShop,
  readCoins,
  readDebug,
  test,
} from './helpers';

test('精品店：试穿只是预览不保存；买一次只扣一次钱；钱不够不能买；愿望单刷新后还在', async ({ page }) => {
  await open(page, '/');
  await createCharacter(page);
  await playStoryToShop(page);
  expect(await readCoins(page)).toBe(52);

  // 试穿红裙子：镜子里出现试穿的样子
  const red = page.locator('[data-testid="shop-list"] [data-item="dress_red"]');
  await red.getByTestId('shop-try').click();
  await expect(page.getByTestId('shop-stop-trying')).toBeVisible();
  // 试穿不保存：刷新后没有「不试了」，身上的裙子也没变
  await page.reload();
  let debug = await continueAfterReload(page, 'Shop');
  expect(debug.character?.dress).toBe('dress_pink');
  await expect(page.getByTestId('shop-stop-trying')).toBeHidden();

  // 买红裙子（15 币）：只扣一次，之后按钮变成「穿上」
  await red.getByTestId('shop-buy').click();
  await expect(red.getByTestId('shop-wear')).toBeVisible();
  expect(await readCoins(page)).toBe(37);
  await expect(red.getByTestId('shop-buy'), '永久道具不能重复购买').toHaveCount(0);

  // 钱不够：极光裙 50 币，按钮是灰的，并写明还差多少
  const aurora = page.locator('[data-testid="shop-list"] [data-item="dress_aurora"]');
  await expect(aurora.getByTestId('shop-buy')).toBeDisabled();
  await expect(aurora.getByTestId('shop-buy')).toContainText('还差 13 个星星币');

  // 愿望单：许愿之后刷新还在
  await aurora.getByTestId('shop-wish').click();
  await expect(aurora.getByTestId('shop-unwish')).toBeVisible();
  await page.reload();
  await continueAfterReload(page, 'Shop');
  await page.locator('[data-testid="shop-tab"][data-value="wish"]').click();
  const wished = page.locator('[data-testid="shop-list"] [data-item]');
  await expect(wished).toHaveCount(1);
  await expect(wished).toHaveAttribute('data-item', 'dress_aurora');
  debug = await readDebug(page);
  expect(debug.character?.coins).toBe(37);
});

test('穿上自己买的衣服：在小屋的衣柜里点一下就换上，刷新后还在', async ({ page }) => {
  await open(page, '/');
  await createCharacter(page);
  await playStoryToShop(page);
  // 蓝裙子是自带的：去小屋的衣柜换上
  await page.getByTestId('hud-town').click();
  await enterFromTown(page, 'home');
  await page.getByTestId('home-wardrobe').click();
  await page.locator('[data-testid="wardrobe-pick"][data-value="dress_blue"]').click();
  await expect.poll(async () => (await readDebug(page)).character?.dress).toBe('dress_blue');
  await page.reload();
  const debug = await continueAfterReload(page, 'Home');
  expect(debug.character?.dress).toBe('dress_blue');
});

test('家长中心：改成「只读」之后英语题直接显示文字，没有小喇叭', async ({ page }) => {
  await open(page, '/');
  await createCharacter(page);
  await page.getByTestId('hud-parent').click();
  await page.locator('[data-testid="parent-english-mode"][data-value="reading"]').click();
  await closeModal(page);
  await enterFromTown(page, 'salon');
  await acceptOffer(page, 'salon-offers');
  // 不用等语音超时，文字立刻在
  await expect(page.locator('.xw-prompt')).toBeVisible();
  await expect(page.getByTestId('task-replay')).toHaveCount(0);
});

test('家长中心：难度上限、课程范围在刷新后还在；报告里能看到技能和做过的委托', async ({ page }) => {
  await open(page, '/');
  await createCharacter(page);
  // 先完成一份委托，报告里才有东西可看
  await enterFromTown(page, 'salon');
  await acceptOffer(page, 'salon-offers');
  await expect(page.locator('.xw-prompt')).toBeVisible({ timeout: 12_000 });
  // 先故意选错一次，再请三次提示，最后选对：报告里就是一份「提示后完成」的委托
  const challenge = await currentChallenge(page);
  const correct = challenge.steps[0]!.correct![0];
  const wrong = challenge.steps[0]!.candidates!.find((candidate) => candidate !== correct)!;
  await page.locator(`[data-testid="task-candidate"][data-value="${wrong}"]`).click();
  await expect(page.getByTestId('task-hint')).toBeVisible();
  await page.getByTestId('task-hint').click();
  await page.getByTestId('task-hint').click();
  await page.getByTestId('task-hint').click();
  await page.locator(`[data-testid="task-candidate"][data-value="${correct}"]`).click();
  await page.getByTestId('task-deliver').click();
  await page.getByTestId('settle-stay').click();
  await page.getByTestId('hud-parent').click();
  // 设置：英语难度上限 D1、课程范围一年级
  await page.locator('[data-testid="parent-cap-en"][data-value="1"]').click();
  await page.locator('[data-testid="parent-curriculum"][data-value="g1"]').click();
  await page.getByTestId('parent-tab-report').click();
  const report = page.locator('[data-testid="parent-report"]');
  await expect(report).toContainText('听懂衣物要求');
  await expect(page.locator('.xw-modal-body')).toContainText('一共 1 份');
  await page.reload();
  await continueAfterReload(page, 'Salon');
  await page.getByTestId('hud-parent').click();
  await expect(page.locator('[data-testid="parent-cap-en"][data-value="1"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('[data-testid="parent-curriculum"][data-value="g1"]')).toHaveAttribute('aria-pressed', 'true');
});

test('家长 PIN：设了之后要输对才能进家长中心', async ({ page }) => {
  await open(page, '/');
  await createCharacter(page);
  await page.getByTestId('hud-parent').click();
  await page.getByTestId('parent-tab-data').click();
  await page.getByTestId('parent-pin-new').fill('1234');
  await page.getByTestId('parent-pin-save').click();
  await expect(page.getByTestId('parent-tab-data')).toBeVisible();
  await closeModal(page);
  await page.getByTestId('hud-parent').click();
  await expect(page.getByTestId('parent-pin')).toBeVisible();
  await page.getByTestId('parent-pin').fill('0000');
  await page.getByTestId('parent-pin-submit').click();
  await expect(page.locator('.xw-modal-body')).toContainText('PIN 不对');
  await page.getByTestId('parent-pin').fill('1234');
  await page.getByTestId('parent-pin-submit').click();
  await expect(page.getByTestId('parent-tab-learning')).toBeVisible();
});
