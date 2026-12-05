/**
 * 28 号方案批次 F：弱网、下载失败、配额、版本更新、声包切换、服务器停止。
 * 这些用例都会让请求失败或断网，所以不用带「零错误」断言的 test。
 */
import { expect as rawExpect, test as rawTest, type Page } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { SUB, closeAllDialogs, content, createCharacter, dismissGuide, expectClip, gotoScene, lastClipAfter, openApp, openParentCenter, passStartGate, readSave, registerAccount } from './helpers';
import { killServer, repoRoot, startServer, waitForHealth } from './start-server.mjs';

const VOICE = content.defaultVoice();
const loading = (page: Page) => page.locator('#loading-root');
const barValue = async (page: Page): Promise<number> => Number(await loading(page).locator('[data-loading-bar]').getAttribute('aria-valuenow'));
const shellCaches = (page: Page): Promise<string[]> =>
  page.evaluate(() => caches.keys().then((keys) => keys.filter((key) => key.startsWith('dreamtown-shell-')).sort()));
const swVersion = (page: Page): Promise<string> =>
  page.evaluate(async () => {
    const text = await (await fetch('sw.js', { cache: 'no-store' })).text();
    return /const VERSION = "([a-f0-9]+)"/.exec(text)?.[1] ?? '';
  });
const cloudRevision = (page: Page): Promise<number> =>
  page.evaluate(async () => {
    const res = await fetch('api/v1/saves', { credentials: 'same-origin', headers: { 'x-dreamtown-request': '1' } });
    const body = (await res.json()) as { saves: Array<{ serverRevision: number }> };
    return body.saves.reduce((n, s) => Math.max(n, s.serverRevision), 0);
  });
const toggleSound = async (page: Page): Promise<void> => {
  const before = await page.locator('[data-hud="sound"]').getAttribute('aria-label');
  await page.locator('[data-hud="sound"]').click();
  await rawExpect(page.locator('[data-hud="sound"]')).not.toHaveAttribute('aria-label', before ?? '');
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
/** 刷新 / 重新加载途中执行环境会销毁：poll 的回调不吞异常，自己兜住 */
const safe = <T>(p: Promise<T>, fallback: T): Promise<T> => p.catch(() => fallback);

/** 注册并走完建号向导，停在加载界面上 */
async function createUntilGate(page: Page): Promise<void> {
  await page.goto(SUB);
  await registerAccount(page);
  await page.getByRole('button', { name: /开始创建我的角色/ }).click();
  const next = page.getByRole('button', { name: '下一步 →' });
  for (let step = 0; step < 5; step++) await next.click();
  await page.getByRole('button', { name: /拿到钥匙/ }).click();
  await rawExpect(loading(page)).toBeVisible();
}

const enterGame = async (page: Page): Promise<void> => {
  await loading(page).getByRole('button', { name: /Start Game/ }).click();
  await rawExpect(page.locator('.room-editor')).toBeVisible({ timeout: 30_000 });
  await dismissGuide(page);
};

rawTest('单个 MP3 下载失败：加载界面说明原因并给出「重试 / 先用已加载的内容继续」，不能显示 100%；重试后正常进入', async ({ page, context }) => {
  rawTest.setTimeout(420_000);
  await page.setViewportSize({ width: 1366, height: 768 });
  let fail = true;
  await context.route('**/assets/audio/voice/*/blue-dress.mp3', (route) => (fail ? route.abort('failed') : route.continue()));
  await createUntilGate(page);
  await rawExpect(loading(page).locator('[data-loading-note]')).toContainText('1 files did not load', { timeout: 180_000 });
  await rawExpect(loading(page).locator('[data-loading-note]')).toContainText('有 1 个文件没有加载成功');
  rawExpect(await barValue(page)).toBeLessThan(100);
  await rawExpect(loading(page).getByRole('button', { name: /Retry/ })).toBeVisible();
  await rawExpect(loading(page).getByRole('button', { name: /Continue with essential resources/ })).toBeVisible();

  fail = false;
  await loading(page).getByRole('button', { name: /Retry/ }).click();
  await rawExpect(loading(page).getByRole('button', { name: /Start Game/ })).toBeVisible({ timeout: 180_000 });
  rawExpect(await barValue(page)).toBe(100);
  await enterGame(page);
  await gotoScene(page, 'salon');
  await page.getByRole('tab', { name: /自由装扮/ }).click();
  rawExpect(await lastClipAfter(page, () => page.locator('.salon-side .item-tile', { hasText: 'blue dress' }).first().click())).toBe(`voice.${VOICE}.blue-dress`);
});

rawTest('选择「先用已加载的内容继续」：能进入游戏，进度不到 100%；缺的那一段不读、页面不报错', async ({ page, context }) => {
  rawTest.setTimeout(420_000);
  await page.setViewportSize({ width: 1366, height: 768 });
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await context.route('**/assets/audio/voice/*/blue-dress.mp3', (route) => route.abort('failed'));
  await createUntilGate(page);
  await rawExpect(loading(page).locator('[data-loading-note]')).toContainText('1 files did not load', { timeout: 180_000 });
  await loading(page).getByRole('button', { name: /Continue with essential resources/ }).click();
  await rawExpect(loading(page).getByRole('button', { name: /Start Game/ })).toBeVisible({ timeout: 60_000 });
  rawExpect(await barValue(page)).toBeLessThan(100);
  await enterGame(page);
  await gotoScene(page, 'salon');
  await page.getByRole('tab', { name: /自由装扮/ }).click();
  const clip = await lastClipAfter(page, () => page.locator('.salon-side .item-tile', { hasText: 'blue dress' }).first().click());
  rawExpect(clip).not.toBe(`voice.${VOICE}.blue-dress`);
  rawExpect(errors).toEqual([]);
});

rawTest('单个分包下载失败：离线外壳装不上（不假装能离线重开）；进这个场景时提示并回到小镇，网络恢复后可以正常进入', async ({ page, context }) => {
  rawTest.setTimeout(420_000);
  await page.setViewportSize({ width: 1366, height: 768 });
  let fail = true;
  await context.route('**/assets/english-*.js', (route) => (fail ? route.abort('failed') : route.continue()));
  await openApp(page);
  await createCharacter(page);
  await dismissGuide(page);
  await rawExpect.poll(() => page.evaluate(() => Boolean(navigator.serviceWorker?.controller)), { timeout: 15_000 }).toBe(false);

  await gotoScene(page, 'english');
  const notice = page.getByRole('dialog', { name: '提示' });
  await rawExpect(notice).toContainText('这个场景没有加载成功');
  await notice.getByRole('button', { name: '知道啦' }).click();
  await rawExpect(page.locator('.town-canvas')).toBeVisible();

  fail = false;
  await gotoScene(page, 'english');
  await rawExpect(page.locator('.english-room')).toBeVisible();
  // 刷新一次：这次离线外壳能装上了
  await page.reload();
  await rawExpect.poll(() => page.evaluate(() => Boolean(navigator.serviceWorker?.controller)), { timeout: 30_000 }).toBe(true);
});

rawTest('下载超时：超过 15 秒的请求会被中止并自动重试，最终正常进入', async ({ page, context }) => {
  rawTest.setTimeout(420_000);
  await page.setViewportSize({ width: 1366, height: 768 });
  let delayed = true;
  await context.route('**/assets/audio/voice/*/blue-dress.mp3', async (route) => {
    if (delayed) {
      delayed = false;
      await new Promise((resolve) => setTimeout(resolve, 20_000));
    }
    await route.continue().catch(() => undefined);
  });
  const started = Date.now();
  await createUntilGate(page);
  await rawExpect(loading(page).getByRole('button', { name: /Start Game/ })).toBeVisible({ timeout: 240_000 });
  rawExpect(Date.now() - started).toBeGreaterThan(15_000); // 确实等过一次超时
  rawExpect(await barValue(page)).toBe(100);
  await enterGame(page);
  await gotoScene(page, 'salon');
  await page.getByRole('tab', { name: /自由装扮/ }).click();
  rawExpect(await lastClipAfter(page, () => page.locator('.salon-side .item-tile', { hasText: 'blue dress' }).first().click())).toBe(`voice.${VOICE}.blue-dress`);
});

rawTest('弱网（每个声音片段慢 30 毫秒）：进度照常前进，最终正常进入', async ({ page, context }) => {
  rawTest.setTimeout(600_000);
  await page.setViewportSize({ width: 1366, height: 768 });
  await context.route('**/assets/audio/voice/**/*.mp3', async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 30));
    await route.continue();
  });
  await createUntilGate(page);
  const samples: number[] = [];
  for (let i = 0; i < 6; i++) {
    samples.push(await barValue(page));
    await page.waitForTimeout(3000);
  }
  rawExpect(samples.every((value, i) => i === 0 || value >= samples[i - 1])).toBe(true);
  await rawExpect(loading(page).getByRole('button', { name: /Start Game/ })).toBeVisible({ timeout: 420_000 });
  rawExpect(await barValue(page)).toBe(100);
  await enterGame(page);
});

rawTest('Cache Storage 配额不足：预加载退化成普通下载，游戏照常进入；重新打开时不会假装已经缓存', async ({ page, context, baseURL }) => {
  rawTest.setTimeout(600_000);
  await page.setViewportSize({ width: 1366, height: 768 });
  const cdp = await context.newCDPSession(page);
  await page.goto(SUB);
  await registerAccount(page);
  // 把这个站点的存储配额压到 16 MB：整套声音（126 MiB）存不进缓存
  await cdp.send('Storage.overrideQuotaForOrigin', { origin: new URL(baseURL!).origin, quotaSize: 16 * 1024 * 1024 });
  let requested = 0;
  page.on('request', (request) => {
    if (/\/assets\/audio\/voice\/[^/]+\/[^/]+\.mp3$/.test(request.url())) requested += 1;
  });
  await page.getByRole('button', { name: /开始创建我的角色/ }).click();
  const next = page.getByRole('button', { name: '下一步 →' });
  for (let step = 0; step < 5; step++) await next.click();
  await page.getByRole('button', { name: /拿到钥匙/ }).click();
  await rawExpect(loading(page).getByRole('button', { name: /Start Game/ })).toBeVisible({ timeout: 300_000 });
  rawExpect(await barValue(page)).toBe(100);
  await enterGame(page);
  const cached = await page.evaluate(async () => (await (await caches.open('dreamtown-assets-v1')).keys()).length);
  rawExpect(cached).toBeLessThan(3000); // 远少于 5963：缓存放不下，后面的片段没存进去

  // 重新打开：没有缓存的片段要重新下载（走网络），游戏照常
  requested = 0;
  await page.goto(SUB);
  await continueCharacter(page);
  rawExpect(requested).toBeGreaterThan(500);
  await gotoScene(page, 'salon');
  // 16 MB 配额连存档写入也会被挤爆：「没有保存上」的弹窗会出现（存储错误提示本身是另一条用例覆盖的行为），先关掉再操作
  const quotaModal = page.getByRole('dialog', { name: '哎呀，没有保存上' });
  await quotaModal.waitFor({ state: 'visible', timeout: 10_000 }).catch(() => undefined);
  if (await quotaModal.isVisible().catch(() => false)) await quotaModal.getByRole('button', { name: '继续玩' }).click();
  await page.getByRole('tab', { name: /自由装扮/ }).click();
  // 换装要写存档（配额满了会失败）：朗读这行提示不需要写存档，用它验证重新下载的声音能播
  await expectClip(page, 'Click an item to dress up!', () => page.locator('.last-word').click());
  await cdp.send('Storage.overrideQuotaForOrigin', { origin: new URL(baseURL!).origin });
});

rawTest('Service Worker 版本更新：新版本装好后提示，刷新前不影响游玩；点「刷新」后切到新版本，旧缓存保留一份', async ({ page }) => {
  rawTest.setTimeout(420_000);
  await page.setViewportSize({ width: 1366, height: 768 });
  const gameDir = join(repoRoot, 'game');
  const indexFile = join(gameDir, 'dist', 'index.html');
  const original = readFileSync(indexFile, 'utf8');
  const rebuildSw = () => execFileSync(process.execPath, ['scripts/build-sw.mjs'], { cwd: gameDir, stdio: 'pipe' });
  try {
    await openApp(page);
    await createCharacter(page);
    await dismissGuide(page);
    await rawExpect.poll(() => page.evaluate(() => Boolean(navigator.serviceWorker?.controller)), { timeout: 20_000 }).toBe(true);
    const oldVersion = await swVersion(page);
    rawExpect((await shellCaches(page)).some((name) => name.endsWith(oldVersion))).toBe(true);

    // 发布一个「新版本」：index.html 多一行注释，重新生成 sw.js
    // 标记插在 </body> 之前：追加到 </html> 之后的注释不在 documentElement.outerHTML 里
    writeFileSync(indexFile, original.replace('</body>', '<!-- e2e-update-marker -->\n</body>'));
    rebuildSw();
    const newVersion = await swVersion(page);
    rawExpect(newVersion).not.toBe(oldVersion);

    // 页面发现有新版本：提示条出现；当前页面没有被强制刷新
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    await rawExpect(page.locator('#update-pill')).toBeVisible({ timeout: 30_000 });
    rawExpect(await page.evaluate(() => document.documentElement.outerHTML.includes('e2e-update-marker'))).toBe(false);
    // 旧页面继续玩：按需加载的分包还是从旧版本的缓存里来
    await gotoScene(page, 'english');
    await rawExpect(page.locator('.english-room')).toBeVisible();
    await gotoScene(page, 'town');
    rawExpect((await shellCaches(page)).length).toBe(2); // 旧版本还在用，新版本在等待

    // 点「刷新」：新版本接管，页面换成新的 index.html。刷新会真的重新加载页面，
    // 加载途中执行环境会短暂销毁、poll 的回调抛错不会被吞：之后的检查全部用 safe() 兜住
    await page.locator('#update-pill').getByRole('button', { name: '刷新' }).click();
    await rawExpect.poll(() => safe(page.evaluate(() => document.documentElement.outerHTML.includes('e2e-update-marker')), false), { timeout: 30_000 }).toBe(true);
    await rawExpect.poll(async () => (await safe(shellCaches(page), [] as string[])).some((name) => name.endsWith(newVersion)), { timeout: 30_000 }).toBe(true);
    await rawExpect.poll(async () => (await safe(shellCaches(page), [] as string[])).some((name) => name.endsWith(oldVersion)), { timeout: 30_000 }).toBe(true);
    await rawExpect.poll(async () => {
      const keys = await safe(shellCaches(page), [] as string[]);
      const active = await safe(
        page.evaluate(async () => {
          const names = await caches.keys();
          return names.filter((key) => key.startsWith('dreamtown-shell-')).sort().pop() ?? '';
        }),
        '',
      );
      return keys.length > 0 && keys.includes(active);
    }).toBe(true);
  } finally {
    writeFileSync(indexFile, original);
    rebuildSw();
  }
});

rawTest('声音包切换：先下载好新声音再切换；断网时切不了（保留原来的声音），已下载的声音断网也能读', async ({ page, context }) => {
  rawTest.setTimeout(420_000);
  await page.setViewportSize({ width: 1366, height: 768 });
  await openApp(page);
  await createCharacter(page);
  await dismissGuide(page);
  await closeAllDialogs(page); // 建号后的向导和奖励弹窗会挡住家长中心的入口
  const voices = content.voices();
  const main = voices.find((v) => v.role === 'main')!;
  const legacy = voices.find((v) => v.role === 'legacy') ?? voices.find((v) => v.id !== main.id);
  rawExpect(legacy, '清单里应该还有另一套声音').toBeTruthy();

  // 家长中心：换成另一套声音（旧声音只有几百段，下载很快）
  await openParentCenter(page);
  await page.locator('.mini-chip', { hasText: legacy!.label }).click();
  await rawExpect.poll(async () => (await readSave(page))!.settings?.voiceEn, { timeout: 60_000 }).toBe(legacy!.id);
  await page.getByRole('button', { name: '回到小镇地图' }).click();

  // 断网：重新打开、继续玩，这套声音从缓存里读
  await context.setOffline(true);
  try {
    await page.goto(SUB);
    await continueCharacter(page);
    await gotoScene(page, 'salon');
    await page.getByRole('tab', { name: /自由装扮/ }).click();
    rawExpect(await lastClipAfter(page, () => page.locator('.salon-side .item-tile', { hasText: 'blue dress' }).first().click())).toBe(`voice.${legacy!.id}.blue-dress`);

    // 断网时换回主声音：主声音包没下载过，下载失败 → 保留原来的声音
    await openParentCenter(page);
    await page.locator('.mini-chip', { hasText: main.label }).click();
    await rawExpect(page.getByRole('dialog', { name: '提示' })).toContainText('新声音没有下载成功');
    await page.getByRole('dialog', { name: '提示' }).getByRole('button', { name: '知道啦' }).click();
    rawExpect((await readSave(page))!.settings?.voiceEn).toBe(legacy!.id);
  } finally {
    await context.setOffline(false);
  }
});

rawTest('服务器停止时照常玩，刷新也能进；服务器恢复后自动补传', async ({ page, baseURL }) => {
  rawTest.setTimeout(420_000);
  await page.setViewportSize({ width: 1366, height: 768 });
  const port = Number(new URL(baseURL!).port);
  try {
  await openApp(page);
  await createCharacter(page);
  await dismissGuide(page);
  await page.goto(SUB);
  await rawExpect.poll(() => cloudRevision(page), { timeout: 30_000 }).toBeGreaterThanOrEqual(1);
  const beforeKill = await cloudRevision(page);
  await continueCharacter(page);
  await closeAllDialogs(page); // 建号后的向导和奖励弹窗会挡住顶部栏

  // 服务器停掉（不是断网）：页面还能用，账号变成离线
  rawExpect(killServer(port)).toBe(true);
  await rawExpect.poll(async () => { try { await fetch(`${baseURL}/healthz`); return 'up'; } catch { return 'down'; } }, { timeout: 15_000 }).toBe('down');
  await toggleSound(page);
  await rawExpect.poll(async () => (await readSave(page))!.settings?.sound, { timeout: 10_000 }).toBe(false); // 等这次改动落盘
  await page.reload();
  // 刷新也能进：离线外壳 + 本机缓存，自动回到小屋（资源全命中缓存时不再要求点击）
  await rawExpect(page.locator('.room-editor')).toBeVisible({ timeout: 60_000 });
  // 账号状态条在角色选择页：离线
  await page.goto(SUB);
  await rawExpect(page.locator('.account-bar')).toHaveAttribute('data-account-status', 'offline');
  await continueCharacter(page);
  rawExpect((await readSave(page))!.settings?.sound).toBe(false);

  // 服务器回来：自动补传
  startServer(port);
  await waitForHealth(port);
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await rawExpect.poll(() => cloudRevision(page), { timeout: 60_000, message: '服务器恢复后没有补传' }).toBe(beforeKill + 1);
  const cloud = await page.evaluate(async () => {
    const list = (await (await fetch('api/v1/saves', { credentials: 'same-origin', headers: { 'x-dreamtown-request': '1' } })).json()) as { saves: Array<{ characterId: string }> };
    const one = (await (await fetch(`api/v1/saves/${list.saves[0].characterId}`, { credentials: 'same-origin', headers: { 'x-dreamtown-request': '1' } })).json()) as { bundle: { profiles: Array<{ settings: { sound: boolean } }> } };
    return one.bundle.profiles[0].settings.sound;
  });
  rawExpect(cloud).toBe(false);
  } finally {
    // 重启的服务器是这条用例直接拉起的（webServer 的主进程已经退出）：不收掉它会一直占着端口，影响下一次整套运行
    killServer(port);
  }
});
