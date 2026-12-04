import { join } from 'node:path';
import {
  closeAllDialogs, closeCelebrations, createCharacter, dismissGuide, downloadText, expect, expectClip, expectHealthyPage, gotoScene, openApp, openParentCenter, parentTab,
  ownedFurnitureOf, readSave, roomOfSave, saveUntil, SUB, test, passStartGate,
} from './helpers';

test('iPad 小镇、英语屋、雨夜、小屋家具试摆购买和宠物朗读', async ({ page }, info) => {
  await page.setViewportSize({ width: 768, height: 1024 });
  await openApp(page);
  await createCharacter(page);
  await dismissGuide(page);
  const initial = (await readSave(page))!;
  expect(ownedFurnitureOf(initial)).toHaveLength(14);
  expect(roomOfSave(initial, 'home').furniture).toHaveLength(4);
  expect(initial.settings).toMatchObject({ languageMode: 'en-zh', actionVoice: true, chineseNarration: false });
  const take = async (name: string) => {
    await expectHealthyPage(page);
    await page.screenshot({ path: info.outputPath(name + '.png'), animations: 'disabled' });
  };
  await page.getByRole('button', { name: /天黑了/ }).click();
  await page.getByRole('button', { name: /下雨了/ }).click();
  await expect(page.locator('.room-svg.is-night.is-rainy .window-rain line')).toHaveCount(14);
  const width = (await page.locator('.room-canvas').boundingBox())!.width;
  expect(width).toBeGreaterThan(700);
  await take('ipad-night-rain');

  await page.getByRole('tab', { name: /摆家具/ }).click();
  await expect(page.locator('.furn-tile')).toHaveCount(14);
  await page.getByRole('button', { name: /全部家具/ }).click();
  await expect(page.locator('.furn-tile')).toHaveCount(50);
  await page.locator('.tray-scroll').scrollIntoViewIfNeeded();
  await take('ipad-furniture');
  const painting = page.getByRole('button', { name: '彩虹挂画，试摆' });
  await painting.click();
  await expect(page.locator('.room-overlay > rect')).toHaveAttribute('stroke', '#059669');
  await page.getByRole('button', { name: /取消/ }).click();
  expect((await readSave(page))!.inventory).toEqual(initial.inventory);
  await painting.click();
  await page.getByRole('button', { name: /购买/ }).click();
  await page.getByRole('button', { name: /放下$/ }).click();
  const decorated = await saveUntil(page, (s) => roomOfSave(s, 'home').furniture.some((f) => f.furnitureId === 'painting'));
  expect(decorated.inventory?.coins).toBe(15);

  await page.getByRole('tab', { name: /互动/ }).click();
  await page.getByRole('button', { name: /^照顾小伙伴/ }).click();
  const pet = page.getByRole('dialog', { name: '我的小伙伴' });
  await expect(pet.locator('.modal-title [lang="en"]')).toHaveText('My Little Friend');
  await expect(pet.getByRole('button', { name: /梳毛/ })).toBeDisabled();
  await take('ipad-pet');
  await page.setViewportSize({ width: 360, height: 740 });
  await take('phone-pet');
  await page.setViewportSize({ width: 768, height: 1024 });
  const perform = async (name: RegExp, text: string) => {
    await expectClip(page, text, () => pet.getByRole('button', { name }).click());
    await closeCelebrations(page);
  };
  await perform(/喂食/, 'Feed the pet.');
  await perform(/摸摸/, 'Pat the pet.');
  await perform(/玩球/, "Let's play ball!");
  await perform(/洗澡/, 'Give it a bath.');
  await perform(/睡觉/, 'Time for bed.');
  await perform(/梳毛/, 'Brush its fur.');
  await closeAllDialogs(page);
  await gotoScene(page, 'town');
  await expect(page.locator('.town-canvas [data-scene]')).toHaveCount(12);
  await take('ipad-town');
  await page.locator('.town-canvas [data-scene="english"]').click();
  await expect(page.locator('.english-room')).toBeVisible();
  await take('ipad-english');
});

test('旧版真实角色在同一存储中按需领取家具且保留原布局', async ({ page, browser, baseURL }) => {
  const dist = process.env.PRE_N0_DIST;
  test.skip(!dist, '用 PRE_N0_DIST 指定实施前的 P2-A 构建');
  await page.route('**/xiaowang/**', (route) => {
    const relative = new URL(route.request().url()).pathname.slice(SUB.length);
    return route.fulfill({ path: join(dist!, relative || 'index.html') });
  });
  await openApp(page);
  await createCharacter(page, { nickname: '旧家具档' });
  await dismissGuide(page);
  const old = (await readSave(page))!;
  expect(ownedFurnitureOf(old)).toHaveLength(4);
  await openParentCenter(page);
  await parentTab(page, /数据/);
  const backup = await downloadText(page, /导出（不含照片图片）/);
  await page.unrouteAll({ behavior: 'wait' });
  await page.goto(SUB);
  await page.getByRole('button', { name: '继续扮演旧家具档' }).click();
  await passStartGate(page);
  await dismissGuide(page);
  await page.getByRole('tab', { name: /摆家具/ }).click();
  expect(ownedFurnitureOf((await readSave(page))!)).toHaveLength(4);
  const claim = page.getByRole('button', { name: /领取新家家具礼包/ });
  await claim.click();
  const next = await saveUntil(page, (s) => ownedFurnitureOf(s).length === 14);
  expect(next.inventory?.coins).toBe(old.inventory?.coins);
  expect(next.rooms).toEqual(old.rooms);
  expect(next.learning).toEqual(old.learning);
  await expect(claim).toHaveCount(0);
  await page.reload();
  await dismissGuide(page);
  await page.getByRole('tab', { name: /摆家具/ }).click();
  await expect(claim).toHaveCount(0);
  expect(ownedFurnitureOf((await readSave(page))!)).toEqual(ownedFurnitureOf(next));
  const context = await browser.newContext({ baseURL });
  try {
    const imported = await context.newPage();
    await openApp(imported);
    const chooser = imported.waitForEvent('filechooser');
    await imported.getByRole('button', { name: /选择存档文件/ }).first().click();
    await (await chooser).setFiles({ name: backup.name, mimeType: 'application/json', buffer: Buffer.from(backup.text) });
    await imported.getByRole('button', { name: /全部作为新角色加入/ }).click();
    await expect(imported.locator('.profile-card[data-profile]')).toHaveCount(1);
    const restored = (await readSave(imported, String(old.profile?.characterId)))!;
    expect(restored.rooms).toEqual(old.rooms);
    expect(restored.inventory).toEqual(old.inventory);
    expect(restored.settings).toMatchObject({ languageMode: 'en-zh', actionVoice: true, chineseNarration: false });
    await imported.getByRole('button', { name: '继续扮演旧家具档' }).click();
    await passStartGate(imported);
    await dismissGuide(imported);
    await imported.getByRole('tab', { name: /摆家具/ }).click();
    await imported.getByRole('button', { name: /领取新家家具礼包/ }).click();
    await saveUntil(imported, (save) => ownedFurnitureOf(save).length === 14);
  } finally {
    await context.close();
  }
});

test('家长可切换双语顺序和关闭英文互动朗读，设置进存档', async ({ page }) => {
  await openApp(page);
  await createCharacter(page);
  await dismissGuide(page);
  await openParentCenter(page);
  await parentTab(page, /设置/);
  await page.getByRole('button', { name: '中文 + English', exact: true }).click();
  await page.getByRole('checkbox', { name: /英语互动朗读/ }).click();
  await saveUntil(page, (save) => save.settings?.languageMode === 'zh-en' && save.settings?.actionVoice === false);
  await gotoScene(page, 'home');
  await page.getByRole('button', { name: /^照顾小伙伴/ }).click();
  const petTitle = page.locator('.modal-pet .modal-title .bilingual-label span');
  await expect(petTitle.first()).toHaveAttribute('lang', 'zh-CN');
  await expect(petTitle.last()).toHaveAttribute('lang', 'en');
});
