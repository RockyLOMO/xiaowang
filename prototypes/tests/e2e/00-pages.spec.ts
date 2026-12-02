/**
 * 看小样用的几个页面：入口、带边框的关键画面、角色与表情、图标与状态、历史版本对照。
 * 打开得出来、图都显示出来、链接和切换是真的能用；放在站点根目录和子目录下都一样（docs/13 §5.3）。
 * 还有一件事只在这里查：玩过之后本机不留下任何存档。
 */
import { expect, test, ROOT, SUB, openScene, readState, settleImages, waitReady } from './helpers';

const STYLE_IDS = ['s1', 's2'] as const;
const VIEW_LABEL = ['桌面 1280×800', '手机 390×844', '小屏 360×740'];
const VIEW_SHORT = ['桌面', '手机', '小屏'];
/** docs/13 §6 的 G1 用户确认表：页面原样列出，由人来勾 */
const G1_ITEMS = [
  '喜欢的方向：S1 / S2 / 混合 / 都不喜欢。',
  '角色样式满意，能明确识别不同表情。',
  '食物看起来有吸引力，实际小尺寸能分辨。',
  '主场景与游戏 UI 放在一起像游戏，不像题库/普通网页。',
  '手机布局清晰，人物和操作台不被面板挤小。',
  '允许进入三个原型实现。',
];
const trimmed = (texts: string[]): string[] => texts.map((text) => text.trim());

test.use({ viewport: { width: 1280, height: 800 } });

for (const base of [ROOT, SUB]) {
  test(`入口页（${base === ROOT ? '站点根目录' : '子目录 /sub/'}）：说明这是实验、两套风格的卡片、G1 确认表 6 项都没打勾`, async ({ page }) => {
    await page.goto(`${base}#/`);
    await expect(page).toHaveTitle(/美术方向小样（E1）/);
    await expect(page.locator('.notice')).toContainText('不保存正式金币/装备');
    await expect(page.locator('.notice')).toContainText('停在 G1');
    await expect(page.locator('.gate-badge')).toHaveText('停在 G1：等你确认方向');

    // 两张风格卡片，里面是真实画面的缩略（嵌入），要真的加载完
    const cards = page.locator('.style-card');
    await expect(cards).toHaveCount(2);
    await expect(cards.nth(0).locator('h3')).toHaveText('S1 精致柔和绘本');
    await expect(cards.nth(1).locator('h3')).toHaveText('S2 卡通玩具盒');
    const embedded = page.frames().filter((frame) => frame !== page.mainFrame());
    expect(embedded.length, '两张卡片各嵌一个画面').toBe(2);
    for (const frame of embedded) await waitReady(page, frame);

    // 每张卡片：三个「打开」（带边框、可切换的页面）和三个「只有画面」（真实尺寸）的链接
    for (const card of await cards.all()) {
      expect(trimmed(await card.locator('.link-row a').allTextContents()).map((text) => text.replace('打开：', ''))).toEqual(VIEW_LABEL);
      expect(trimmed(await card.locator('.text-links a').allTextContents())).toEqual(VIEW_SHORT);
    }

    // G1 确认表：六项原样列出，没有「已勾选」的样子
    expect(trimmed(await page.locator('.gate-list li').allTextContents())).toEqual(G1_ITEMS);
    expect(await page.locator('.gate-list input, .gate-list [aria-checked="true"]').count()).toBe(0);

    // 页面上所有链接都留在本页的路由里，不跳到别的站
    const hrefs = await page.locator('a').evaluateAll((nodes) => nodes.map((node) => (node as HTMLAnchorElement).getAttribute('href') ?? ''));
    expect(hrefs.length).toBeGreaterThan(10);
    for (const href of hrefs) expect(href).toMatch(/^#\/[a-z0-9/]*$/);
  });
}

test('入口页的链接和顶栏导航都通；换页面后旧画面收干净', async ({ page }) => {
  await page.goto(`${ROOT}#/`);

  // 卡片上「打开」：带边框、能切换的关键画面页
  await page.locator('.style-card').nth(1).getByRole('link', { name: '打开：桌面 1280×800' }).click();
  await expect(page).toHaveURL(/#\/scene\/s2\/desktop$/);
  await waitReady(page);
  await expect(page.locator('.stage')).toHaveAttribute('data-style', 's2');

  // 卡片上「只有画面」：真实尺寸，没有标题和工具条
  await page.goto(`${ROOT}#/`);
  await expect(page.locator('.style-card')).toHaveCount(2);
  await page.locator('.style-card').first().getByRole('link', { name: '手机', exact: true }).click();
  await expect(page).toHaveURL(/#\/embed\/s1\/phone$/);
  await waitReady(page);
  await expect(page.locator('.stage')).toHaveAttribute('data-view', 'phone');
  await expect(page.locator('.shell-header, .toolbar')).toHaveCount(0);

  // 顶栏导航：每个页面都到得了，画面里的东西不会留在下一个页面
  await page.goto(`${ROOT}#/scene/s1/desktop`);
  await waitReady(page);
  const nav = page.getByRole('navigation', { name: '页面' });
  await nav.getByRole('link', { name: '角色与表情' }).click();
  await expect(page).toHaveURL(/#\/characters$/);
  await expect(page.locator('.figure').first()).toBeVisible();
  await expect(page.locator('.stage, .fly-layer')).toHaveCount(0);
  await nav.getByRole('link', { name: '图标与状态' }).click();
  await expect(page.locator('.icon-cell').first()).toBeVisible();
  await nav.getByRole('link', { name: '历史版本对照' }).click();
  await expect(page).toHaveURL(/#\/compare\/desktop$/);
  await expect(page.locator('.compare-card')).toHaveCount(10);
  await nav.getByRole('link', { name: '关键画面' }).click();
  await expect(page).toHaveURL(/#\/scene\/s1\/desktop$/);
  await waitReady(page);
  await nav.getByRole('link', { name: '首页' }).click();
  await expect(page.locator('.gate-list li')).toHaveCount(6);
});

test('关键画面页：切换风格、视口、显示比例都会变', async ({ page }) => {
  await page.goto(`${ROOT}#/scene/s1/desktop`);
  await waitReady(page);
  await expect(page.locator('.stage')).toHaveAttribute('data-style', 's1');
  await expect(page.locator('.stage')).toHaveAttribute('data-view', 'desktop');

  // 1280×800 的窗口里放不下 1280×800 的画面（顶上有标题和工具条）：默认是缩小显示
  const scaleOf = (): Promise<number> => page.locator('.zoom').evaluate((node) => new DOMMatrix(getComputedStyle(node).transform).a);
  expect(await scaleOf()).toBeLessThan(1);

  await page.getByRole('button', { name: 'S2 玩具盒' }).click();
  await expect(page).toHaveURL(/#\/scene\/s2\/desktop$/);
  await waitReady(page);
  await expect(page.locator('.stage')).toHaveAttribute('data-style', 's2');
  await expect(page.locator('.stage')).toHaveCount(1);

  await page.getByRole('button', { name: '手机 390×844' }).click();
  await expect(page).toHaveURL(/#\/scene\/s2\/phone$/);
  await waitReady(page);
  await expect(page.locator('.stage')).toHaveAttribute('data-view', 'phone');

  await page.getByRole('group', { name: '显示' }).getByRole('button', { name: '1:1' }).click();
  expect(await scaleOf(), '切到 1:1 就是真实的 CSS 像素').toBe(1);
  await expect(page.locator('.zoom-label')).toContainText('100%');
  await page.getByRole('group', { name: '显示' }).getByRole('button', { name: '适应窗口' }).click();
  expect(await scaleOf()).toBeLessThan(1);
});

test('角色与表情：两套风格 × 两个角色 × 三种表情的图都显示出来；按钮换的只是表情图层', async ({ page }) => {
  await page.goto(`${ROOT}#/characters`);
  expect(await settleImages(page)).toEqual([]);
  await expect(page.locator('.style-panel')).toHaveCount(2);
  // 每个角色：一张大图 + 三张连排的小图（三种表情）
  await expect(page.locator('.figure')).toHaveCount(16);
  for (const panel of await page.locator('.style-panel').all()) {
    expect(trimmed(await panel.locator('.figure-label').allTextContents())).toEqual(['开心', '期待', '困惑', '开心', '期待', '困惑']);
  }
  for (const row of await page.locator('.figure-row').all()) {
    const tops = await row.locator('.figure').evaluateAll((nodes) => nodes.map((node) => Math.round(node.getBoundingClientRect().top)));
    expect(new Set(tops).size, '三张小图排在同一行').toBe(1);
  }

  // 点「困惑」：耳朵、表情、胳膊三张换成困惑的，身体那张不动
  for (const panel of await page.locator('.style-panel').all()) {
    const block = panel.locator('.character-block').first();
    const layers = (): Promise<string[]> =>
      block.locator('.figure').first().locator('img').evaluateAll((nodes) => nodes.map((node) => (node as HTMLImageElement).getAttribute('src')?.split('/').pop() ?? ''));
    expect(await layers()).toEqual(['bunny-ears-happy.png', 'bunny-body.png', 'bunny-face-happy.png', 'bunny-arms-happy.png']);
    await block.getByRole('button', { name: '困惑' }).click();
    expect(await layers()).toEqual(['bunny-ears-confused.png', 'bunny-body.png', 'bunny-face-confused.png', 'bunny-arms-confused.png']);
    await expect(block.getByRole('button', { name: '困惑' })).toHaveAttribute('aria-pressed', 'true');
    await expect(block.getByRole('button', { name: '开心' })).toHaveAttribute('aria-pressed', 'false');
    await block.getByRole('button', { name: '期待' }).click();
    expect(await layers()).toEqual(['bunny-ears-expectant.png', 'bunny-body.png', 'bunny-face-expectant.png', 'bunny-arms-expectant.png']);
  }
});

test('图标与状态：九个核心图标按 48 / 64 / 80 的真实像素显示；按下的样子和正常不一样', async ({ page }) => {
  await page.goto(`${ROOT}#/icons`);
  expect(await settleImages(page)).toEqual([]);
  const cells = page.locator('.style-panel .icon-cell');
  await expect(cells).toHaveCount(18);
  expect(trimmed(await page.locator('.style-panel').first().locator('.icon-cell figcaption').allTextContents())).toEqual(['草莓', '蓝莓', '奶油', '面团', '鸡蛋', '碗', '勺', '蛋糕', '盘子']);
  for (const cell of await cells.all()) {
    const sizes = await cell.locator('.icon-stack').evaluateAll((nodes) =>
      nodes.map((node) => {
        const rect = node.getBoundingClientRect();
        return [rect.width, rect.height];
      }),
    );
    expect(sizes).toEqual([
      [48, 48],
      [64, 64],
      [80, 80],
    ]);
    // 名字在一行里（不被挤成竖排）
    const lines = await cell.locator('figcaption').evaluate((node) => {
      const range = document.createRange();
      range.selectNodeContents(node);
      return range.getClientRects().length;
    });
    expect(lines).toBe(1);
  }

  // 一个真实的按钮：正常 / 按下 / 键盘焦点，三种样子互不相同
  const look = (locator: ReturnType<typeof page.locator>): Promise<string> =>
    locator.evaluate((node) => {
      const style = getComputedStyle(node);
      return `${style.translate} | ${style.scale} | ${style.filter} | ${style.boxShadow} | ${style.outlineStyle} ${style.outlineWidth}`;
    });
  for (const [index, style] of STYLE_IDS.entries()) {
    const row = page.locator('.style-panel').nth(index).locator('.state-row').first();
    const [normal, pressed, focused] = await Promise.all([look(row.locator('.action.primary').nth(0)), look(row.locator('.action.primary').nth(1)), look(row.locator('.action.primary').nth(2))]);
    expect(pressed, `${style}：按下的样子`).not.toBe(normal);
    expect(focused, `${style}：键盘焦点的样子`).not.toBe(normal);
    if (style === 's2') expect(pressed, '玩具风格：底边被压扁（往下挪 4 像素）').toContain('0px 4px');
    else expect(pressed, '绘本风格：变深、缩小').toMatch(/brightness\(0\.\d+\)/);
  }

  // 拖起的示意：副本整个在手指圆圈上面
  for (const demo of await page.locator('.demo-drag').all()) {
    const [ghost, finger] = await Promise.all([demo.locator('.drag-ghost').boundingBox(), demo.locator('.finger').boundingBox()]);
    if (!ghost || !finger) throw new Error('拖起的示意图里找不到副本或手指圆圈');
    expect(ghost.y + ghost.height).toBeLessThanOrEqual(finger.y + 1);
  }
});

const COMPARE_TITLES = ['原始单文件 HTML', 'game/（P1）', 'game-next/', 'S1（这次的小样）', 'S2（这次的小样）'];
for (const [view, label] of [
  ['desktop', '桌面 1280×800'],
  ['phone', '手机 390×844'],
  ['small', '小屏 360×740'],
] as const) {
  test(`历史版本对照（${label}）：三个已有版本 + S1 + S2 排成一行，图都是真的`, async ({ page }) => {
    await page.goto(`${ROOT}#/compare/${view}`);
    expect(await settleImages(page)).toEqual([]);
    await expect(page.locator('.compare-card')).toHaveCount(10);
    await expect(page.locator('.compare-card .missing')).toHaveCount(0);
    for (const grid of await page.locator('.compare-grid').all()) {
      expect(trimmed(await grid.locator('.compare-card h4').allTextContents())).toEqual(COMPARE_TITLES);
      const cards = await grid.locator('.compare-card').evaluateAll((nodes) =>
        nodes.map((node) => {
          const rect = node.getBoundingClientRect();
          return [Math.round(rect.top), Math.round(rect.width)];
        }),
      );
      expect(new Set(cards.map(([top]) => top)).size, '五张在同一行').toBe(1);
      expect(new Set(cards.map(([, width]) => width)).size, '五张一样宽').toBe(1);
    }
    // 小样下面有打开真实大小的链接
    await expect(page.locator('.compare-card.is-new').nth(0).getByRole('link', { name: '打开真实大小 →' })).toHaveAttribute('href', `#/scene/s1/${view}`);
  });
}

test('对照页切换视口', async ({ page }) => {
  await page.goto(`${ROOT}#/compare/desktop`);
  await page.getByRole('button', { name: '小屏 360×740' }).click();
  await expect(page).toHaveURL(/#\/compare\/small$/);
  await expect(page.locator('.compare-card.is-new h4').first()).toHaveText('S1（这次的小样）');
  await expect(page.getByRole('button', { name: '小屏 360×740' })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('button', { name: '桌面 1280×800' })).toHaveAttribute('aria-pressed', 'false');
});

test('不碰任何存档：做过一份订单、拿到金币之后，本机存储、数据库、Cookie 都是空的；刷新就重置', async ({ page }) => {
  await openScene(page, ROOT, 's1', 'desktop');
  for (const id of ['strawberry', 'strawberry', 'blueberry', 'cream']) await page.locator(`.ingredient[data-food="${id}"]`).click();
  await expect(page.locator('.plate .cake')).toBeVisible();
  await page.locator('.action.primary').click();
  await expect(page.locator('.coins-value')).toHaveText('3');

  const stored = await page.evaluate(async () => ({
    local: localStorage.length,
    session: sessionStorage.length,
    cookies: document.cookie,
    databases: (await indexedDB.databases()).length,
    serviceWorkers: (await navigator.serviceWorker.getRegistrations()).length,
  }));
  expect(stored).toEqual({ local: 0, session: 0, cookies: '', databases: 0, serviceWorkers: 0 });

  await page.reload();
  await waitReady(page);
  expect(await readState(page)).toMatchObject({ coins: '0', bowl: 0, cakeShown: false });
});
