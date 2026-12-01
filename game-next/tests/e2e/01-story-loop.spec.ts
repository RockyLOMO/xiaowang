/**
 * 新手故事与第一个垂直闭环（docs/9 §13 的 P1-A）：角色创建 → 小镇 → 美妆听单 → 统一结算 → 商店 → 小屋装扮 → 刷新。
 * 全程真实点击：向导、建筑、画布上的家具、对话框、任务板的候选按钮、商品列表、衣柜。
 */
import {
  acceptOffer,
  clickDock,
  continueAfterReload,
  createCharacter,
  currentChallenge,
  deliverAndRead,
  enterFromTown,
  expect,
  open,
  playStoryToShop,
  readCoins,
  readDebug,
  solveListen,
  tapHit,
  test,
  waitScene,
} from './helpers';

test('新手故事前半段：聊天 → 挪家具 → 摸伙伴 → 选分支', async ({ page }, testInfo) => {
  await open(page, '/');
  await createCharacter(page);
  await enterFromTown(page, 'home');
  // 1 米米兔自动开口，两句台词
  await expect(page.getByTestId('story-next')).toBeVisible();
  await expect(page.locator('.xw-dialog-speaker')).toHaveText('米米兔');
  await page.screenshot({ path: testInfo.outputPath('1-talk.png') });
  await page.getByTestId('story-next').click();
  await expect(page.getByTestId('story-next')).toHaveText('好呀');
  await page.getByTestId('story-next').click();
  await expect(page.locator('.xw-story')).toContainText('把一件家具摆到你喜欢的地方');

  // 2 真实地点一下台灯：出现它的操作面板；按「左」挪一格，故事前进
  await expect(page.getByTestId('panel-furniture')).toBeHidden();
  await tapHit(page, 'furniture:f_lamp');
  await expect(page.getByTestId('panel-furniture')).toBeVisible();
  await expect(page.getByTestId('panel-furniture')).toContainText('台灯');
  await page.getByTestId('furniture-left').click();
  await expect(page.locator('.xw-story')).toContainText('摸摸你的小伙伴');
  // 人已经在小屋里，这一步不需要「带我去」
  await expect(page.getByTestId('story-go')).toHaveCount(0);

  // 3 伙伴面板里的「摸摸」：第一次有 2 个币的小奖励
  await clickDock(page, 'home-pet');
  await page.getByTestId('pet-pet').click();
  await expect.poll(() => readCoins(page)).toBe(27);
  // 4 选择分支的对话框自动出现；选「去帮客人换装」：第一段故事完成，5 币
  await expect(page.getByTestId('story-option').first()).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath('2-choice.png') });
  await page.locator('[data-testid="story-option"][data-value="0"]').click();
  await expect.poll(() => readCoins(page)).toBe(32);
  // 重复摸伙伴不再发币
  await page.getByTestId('pet-pet').click();
  expect(await readCoins(page)).toBe(32);
});

test('故事里的委托 → 结算 → 精品店买一条裙子 → 回小屋穿上 → 刷新后都还在', async ({ page }, testInfo) => {
  await open(page, '/');
  await createCharacter(page);
  await playStoryToShop(page);
  let debug = await readDebug(page);
  // 故事奖励：第一段 5 币、摸伙伴 2 币、第二段 20 币
  expect(debug.character?.coins).toBe(52);
  expect(debug.character?.stars).toBe(1);
  expect(debug.character?.stickers).toBe(1);
  await expect(page.getByTestId('shop')).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath('3-shop.png') });

  // 买紫色的裙子（15 币）：买之前只能试穿，买之后可以穿上
  const dress = page.locator('[data-testid="shop-list"] [data-item="dress_purple"]');
  await expect(dress.getByTestId('shop-try')).toBeVisible();
  await dress.getByTestId('shop-try').click();
  await expect(page.getByTestId('shop-stop-trying')).toBeVisible();
  await dress.getByTestId('shop-buy').click();
  await expect(dress.getByTestId('shop-wear')).toBeVisible();
  expect(await readCoins(page)).toBe(37);

  // 故事带着回小屋：从衣柜穿上新买的裙子，故事完成（15 币、1 枚星章）
  await page.getByTestId('story-go').click();
  await waitScene(page, 'Home');
  await clickDock(page, 'home-wardrobe');
  await page.locator('[data-testid="wardrobe-pick"][data-value="dress_purple"]').click();
  await expect.poll(() => readCoins(page), '故事完成奖励').toBe(52);
  debug = await readDebug(page);
  expect(debug.character?.stars).toBe(2);
  expect(debug.character?.dress).toBe('dress_purple');
  expect(debug.character?.stickers).toBe(2);
  await expect(page.locator('.xw-story')).toBeHidden();
  await page.screenshot({ path: testInfo.outputPath('4-home-outfit.png') });

  // 刷新：回到小屋，钱、星章、贴纸和装扮都还在
  await page.reload();
  debug = await continueAfterReload(page, 'Home');
  expect(debug.character).toMatchObject({ coins: 52, stars: 2, dress: 'dress_purple', stickers: 2, challenge: null });
});

test('日常委托：独立完成 D1 拿 8 币，交付之后任务板收起', async ({ page }) => {
  await open(page, '/');
  await createCharacter(page);
  await enterFromTown(page, 'salon');
  await acceptOffer(page, 'salon-offers');
  const challenge = await currentChallenge(page);
  expect(challenge.tier).toBe(1);
  expect(challenge.storyId).toBeNull();
  await expect(page.locator('.xw-prompt'), '没有声音时英文自己显示出来').toBeVisible({ timeout: 12_000 });
  await solveListen(page);
  await expect(page.getByTestId('task-board')).toContainText('自己做出来啦');
  const text = await deliverAndRead(page);
  expect(text).toContain('+8 个星星币');
  expect(await readCoins(page)).toBe(33);
  await expect(page.getByTestId('task-board')).toBeHidden();
  expect((await readDebug(page)).challenge).toBeNull();
});
