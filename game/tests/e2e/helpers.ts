/**
 * 端到端测试的公共部分：在真实浏览器里走孩子实际会走的操作路径，
 * 并直接读取 IndexedDB 核对「确实存下来了」。这里不调用任何游戏内部代码来驱动界面，
 * 只用点击、拖动、键盘和文件选择来操作。
 */
import { readFileSync } from 'node:fs';
import { expect, test as base, type Page } from '@playwright/test';
import type { Content } from '../../src/core/content';
import { loadContent } from '../helpers';

export { expect };

/** 子路径部署（站点放在 /xiaowang/ 下）；根路径部署是 ROOT */
export const SUB = '/xiaowang/';
export const ROOT = '/';
export const content: Content = loadContent();

const LS_CURRENT = 'dreamtown.currentProfileId';
const LS_ACCOUNT = 'dreamtown.account';
const DB_NAME = 'dreamtown';
/** 测试服务器上的邀请码和统一密码（start-server.mjs 用同一个默认值） */
export const E2E_INVITE = process.env.E2E_INVITE_CODE ?? 'e2e-invite';
export const E2E_PASSWORD = 'e2e correct horse battery';

/** 每个浏览器上下文都是全新的：注册一个没用过的账号名 */
export const freshUsername = (): string => `t${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;

// ───────────────────── 页面错误收集 ─────────────────────

/** 把页面的脚本错误、失败的网络请求和 4xx/5xx 响应记到 issues 里 */
export function trackInto(issues: string[], page: Page): void {
  page.on('console', (m) => {
    if (m.type() === 'error') issues.push(`console.error: ${m.text()}`);
  });
  page.on('pageerror', (e) => issues.push(`pageerror: ${e.message}`));
  page.on('requestfailed', (r) => {
    // 页面跳转 / 关闭时被浏览器主动取消的请求不算故障
    if (r.failure()?.errorText !== 'net::ERR_ABORTED') issues.push(`requestfailed: ${r.url()} ${r.failure()?.errorText}`);
  });
  page.on('response', (r) => {
    if (r.status() >= 400) issues.push(`http ${r.status()}: ${r.url()}`);
  });
}

/**
 * 每个用例自带一个 `issues` 数组；用例结束时它必须是空的——
 * 也就是说整个过程中页面没有脚本错误，也没有加载失败的资源。测试里新开的页签用 trackInto 并入同一个数组。
 */
export const test = base.extend<{ issues: string[] }>({
  issues: [
    async ({ page }, use) => {
      const issues: string[] = [];
      trackInto(issues, page);
      await use(issues);
      expect(issues, '页面不应有脚本错误、失败的请求或 4xx/5xx 响应').toEqual([]);
    },
    { auto: true },
  ],
});

// ───────────────────── 直接读取本地存档 ─────────────────────

export type Row = Record<string, unknown>;
export interface PhotoRow {
  photoId: string;
  background: string;
  createdAt: number;
  stickers: unknown[];
  hasPng: boolean;
  pngSize: number;
}
export interface SaveSnapshot {
  profile: Row | null;
  inventory: Row | null;
  settings: Row | null;
  progress: Row | null;
  learning: Row | null;
  pet: Row | null;
  npcs: Row | null;
  /** 魔法花园（P1）：花圃、花篮、包好的花束数 */
  garden: Row | null;
  quests: Row[];
  rooms: Row[];
  album: PhotoRow[];
}

/** 读取某个角色在 IndexedDB 里的全部记录（不经过游戏代码）。不带 id 时读「上次玩的角色」，库按账号解析 */
export async function readSave(page: Page, characterId?: string): Promise<SaveSnapshot | null> {
  return page.evaluate(
    async ({ dbName, lsKey, accountKey, idArg }) => {
      // 「上次玩的角色」存的是 `<账号 id>/<角色 id>`；账号库名是 dreamtown-<账号 id>。
      // 还没打开过角色时指针是空的，用「这台设备上登录的账号」来定位库
      const pointer = localStorage.getItem(lsKey);
      const owner = pointer && pointer.includes('/') ? pointer.split('/')[0] : (JSON.parse(localStorage.getItem(accountKey) ?? '{}').userId ?? null);
      const id = idArg ?? (pointer && pointer.includes('/') ? pointer.split('/')[1] : null);
      // 没有账号（没登录、或刚退出）就不知道该读哪个账号的库
      if (!id || !owner) return null;
      const db = await new Promise<IDBDatabase>((resolve, reject) => {
        const request = indexedDB.open(owner ? `${dbName}-${owner}` : dbName);
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
      try {
        const all = (store: string) =>
          new Promise<Array<Record<string, unknown>>>((resolve, reject) => {
            const request = db.transaction(store, 'readonly').objectStore(store).getAll();
            request.onsuccess = () => resolve(request.result as Array<Record<string, unknown>>);
            request.onerror = () => reject(request.error);
          });
        const names = ['profiles', 'inventory', 'settings', 'progress', 'learning', 'pets', 'npcs', 'quests', 'rooms', 'album', 'garden'];
        const entries = await Promise.all(names.map(async (name) => [name, await all(name)] as const));
        const rows = Object.fromEntries(entries) as Record<string, Array<Record<string, unknown>>>;
        const one = (store: string) => rows[store].find((r) => r.characterId === id) ?? null;
        const many = (store: string) => rows[store].filter((r) => r.characterId === id);
        // 这个账号的库里没有这个角色
        if (!one('profiles')) return null;
        return {
          profile: one('profiles'),
          inventory: one('inventory'),
          settings: one('settings'),
          progress: one('progress'),
          learning: one('learning'),
          pet: one('pets'),
          npcs: one('npcs'),
          garden: one('garden'),
          quests: many('quests'),
          rooms: many('rooms'),
          album: many('album').map((a) => ({
            photoId: String(a.photoId),
            background: String(a.background),
            createdAt: Number(a.createdAt),
            stickers: (a.stickers as unknown[]) ?? [],
            hasPng: a.png instanceof Blob,
            pngSize: a.png instanceof Blob ? a.png.size : 0,
          })),
        };
      } finally {
        db.close();
      }
    },
    { dbName: DB_NAME, lsKey: LS_CURRENT, accountKey: LS_ACCOUNT, idArg: characterId ?? null },
  );
}

export interface ProfileRow {
  characterId: string;
  nickname: string;
  coins: number;
  lastScene: string;
}

/** 所有角色（按最近游玩排序，和角色选择页一致） */
export async function listProfiles(page: Page): Promise<ProfileRow[]> {
  return page.evaluate(
    async ({ dbName, lsKey, accountKey }) => {
      // 账号库名是 dreamtown-<账号 id>：优先用「上次玩的角色」的前半段，还没有角色时用本机登录的账号
      const pointer = localStorage.getItem(lsKey);
      const owner = pointer && pointer.includes('/') ? pointer.split('/')[0] : (JSON.parse(localStorage.getItem(accountKey) ?? '{}').userId ?? null);
      if (!owner) return [];
      const db = await new Promise<IDBDatabase>((resolve, reject) => {
        const request = indexedDB.open(`${dbName}-${owner}`);
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
      try {
        const all = (store: string) =>
          new Promise<Array<Record<string, unknown>>>((resolve, reject) => {
            const request = db.transaction(store, 'readonly').objectStore(store).getAll();
            request.onsuccess = () => resolve(request.result as Array<Record<string, unknown>>);
            request.onerror = () => reject(request.error);
          });
        const [profiles, inventories] = await Promise.all([all('profiles'), all('inventory')]);
        const coins = new Map(inventories.map((i) => [String(i.characterId), Number(i.coins)]));
        return profiles
          .sort((a, b) => Number(b.updatedAt) - Number(a.updatedAt))
          .map((p) => ({
            characterId: String(p.characterId),
            nickname: String(p.nickname),
            coins: coins.get(String(p.characterId)) ?? 0,
            lastScene: String(p.lastScene),
          }));
      } finally {
        db.close();
      }
    },
    { dbName: DB_NAME, lsKey: LS_CURRENT, accountKey: LS_ACCOUNT },
  );
}

export const currentCharacterId = (page: Page): Promise<string | null> =>
  page.evaluate((key) => {
    const pointer = localStorage.getItem(key);
    return pointer && pointer.includes('/') ? pointer.split('/')[1] : pointer;
  }, LS_CURRENT);

/** 当前账号的本地库名（dreamtown-<账号 id>）；没登录时是 null。还没有打开过角色时用本机登录的账号 */
export const accountDbName = (page: Page): Promise<string | null> =>
  page.evaluate(
    ({ key, dbName, accountKey }) => {
      const pointer = localStorage.getItem(key);
      const owner = pointer && pointer.includes('/') ? pointer.split('/')[0] : (JSON.parse(localStorage.getItem(accountKey) ?? '{}').userId ?? null);
      return owner ? `${dbName}-${owner}` : null;
    },
    { key: LS_CURRENT, dbName: DB_NAME, accountKey: LS_ACCOUNT },
  );

export const coinsOf = (save: SaveSnapshot): number => Number(save.inventory?.coins);
export const starsOf = (save: SaveSnapshot): number => Number(save.inventory?.stars);
export const outfitOf = (save: SaveSnapshot): Record<string, string> => (save.profile?.outfit ?? {}) as Record<string, string>;
export const metricsOf = (save: SaveSnapshot): Record<string, number> => (save.progress?.metrics ?? {}) as Record<string, number>;
export const unlocksOf = (save: SaveSnapshot): string[] => (save.progress?.unlocks ?? []) as string[];
export const stickersOf = (save: SaveSnapshot): string[] => (save.progress?.stickers ?? []) as string[];
export const ownedItemsOf = (save: SaveSnapshot): string[] => (save.inventory?.ownedItems ?? []) as string[];
export const ownedThemesOf = (save: SaveSnapshot): string[] => (save.inventory?.ownedThemes ?? []) as string[];
export const ownedFurnitureOf = (save: SaveSnapshot): Array<{ instanceId: string; furnitureId: string }> =>
  (save.inventory?.furniture ?? []) as Array<{ instanceId: string; furnitureId: string }>;
export type SkillStat = { independent: number; hinted: number; skipped: number };
export const skillsOf = (save: SaveSnapshot): Record<string, SkillStat> => (save.learning?.skills ?? {}) as Record<string, SkillStat>;
export type Placed = { instanceId: string; furnitureId: string; x: number; y: number; rotation: number; state: Record<string, unknown> };
export type RoomRow = Row & { themeId: string; furniture: Placed[]; ambience: { time: string; weather: string }; layouts: Array<{ id: string; name: string }> };
export const roomOfSave = (save: SaveSnapshot, room: 'home' | 'bakery'): RoomRow => save.rooms.find((r) => String(r.roomId).endsWith(`:${room}`)) as RoomRow;
export const placedIn = (save: SaveSnapshot, room: 'home' | 'bakery', instanceId: string): Placed | undefined =>
  roomOfSave(save, room).furniture.find((p) => p.instanceId === instanceId);
export const skillTotal = (save: SaveSnapshot, skillId: string): number => {
  const stat = skillsOf(save)[skillId];
  return stat ? stat.independent + stat.hinted + stat.skipped : 0;
};

// ───────────────────── 等待 ─────────────────────

/** 轮询到条件成立（界面上的保存是异步的） */
export async function until<T>(fn: () => Promise<T | undefined | null | false>, message?: string): Promise<T> {
  const deadline = Date.now() + 10_000;
  for (;;) {
    const value = await fn();
    if (value) return value;
    if (Date.now() > deadline) throw new Error(message ?? '等待超时');
    await new Promise((resolve) => setTimeout(resolve, 120));
  }
}

/** 等到存档满足条件（替代固定的 sleep） */
export async function saveUntil(page: Page, predicate: (save: SaveSnapshot) => boolean, message?: string): Promise<SaveSnapshot> {
  return until(
    async () => {
      const save = await readSave(page);
      return save && predicate(save) ? save : undefined;
    },
    message ?? '存档没有按预期变化',
  );
}

/** 做一个会保存的操作，等它真正写进存档（版本号加一）后返回最新的存档 */
export async function act(page: Page, action: () => Promise<void>, message?: string): Promise<SaveSnapshot> {
  const revision = Number((await readSave(page))!.profile?.revision);
  await action();
  return saveUntil(page, (save) => Number(save.profile?.revision) > revision, message ?? '这次操作没有写入存档');
}

// ───────────────────── 打开与建号 ─────────────────────

/** 在登录页注册一个新账号并登录；已经登录（角色选择页已经出现）时什么都不做 */
export async function registerAccount(
  page: Page,
  opts: { username?: string; password?: string; invite?: string } = {},
): Promise<{ username: string; password: string }> {
  const username = opts.username ?? freshUsername();
  const password = opts.password ?? E2E_PASSWORD;
  // 启动完成后的第一个界面：登录页（全新浏览器）或角色选择页（已经登录）
  await expect(page.locator('.auth, .profiles').first()).toBeVisible({ timeout: 30_000 });
  const auth = page.locator('.auth');
  if (!(await auth.count())) {
    await expect(page.locator('.profiles')).toBeVisible({ timeout: 20_000 });
    return { username, password };
  }
  await auth.getByRole('tab', { name: '注册' }).click();
  await page.locator('#auth-username').fill(username);
  await page.locator('#auth-password').fill(password);
  await page.locator('#auth-password-again').fill(password);
  await page.locator('#auth-invite').fill(opts.invite ?? E2E_INVITE);
  await auth.getByRole('button', { name: '注册并登录' }).click();
  await expect(page.locator('.profiles')).toBeVisible({ timeout: 20_000 });
  return { username, password };
}

/** 在登录页用账号密码登录 */
export async function loginAccount(page: Page, username: string, password = E2E_PASSWORD, remember = false): Promise<void> {
  // 登录失效的设备停在角色选择页（账号条上是「重新登录」），先点它才会到登录页
  const auth = page.locator('.auth');
  const relogin = page.getByRole('button', { name: '重新登录' });
  await expect(auth.or(relogin).first()).toBeVisible({ timeout: 20_000 });
  if (!(await auth.count()) && (await relogin.count())) await relogin.click();
  await expect(auth).toBeVisible({ timeout: 20_000 });
  await auth.getByRole('tab', { name: '登录' }).click();
  await page.locator('#auth-username').fill(username);
  await page.locator('#auth-password').fill(password);
  if (remember !== (await page.locator('#auth-remember').isChecked())) await page.locator('#auth-remember').click();
  await auth.getByRole('button', { name: '登录', exact: true }).click();
}

/** 打开游戏并登录（不带地址时进入角色选择页）。每个全新的浏览器上下文都会先注册一个账号 */
export async function openApp(page: Page, base = SUB): Promise<void> {
  await page.goto(base);
  await registerAccount(page);
}

/**
 * 进入游戏前的那道门：冷启动时先把当前角色的声音包下载好，然后点一下「开始游戏 / 继续」。
 * 同一个标签页里刷新（资源全部命中缓存）不会再要求点击。
 */
export async function passStartGate(page: Page): Promise<void> {
  const root = page.locator('#loading-root');
  const button = page.locator('#loading-root:not([hidden]) button');
  // 刚点完「继续 / 拿到钥匙」时加载界面可能还没弹出来：先等它出现（已经通过这道门时它不会出现）
  await root.waitFor({ state: 'visible', timeout: 10_000 }).catch(() => undefined);
  // 正在下载时进度条上一定有内容（份数 / 字节数）；没有内容就是「还没开始下载」或「下载完了」。
  // 加载界面换阶段时进度元素会被替换：count() 和 innerText() 之间元素可能消失，innerText 会抛——poll 不吞回调的异常，自己兜住
  const started = async () => {
    try {
      const count = page.locator('#loading-root:not([hidden]) [data-loading-count]');
      return (await count.count()) > 0 && (await count.first().innerText()).trim().length > 0;
    } catch {
      return false;
    }
  };
  // 暖启动 / 离线重开要把 5963 段声音从缓存里重读一遍，测试机满载时实测 3–5 分钟
  await expect.poll(async () => (await button.count()) > 0 || (!(await started()) && (await root.isHidden())), { timeout: 420_000, message: '加载界面一直没有结束' }).toBe(true);
  if (await button.count()) {
    await button.click();
    await expect(root).toBeHidden({ timeout: 15_000 });
  }
}

/** 走完创建向导并准备好语音，供后续玩法测试使用。alreadyOpen = true 表示向导已经打开了。 */
export async function createCharacter(
  page: Page,
  opts: { nickname?: string; theme?: RegExp; pet?: RegExp; petName?: string } = {},
  alreadyOpen = false,
): Promise<void> {
  if (!alreadyOpen) await page.getByRole('button', { name: /开始创建我的角色|新建角色/ }).first().click();
  await expect(page.locator('.create-layout')).toBeVisible();
  if (opts.nickname !== undefined) await page.locator('#nickname').fill(opts.nickname);
  const next = page.getByRole('button', { name: '下一步 →' });
  await next.click(); // 我的样子
  await next.click(); // 我的穿搭
  await next.click(); // 我的小屋
  if (opts.theme) await page.getByRole('radio', { name: opts.theme }).click();
  await next.click(); // 第一位伙伴
  if (opts.pet) await page.getByRole('radio', { name: opts.pet }).click();
  if (opts.petName !== undefined) await page.locator('#petname').fill(opts.petName);
  await next.click(); // 我的小镇
  await page.getByRole('button', { name: /拿到钥匙/ }).click();
  await passStartGate(page);
  await expect(page.locator('.room-editor')).toBeVisible({ timeout: 30_000 });
  await expect(page.locator('.resource-download')).toBeHidden({ timeout: 600_000 });
}

/** 关掉向导弹窗（新手故事还留在第一步，之后随时可以点向导继续） */
export async function dismissGuide(page: Page): Promise<void> {
  const guide = page.locator('.modal-guide');
  await expect(guide).toBeVisible({ timeout: 6000 });
  await page.keyboard.press('Escape');
  await expect(guide).toBeHidden();
}

/** 关掉庆祝弹窗（完成心愿 / 新贴纸 / 居民手册升级）。它们随时可能因为之前的操作弹出来。 */
export async function closeCelebrations(page: Page): Promise<void> {
  for (let guard = 0; guard < 5; guard++) {
    const reward = page.locator('.modal-reward .modal-actions button').last();
    if (!(await reward.count())) return;
    await reward.click();
  }
}

/** 从最上面一层开始，把所有打开的弹窗都关掉（点每个弹窗自带的关闭按钮） */
export async function closeAllDialogs(page: Page): Promise<void> {
  for (let guard = 0; guard < 6; guard++) {
    const top = page.locator('.modal-backdrop.open').last();
    if (!(await top.count())) return;
    await top.getByRole('button', { name: '关闭', exact: true }).first().click();
  }
}

export async function dismissNotice(page: Page, message: string | RegExp): Promise<void> {
  const notice = page.getByRole('dialog', { name: '提示', exact: true });
  await expect(notice).toContainText(message);
  await notice.getByRole('button', { name: '知道啦' }).click();
}

/** 顶部的星星币数字 */
export const hudCoins = (page: Page): Promise<number> => page.locator('[data-hud="coins"]').innerText().then((t) => Number(t.trim()));

/**
 * 触发一次操作，返回它播放的语音片段（清单里的 assetId）。
 * 预加载之后音频从缓存播放，没有网络请求可看；VoiceEngine 会把最后开始播放的片段记在 <html data-last-clip> 上。
 */
export async function lastClipAfter(page: Page, trigger: () => Promise<void>, waitMs = 12_000): Promise<string> {
  await page.evaluate(() => { delete document.documentElement.dataset.lastClip; });
  await trigger();
  return page.evaluate(async (limit) => {
    for (let attempt = 0; attempt < Math.ceil(limit / 50); attempt++) {
      const clip = document.documentElement.dataset.lastClip;
      if (clip) return clip;
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    return '';
  }, waitMs);
}

/** 触发一次操作，核对它读的是这段英文在当前声音包里的片段（多段拼接时看最后一段） */
export async function expectClip(page: Page, text: string, trigger: () => Promise<void>, voiceId = content.defaultVoice()): Promise<void> {
  const parts = content.voicePlan(text);
  expect(parts, `语音目录里没有「${text}」`).toBeTruthy();
  const expected = `voice.${voiceId}.${parts![parts!.length - 1]}`;
  expect(await lastClipAfter(page, trigger), `应该播放「${text}」`).toBe(expected);
}

/** 改地址栏的 #/scene（和点顶部栏、点地图建筑是同一条路由） */
export async function gotoScene(page: Page, scene: string): Promise<void> {
  await page.evaluate((hash) => {
    window.location.hash = hash;
  }, `/${scene}`);
}

/** 刷新页面：自动回到上次的场景，selector 出现才算到位 */
export async function reloadAndContinue(page: Page, selector: string): Promise<void> {
  await page.reload();
  await expect(page.locator(selector)).toBeVisible({ timeout: 20_000 });
}

/**
 * 房间里几个逻辑坐标（400×360 的坐标系）在页面上的位置，一次算完，保证它们用的是同一个滚动位置。
 * 房间可能比一屏还高：这些点不在视口里时先把它们滚到视口中部，否则鼠标事件会落在视口之外。
 */
export async function roomPoints(page: Page, ...points: Array<[x: number, y: number]>): Promise<Array<{ x: number; y: number }>> {
  const canvas = page.locator('.room-canvas');
  await canvas.scrollIntoViewIfNeeded();
  const viewport = page.viewportSize()!;
  let box = (await canvas.boundingBox())!;
  const screenY = (y: number) => box.y + (box.height * y) / 360;
  const lowest = Math.max(...points.map(([, y]) => y).map(screenY));
  const highest = Math.min(...points.map(([, y]) => y).map(screenY));
  if (lowest > viewport.height - 80 || highest < 80) {
    await page.evaluate((dy) => window.scrollBy(0, dy), (lowest + highest) / 2 - viewport.height / 2);
    box = (await canvas.boundingBox())!;
  }
  const cell = box.width / 400;
  return points.map(([x, y]) => {
    const px = box.x + cell * x;
    const py = box.y + cell * y;
    expect(py >= 0 && py <= viewport.height && px >= 0 && px <= viewport.width, `(${x}, ${y}) 应该在视口内`).toBe(true);
    return { x: px, y: py };
  });
}

// ───────────────────── 新手故事 ─────────────────────

/** 把小床从左下角拖到右上方（逻辑格 0,2 → 3,1）。拖动过程中只是预览，松手之后才写进存档。 */
export async function dragBedAcross(page: Page): Promise<void> {
  const before = placedIn((await readSave(page))!, 'home', 'f_bed')!;
  const [start, end] = await roomPoints(page, [40, 290], [160, 250]);
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(start.x + 24, start.y, { steps: 4 });
  await page.mouse.move(end.x, end.y, { steps: 12 });
  await expect(page.locator('.room-overlay > rect')).toHaveAttribute('stroke', '#059669');
  expect(placedIn((await readSave(page))!, 'home', 'f_bed')).toMatchObject({ x: before.x, y: before.y });
  await page.mouse.up();
  const moved = await saveUntil(
    page,
    (save) => {
      const bed = placedIn(save, 'home', 'f_bed');
      return !!bed && (bed.x !== before.x || bed.y !== before.y);
    },
    '小床没有保存到新位置',
  );
  expect(placedIn(moved, 'home', 'f_bed')).toMatchObject({ x: before.x + 3, y: before.y - 1 });
}

/**
 * 新手故事前三步：和向导打招呼 → 拖动小床 → 摸摸小伙伴，
 * 然后在「完成：新家的钥匙」里选一个分支，自动去对应的店。
 */
export async function playIntroStory(page: Page, branch: 'cook' | 'dress'): Promise<void> {
  const guide = page.getByRole('dialog', { name: '新家的钥匙' });
  await expect(guide).toBeVisible({ timeout: 8000 });
  await expect(guide).toContainText('你好呀！我是米米兔');
  await guide.getByRole('button', { name: /你好呀/ }).click();
  await expect(guide).toContainText('先把小床');
  await guide.getByRole('button', { name: /去我的秘密小屋/ }).click();
  await expect(guide).toBeHidden();

  await page.getByRole('tab', { name: /摆家具/ }).click();
  await dragBedAcross(page);

  await page.getByRole('tab', { name: /互动/ }).click();
  // 小伙伴在地板上走来走去（一直在动），用工具栏上的按钮打开照顾菜单，等价于点它
  await page.getByRole('button', { name: /^照顾小伙伴/ }).click();
  const pet = page.getByRole('dialog', { name: '我的小伙伴' });
  await expect(pet).toBeVisible();
  await pet.getByRole('button', { name: /摸摸/ }).click();
  const reward = page.getByRole('dialog', { name: /完成：新家的钥匙/ });
  await expect(reward).toBeVisible();
  await reward.getByRole('button', { name: branch === 'cook' ? /去做第一份甜品/ : /去帮客人换装/ }).click();
  await expect(page.locator('.modal-backdrop.open')).toHaveCount(0);
}

// ───────────────────── 厨房与收银 ─────────────────────

const escapeRe = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** 当前这份甜品的配方进度（「面粉 0/2」这样的行） */
export async function recipeNeeds(page: Page): Promise<Array<{ zh: string; have: number; count: number }>> {
  return page.locator('.kitchen .recipe-ingredients li').evaluateAll((lis) =>
    lis.map((li) => {
      const b = li.querySelector('b');
      const [have, count] = (b?.textContent ?? '0/0').split('/').map(Number);
      const name = li.querySelector('.ingredient-name')!;
      return { zh: name.getAttribute('data-zh') ?? name.textContent!.trim(), have, count };
    }),
  );
}

/** 拿盘子（厨房的第一步） */
export async function takePlate(page: Page): Promise<void> {
  await page.locator('.kitchen').getByRole('button', { name: /拿一个/ }).click();
}

/** 盘子已经拿好之后：加材料 → 搅拌 / 烘烤 → 装饰 → 端出去 */
export async function finishDish(page: Page): Promise<void> {
  const kitchen = page.locator('.kitchen');
  for (let guard = 0; guard < 60; guard++) {
    const need = (await recipeNeeds(page)).find((x) => x.have < x.count);
    if (!need) break;
    await kitchen.getByRole('button', { name: new RegExp(`^加入${escapeRe(need.zh)}（`) }).click();
  }
  expect((await recipeNeeds(page)).every((x) => x.have === x.count), '配方里的材料都加够了').toBe(true);
  const stir = kitchen.getByRole('button', { name: /搅拌均匀/ });
  if (await stir.count()) {
    await stir.click();
    await expect(kitchen.locator('.kitchen-stage.busy-stir')).toBeHidden({ timeout: 8000 });
  }
  const bake = kitchen.getByRole('button', { name: /放进烤箱/ });
  if (await bake.count()) {
    await bake.click();
    await expect(kitchen.locator('.kitchen-stage.busy-bake')).toBeHidden({ timeout: 8000 });
  }
  // 客人指定的顶料（散客没有要求）
  for (let guard = 0; guard < 12; guard++) {
    const missing = kitchen.locator('.toppings-grid .ing-tile.is-required:not(.selected)').first();
    if (!(await missing.count())) break;
    await missing.click();
  }
  await kitchen.getByRole('button', { name: /做好啦，端出去/ }).click();
}

/** 按配方做完当前这份甜品：拿盘子 → 加材料 → 搅拌 / 烘烤 → 装饰 → 端出去 */
export async function cookDish(page: Page): Promise<void> {
  await takePlate(page);
  await finishDish(page);
}

/** 把当前订单里的甜品全部做完，直到出现「直接端给客人 / 算一算账」的选择 */
export async function cookWholeOrder(page: Page): Promise<void> {
  for (let dish = 0; dish < 4 && (await page.locator('.kitchen').count()); dish++) {
    await cookDish(page);
    await expect(page.locator('.kitchen, .serve-choice')).toHaveCount(1);
  }
  await expect(page.locator('.serve-choice')).toBeVisible();
}

/** 从题目文字算出正确答案（题目里的数字和真实订单一致） */
export function mathAnswer(question: string): number {
  const nums = (text: string) => (text.match(/\d+/g) ?? []).map(Number);
  if (question.includes('客人付了')) {
    const [items, paidText] = question.split('客人付了');
    const prices = (items.match(/(\d+)\s*元/g) ?? []).map((m) => Number(m.replace(/\D/g, '')));
    return nums(paidText)[0] - prices.reduce((a, b) => a + b, 0);
  }
  const n = nums(question);
  if (question.includes('每份')) return n[0] * n[1];
  if (question.includes('平均分给')) return n[0] / n[1];
  if (question.includes('已经有')) return n[1] - n[0];
  return n.reduce((a, b) => a + b, 0);
}

/** 新的两种题（P1）的答案直接从画面上读：图形题数要数的那种图形有几个，测量题看丝带从哪个刻度到哪个刻度 */
async function pictureAnswer(page: Page): Promise<{ answer: number; ruler?: { start: number; end: number } } | null> {
  const tray = page.locator('.cashier .shape-tray');
  if (await tray.count()) {
    const ask = ((await tray.getAttribute('data-ask')) ?? '').split(',');
    const answer = await tray.locator('.shape-gem').evaluateAll((gems, wanted) => gems.filter((gem) => wanted.includes(gem.getAttribute('data-shape') ?? '')).length, ask);
    return { answer };
  }
  const ruler = page.locator('.cashier .ruler');
  if (await ruler.count()) {
    const start = Number(await ruler.getAttribute('data-start'));
    const end = Number(await ruler.getAttribute('data-end'));
    return { answer: end - start, ruler: { start, end } };
  }
  return null;
}

export type CashierInput = 'keypad' | 'money' | 'objects' | 'shapes' | 'ruler';

/**
 * 在收银台作答。各种输入方式（玩具纸币 / 数字键盘 / 实物教具 / 点图形 / 用直尺）里挑题目支持的一种；
 * wrongFirst = true 时先故意答错一次，验证温柔提示和自动展开的魔法提示，再答对。
 */
export async function answerCashier(
  page: Page,
  opts: { wrongFirst?: boolean; input?: CashierInput } = {},
): Promise<{ question: string; answer: number; input: CashierInput }> {
  const cashier = page.locator('.cashier');
  const question = (await cashier.locator('.math-eq').innerText()).trim();
  const pictured = await pictureAnswer(page);
  const answer = pictured ? pictured.answer : mathAnswer(question);
  expect(Number.isInteger(answer) && answer >= 0 && answer <= 99, `答案应是 0–99 的整数：${question}`).toBe(true);

  const modeButton = (input: CashierInput) =>
    cashier.locator('.input-mode-btn', { hasText: { keypad: '数字键盘', money: '纸币硬币', objects: '草莓', shapes: '点图形', ruler: '用直尺' }[input] });
  const active = async (): Promise<CashierInput> =>
    (await cashier.locator('.keypad').count()) ? 'keypad'
      : (await cashier.locator('.ten-frames').count()) ? 'objects'
        : (await cashier.locator('.shape-tray').count()) ? 'shapes'
          : (await cashier.locator('.ruler').count()) ? 'ruler'
            : 'money';
  const switchTo = async (input: CashierInput) => {
    if ((await modeButton(input).count()) > 0) await modeButton(input).click();
    expect(await active(), `题目不支持 ${input} 输入方式`).toBe(input);
  };
  const confirm = async (value: number) => {
    await expect(cashier.locator('.answer-value')).toHaveText(String(value));
    await cashier.locator('.cashier-confirm').click();
  };
  const typeKeypad = async (value: number) => {
    await switchTo('keypad');
    await cashier.locator('.keypad .key-btn', { hasText: /^清空$/ }).click();
    for (const digit of String(value)) await cashier.locator('.keypad .key-btn', { hasText: new RegExp(`^${digit}$`) }).click();
    await confirm(value);
  };

  if (opts.wrongFirst) {
    await typeKeypad(answer === 1 ? 2 : 1);
    await expect(cashier.locator('.friendly-feedback.gentle')).toContainText('差一点点就对啦');
    await expect(cashier.locator('.magic-hint-panel')).toBeVisible();
    // 答错后输入被清空，可以接着再试；没有红叉、不能继续时也没有锁定
    await expect(cashier.locator('.answer-value')).toHaveText('?');
  }

  const single = (await cashier.locator('.input-modes').count()) === 0;
  const input: CashierInput = single ? await active() : opts.input ?? ((await modeButton('money').count()) ? 'money' : 'keypad');
  if (input === 'money') {
    await switchTo('money');
    let left = answer;
    for (const denomination of [50, 20, 10, 5, 1]) {
      for (let guard = 0; guard < 8 && left >= denomination; guard++) {
        await cashier.locator(`.money-btn[aria-label="放入 ${denomination} 元"]`).click();
        left -= denomination;
      }
    }
    expect(left).toBe(0);
    await confirm(answer);
  } else if (input === 'objects') {
    await switchTo('objects');
    for (let i = 0; i < answer; i++) await cashier.locator('.frame-cell:not(.prefilled):not(.added)').first().click();
    await confirm(answer);
  } else if (input === 'shapes') {
    // 把要数的那种图形一个一个点出来（每点一下画面会重画，所以每次重新找）
    await switchTo('shapes');
    const tray = cashier.locator('.shape-tray');
    const ask = ((await tray.getAttribute('data-ask')) ?? '').split(',');
    const count = await tray.locator('.shape-gem').count();
    expect(count, '画面上的图形总数应不少于要数的数量').toBeGreaterThanOrEqual(answer);
    for (let index = 0; index < count; index++) {
      const gem = tray.locator('.shape-gem').nth(index);
      if (ask.includes((await gem.getAttribute('data-shape')) ?? '')) await gem.click();
    }
    await expect(cashier.locator('.shape-gem.picked')).toHaveCount(answer);
    await confirm(answer);
  } else if (input === 'ruler') {
    // 用键盘移动直尺上的放大镜（指针）：先按到最左边的 0 刻度，再一格一格按到丝带的另一头
    await switchTo('ruler');
    const { end } = pictured!.ruler!;
    const pointer = cashier.locator('.ruler-pointer');
    await pointer.focus();
    await page.keyboard.press('Home');
    for (let step = 0; step < end; step++) await page.keyboard.press('ArrowRight');
    expect(await pointer.evaluate((el: HTMLInputElement) => el.value), '按方向键时焦点应一直留在放大镜上').toBe(String(end));
    await confirm(answer);
  } else {
    await typeKeypad(answer);
  }
  await expect(cashier.locator('.friendly-feedback.success')).toContainText('答对啦');
  return { question, answer, input };
}

// ───────────────────── 家长中心 ─────────────────────

/** 长按「家长」按钮，一直按到验证窗口出现为止（按满 3 秒才生效），然后松手 */
export async function holdParentButton(page: Page): Promise<void> {
  // 之前操作攒下的庆祝弹窗（获得贴纸等）会挡住顶部栏，先关掉
  await closeCelebrations(page);
  const button = page.locator('.parent-btn');
  await button.scrollIntoViewIfNeeded();
  const box = (await button.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await expect(page.getByRole('dialog', { name: '家长验证' }), '按住 3 秒后应出现家长验证').toBeVisible({ timeout: 10_000 });
  await page.mouse.up();
}

/** 家长验证里的乘法题 */
export async function gateQuestion(page: Page): Promise<{ text: string; product: number }> {
  const text = (await page.getByRole('dialog', { name: '家长验证' }).locator('.gate-question').innerText()).trim();
  const match = text.match(/(\d+)\s*×\s*(\d+)/);
  expect(match, `看不懂的验证题：${text}`).not.toBeNull();
  return { text, product: Number(match![1]) * Number(match![2]) };
}

/** 在乘法题的键盘上输入答案并按「确定」 */
export async function typeGateAnswer(page: Page, value: number): Promise<void> {
  const gate = page.getByRole('dialog', { name: '家长验证' });
  for (const digit of String(value)) await gate.locator('.key-btn', { hasText: new RegExp(`^${digit}$`) }).click();
  await gate.locator('.key-btn', { hasText: /^确定$/ }).click();
}

/** 回答已经打开的家长验证（乘法题，或设置了 PIN 时的 PIN） */
export async function passGate(page: Page, pin?: string): Promise<void> {
  const gate = page.getByRole('dialog', { name: '家长验证' });
  await expect(gate).toBeVisible();
  if (await gate.locator('.pin-dots').count()) {
    expect(pin, '已设置 PIN 时需要提供 PIN').toBeTruthy();
    await typePin(page, pin!);
  } else {
    await typeGateAnswer(page, (await gateQuestion(page)).product);
  }
}

/** 长按进入并通过验证，进入家长中心 */
export async function openParentCenter(page: Page, pin?: string): Promise<void> {
  await holdParentButton(page);
  await passGate(page, pin);
  await expect(page.locator('.parent .parent-body .parent-tab')).toBeVisible({ timeout: 8000 });
}

/** 在家长验证的键盘上输入 PIN（输满后应用会自动提交） */
export async function typePin(page: Page, pin: string): Promise<void> {
  const gate = page.getByRole('dialog', { name: '家长验证' });
  await expect(gate.locator('.pin-dots')).toBeVisible();
  for (const digit of pin) await gate.locator('.key-btn', { hasText: new RegExp(`^${digit}$`) }).click();
}

/** 在家长中心里切换页签 */
export async function parentTab(page: Page, name: RegExp): Promise<void> {
  await page.locator('.parent').getByRole('tab', { name }).click();
  await expect(page.locator('.parent .parent-body .parent-tab').last()).toBeVisible();
}

// ───────────────────── 文件 ─────────────────────

export type FilePayload = string | { name: string; mimeType: string; buffer: Buffer };

/** 点击一个会弹出文件选择框的按钮，并替用户选好文件 */
export async function chooseFile(page: Page, button: RegExp, file: FilePayload): Promise<void> {
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: button }).first().click();
  await (await chooser).setFiles(file);
}

/** 点击一个会触发下载的按钮，拿到下载的文件名和内容 */
export async function downloadFile(page: Page, button: RegExp): Promise<{ name: string; bytes: Buffer }> {
  const waiting = page.waitForEvent('download');
  await page.getByRole('button', { name: button }).first().click();
  const download = await waiting;
  const path = await download.path();
  expect(path, '下载应该产生一个文件').not.toBeNull();
  return { name: download.suggestedFilename(), bytes: readFileSync(path!) };
}

/** 点击一个会触发下载的按钮，把下载的文件读成文本 */
export async function downloadText(page: Page, button: RegExp): Promise<{ name: string; text: string }> {
  const file = await downloadFile(page, button);
  return { name: file.name, text: file.bytes.toString('utf8') };
}

// ───────────────────── 页面健康检查 ─────────────────────

/** 页面文字里不应出现 SVG 源码（渲染器的输出被当成文字显示时会出现） */
export async function expectNoRawSvgText(page: Page): Promise<void> {
  const offenders = await page.evaluate(() => {
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    const found: string[] = [];
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const value = node.nodeValue ?? '';
      if (/<\/?(svg|g|path|defs|rect|linearGradient)\b|xmlns:?\s*=|viewBox=/.test(value)) found.push(value.trim().slice(0, 60));
    }
    return found;
  });
  expect(offenders, '页面上出现了 SVG 源码文字').toEqual([]);
}

/** 一页之内不应有重复的元素 id（每个 SVG 实例的渐变、图案 id 都要不同） */
export async function expectUniqueIds(page: Page): Promise<void> {
  const duplicates = await page.evaluate(() => {
    const seen = new Map<string, number>();
    for (const el of document.querySelectorAll('[id]')) seen.set(el.id, (seen.get(el.id) ?? 0) + 1);
    return [...seen].filter(([, count]) => count > 1).map(([id, count]) => `${id}×${count}`);
  });
  expect(duplicates, '页面里有重复的元素 id').toEqual([]);
}

/** 不应出现横向滚动条（手机竖屏最容易被宽元素撑破） */
export async function expectNoHorizontalScroll(page: Page): Promise<void> {
  const sizes = await page.evaluate(() => ({ scroll: document.documentElement.scrollWidth, inner: window.innerWidth }));
  expect(sizes.scroll, `页面宽度 ${sizes.scroll} 超过了视口 ${sizes.inner}`).toBeLessThanOrEqual(sizes.inner + 1);
}

/**
 * 所有可点击的控件热区不小于 min CSS 像素（计划要求 48px）。
 * SVG 内部的图形（例如地图上整栋建筑）不按矩形热区算。
 */
export async function expectTouchTargets(page: Page, min = 48, where = ''): Promise<void> {
  const measure = () =>
    page.evaluate((minArg) => {
      const out: string[] = [];
      const selector = 'button, [role="button"], [role="tab"], [role="radio"], [role="checkbox"], input:not([type="hidden"]), select, a[href]';
      for (const el of document.querySelectorAll<HTMLElement>(selector)) {
        if (el.closest('svg') || el.closest('[aria-hidden="true"]')) continue;
        // 勾选框本身很小，但包裹它的整行文字（label）都可以点：这种按 label 的尺寸算；输入框仍按自己算
        const isToggle = el instanceof HTMLInputElement && (el.type === 'checkbox' || el.type === 'radio');
        const target = isToggle && el.labels?.length ? el.labels[0] : el;
        const rect = target.getBoundingClientRect();
        if (rect.width === 0 || rect.height === 0 || getComputedStyle(target).visibility === 'hidden') continue;
        if (rect.width < minArg || rect.height < minArg) {
          const label = (target.getAttribute('aria-label') || target.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 20);
          out.push(`${target.tagName.toLowerCase()}.${String(target.className).split(' ').join('.')} ${Math.round(rect.width)}×${Math.round(rect.height)} "${label}"`);
        }
      }
      return out;
    }, min);
  // 弹窗刚打开的那一瞬间还在做放大动画，量出来的尺寸偏小：多量几次，等它稳定
  await expect.poll(measure, { message: `${where ? `${where}：` : ''}可点击控件的热区应不小于 ${min}px`, timeout: 5000 }).toEqual([]);
}

/**
 * 打开着的弹窗：标题栏（里面有关闭按钮）和底部的操作按钮必须让孩子看得到、点得到——没被挤出屏幕，也没被弹窗的边缘裁掉或别的元素盖住。
 * 内容一长，按钮就容易被挤到看不见的地方。自动点击会自己把按钮滚进屏幕，发现不了这个问题，所以要按位置量。
 */
export async function expectModalsFit(page: Page, where = ''): Promise<void> {
  const measure = () =>
    page.evaluate(() => {
      const problems: string[] = [];
      // 只看最上面一层弹窗（叠在下面的本来就该被盖住）
      const box = [...document.querySelectorAll<HTMLElement>('.modal-backdrop.open .modal-box')].pop();
      if (!box) return problems;
      const name = box.querySelector('.modal-title')?.textContent?.trim() || '弹窗';
      const width = window.innerWidth;
      const height = window.innerHeight;
      const whole = box.getBoundingClientRect();
      if (whole.left < -0.5 || whole.right > width + 0.5 || whole.top < -0.5 || whole.bottom > height + 0.5) {
        problems.push(`「${name}」超出屏幕：上下 ${Math.round(whole.top)}–${Math.round(whole.bottom)}，左右 ${Math.round(whole.left)}–${Math.round(whole.right)}，屏幕 ${width}×${height}`);
      }
      /** 在元素的中心和四个角各取一点：这个点上「看到」的必须是它自己或它里面的东西，说明它没有被裁掉，也没有被盖住 */
      const shown = (el: Element | null, label: string) => {
        if (!el) return;
        const r = el.getBoundingClientRect();
        if (r.width === 0 || r.height === 0) return;
        const points: Array<[number, number]> = [
          [r.left + r.width / 2, r.top + r.height / 2],
          [r.left + 2, r.top + 2],
          [r.right - 2, r.top + 2],
          [r.left + 2, r.bottom - 2],
          [r.right - 2, r.bottom - 2],
        ];
        const blocked = points.filter(([x, y]) => !el.contains(document.elementFromPoint(x, y))).length;
        if (blocked) {
          problems.push(`「${name}」的${label}没有完整显示（5 个采样点里有 ${blocked} 个被挡住或落在屏幕外）：上下 ${Math.round(r.top)}–${Math.round(r.bottom)}，屏幕 ${width}×${height}`);
        }
      };
      shown(box.querySelector('.modal-header'), '标题栏');
      shown(box.querySelector('.modal-actions'), '底部按钮');
      return problems;
    });
  // 弹窗刚打开的那一瞬间还在做放大动画：多量几次，等它稳定
  await expect.poll(measure, { message: `${where ? `${where}：` : ''}弹窗的标题栏和底部按钮应完整地留在屏幕里`, timeout: 5000 }).toEqual([]);
}

export async function expectHealthyPage(page: Page): Promise<void> {
  await expectNoRawSvgText(page);
  await expectUniqueIds(page);
  await expectModalsFit(page);
}
