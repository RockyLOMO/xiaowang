/**
 * 环境自检：证明锁定的工具链（Phaser 3.90 + Vite 构建 + 系统 Chrome）在这台机器上能真实跑起来。
 * 这些用例只验证环境，不代表任何玩法已经实现。
 */
import { canvasBox, expect, open, readDebug, ROOT, SUB, test } from './helpers';

const PHASER_VERSION = '3.90.0';
const GAME_WIDTH = 960;
const GAME_HEIGHT = 640;

test('根路径与子路径部署：页面加载后由 WebGL 渲染，进入 Boot 场景', async ({ page }, testInfo) => {
  for (const [name, base] of [
    ['root', ROOT],
    ['sub', SUB],
  ] as const) {
    const debug = await open(page, base);
    expect(debug.phaser, `${name}：Phaser 版本`).toBe(PHASER_VERSION);
    expect(debug.renderer, `${name}：渲染器`).toBe('webgl');
    expect(debug.scenes, `${name}：激活的场景`).toEqual(['Boot']);
    expect([debug.width, debug.height], `${name}：逻辑尺寸`).toEqual([GAME_WIDTH, GAME_HEIGHT]);
    await page.screenshot({ path: testInfo.outputPath(`${name}-webgl.png`) });
  }
});

test('?renderer=canvas：强制 Canvas 回退，学习逻辑所在的场景照常启动', async ({ page }, testInfo) => {
  const debug = await open(page, `${SUB}?renderer=canvas`);
  expect(debug.renderer).toBe('canvas');
  expect(debug.scenes).toEqual(['Boot']);
  await page.screenshot({ path: testInfo.outputPath('sub-canvas.png') });
});

test('真实指针：页面上的点击换算成游戏逻辑坐标', async ({ page }) => {
  await open(page, ROOT);
  const box = await canvasBox(page);
  for (const [fx, fy] of [
    [0.25, 0.75],
    [0.8, 0.2],
  ] as const) {
    await page.mouse.click(box.x + box.width * fx, box.y + box.height * fy);
    await expect.poll(async () => (await readDebug(page)).pointer).not.toBeNull();
    const pointer = (await readDebug(page)).pointer!;
    expect(Math.abs(pointer.x - GAME_WIDTH * fx), `点击 ${fx},${fy} 的游戏 x`).toBeLessThanOrEqual(2);
    expect(Math.abs(pointer.y - GAME_HEIGHT * fy), `点击 ${fx},${fy} 的游戏 y`).toBeLessThanOrEqual(2);
  }
});

for (const viewport of [
  { name: 'landscape', width: 1280, height: 720 },
  { name: 'portrait', width: 390, height: 844 },
]) {
  test(`视口 ${viewport.width}×${viewport.height}：画布完整落在屏幕内并保持 3:2，没有横向滚动`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width: viewport.width, height: viewport.height });
    await open(page, ROOT);
    const box = await canvasBox(page);
    expect(box.x, '左边缘').toBeGreaterThanOrEqual(-1);
    expect(box.y, '上边缘').toBeGreaterThanOrEqual(-1);
    expect(box.x + box.width, '右边缘').toBeLessThanOrEqual(viewport.width + 1);
    expect(box.y + box.height, '下边缘').toBeLessThanOrEqual(viewport.height + 1);
    expect(box.width / box.height, '宽高比').toBeCloseTo(GAME_WIDTH / GAME_HEIGHT, 1);
    const size = await page.evaluate(() => ({ scroll: document.documentElement.scrollWidth, inner: window.innerWidth }));
    expect(size.scroll, '页面不应出现横向滚动').toBeLessThanOrEqual(size.inner + 1);
    await page.screenshot({ path: testInfo.outputPath(`${viewport.name}.png`) });
  });
}

test('刷新后重新进入 Boot', async ({ page }) => {
  await open(page, SUB);
  await page.reload();
  const debug = await readDebug(page);
  expect(debug.scenes).toEqual(['Boot']);
  expect(debug.renderer).toBe('webgl');
});
