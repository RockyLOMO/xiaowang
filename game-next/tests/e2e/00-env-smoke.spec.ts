/**
 * 启动与布局（docs/9 §11.1–§11.2、§12.4）：根路径和子路径部署、WebGL 与强制 Canvas、
 * 横屏与竖屏预设、转屏重排、刷新后回到原场景。
 * 这些用例走的是真实界面：创建向导、HUD、画布上的点击。
 */
import { canvasBox, continueAfterReload, createCharacter, enterFromTown, expect, open, readCoins, readDebug, ROOT, SUB, tapHit, test, waitDebug } from './helpers';

const PHASER_VERSION = '3.90.0';

test('根路径与子路径部署：WebGL 渲染、横屏 960×640；第一次是创建向导，第二次是选角色', async ({ page }, testInfo) => {
  for (const [name, base] of [
    ['root', ROOT],
    ['sub', SUB],
  ] as const) {
    await open(page, base);
    const debug = await readDebug(page);
    expect(debug.phaser, `${name}：Phaser 版本`).toBe(PHASER_VERSION);
    expect(debug.renderer, `${name}：渲染器`).toBe('webgl');
    expect(debug.scene, `${name}：启动场景`).toBe('Boot');
    expect([debug.width, debug.height], `${name}：逻辑尺寸`).toEqual([960, 640]);
    if (name === 'root') {
      await expect(page.getByTestId('wizard'), '第一次进来是创建向导').toBeVisible();
      await createCharacter(page);
    } else {
      await expect(page.getByTestId('character-pick'), '角色已经保存在本机').toBeVisible();
      await continueAfterReload(page);
    }
    const town = await readDebug(page);
    expect(town.scene).toBe('Town');
    // 世界区域要避开底部的操作栏
    expect(town.world.height, `${name}：世界高度`).toBeLessThan(640);
    expect(town.world.height, `${name}：世界高度`).toBeGreaterThan(480);
    expect(await readCoins(page), `${name}：起始星星币`).toBe(25);
    await expect(page.getByTestId('town-dock')).toBeVisible();
    await page.screenshot({ path: testInfo.outputPath(`${name}-town.png`) });
  }
});

test('刷新后回到原来的场景（地址栏的 hash），角色还在', async ({ page }) => {
  await open(page, ROOT);
  await createCharacter(page);
  await enterFromTown(page, 'home');
  await expect(page.getByTestId('story-next')).toBeVisible();
  await page.reload();
  const home = await continueAfterReload(page, 'Home');
  expect(home.character?.coins).toBe(25);
  expect(home.character?.nickname).toBe('小莓');
});

test('?renderer=canvas：强制 Canvas 回退，整条委托流程照常', async ({ page }) => {
  await open(page, `${SUB}?renderer=canvas`);
  const boot = await readDebug(page);
  expect(boot.renderer).toBe('canvas');
  await createCharacter(page);
  await enterFromTown(page, 'salon');
  await expect(page.getByTestId('salon-offers')).toBeVisible();
});

for (const viewport of [
  { name: 'landscape', width: 1280, height: 720, mode: 'landscape', size: [960, 640] },
  { name: 'portrait', width: 390, height: 844, mode: 'portrait', size: [640, 960] },
] as const) {
  test(`视口 ${viewport.width}×${viewport.height}：用${viewport.mode === 'portrait' ? '竖屏' : '横屏'}预设，画布完整落在屏幕内，没有横向滚动`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width: viewport.width, height: viewport.height });
    const boot = await open(page, ROOT);
    expect(boot.mode).toBe(viewport.mode);
    expect([boot.width, boot.height]).toEqual(viewport.size);
    await createCharacter(page);
    const box = await canvasBox(page);
    expect(box.x, '左边缘').toBeGreaterThanOrEqual(-1);
    expect(box.y, '上边缘').toBeGreaterThanOrEqual(-1);
    expect(box.x + box.width, '右边缘').toBeLessThanOrEqual(viewport.width + 1);
    expect(box.y + box.height, '下边缘').toBeLessThanOrEqual(viewport.height + 1);
    expect(box.width / box.height, '画布比例等于预设比例').toBeCloseTo(viewport.size[0] / viewport.size[1], 2);
    const size = await page.evaluate(() => ({ scroll: document.documentElement.scrollWidth, inner: window.innerWidth }));
    expect(size.scroll, '页面不应出现横向滚动').toBeLessThanOrEqual(size.inner + 1);
    // 底部操作栏和 HUD 都在屏幕里
    for (const id of ['town-dock', 'hud']) {
      const rect = await page.getByTestId(id).boundingBox();
      expect(rect, `${id} 有尺寸`).not.toBeNull();
      expect(rect!.y + rect!.height, `${id} 的下边缘`).toBeLessThanOrEqual(viewport.height + 1);
      expect(rect!.x, `${id} 的左边缘`).toBeGreaterThanOrEqual(-1);
    }
    await page.screenshot({ path: testInfo.outputPath(`${viewport.name}.png`) });
  });
}

test('转屏：横屏进小屋，改成竖屏后画面重排，再转回来故事还在原地', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await open(page, ROOT);
  await createCharacter(page);
  await enterFromTown(page, 'home');
  await expect(page.getByTestId('story-next')).toBeVisible();
  const landscape = await readDebug(page);
  expect(landscape.mode).toBe('landscape');
  await page.setViewportSize({ width: 390, height: 844 });
  // 故事提示条正开着：重排之后它让在画布顶边，世界从它下面开始
  const portrait = await waitDebug(page, (d) => d.mode === 'portrait' && d.width === 640 && d.world.y > 0 && d.world.height < 960, '切成竖屏预设', 10_000);
  expect([portrait.width, portrait.height]).toEqual([640, 960]);
  // 竖屏时故事提示条在上面、操作栏在下面，世界夹在中间：上面不压住提示条，下面不出画布
  const canvas = await canvasBox(page);
  const strip = await page.locator('.xw-story').boundingBox();
  expect(strip).not.toBeNull();
  expect(portrait.world.y * (canvas.width / portrait.width), '世界从故事提示条下面开始').toBeCloseTo(strip!.height, 0);
  expect(portrait.world.y + portrait.world.height).toBeLessThan(960);
  await expect(page.getByTestId('home-dock')).toBeVisible();
  await expect(page.getByTestId('story-next')).toBeVisible();
  await page.setViewportSize({ width: 1280, height: 720 });
  const back = await waitDebug(page, (d) => d.mode === 'landscape' && d.width === 960, '切回横屏预设', 10_000);
  expect(back.scene).toBe('Home');
  // 转屏之后点一下台灯：家具的点击位置跟着布局走
  await page.getByTestId('story-next').click();
  await page.getByTestId('story-next').click();
  await tapHit(page, 'furniture:f_lamp');
  await expect(page.getByTestId('panel-furniture')).toBeVisible();
});
