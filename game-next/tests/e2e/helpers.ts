import { expect, test as base, type Page } from '@playwright/test';
import type { DebugSnapshot } from '../../src/app/debugSnapshot';

export { expect };

/** 静态服务器把同一份构建同时挂在根路径和子路径下，验证相对路径 base */
export const ROOT = '/';
export const SUB = '/sub/';

// ───────────────────── 页面错误收集 ─────────────────────

/** 把页面的脚本错误、失败的网络请求和 4xx/5xx 响应记到 issues 里 */
export function trackInto(issues: string[], page: Page): void {
  page.on('console', (message) => {
    if (message.type() === 'error') issues.push(`console.error: ${message.text()}`);
  });
  page.on('pageerror', (error) => issues.push(`pageerror: ${error.message}`));
  page.on('requestfailed', (request) => {
    // 页面跳转 / 关闭时被浏览器主动取消的请求不算故障
    if (request.failure()?.errorText !== 'net::ERR_ABORTED') issues.push(`requestfailed: ${request.url()} ${request.failure()?.errorText}`);
  });
  page.on('response', (response) => {
    if (response.status() >= 400) issues.push(`http ${response.status()}: ${response.url()}`);
  });
}

/**
 * 每个用例自带一个 `issues` 数组；用例结束时它必须是空的——
 * 整个过程中页面没有脚本错误，也没有加载失败的资源。
 * 用例故意制造的错误（例如模拟资源 404）要在结束前从数组里去掉。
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

// ───────────────────── 只读调试快照 ─────────────────────

/** 等到页面发布调试快照（只有开发服务器和测试构建才有）并返回它 */
export async function readDebug(page: Page): Promise<DebugSnapshot> {
  await page.waitForFunction(() => Boolean(window.__xiaowangDebug));
  return page.evaluate(() => window.__xiaowangDebug!);
}

/** 等到调试快照满足条件（每 50 毫秒读一次） */
export async function waitDebug(page: Page, predicate: (debug: DebugSnapshot) => boolean, label: string, timeout = 15_000): Promise<DebugSnapshot> {
  const deadline = Date.now() + timeout;
  for (;;) {
    const debug = await readDebug(page);
    if (predicate(debug)) return debug;
    if (Date.now() > deadline) throw new Error(`等待超时：${label}；当前快照 ${JSON.stringify(debug)}`);
    await page.waitForTimeout(50);
  }
}

/** 等到进入某个世界场景 */
export async function waitScene(page: Page, scene: string, timeout = 20_000): Promise<DebugSnapshot> {
  return waitDebug(page, (debug) => debug.scene === scene, `进入场景 ${scene}`, timeout);
}

/** 打开页面并等到调试快照出现 */
export async function open(page: Page, url: string): Promise<DebugSnapshot> {
  await page.goto(url);
  return readDebug(page);
}

// ───────────────────── 画布坐标 ─────────────────────

/** Phaser 画布在页面上的位置和大小（CSS 像素） */
export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

export async function canvasBox(page: Page): Promise<Box> {
  const canvas = page.locator('#game-root canvas');
  await expect(canvas).toHaveCount(1);
  const box = await canvas.boundingBox();
  if (!box) throw new Error('画布没有尺寸');
  return box;
}

/** 游戏逻辑坐标 → 页面坐标 */
export async function gamePoint(page: Page, x: number, y: number): Promise<{ x: number; y: number }> {
  const [debug, box] = await Promise.all([readDebug(page), canvasBox(page)]);
  return { x: box.x + (x / debug.width) * box.width, y: box.y + (y / debug.height) * box.height };
}

/** 在游戏逻辑坐标 (x, y) 处真实地点一下鼠标 */
export async function tapGame(page: Page, x: number, y: number): Promise<void> {
  const point = await gamePoint(page, x, y);
  await page.mouse.click(point.x, point.y);
}

/**
 * 按名字找到画布上可点的东西，真实地点一下。位置是场景登记在只读调试快照里的（测试构建才有），
 * 例如 building:home、furniture:f_lamp、bowl:strawberry、doll、pet。
 */
export async function tapHit(page: Page, name: string): Promise<void> {
  const debug = await waitDebug(page, (d) => d.hitAreas[name] !== undefined, `画面上出现 ${name}`);
  const point = debug.hitAreas[name]!;
  await tapGame(page, point.x, point.y);
}

/**
 * 小屋里某个格子里的点。房间是 12 列 8 行，等比放进世界区域并居中。
 * (fx, fy) 是格子内的比例：0.5 是正中。
 */
export async function tapRoomCell(page: Page, col: number, row: number, fx = 0.5, fy = 0.5): Promise<void> {
  const debug = await readDebug(page);
  const tile = Math.min(debug.world.width / 12, debug.world.height / 8);
  const originX = debug.world.x + (debug.world.width - tile * 12) / 2;
  const originY = debug.world.y + (debug.world.height - tile * 8) / 2;
  await tapGame(page, originX + (col + fx) * tile, originY + (row + fy) * tile);
}

// ───────────────────── 走真实界面的常用步骤 ─────────────────────

/** 第一次进来：用创建向导建一个角色 */
export async function createCharacter(page: Page, nickname = '小莓'): Promise<void> {
  await page.getByTestId('wizard-nickname').fill(nickname);
  for (let step = 0; step < 6; step++) await page.getByTestId('wizard-next').click();
  await page.getByTestId('wizard-done').click();
  await waitScene(page, 'Town');
}

/** 刷新之后：角色已经在本机，选最近玩的那个，回到刷新前的场景 */
export async function continueAfterReload(page: Page, scene = 'Town'): Promise<DebugSnapshot> {
  await page.getByTestId('character-pick').last().click();
  return waitScene(page, scene);
}

/** 打开页面：没有角色就建一个，有就接着玩 */
export async function openAndEnter(page: Page, url = ROOT): Promise<void> {
  await open(page, url);
  if (await page.getByTestId('character-pick').isVisible()) await continueAfterReload(page);
  else await createCharacter(page);
}

/** 回小镇（HUD 上的小房子），已经在小镇里就不动 */
export async function backToTown(page: Page): Promise<void> {
  await closeModal(page);
  if ((await readDebug(page)).scene === 'Town') return;
  await page.getByTestId('hud-town').click();
  await waitScene(page, 'Town');
}

/** 从小镇点一栋建筑进入场景（真实点击画布上的建筑） */
export async function enterFromTown(page: Page, scene: 'home' | 'salon' | 'bakery' | 'shop'): Promise<void> {
  await backToTown(page);
  await tapHit(page, `building:${scene}`);
  await waitScene(page, scene === 'home' ? 'Home' : scene === 'salon' ? 'Salon' : scene === 'bakery' ? 'Bakery' : 'Shop');
}

/** 点场景底部操作栏上的按钮 */
export async function clickDock(page: Page, testId: string): Promise<void> {
  await page.getByTestId(testId).click();
}

/** 打开心愿板并接下第 index 份委托，然后等场景里的任务板出现 */
export async function acceptOffer(page: Page, dockTestId: string, index = 0): Promise<void> {
  await clickDock(page, dockTestId);
  await page.getByTestId('offer-accept').nth(index).click();
  await expect(page.getByTestId('task-board')).toBeVisible();
}

/** 关掉最上面的弹窗：结算弹窗点「留在这里」，别的点右上角的关闭 */
export async function closeModal(page: Page): Promise<void> {
  const layer = page.locator('.xw-modal-layer');
  if (!(await layer.isVisible())) return;
  const stay = page.getByTestId('settle-stay');
  if (await stay.isVisible()) await stay.click();
  else await page.locator('.xw-modal-layer button[aria-label="关闭"]').click();
  await expect(layer).toBeHidden();
}

/** 读 HUD 上的星星币数 */
export async function readCoins(page: Page): Promise<number> {
  return Number(await page.getByTestId('coins').innerText());
}

type Challenge = NonNullable<DebugSnapshot['challenge']>;
type Step = Challenge['steps'][number];

/** 当前委托的答案（只在测试构建的调试快照里有） */
export async function currentChallenge(page: Page): Promise<Challenge> {
  const debug = await readDebug(page);
  if (!debug.challenge) throw new Error('现在没有进行中的委托');
  return debug.challenge;
}

/** 等某一步离开「进行中」 */
export async function waitStepClosed(page: Page, goalId: string): Promise<void> {
  await waitDebug(page, (debug) => debug.challenge?.steps.find((step) => step.goalId === goalId)?.status !== 'active', `步骤 ${goalId} 完成`);
}

/** 像孩子一样把一份听选委托做完：每一步都点正确的那一件（真实点击候选按钮） */
export async function solveListen(page: Page): Promise<void> {
  for (let guard = 0; guard < 8; guard++) {
    const challenge = await currentChallenge(page);
    const step: Step | undefined = challenge.steps.find((entry) => entry.status === 'active');
    if (!step) return;
    if (!step.correct?.length) throw new Error('当前这一步不是听选题');
    const goalId = step.goalId;
    await page.locator(`[data-testid="task-candidate"][data-value="${step.correct[0]}"]`).click();
    await waitStepClosed(page, goalId);
  }
}

/** 像孩子一样把一份数物委托做完：按「还差几个」点「多放一个」，然后说「做好了」 */
export async function solveCount(page: Page): Promise<void> {
  const challenge = await currentChallenge(page);
  const step = challenge.steps.find((entry) => entry.status === 'active');
  if (!step?.targets) throw new Error('当前这一步不是数物题');
  for (const [index, target] of step.targets.entries()) {
    // 盘子里一开始就有的不用再放
    const already = step.prePlaced?.find((pre) => pre.tray === target.tray && pre.item === target.item)?.count ?? 0;
    for (let count = already; count < target.count; count++) await page.getByTestId('task-plus').nth(index).click();
  }
  await page.getByTestId('task-submit').click();
  await waitStepClosed(page, step.goalId);
}

/** 交付并读结算弹窗上的文字，然后点「留在这里」 */
export async function deliverAndRead(page: Page): Promise<string> {
  await page.getByTestId('task-deliver').click();
  await expect(page.getByTestId('settle-gains')).toBeVisible();
  const text = (await page.locator('.xw-modal-body').innerText()).replace(/\s+/g, ' ');
  await page.getByTestId('settle-stay').click();
  return text;
}

/** 把新手故事走到精品店开门为止。结束时人已经在精品店里 */
export async function playStoryToShop(page: Page): Promise<void> {
  await enterFromTown(page, 'home');
  // 1 和米米兔说说话（两句）
  await expect(page.getByTestId('story-next')).toBeVisible();
  await page.getByTestId('story-next').click();
  await page.getByTestId('story-next').click();
  // 2 挪一件家具：点一下台灯，再按「左」
  await tapHit(page, 'furniture:f_lamp');
  await expect(page.getByTestId('panel-furniture')).toBeVisible();
  await page.getByTestId('furniture-left').click();
  await expect(page.locator('.xw-story')).toContainText('摸摸你的小伙伴');
  // 3 摸摸伙伴
  await clickDock(page, 'home-pet');
  await page.getByTestId('pet-pet').click();
  // 4 选一个分支：去帮客人换装
  await expect(page.getByTestId('story-option').first()).toBeVisible();
  await page.locator('[data-testid="story-option"][data-value="0"]').click();
  // 5 去衣帽间接故事里的第一份委托
  await page.getByTestId('story-go').click();
  await waitScene(page, 'Salon');
  await clickDock(page, 'salon-offers');
  await expect(page.getByTestId('offer-story')).toBeVisible();
  await page.getByTestId('offer-story').getByTestId('offer-accept').click();
  await expect(page.getByTestId('task-board')).toBeVisible();
  // 浏览器里没有语音：等英文文字自己显示出来
  await expect(page.locator('.xw-prompt')).toBeVisible({ timeout: 12_000 });
  await solveListen(page);
  const text = await deliverAndRead(page);
  expect(text).toContain('奖励算在故事里');
  // 6 故事带着去精品店
  await page.getByTestId('story-go').click();
  await waitScene(page, 'Shop');
}
