/**
 * 28 号方案批次 E：界面集成。
 * - 顶部栏的小标记：已保存 / 待同步 / 离线 / 有冲突（不可点击，不挡孩子）；
 * - 家长中心「账号」页：当前账号、云存档状态、最近一次成功保存、立即保存（留恢复点）、云端历史备份恢复、退出登录；
 * - 冲突时给家长三种选择：下载本地存档、用本地覆盖云端、采用云端（旧设备要先重新登录才有恢复权限）。
 */
import { expect as rawExpect, test as rawTest, type Page } from '@playwright/test';
import {
  SUB,
  closeAllDialogs,
  createCharacter,
  dismissGuide,
  downloadFile,
  expect,
  gotoScene,
  loginAccount,
  openApp,
  openParentCenter,
  parentTab,
  passStartGate,
  readSave,
  registerAccount,
  test,
} from './helpers';

const chip = (page: Page) => page.locator('.save-chip');
const toggleSound = async (page: Page): Promise<void> => {
  const before = await page.locator('[data-hud="sound"]').getAttribute('aria-label');
  await page.locator('[data-hud="sound"]').click();
  await expect(page.locator('[data-hud="sound"]')).not.toHaveAttribute('aria-label', before ?? '');
};
const backToProfiles = async (page: Page): Promise<void> => {
  await page.goto(SUB);
  await expect(page.locator('.profiles')).toBeVisible();
};
const continueCharacter = async (page: Page): Promise<void> => {
  await page.getByRole('button', { name: /继续/ }).first().click();
  await passStartGate(page);
  // 「继续」回到上次离开的场景（不一定是小屋）：等任意场景挂上来
  await page.waitForSelector('#app[data-game-scene]', { timeout: 30_000 });
  // 新手故事没走完时，进小屋会自动再弹向导（会挡住顶部栏）：等它出来就关掉
  await page.locator('.modal-guide').waitFor({ state: 'visible', timeout: 3000 }).catch(() => undefined);
  await closeAllDialogs(page);
};
const openAccountTab = async (page: Page): Promise<void> => {
  await openParentCenter(page);
  await parentTab(page, /账号/);
  await expect(page.locator('.parent-tab[data-account-tab]')).toBeVisible();
};
/** 改 hash 进场景，等它真的挂上、这次「到访」落盘（路由是异步的，紧接着读存档读不到这次到访；刷新会把还没落盘的写入打断） */
const gotoSceneAndSettle = async (page: Page, scene: string): Promise<void> => {
  await gotoScene(page, scene);
  await rawExpect(page.locator(`#app[data-game-scene="${scene}"]`)).toBeVisible({ timeout: 15_000 });
  await rawExpect.poll(async () => ((await readSave(page))!.progress?.visited as Record<string, number> | undefined)?.[scene] ?? 0, { timeout: 30_000, message: `「到访 ${scene}」没有写进本地存档` }).toBeGreaterThan(0);
};
const cloudRevision = (page: Page): Promise<number> =>
  page.evaluate(async () => {
    const res = await fetch('api/v1/saves', { credentials: 'same-origin', headers: { 'x-dreamtown-request': '1' } });
    const body = (await res.json()) as { saves: Array<{ serverRevision: number }> };
    return body.saves.reduce((n, s) => Math.max(n, s.serverRevision), 0);
  });
const signInWithTakeover = async (page: Page, username: string): Promise<void> => {
  await page.goto(SUB);
  await loginAccount(page, username);
  const dialog = page.getByRole('dialog', { name: '这个账号正在另一台设备上玩' });
  await rawExpect(dialog).toBeVisible();
  await dialog.getByRole('button', { name: '切换到这台设备' }).click();
  await rawExpect(page.locator('.profiles')).toBeVisible();
};

test('顶部栏小标记 + 家长中心「账号」页：立即保存留恢复点，从云端历史备份恢复，退出登录', async ({ page }) => {
  test.setTimeout(420_000);
  await page.setViewportSize({ width: 1366, height: 768 });
  await openApp(page);
  const { username } = await page.evaluate(() => JSON.parse(localStorage.getItem('dreamtown.account') ?? '{}') as { username: string });
  await createCharacter(page, { nickname: '小莓' });
  await dismissGuide(page);
  await backToProfiles(page);
  // 预加载要等 60 秒以上，定时同步可能已经把「新建」先传上去了：版本号不锁死，只要求传过
  await expect.poll(() => cloudRevision(page), { timeout: 30_000, message: '角色没有上传到云端' }).toBeGreaterThanOrEqual(1);
  await continueCharacter(page);
  // 进入小屋本身是一次「到访」，会写进存档：小标记显示「待同步」，等下一轮定时同步传上去
  await expect(chip(page)).toHaveAttribute('data-save-state', 'pending');
  await expect(chip(page)).toContainText('待同步');

  // 关掉声音：又多一处改动（60 秒内会自动传，这里先看状态）
  await toggleSound(page);
  await expect(chip(page)).toHaveAttribute('data-save-state', 'pending');
  await expect(chip(page)).toContainText('待同步');

  await openAccountTab(page);
  const tab = page.locator('.parent-tab[data-account-tab]');
  await expect(tab).toContainText(username);
  await expect(tab.locator('[data-sync-state]')).toHaveAttribute('data-sync-state', 'pending');
  await expect(tab.locator('[data-character-state="pending"]')).toContainText('有改动还没上传');
  // 预加载不足 60 秒时定时同步不会在进门途中先传一次：「每日备份」可能有也可能还没有。先记基数，后面全部按增量断言
  const baseBackups = await tab.locator('.backup-row').count();
  if (baseBackups > 0) await expect(tab.locator('.backup-row').first()).toContainText('每日备份');

  // 立即保存：上传并在云端留一个恢复点
  await tab.getByRole('button', { name: /立即保存/ }).click();
  await expect(tab.locator('[data-sync-state]')).toHaveAttribute('data-sync-state', 'idle');
  await expect(tab.locator('.backup-row')).toHaveCount(baseBackups + 1);
  await expect(tab.locator('.backup-row').first()).toContainText('手动保存');
  await expect(tab).toContainText('最近一次成功保存');

  // 再改一次、再保存一次：又多一份手动备份
  await page.getByRole('button', { name: '回到小镇地图' }).click();
  await toggleSound(page);
  await openAccountTab(page);
  await tab.getByRole('button', { name: /立即保存/ }).click();
  await expect(tab.locator('.backup-row')).toHaveCount(baseBackups + 2);
  expect((await readSave(page))!.settings?.sound).toBe(true);

  // 恢复点记录的是「这次写入之前」的状态：最新的那份手动恢复点 = 第二次「立即保存」写入前的内容（声音是关的）
  const beforeRestore = await cloudRevision(page);
  await tab.locator('.backup-row').nth(0).getByRole('button', { name: '恢复' }).click();
  await page.getByRole('dialog', { name: '从云端的历史备份恢复？' }).getByRole('button', { name: '确定恢复' }).click();
  await expect(tab.locator('.backup-row')).toHaveCount(baseBackups + 3); // 恢复前云端自动留了一份
  await expect.poll(async () => (await readSave(page))!.settings?.sound, { timeout: 15_000 }).toBe(false);
  await expect(tab.locator('[data-character-state="synced"]')).toBeVisible();
  await expect.poll(() => cloudRevision(page), { timeout: 15_000 }).toBe(beforeRestore + 1);

  // 退出登录
  await tab.getByRole('button', { name: '退出登录' }).click();
  await page.getByRole('dialog', { name: '退出登录？' }).getByRole('button', { name: '退出登录' }).click();
  await expect(page.locator('.auth')).toBeVisible();
});

rawTest('断网时：小标记显示离线，家长中心说明离线；不能立即保存，也不能退出登录', async ({ page, context }) => {
  rawTest.setTimeout(300_000);
  await page.setViewportSize({ width: 1366, height: 768 });
  await openApp(page);
  await createCharacter(page);
  await dismissGuide(page);
  await backToProfiles(page);
  await expect.poll(() => cloudRevision(page), { timeout: 30_000, message: '角色没有上传到云端' }).toBeGreaterThanOrEqual(1);
  await continueCharacter(page);

  await context.setOffline(true);
  try {
    await toggleSound(page);
    await rawExpect.poll(async () => (await chip(page).getAttribute('data-save-state')), { timeout: 15_000 }).toBe('offline');
    await rawExpect(chip(page)).toContainText('离线');
    await openAccountTab(page);
    const tab = page.locator('.parent-tab[data-account-tab]');
    await rawExpect(tab).toContainText('离线：改动先存在这台设备');
    await rawExpect(tab.getByRole('button', { name: /立即保存/ })).toBeDisabled();
    await rawExpect(tab).toContainText('离线或服务器连不上时看不到云端的历史备份');
    await tab.getByRole('button', { name: '退出登录' }).click();
    await page.getByRole('dialog', { name: '退出登录？' }).getByRole('button', { name: '退出登录' }).click();
    await rawExpect(page.getByRole('dialog', { name: '提示' })).toContainText('不能退出登录');
    await page.getByRole('dialog', { name: '提示' }).getByRole('button', { name: '知道啦' }).click();
    await rawExpect(page.locator('.parent-tab[data-account-tab]')).toBeVisible();
  } finally {
    await context.setOffline(false);
  }
  // 恢复联网：自动补传，小标记回到「已保存」
  await rawExpect.poll(async () => (await chip(page).getAttribute('data-save-state')), { timeout: 60_000 }).toBe('idle');
});

rawTest('冲突时家长中心给出三种选择：下载本地存档、采用云端、用本地覆盖云端（旧设备要先重新登录）', async ({ browser }) => {
  rawTest.setTimeout(600_000);
  const deviceA = await browser.newContext({ viewport: { width: 1366, height: 768 } });
  const deviceB = await browser.newContext({ viewport: { width: 1366, height: 768 } });
  try {
    const a = await deviceA.newPage();
    await a.goto(SUB);
    const { username } = await registerAccount(a);
    await createCharacter(a);
    await dismissGuide(a);
    await backToProfiles(a);
    await rawExpect.poll(() => cloudRevision(a), { timeout: 30_000, message: '角色没有上传到云端' }).toBeGreaterThanOrEqual(1);
    await continueCharacter(a);

    // 设备 A 断网玩：关掉声音。A 还在断网时，设备 B 接管并把另一份进度保存到云端
    // （恢复联网会立刻对账；A 若先联网就会把改动传上去，就轮不到 B 制造冲突了）
    const revA = await cloudRevision(a);
    await deviceA.setOffline(true);
    await toggleSound(a);
    const b = await deviceB.newPage();
    await signInWithTakeover(b, username);
    await rawExpect(b.locator('.profile-card[data-profile]')).toHaveCount(1);
    await continueCharacter(b);
    // 等「到访」真正写进本地存档再走：紧接着的刷新会把还没落盘的写入打断
    await gotoSceneAndSettle(b, 'town');
    await backToProfiles(b);
    await rawExpect.poll(() => cloudRevision(b), { timeout: 30_000, message: '设备 B 的进度没有上传到云端' }).toBeGreaterThanOrEqual(revA + 1);
    const revB = await cloudRevision(b);

    // 设备 A 恢复联网：会话已被接管（登录失效）——不会上传，也还没有对账的机会
    await deviceA.setOffline(false);
    await rawExpect.poll(async () => (await chip(a).getAttribute('data-save-state')), { timeout: 30_000, message: '设备 A 没有变成登录失效' }).toBe('revoked');
    await openAccountTab(a);
    await rawExpect(a.locator('.parent-tab [data-sync-state]')).toContainText('登录已失效');
    await rawExpect(a.locator('.parent-tab [data-character-state="conflict"]')).toHaveCount(0);

    // 重新登录（接管回来）之后：对账发现本地有改动、云端也变了 → 冲突；这台设备有了恢复权限
    await signInWithTakeover(a, username);
    await continueCharacter(a);
    await rawExpect.poll(async () => (await chip(a).getAttribute('data-save-state')), { timeout: 30_000, message: '没有发现冲突' }).toBe('conflict');
    await openAccountTab(a);
    let row = a.locator('.parent-tab [data-character-state="conflict"]');
    await rawExpect(row).toContainText(`云端版本 ${revB} 和这台设备上的不一样`);
    await rawExpect(row.getByRole('button', { name: '用本地覆盖云端' })).toBeEnabled();
    await rawExpect(row.getByRole('button', { name: '采用云端' })).toBeEnabled();

    // 1) 下载本地存档（声音是关的）
    const file = await downloadFile(a, /下载本地存档/);
    const bundle = JSON.parse(file.bytes.toString('utf8')) as { profiles: Array<{ settings: { sound: boolean } }> };
    expect(bundle.profiles[0].settings.sound).toBe(false);

    // 2) 采用云端：本地换成云端版本（去过小镇、声音开）
    await row.getByRole('button', { name: '采用云端' }).click();
    await a.getByRole('dialog', { name: '采用云端版本？' }).getByRole('button', { name: '确定' }).click();
    await rawExpect(a.locator('.parent-tab [data-character-state="synced"]')).toBeVisible();
    await rawExpect.poll(async () => (await readSave(a))!.settings?.sound, { timeout: 15_000 }).toBe(true);
    expect((await readSave(a))!.progress?.visited).toHaveProperty('town');

    // 再造一次冲突，这次选「用本地覆盖云端」
    await a.getByRole('button', { name: '回到小镇地图' }).click();
    await gotoSceneAndSettle(a, 'salon'); // 设备 A：去过美妆间
    await deviceA.setOffline(true); // A 断网，这次改动先不传
    await signInWithTakeover(b, username); // 设备 B 接管回来，拿到最新
    await rawExpect(b.locator('.profile-card[data-profile]')).toHaveCount(1);
    await continueCharacter(b);
    // 花园要先去过美妆间和甜品屋才开放（scenes.json 的解锁条件）：先各去一次并各自落盘，再去花园
    await gotoSceneAndSettle(b, 'salon');
    await gotoSceneAndSettle(b, 'bakery');
    await gotoSceneAndSettle(b, 'garden'); // 设备 B：去过花园并保存
    await backToProfiles(b);
    await rawExpect.poll(() => cloudRevision(b), { timeout: 30_000, message: '设备 B 的进度没有上传到云端' }).toBeGreaterThanOrEqual(revB + 1);
    const revB2 = await cloudRevision(b);
    await deviceA.setOffline(false);
    await signInWithTakeover(a, username);
    await continueCharacter(a);
    await rawExpect.poll(async () => (await chip(a).getAttribute('data-save-state')), { timeout: 30_000, message: '没有发现冲突' }).toBe('conflict');
    await openAccountTab(a);
    row = a.locator('.parent-tab [data-character-state="conflict"]');
    await row.getByRole('button', { name: '用本地覆盖云端' }).click();
    await a.getByRole('dialog', { name: '用这台设备上的进度覆盖云端？' }).getByRole('button', { name: '确定覆盖' }).click();
    await rawExpect(a.locator('.parent-tab [data-character-state="synced"]')).toBeVisible();
    await rawExpect.poll(() => cloudRevision(a), { timeout: 30_000 }).toBe(revB2 + 1);
    const cloud = await a.evaluate(async () => {
      const res = await fetch('api/v1/saves', { credentials: 'same-origin', headers: { 'x-dreamtown-request': '1' } });
      return ((await res.json()) as { saves: Array<{ characterId: string }> }).saves[0].characterId;
    });
    const saved = await a.evaluate(async (id) => {
      const res = await fetch(`api/v1/saves/${id}`, { credentials: 'same-origin', headers: { 'x-dreamtown-request': '1' } });
      return ((await res.json()) as { bundle: { profiles: Array<{ progress: { visited: Record<string, number> } }> } }).bundle.profiles[0].progress.visited;
    }, cloud);
    expect(saved).toHaveProperty('salon');
    expect(saved).not.toHaveProperty('garden');
    // 覆盖前云端那份（去过花园）留在了历史备份里
    await rawExpect(a.locator('.parent-tab .backup-row').first()).toContainText('覆盖前');
  } finally {
    await deviceA.close();
    await deviceB.close();
  }
});
