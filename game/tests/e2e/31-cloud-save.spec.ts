/**
 * 28 号方案批次 C：云存档。
 * - 登录后角色自动上传；之后每 60 秒只传有变化的内容，没有变化不上传；
 * - 换一台设备登录同一个账号：角色从云端取回、接着玩；这边的新进度回到另一台；
 * - 断网时照常玩，恢复联网后自动补传；
 * - 旧设备断网期间的改动不会覆盖新设备的进度：变成冲突，两边都保留，等家长决定；
 * - 照片的图片单独上传（存档里只有引用），另一台设备能取回图片；
 * - 删除角色后云端也删除，另一台设备不会让它复活；
 * - 账号和存档接口永远不被 Service Worker 缓存。
 *
 * 会出现断网请求的用例不用带「零错误」断言的 test。
 */
import { expect as rawExpect, test as rawTest, type Page } from '@playwright/test';
import { SUB, closeAllDialogs, coinsOf, createCharacter, dismissGuide, expect, gotoScene, loginAccount, openApp, passStartGate, readSave, registerAccount, test } from './helpers';

const LS_CURRENT = 'dreamtown.currentProfileId';
const LS_ACCOUNT = 'dreamtown.account';

/** 在页面里用当前会话调接口（同源 Cookie） */
async function api<T = any>(page: Page, path: string, init: { method?: string; body?: unknown } = {}): Promise<{ status: number; body: T }> {
  return page.evaluate(
    async ({ path: p, init: i }) => {
      const res = await fetch(`api/v1/${p}`, {
        method: i.method ?? 'GET',
        credentials: 'same-origin',
        headers: { 'x-dreamtown-request': '1', ...(i.body === undefined ? {} : { 'content-type': 'application/json' }) },
        body: i.body === undefined ? undefined : JSON.stringify(i.body),
      });
      return { status: res.status, body: (res.status === 204 ? null : await res.json().catch(() => null)) as unknown };
    },
    { path, init },
  ) as Promise<{ status: number; body: T }>;
}

const cloudSaves = async (page: Page) => (await api<{ saves: Array<{ characterId: string; nickname: string; coins: number; serverRevision: number }> }>(page, 'saves')).body.saves;

/** 直接读本机的同步状态记录（sync 表） */
async function readSync(page: Page, characterId: string): Promise<{ serverRevision: number; dirtyRevision: number; ackedRevision: number; conflict: { serverRevision: number; deleted: boolean } | null; photos: Record<string, { sha256: string; bytes: number }> }> {
  return page.evaluate(
    async ({ dbName, lsKey, accountKey, id }) => {
      const pointer = localStorage.getItem(lsKey);
      const owner = pointer && pointer.includes('/') ? pointer.split('/')[0] : JSON.parse(localStorage.getItem(accountKey) ?? '{}').userId;
      const db = await new Promise<IDBDatabase>((resolve, reject) => {
        const request = indexedDB.open(`${dbName}-${owner}`);
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
      const record = await new Promise<unknown>((resolve, reject) => {
        const request = db.transaction('sync', 'readonly').objectStore('sync').get(id);
        request.onsuccess = () => resolve(request.result ?? null);
        request.onerror = () => reject(request.error);
      });
      db.close();
      return record as never;
    },
    { dbName: 'dreamtown', lsKey: LS_CURRENT, accountKey: LS_ACCOUNT, id: characterId },
  );
}

/** 另一台设备：登录并确认接管（账号正在第一台设备上用着） */
async function signInWithTakeover(page: Page, username: string): Promise<void> {
  await page.goto(SUB);
  await loginAccount(page, username);
  const dialog = page.getByRole('dialog', { name: '这个账号正在另一台设备上玩' });
  await rawExpect(dialog).toBeVisible();
  await dialog.getByRole('button', { name: '切换到这台设备' }).click();
  await rawExpect(page.locator('.profiles')).toBeVisible();
}

/** 回到角色选择页（会关掉角色并触发一次同步），等云端版本达到至少 min */
async function backToProfiles(page: Page, min: number): Promise<void> {
  await page.goto(SUB);
  await expect(page.locator('.profiles')).toBeVisible();
  // 角色选择页不在游戏 HUD 里：先把角色关掉再同步（关掉的时候已经在传了）
  await expect.poll(async () => (await cloudSaves(page)).reduce((n, s) => Math.max(n, s.serverRevision), 0), { timeout: 30_000, message: `云端版本没有到 ${min}` }).toBeGreaterThanOrEqual(min);
  await expect(page.locator('.room-editor')).toBeHidden();
}

const toggleSound = async (page: Page): Promise<void> => {
  const before = await page.locator('[data-hud="sound"]').getAttribute('aria-label');
  await page.locator('[data-hud="sound"]').click();
  await expect(page.locator('[data-hud="sound"]')).not.toHaveAttribute('aria-label', before ?? '');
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

test('登录后角色自动上传；之后每 60 秒只传有变化的内容，没有变化不上传；接口不进缓存', async ({ page }) => {
  test.setTimeout(420_000);
  await page.setViewportSize({ width: 1366, height: 768 });
  await openApp(page);
  await createCharacter(page, { nickname: '小莓' });
  await dismissGuide(page);
  const id = (await readSave(page))!.profile!.characterId as string;
  // 建号之后先玩一步（去看看小镇）：「改过东西」的存档要传到云端
  await gotoScene(page, 'town');
  await gotoScene(page, 'home');
  // 等「到访」真正写进本地存档再走：紧接着的刷新会把还没落盘的写入打断
  await expect.poll(async () => (await readSave(page))!.profile?.lastScene, { timeout: 10_000, message: '到访没有写进本地存档' }).toBe('home');

  // 回到角色选择页会触发一次同步：新建的 + 改过的东西都上传到云端。
  // 预加载要等 60 秒以上，定时同步可能已经把「新建」先传上去了：版本号不锁死，只要求「传过、本地已确认、没有冲突」
  await backToProfiles(page, 1);
  await expect
    .poll(
      async () => {
        const sync = await readSync(page, id);
        return sync.dirtyRevision === sync.ackedRevision && sync.serverRevision >= 1 ? sync.serverRevision : 0;
      },
      { timeout: 30_000, message: '同步没有完成' },
    )
    .toBeGreaterThanOrEqual(1);
  const uploaded = (await readSync(page, id)).serverRevision;
  expect((await cloudSaves(page))[0]).toMatchObject({ characterId: id, nickname: '小莓', serverRevision: uploaded });
  expect((await readSync(page, id)).conflict).toBeNull();

  // 进去关掉声音：等 60 秒的定时同步自己把它传上去（中间不点任何同步按钮）。
  // 进场的「到访」也是一次改动，可能被同一轮或上一轮传上去：核对的是云端的内容，不是版本号
  await continueCharacter(page);
  await toggleSound(page);
  expect((await readSave(page))!.settings?.sound).toBe(false);
  await expect
    .poll(
      async () => {
        if ((await cloudSaves(page))[0].serverRevision <= uploaded) return false;
        return (await api<{ bundle: { profiles: Array<{ settings: { sound: boolean } }> } }>(page, `saves/${id}`)).body.bundle.profiles[0].settings.sound === false;
      },
      { timeout: 100_000, message: '60 秒定时同步没有把改动传上去' },
    )
    .toBe(true);

  // 再等一轮：没有变化就一个请求都不发
  const before = (await cloudSaves(page))[0].serverRevision;
  await page.waitForTimeout(65_000);
  expect((await cloudSaves(page))[0].serverRevision).toBe(before);
  expect((await readSync(page, id)).dirtyRevision).toBe((await readSync(page, id)).ackedRevision);

  // 账号和存档接口的响应不进任何缓存
  const cached = await page.evaluate(async () => {
    const urls: string[] = [];
    for (const name of await caches.keys()) {
      const cache = await caches.open(name);
      for (const request of await cache.keys()) urls.push(request.url);
    }
    return urls;
  });
  expect(cached.length).toBeGreaterThan(10);
  expect(cached.filter((url) => url.includes('/api/'))).toEqual([]);
  const headers = await page.evaluate(async () => {
    const res = await fetch('api/v1/saves', { credentials: 'same-origin', headers: { 'x-dreamtown-request': '1' } });
    return { cache: res.headers.get('cache-control'), cookies: document.cookie };
  });
  expect(headers.cache).toBe('no-store');
  expect(headers.cookies).not.toContain('dt_session');
});

test('换一台设备登录同一个账号：角色从云端取回接着玩；这边的新进度回到另一台', async ({ browser }) => {
  test.setTimeout(540_000);
  const deviceA = await browser.newContext({ viewport: { width: 1366, height: 768 } });
  const deviceB = await browser.newContext({ viewport: { width: 1366, height: 768 } });
  try {
    const a = await deviceA.newPage();
    await a.goto(SUB);
    const { username } = await registerAccount(a);
    await createCharacter(a, { nickname: '小莓' });
    await dismissGuide(a);
    await backToProfiles(a, 1);
    await continueCharacter(a);
    await toggleSound(a); // 设备 A：关掉声音
    // 等这次改动真正落盘再走：紧接着的刷新会把还没落盘的写入打断
    await rawExpect.poll(async () => (await readSave(a))!.settings?.sound, { timeout: 10_000 }).toBe(false);
    await backToProfiles(a, 2);

    // 设备 B：接管登录，从云端取回角色
    const b = await deviceB.newPage();
    await signInWithTakeover(b, username);
    await rawExpect(b.locator('.profile-card[data-profile]')).toHaveCount(1);
    await rawExpect(b.locator('.profile-card[data-profile]')).toContainText('小莓');
    const idB = await b.locator('.profile-card[data-profile]').getAttribute('data-profile');
    expect(idB).toBeTruthy();
    await continueCharacter(b);
    expect(coinsOf((await readSave(b))!)).toBe(25);
    expect((await readSave(b))!.settings?.sound).toBe(false); // 设备 A 关掉的声音，这边也是关的
    // 设备 B 把声音打开，再去一次小镇（两个改动）
    await toggleSound(b);
    await rawExpect.poll(async () => (await readSave(b))!.settings?.sound, { timeout: 10_000 }).toBe(true);
    await gotoScene(b, 'town');
    await rawExpect.poll(async () => ((await readSave(b))!.progress?.visited as Record<string, number> | undefined)?.town ?? 0, { timeout: 10_000 }).toBeGreaterThan(0);
    await backToProfiles(b, 3);

    // 设备 A 的会话已失效：重新登录并接管，对账后采用云端最新
    await signInWithTakeover(a, username);
    await expect.poll(async () => (await readSave(a))!.settings?.sound, { timeout: 30_000, message: '设备 A 没有采用云端最新' }).toBe(true);
    expect((await readSave(a))!.progress?.visited).toHaveProperty('town');
  } finally {
    await deviceA.close();
    await deviceB.close();
  }
});

rawTest('断网时照常玩，恢复联网后自动补传；断网期间云端不变', async ({ page, context }) => {
  rawTest.setTimeout(300_000);
  await page.setViewportSize({ width: 1366, height: 768 });
  await openApp(page);
  await createCharacter(page);
  await dismissGuide(page);
  await backToProfiles(page, 1);
  await continueCharacter(page);

  await context.setOffline(true);
  try {
    await toggleSound(page);
    await page.waitForTimeout(1500);
    expect((await readSave(page))!.settings?.sound).toBe(false); // 本地照常保存
    await rawExpect(page.evaluate(() => fetch('api/v1/saves', { credentials: 'same-origin', headers: { 'x-dreamtown-request': '1' } }))).rejects.toThrow();
  } finally {
    await context.setOffline(false);
  }
  // 恢复联网后自动补传：核对云端的内容（中间可能穿插其它改动的同步，不锁版本号）
  await rawExpect
    .poll(
      async () => {
        const saves = await cloudSaves(page);
        if (!saves.length) return false;
        return (await api<{ bundle: { profiles: Array<{ settings: { sound: boolean } }> } }>(page, `saves/${saves[0].characterId}`)).body.bundle.profiles[0].settings.sound === false;
      },
      { timeout: 60_000, message: '恢复联网后没有自动补传' },
    )
    .toBe(true);
});

rawTest('旧设备断网期间的改动不会覆盖新设备的进度：变成冲突，两边都保留', async ({ browser }) => {
  rawTest.setTimeout(540_000);
  const deviceA = await browser.newContext({ viewport: { width: 1366, height: 768 } });
  const deviceB = await browser.newContext({ viewport: { width: 1366, height: 768 } });
  try {
    const a = await deviceA.newPage();
    await a.goto(SUB);
    const { username } = await registerAccount(a);
    await createCharacter(a);
    await dismissGuide(a);
    await backToProfiles(a, 1);
    await continueCharacter(a);
    const id = (await readSave(a))!.profile!.characterId as string;

    // 设备 A 断网玩：关掉声音。A 还在断网时，设备 B 接管并把另一份进度保存到云端
    // （恢复联网会立刻对账；A 若先联网就会把改动传上去，就轮不到 B 制造冲突了）
    await deviceA.setOffline(true);
    await toggleSound(a);
    const b = await deviceB.newPage();
    await signInWithTakeover(b, username);
    await rawExpect(b.locator('.profile-card[data-profile]')).toHaveCount(1);
    await continueCharacter(b);
    await gotoScene(b, 'town');
    await rawExpect.poll(async () => ((await readSave(b))!.progress?.visited as Record<string, number> | undefined)?.town ?? 0, { timeout: 10_000 }).toBeGreaterThan(0);
    await backToProfiles(b, 2);
    const cloudNow = (await cloudSaves(b))[0].serverRevision;

    // 设备 A 恢复联网：会话已被接管，家长重新登录（接管回来）。对账发现本地有改动、云端版本也变了 → 冲突，自动同步暂停
    await deviceA.setOffline(false);
    await signInWithTakeover(a, username);
    await rawExpect.poll(async () => (await readSync(a, id)).conflict, { timeout: 30_000, message: '没有进入冲突状态' }).toMatchObject({ serverRevision: cloudNow, deleted: false });
    // 再对账一次也不会自动覆盖
    await a.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    await a.waitForTimeout(2000);
    expect((await cloudSaves(a))[0].serverRevision).toBe(cloudNow);
    // 两边的数据都还在：本地是「声音关」，云端是「去过小镇、声音开」
    expect((await readSave(a))!.settings?.sound).toBe(false);
    const cloud = (await api<{ bundle: { profiles: Array<{ settings: { sound: boolean }; progress: { visited: Record<string, number> } }> } }>(a, `saves/${id}`)).body.bundle.profiles[0];
    expect(cloud.settings.sound).toBe(true);
    expect(cloud.progress.visited).toHaveProperty('town');
  } finally {
    await deviceA.close();
    await deviceB.close();
  }
});

test('照片：图片单独上传，存档里只有引用；另一台设备能取回图片', async ({ browser }) => {
  test.setTimeout(540_000);
  const deviceA = await browser.newContext({ viewport: { width: 1366, height: 768 } });
  const deviceB = await browser.newContext({ viewport: { width: 1366, height: 768 } });
  try {
    const a = await deviceA.newPage();
    await a.goto(SUB);
    const { username } = await registerAccount(a);
    await createCharacter(a);
    await dismissGuide(a);
    await gotoScene(a, 'salon');
    await a.getByRole('tab', { name: /拍照/ }).click();
    await a.getByRole('button', { name: /咔嚓！保存到相册/ }).click();
    // 拍照是异步的（导出图片 + 写入存档）：等到「照片已经存进相册」的弹窗再读存档
    await rawExpect(a.getByRole('dialog', { name: /咔嚓！/ })).toBeVisible({ timeout: 15_000 });
    await closeAllDialogs(a);
    const local = (await readSave(a))!;
    const id = local.profile!.characterId as string;
    expect(local.album).toHaveLength(1);
    expect(local.album[0].hasPng).toBe(true);
    expect(local.album[0].pngSize).toBeGreaterThan(1000);

    await backToProfiles(a, 1);
    // 建号时预加载超过 60 秒，定时同步可能先把「新建」传上去了：等云端这份里有这张照片，而不是盯版本号
    await rawExpect
      .poll(async () => ((await api<{ bundle: { profiles: Array<{ album: unknown[] }> } }>(a, `saves/${id}`)).body.bundle.profiles[0]?.album?.length ?? 0), { timeout: 30_000, message: '云端还没有这张照片' })
      .toBeGreaterThanOrEqual(1);
    const cloud = (await api<{ bundle: { profiles: Array<{ album: Array<{ pngRef?: { sha256: string; bytes: number }; pngDataUrl?: string }> }> } }>(a, `saves/${id}`)).body.bundle.profiles[0];
    const ref = cloud.album[0].pngRef!;
    expect(ref.sha256).toMatch(/^[a-f0-9]{64}$/);
    expect(ref.bytes).toBe(local.album[0].pngSize);
    expect(cloud.album[0].pngDataUrl).toBeUndefined(); // 图片没有内嵌在存档里
    const photo = await a.evaluate(async ({ characterId, sha }) => {
      const res = await fetch(`api/v1/saves/${characterId}/photos/${sha}`, { credentials: 'same-origin', headers: { 'x-dreamtown-request': '1' } });
      return { status: res.status, type: res.headers.get('content-type'), size: (await res.blob()).size };
    }, { characterId: id, sha: ref.sha256 });
    expect(photo).toMatchObject({ status: 200, type: 'image/png', size: ref.bytes });

    // 再保存一次别的改动：照片还是只有引用，不会把图片重传
    await continueCharacter(a);
    await toggleSound(a);
    await rawExpect.poll(async () => (await readSave(a))!.settings?.sound, { timeout: 10_000 }).toBe(false);
    await backToProfiles(a, 2);
    const again = (await api<{ bundle: { profiles: Array<{ album: Array<{ pngRef?: { sha256: string } }> }> } }>(a, `saves/${id}`)).body.bundle.profiles[0];
    expect(again.album[0].pngRef?.sha256).toBe(ref.sha256);

    // 设备 B：接管后取回角色，照片的图片也补回来
    const b = await deviceB.newPage();
    await signInWithTakeover(b, username);
    await continueCharacter(b);
    await gotoScene(b, 'album');
    await b.getByRole('tab', { name: /照片/ }).click();
    await rawExpect(b.locator('.photo-cell img')).toHaveCount(1);
    expect(await b.locator('.photo-cell img').first().evaluate((el: HTMLImageElement) => el.naturalWidth)).toBe(640);
    const pulled = (await readSave(b))!;
    expect(pulled.album[0].hasPng).toBe(true);
    expect(pulled.album[0].pngSize).toBe(local.album[0].pngSize);
  } finally {
    await deviceA.close();
    await deviceB.close();
  }
});

test('删除角色后云端也删除；另一台设备登录时不会让它复活', async ({ browser }) => {
  test.setTimeout(540_000);
  const deviceA = await browser.newContext({ viewport: { width: 1366, height: 768 } });
  const deviceB = await browser.newContext({ viewport: { width: 1366, height: 768 } });
  try {
    const a = await deviceA.newPage();
    await a.goto(SUB);
    const { username } = await registerAccount(a);
    await createCharacter(a, { nickname: '要删掉的角色' });
    await dismissGuide(a);
    await backToProfiles(a, 1);
    await continueCharacter(a);

    // 家长中心删除：输入昵称确认
    const { holdParentButton, passGate } = await import('./helpers');
    await holdParentButton(a);
    await passGate(a);
    await a.locator('.parent').getByRole('tab', { name: /角色/ }).click();
    await a.locator('.profile-row', { hasText: '要删掉的角色' }).getByRole('button', { name: '删除' }).click();
    await a.getByRole('dialog').locator('input').fill('要删掉的角色');
    await a.getByRole('dialog').getByRole('button', { name: '确认删除' }).click();
    await rawExpect.poll(async () => (await cloudSaves(a)).length, { timeout: 30_000, message: '云端没有删除这个角色' }).toBe(0);

    // 设备 B 接管登录：云端没有这个角色，本地也没有
    const b = await deviceB.newPage();
    await signInWithTakeover(b, username);
    await rawExpect(b.locator('.profile-card[data-profile]')).toHaveCount(0);
  } finally {
    await deviceA.close();
    await deviceB.close();
  }
});
