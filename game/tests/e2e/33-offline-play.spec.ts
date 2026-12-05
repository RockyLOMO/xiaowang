/**
 * 28 号方案批次 F：离线玩法。
 * - 正常加载之后断网：甜品和收银、买衣服买家具、摆放开灯、换装、自由厨房、种花采摘、拼图、英语题、相册、家长中心
 *   逐个真实操作一遍，进度都写进了本地存档；恢复联网后全部同步到云端；
 * - 断网后关掉整个浏览器，再用同一个持久化 profile 重新打开：能进游戏、能继续玩，没传上去的改动留在本机。
 *
 * 断网时账号和存档接口的请求必然失败，所以这些用例不用带「零错误」断言的 test。
 */
import { chromium, expect as rawExpect, test as rawTest, type Page } from '@playwright/test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { resolveChannel } from '../../../tools/playwright/shared-config';
import {
  SUB,
  answerCashier,
  closeAllDialogs,
  coinsOf,
  content,
  cookDish,
  cookWholeOrder,
  createCharacter,
  dismissGuide,
  expect,
  gotoScene,
  lastClipAfter,
  openApp,
  openParentCenter,
  outfitOf,
  ownedItemsOf,
  parentTab,
  passStartGate,
  playIntroStory,
  readSave,
  registerAccount,
  roomOfSave,
  saveUntil,
  skillsOf,
} from './helpers';

const cloudSave = (page: Page) =>
  page.evaluate(async () => {
    const list = (await (await fetch('api/v1/saves', { credentials: 'same-origin', headers: { 'x-dreamtown-request': '1' } })).json()) as { saves: Array<{ characterId: string; serverRevision: number }> };
    const id = list.saves[0]?.characterId;
    if (!id) return null;
    const one = (await (await fetch(`api/v1/saves/${id}`, { credentials: 'same-origin', headers: { 'x-dreamtown-request': '1' } })).json()) as { serverRevision: number; bundle: { profiles: Array<Record<string, any>> } };
    return { serverRevision: one.serverRevision, profile: one.bundle.profiles[0] };
  });

rawTest('断网后逐个完成真实玩法闭环，进度都保存；恢复联网后全部同步到云端', async ({ page, context }) => {
  rawTest.setTimeout(600_000);
  await page.setViewportSize({ width: 1280, height: 800 });
  await openApp(page);
  await createCharacter(page, { nickname: '小莓' });
  // 新手故事（打招呼、拖小床、摸小伙伴）在线完成，之后才断网
  await playIntroStory(page, 'cook');
  await rawExpect.poll(() => page.evaluate(() => Boolean(navigator.serviceWorker?.controller)), { timeout: 20_000 }).toBe(true);

  await context.setOffline(true);
  try {
    // 甜品 + 收银（数学题）
    await cookWholeOrder(page);
    await page.getByRole('button', { name: /算一算账/ }).click();
    await answerCashier(page);
    await page.getByRole('button', { name: /继续故事：挑一件心爱的小物/ }).click();
    await rawExpect(page.locator('.shop')).toBeVisible();

    // 买衣服、买家具（先预览不扣钱，买下才扣）
    const buy = async (pattern: RegExp) => {
      const before = (await readSave(page))!;
      await page.getByRole('button', { name: pattern }).click();
      const preview = page.getByRole('dialog');
      rawExpect(coinsOf((await readSave(page))!)).toBe(coinsOf(before));
      await preview.getByRole('button', { name: /买下/ }).click();
      await rawExpect(preview).toBeHidden();
    };
    await buy(/^小熊背带裙，/);
    await page.getByRole('tab', { name: /家具/ }).click();
    await buy(/^贝壳灯，/);

    // 布置：把贝壳灯摆进房间并开灯
    await gotoScene(page, 'home');
    await page.getByRole('tab', { name: /摆家具/ }).click();
    await page.getByRole('button', { name: /打开家具目录/ }).click();
    await page.getByRole('button', { name: '拿起贝壳灯' }).click();
    await page.getByRole('button', { name: /放下$/ }).click();
    const withLamp = await saveUntil(page, (save) => roomOfSave(save, 'home').furniture.some((p) => p.furnitureId === 'shell_lamp'));
    const lamp = (withLamp.inventory?.furniture as Array<{ instanceId: string; furnitureId: string }>).find((f) => f.furnitureId === 'shell_lamp')!;
    await page.getByRole('tab', { name: /互动/ }).click();
    await page.locator('.furn[data-id="' + lamp.instanceId + '"]').click();
    await saveUntil(page, (save) => roomOfSave(save, 'home').furniture.some((p) => p.instanceId === lamp.instanceId && Boolean(p.state.on)));

    // 换装
    await gotoScene(page, 'salon');
    await page.locator('button', { hasText: '小熊背带裙' }).click();
    await saveUntil(page, (save) => outfitOf(save).dress === 'dress_bear_pinafore');

    // 自由厨房：做一份星星吐司并存进食谱册
    await gotoScene(page, 'bakery');
    await page.getByRole('tab', { name: /自由厨房/ }).click();
    await page.locator('.recipe-tile', { hasText: '星星吐司' }).click();
    await cookDish(page);
    await rawExpect(page.getByText('星星吐司做好啦！')).toBeVisible();
    await closeAllDialogs(page);
    await page.getByRole('button', { name: /存进我的食谱册/ }).click();
    await saveUntil(page, (s) => (s.inventory?.customRecipes as { recipe: string }[]).some((r) => r.recipe === 'toast'));
    await closeAllDialogs(page);

    // 花园：播种 → 浇水 → 晒太阳 → 采摘
    await gotoScene(page, 'garden');
    await page.getByRole('button', { name: /^白雏菊的种子/ }).click();
    const plot = page.locator('.plot-tile[data-plot="0"]');
    for (const action of [/该浇水/, /该晒太阳/, /快来采摘/]) {
      await plot.click();
      await rawExpect(plot).toHaveAccessibleName(action);
    }
    await plot.click();
    await saveUntil(page, (s) => (s.garden?.flowers as Record<string, number>).daisy === 2);

    // 小镇：米米兔的拼图任务
    await gotoScene(page, 'town');
    const map = page.locator('.town-canvas');
    await map.locator('[data-npc="mimi"]').click();
    const story = page.getByRole('dialog', { name: /Mimi/ });
    await story.getByRole('button', { name: /Help Mimi/ }).click();
    const puzzle = page.getByRole('dialog', { name: /Magic Puzzle/ });
    const pieces = puzzle.locator('[data-piece]');
    await rawExpect(pieces).toHaveCount(4);
    for (let index = 0; index < 4; index++) {
      const slot = pieces.nth(index);
      if ((await slot.getAttribute('data-piece')) === String(index)) continue;
      await slot.click();
      await puzzle.locator(`[data-piece="${index}"]`).click();
    }
    await saveUntil(page, (save) => Boolean((save.progress?.storyFlags as Record<string, boolean>)?.['done:challenge_stage_puzzle']));
    await closeAllDialogs(page);

    // 英语屋：听题（缓存里的语音）→ 看英文提示 → 选对
    await gotoScene(page, 'english');
    const board = page.getByRole('region', { name: '英语练习' });
    await board.getByRole('button', { name: '看英文' }).click();
    const shown = await board.locator('.english-question [lang="en"]').innerText();
    const word = content.raw.skills.words.find((entry) => entry.en === shown)!;
    rawExpect(await lastClipAfter(page, () => board.getByRole('button', { name: /听题目/ }).click())).toMatch(/^voice\./);
    await board.getByRole('button', { name: word.zh, exact: true }).click();
    await saveUntil(page, (save) => skillsOf(save)[`en.word.${word.id}`]?.hinted === 1);

    // 相册
    await gotoScene(page, 'album');
    await rawExpect(page.locator('.album')).toBeVisible();

    // 家长中心：账号页显示离线，不能立即保存
    await openParentCenter(page);
    await parentTab(page, /账号/);
    await rawExpect(page.locator('.parent-tab[data-account-tab="offline"]')).toContainText('离线：改动先存在这台设备');
    await rawExpect(page.locator('.parent-tab').getByRole('button', { name: /立即保存/ })).toBeDisabled();
    await page.getByRole('button', { name: '回到小镇地图' }).click();

    // 断网期间一个接口都没通，但每一步都写进了本地存档
    const local = (await readSave(page))!;
    rawExpect(ownedItemsOf(local)).toContain('dress_bear_pinafore');
    rawExpect(outfitOf(local).dress).toBe('dress_bear_pinafore');
    rawExpect((local.garden?.flowers as Record<string, number>).daisy).toBe(2);
    rawExpect(roomOfSave(local, 'home').furniture).toContainEqual(expect.objectContaining({ instanceId: lamp.instanceId }));
    rawExpect(local.quests.length).toBeGreaterThan(0);
  } finally {
    await context.setOffline(false);
  }

  // 恢复联网：全部同步到云端，云端和本地一致
  await rawExpect.poll(async () => (await cloudSave(page))?.serverRevision ?? 0, { timeout: 60_000, message: '恢复联网后没有同步到云端' }).toBeGreaterThanOrEqual(1);
  const local = (await readSave(page))!;
  const cloud = (await cloudSave(page))!;
  rawExpect(cloud.profile.inventory.coins).toBe(coinsOf(local));
  rawExpect(cloud.profile.inventory.ownedItems).toContain('dress_bear_pinafore');
  rawExpect(cloud.profile.profile.outfit.dress).toBe('dress_bear_pinafore');
  rawExpect(cloud.profile.garden.flowers.daisy).toBe(2);
  rawExpect(Object.keys(cloud.profile.learning.skills)).toContain(`en.word.${content.raw.skills.words.find((w) => skillsOf(local)[`en.word.${w.id}`])?.id ?? 'none'}`);
});

rawTest('断网后关掉整个浏览器，再用同一个持久化 profile 打开：能继续玩，没传上去的改动留在本机', async ({ baseURL }) => {
  rawTest.setTimeout(900_000);
  // 持久化 profile 放在任务临时目录树下：浏览器（尤其 crashpad）退出后仍可能短暂占用文件，
  // 清理失败时不让用例失败，本地计划任务会清掉这个目录
  const profileDir = mkdtempSync(join(tmpdir(), 'ai', 'dreamtown-profile-'));
  const launch = (offline: boolean) =>
    chromium.launchPersistentContext(profileDir, {
      channel: resolveChannel(),
      headless: true,
      viewport: { width: 1366, height: 768 },
      locale: 'zh-CN',
      timezoneId: 'Asia/Shanghai',
      offline,
    });
  try {
    // 第一次：正常打开、注册、建号、玩几步，确认离线外壳已经接管
    const first = await launch(false);
    const a = first.pages()[0] ?? (await first.newPage());
    await a.goto(`${baseURL}${SUB}`);
    await registerAccount(a);
    await createCharacter(a, { nickname: '小莓' });
    await dismissGuide(a);
    await a.getByRole('button', { name: /照顾小伙伴/ }).click().catch(() => undefined);
    await closeAllDialogs(a);
    await rawExpect.poll(() => a.evaluate(() => Boolean(navigator.serviceWorker?.controller)), { timeout: 20_000 }).toBe(true);
    await a.goto(`${baseURL}${SUB}`);
    await rawExpect.poll(async () => (await a.evaluate(async () => ((await (await fetch('api/v1/saves', { credentials: 'same-origin', headers: { 'x-dreamtown-request': '1' } })).json()) as { saves: unknown[] }).saves.length)), { timeout: 30_000 }).toBe(1);
    const before = (await readSave(a))!;
    await first.close(); // 关掉整个浏览器

    // 第二次：同一份 profile、断网启动。页面、账号、角色、声音全部来自本机
    const second = await launch(true);
    const b = second.pages()[0] ?? (await second.newPage());
    await b.goto(`${baseURL}${SUB}`);
    await rawExpect(b.locator('.account-bar')).toHaveAttribute('data-account-status', 'offline');
    await rawExpect(b.locator('.profile-card[data-profile]')).toContainText('小莓');
    await b.getByRole('button', { name: /继续/ }).first().click();
    await passStartGate(b);
    await rawExpect(b.locator('.room-editor')).toBeVisible({ timeout: 30_000 });
    // 新手故事没走完时，进小屋会自动再弹向导（会挡住顶部栏）：等它出来就关掉
    await b.locator('.modal-guide').waitFor({ state: 'visible', timeout: 3000 }).catch(() => undefined);
    await closeAllDialogs(b);
    const after = (await readSave(b))!;
    // 重开进小屋本身是一次「到访」：revision / updatedAt 会多一跳，其余必须一致
    const stripVolatile = (p: Record<string, unknown> | null) => {
      if (!p) return p;
      const { revision: _r, updatedAt: _u, ...rest } = p;
      return rest;
    };
    rawExpect(stripVolatile(after.profile)).toEqual(stripVolatile(before.profile));
    rawExpect(after.inventory).toEqual(before.inventory);
    rawExpect(after.quests).toEqual(before.quests);

    // 接着玩：关掉声音。断网期间不会上传，改动留在本机
    const label = await b.locator('[data-hud="sound"]').getAttribute('aria-label');
    await b.locator('[data-hud="sound"]').click();
    await rawExpect(b.locator('[data-hud="sound"]')).not.toHaveAttribute('aria-label', label ?? '');
    rawExpect((await readSave(b))!.settings?.sound).toBe(false);
    rawExpect(await b.evaluate(async () => { try { await fetch('api/v1/saves', { credentials: 'same-origin', headers: { 'x-dreamtown-request': '1' } }); return 'online'; } catch { return 'offline'; } })).toBe('offline');
    await second.close();
  } finally {
    try {
      // 浏览器进程退出和文件解锁需要一点时间：多等几轮再放弃
      rmSync(profileDir, { recursive: true, force: true, maxRetries: 30, retryDelay: 500 });
    } catch {
      // 文件还被没退干净的浏览器进程占用：留在临时目录里，交给计划任务清理
    }
  }
});
