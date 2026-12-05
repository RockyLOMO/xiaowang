/**
 * 28 号方案批次 B：账号。
 * - 首次打开必须先登录（注册 / 登录 / 退出）；
 * - 同一个账号同一时间只能在一台设备上有效：第二台设备要确认接管，旧设备立刻失效、只能离线继续；
 * - 两个账号的数据完全隔离（互相看不到角色，本地库也各是各的）；
 * - 登录过的设备断网后可以继续玩；
 * - 还没有账号时的旧存档要家长明确认领才会进入账号，旧库原样保留。
 *
 * 会出现 401 / 403 或断网请求的用例（密码错、接管后旧设备失效、断网重开）不用带「零错误」断言的 test。
 */
import { expect as rawExpect, test as rawTest } from '@playwright/test';
import { DEFAULT_OUTFIT } from '../../src/core/default';
import {
  E2E_INVITE,
  E2E_PASSWORD,
  SUB,
  accountDbName,
  createCharacter,
  dismissGuide,
  expect,
  freshUsername,
  loginAccount,
  openApp,
  passStartGate,
  readSave,
  registerAccount,
  test,
} from './helpers';

const accountId = (page: import('@playwright/test').Page): Promise<string> =>
  page.evaluate(() => JSON.parse(localStorage.getItem('dreamtown.account') ?? '{}').userId ?? '');

test('首次打开必须先登录：注册 → 角色选择 → 退出 → 用同一个账号重新登录', async ({ page }) => {
  await page.goto(SUB);
  await expect(page.locator('.auth')).toBeVisible();
  await expect(page.locator('.profiles')).toHaveCount(0);
  const { username } = await registerAccount(page);
  await expect(page.locator('.account-bar')).toHaveAttribute('data-account-status', 'online');
  await expect(page.locator('.account-bar')).toContainText(username);

  await page.getByRole('button', { name: '退出登录' }).click();
  await page.getByRole('dialog').getByRole('button', { name: '退出登录' }).click();
  await expect(page.locator('.auth')).toBeVisible();
  await expect(page.locator('.account-bar')).toHaveCount(0);

  await loginAccount(page, username);
  await expect(page.locator('.profiles')).toBeVisible();
  await expect(page.locator('.account-bar')).toContainText(username);
  // 会话在 HttpOnly Cookie 里：页面脚本读不到
  expect(await page.evaluate(() => document.cookie)).not.toContain('dt_session');
});

rawTest('密码不对、邀请码不对：给出提示，进不了游戏', async ({ page }) => {
  await page.goto(SUB);
  await loginAccount(page, 'nosuchuser', 'wrong password');
  await rawExpect(page.locator('.auth-message')).toContainText('用户名或密码不对');
  await rawExpect(page.locator('.profiles')).toHaveCount(0);

  const auth = page.locator('.auth');
  await auth.getByRole('tab', { name: '注册' }).click();
  await page.locator('#auth-username').fill(freshUsername());
  await page.locator('#auth-password').fill(E2E_PASSWORD);
  await page.locator('#auth-password-again').fill(E2E_PASSWORD);
  await page.locator('#auth-invite').fill('not-the-invite');
  await auth.getByRole('button', { name: '注册并登录' }).click();
  await rawExpect(page.locator('.auth-message')).toContainText('邀请码不对');
  await rawExpect(page.locator('.profiles')).toHaveCount(0);

  // 两次密码不一样：根本不发请求
  await page.locator('#auth-invite').fill(E2E_INVITE);
  await page.locator('#auth-password-again').fill('another password');
  await auth.getByRole('button', { name: '注册并登录' }).click();
  await rawExpect(page.locator('.auth-message')).toContainText('两次输入的密码不一样');
});

rawTest('第二台设备登录同一账号要确认接管；接管后旧设备立刻失效，只能离线继续', async ({ browser }) => {
  rawTest.setTimeout(420_000);
  const deviceA = await browser.newContext({ viewport: { width: 1366, height: 768 } });
  const deviceB = await browser.newContext({ viewport: { width: 1366, height: 768 } });
  try {
    const a = await deviceA.newPage();
    await a.goto(SUB);
    const { username } = await registerAccount(a);
    await createCharacter(a, { nickname: '旧设备' });
    await dismissGuide(a);

    // 设备 B：密码对，但账号正在设备 A 上玩
    const b = await deviceB.newPage();
    await b.goto(SUB);
    await loginAccount(b, username);
    const dialog = b.getByRole('dialog', { name: '这个账号正在另一台设备上玩' });
    await rawExpect(dialog).toBeVisible();
    await rawExpect(b.locator('.profiles')).toHaveCount(0);
    // 不确认就什么都不发生：设备 A 仍然有效（回到角色选择页看账号状态）
    await dialog.getByRole('button', { name: '先不登录' }).click();
    await a.goto(SUB);
    await rawExpect(a.locator('.account-bar')).toHaveAttribute('data-account-status', 'online');

    // 设备 B 确认接管
    await loginAccount(b, username);
    await b.getByRole('dialog', { name: '这个账号正在另一台设备上玩' }).getByRole('button', { name: '切换到这台设备' }).click();
    await rawExpect(b.locator('.profiles')).toBeVisible();
    await rawExpect(b.locator('.account-bar')).toHaveAttribute('data-account-status', 'online');

    // 设备 A：会话立刻失效，显示「登录已失效」，不会被自动抢回来
    await a.goto(SUB);
    await rawExpect(a.locator('.account-bar')).toHaveAttribute('data-account-status', 'revoked');
    await rawExpect(a.getByRole('button', { name: '重新登录' })).toBeVisible();
    // 但本机缓存的账号还能继续玩
    await a.getByRole('button', { name: /继续/ }).first().click();
    await passStartGate(a);
    await rawExpect(a.locator('.room-editor')).toBeVisible({ timeout: 30_000 });

    // 设备 B 可以正常建号
    await createCharacter(b, { nickname: '新设备' });
    await dismissGuide(b);
  } finally {
    await deviceA.close();
    await deviceB.close();
  }
});

test('两个账号的数据完全隔离：互相看不到对方的角色，本地库也各是各的', async ({ page }) => {
  await openApp(page);
  await createCharacter(page, { nickname: '账号一的角色' });
  await dismissGuide(page);
  const idA = await accountId(page);
  const dbA = await accountDbName(page);
  expect(dbA).toBe(`dreamtown-${idA}`);
  const characterA = (await readSave(page))!.profile!.characterId as string;

  await page.goto(SUB);
  await page.getByRole('button', { name: '退出登录' }).click();
  await page.getByRole('dialog').getByRole('button', { name: '退出登录' }).click();
  await expect(page.locator('.auth')).toBeVisible();

  // 同一台设备上注册第二个账号
  await registerAccount(page);
  const idB = await accountId(page);
  expect(idB).not.toBe(idA);
  await expect(page.locator('.profile-card[data-profile]')).toHaveCount(0);
  await expect(page.locator('.account-bar')).not.toContainText('账号一的角色');
  // 账号 B 的库里读不到账号 A 的角色
  expect(await readSave(page, characterA)).toBeNull();
  // 账号 A 的本地数据还在它自己的库里，没有被动过
  const names = await page.evaluate(() => indexedDB.databases().then((list) => list.map((d) => d.name)));
  expect(names).toContain(dbA);
  const kept = await page.evaluate(
    (name) =>
      new Promise<number>((resolve, reject) => {
        const request = indexedDB.open(name!);
        request.onsuccess = () => {
          const count = request.result.transaction('profiles', 'readonly').objectStore('profiles').count();
          count.onsuccess = () => {
            request.result.close();
            resolve(count.result);
          };
        };
        request.onerror = () => reject(request.error);
      }),
    dbA,
  );
  expect(kept).toBe(1);
});

rawTest('登录过的设备断网后可以继续：显示离线状态，能进游戏', async ({ page, context }) => {
  rawTest.setTimeout(300_000);
  await page.setViewportSize({ width: 1366, height: 768 });
  await openApp(page);
  await createCharacter(page);
  await dismissGuide(page);

  await context.setOffline(true);
  try {
    // 断网后回到角色选择页（离线外壳从缓存提供页面），账号状态是「离线」
    await page.goto(SUB);
    await rawExpect(page.locator('.account-bar')).toHaveAttribute('data-account-status', 'offline');
    await rawExpect(page.getByRole('button', { name: '退出登录' })).toHaveCount(0);
    await page.getByRole('button', { name: /继续/ }).first().click();
    await passStartGate(page);
    await rawExpect(page.locator('.room-editor')).toBeVisible({ timeout: 30_000 });
  } finally {
    await context.setOffline(false);
  }
});

test('这台设备上的旧存档要家长明确认领才会进入账号；旧库原样保留', async ({ page }) => {
  await page.goto(SUB);
  // 先在登录页上造一个「还没有账号时」的旧库（v2 结构：没有 sync 集合）
  await page.evaluate(
    ({ outfit }) =>
      new Promise<void>((resolve, reject) => {
        const request = indexedDB.open('dreamtown', 2);
        request.onupgradeneeded = () => {
          const db = request.result;
          for (const name of ['profiles', 'progress', 'inventory', 'pets', 'npcs', 'learning', 'settings', 'garden']) db.createObjectStore(name, { keyPath: 'characterId' });
          for (const [name, key] of [['rooms', 'roomId'], ['quests', 'questId'], ['album', 'photoId']]) {
            db.createObjectStore(name, { keyPath: key }).createIndex('byCharacter', 'characterId', { unique: false });
          }
          db.createObjectStore('meta', { keyPath: 'key' });
        };
        request.onerror = () => reject(request.error);
        request.onsuccess = () => {
          const db = request.result;
          const now = Date.now();
          const tx = db.transaction(['profiles', 'inventory'], 'readwrite');
          tx.objectStore('profiles').put({ characterId: 'c_legacy', nickname: '旧小莓', appearance: { skin: 'peach', eyes: 'violet' }, outfit, themeId: 'strawberry', createdAt: now, updatedAt: now, lastScene: 'home', tutorialDone: true, revision: 3, schemaVersion: 1 });
          tx.objectStore('inventory').put({ characterId: 'c_legacy', coins: 88, stars: 2, ownedItems: [], ownedThemes: [], furniture: [], recipes: [], presets: [], customRecipes: [] });
          tx.oncomplete = () => {
            db.close();
            resolve();
          };
          tx.onerror = () => reject(tx.error);
        };
      }),
    { outfit: DEFAULT_OUTFIT },
  );

  await registerAccount(page);
  const card = page.locator('[data-legacy-claim="pending"]');
  await expect(card).toBeVisible();
  await expect(card).toContainText('旧小莓');
  // 没有点认领之前，旧角色不在账号里
  await expect(page.locator('.profile-card[data-profile]')).toHaveCount(0);

  await page.getByRole('button', { name: '认领到当前账号' }).click();
  await expect(page.locator('.profile-card[data-profile]')).toHaveCount(1);
  await expect(page.locator('.profile-card[data-profile]')).toContainText('旧小莓');
  const save = await readSave(page, 'c_legacy');
  expect(save?.inventory?.coins).toBe(88);
  expect(save?.profile?.nickname).toBe('旧小莓');
  expect(save?.garden).not.toBeNull();

  // 旧库还在、版本没变、记录没被动过
  const legacy = await page.evaluate(
    () =>
      new Promise<{ version: number; profiles: number; coins: number }>((resolve, reject) => {
        const request = indexedDB.open('dreamtown');
        request.onsuccess = () => {
          const db = request.result;
          const tx = db.transaction(['profiles', 'inventory'], 'readonly');
          const count = tx.objectStore('profiles').count();
          const coins = tx.objectStore('inventory').get('c_legacy');
          tx.oncomplete = () => {
            const version = db.version;
            db.close();
            resolve({ version, profiles: count.result, coins: Number((coins.result as { coins: number }).coins) });
          };
        };
        request.onerror = () => reject(request.error);
      }),
  );
  expect(legacy).toEqual({ version: 2, profiles: 1, coins: 88 });

  // 认领过一次就不会再问
  await page.reload();
  await expect(page.locator('.profiles')).toBeVisible();
  await expect(page.locator('[data-legacy-claim="pending"]')).toHaveCount(0);
});
