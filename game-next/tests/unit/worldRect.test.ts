/**
 * 世界区域的几何计算（docs/9 §11.2）：界面盖住了画布的哪些地方，世界区域就让出哪些地方。
 * 夹具用的是在真实浏览器里量到的尺寸（1280×720 横屏、390×844 手机竖屏）。
 */
import { describe, expect, it } from 'vitest';
import { computeWorld, EDGE_GAP, type Rect } from '../../src/engine/worldRect';

const box = (x: number, y: number, width: number, height: number): Rect => ({ x, y, width, height });

// 横屏 1280×720：画布 1080×720（左右各留 100），HUD 在右边的留白里
const LANDSCAPE = { canvas: box(100, 0, 1080, 720), scale: 1.125 };
// 竖屏 390×844：画布 390×585（上下留白），HUD 在下方的留白里
const PORTRAIT = { canvas: box(0, 129.5, 390, 585), scale: 390 / 640 };

// 横屏预设 960×640，竖屏预设 640×960（docs/9 §11.2）
const world = (mode: typeof LANDSCAPE | typeof PORTRAIT, obstacles: readonly Rect[]): Rect =>
  computeWorld(mode === PORTRAIT ? 640 : 960, mode === PORTRAIT ? 960 : 640, mode.scale, mode.canvas, obstacles);

describe('世界区域：哪些界面占用世界', () => {
  it('没有任何界面时，世界就是整个画布', () => {
    expect(world(LANDSCAPE, [])).toEqual({ x: 0, y: 0, width: 960, height: 640 });
    expect(world(PORTRAIT, [])).toEqual({ x: 0, y: 0, width: 640, height: 960 });
  });

  it('完全落在画布外（留白里）的界面不占用世界：横屏右侧的 HUD、竖屏下方的 HUD', () => {
    expect(world(LANDSCAPE, [box(1215, 195, 65, 330)])).toEqual({ x: 0, y: 0, width: 960, height: 640 });
    expect(world(PORTRAIT, [box(0, 764, 390, 80)])).toEqual({ x: 0, y: 0, width: 640, height: 960 });
  });

  it('悬在画布中间的界面（弹窗）不改变世界区域', () => {
    expect(world(LANDSCAPE, [box(360, 195, 560, 330)])).toEqual({ x: 0, y: 0, width: 960, height: 640 });
  });

  it('没有尺寸的界面忽略', () => {
    expect(world(LANDSCAPE, [box(100, 0, 0, 40), box(100, 0, 40, 0)])).toEqual({ x: 0, y: 0, width: 960, height: 640 });
  });

  it('底部的操作栏：世界从它上面开始', () => {
    const result = world(LANDSCAPE, [box(100, 656, 1080, 64)]);
    expect(result.x).toBe(0);
    expect(result.y).toBe(0);
    expect(result.width).toBe(960);
    expect(result.height).toBeCloseTo(640 - 64 / 1.125, 2);
  });

  it('顶部的故事提示条：世界从它下面开始', () => {
    const result = world(PORTRAIT, [box(0, 129.5, 390, 76)]);
    expect(result.x).toBe(0);
    expect(result.y).toBeCloseTo(76 / (390 / 640), 2);
    expect(result.width, '提示条不让出左右').toBe(640);
  });
});

describe('世界区域：面板', () => {
  it('横屏：面板贴着画布右边（留了一条缝），世界在它左边', () => {
    // 面板宽 340，离画布右边 8 像素，顶边离画布顶 8 像素
    const panel = box(100 + 1080 - 340 - 8, 8, 340, 652);
    const result = world(LANDSCAPE, [panel]);
    expect(result.x).toBe(0);
    expect(result.y, '面板不是顶部的一整条，世界不用往下让').toBe(0);
    expect(result.width).toBeCloseTo(960 - (8 + 340) / 1.125, 2);
    expect(result.height).toBe(640);
  });

  it('横屏：面板离右边超过那条缝，就是悬在中间的界面，不占用世界', () => {
    expect(world(LANDSCAPE, [box(100 + 1080 - 340 - EDGE_GAP - 1, 8, 340, 652)])).toEqual({ x: 0, y: 0, width: 960, height: 640 });
  });

  it('竖屏：面板横贯左右、悬在中间，下面还有操作栏。世界在面板上方，占满整个宽度', () => {
    // 回归：以前这种情况面板被当成「右侧的障碍」，世界的宽度被砍掉一半
    const panel = box(8, 353, 390 - 16, 289);
    const dock = box(0, 650, 390, 64.5);
    const result = world(PORTRAIT, [dock, panel]);
    expect(result.x).toBe(0);
    expect(result.width, '宽度不被挤掉').toBe(640);
    expect(result.y).toBe(0);
    // 世界的底边 = 面板的顶边（操作栏在面板下面，一起算进底部）
    expect(result.y + result.height).toBeCloseTo((353 - 129.5) / (390 / 640), 2);
  });

  it('竖屏：面板比屏幕宽出一点（旧样式的溢出）也是同样的结果', () => {
    const panel = box(8, 353, 390 - 16 + 12, 289);
    const dock = box(0, 650, 390, 64.5);
    expect(world(PORTRAIT, [dock, panel])).toEqual(world(PORTRAIT, [dock, box(8, 353, 374, 289)]));
  });

  it('竖屏：上面有提示条、下面有面板和操作栏，世界夹在中间', () => {
    const result = world(PORTRAIT, [box(0, 129.5, 390, 76), box(8, 353, 374, 289), box(0, 650, 390, 64.5)]);
    expect(result.x).toBe(0);
    expect(result.width).toBe(640);
    expect(result.y).toBeCloseTo(76 / (390 / 640), 2);
    expect(result.y + result.height).toBeCloseTo((353 - 129.5) / (390 / 640), 2);
    expect(result.height).toBeGreaterThan(200);
  });

  it('横屏：面板、操作栏、提示条同时存在', () => {
    const result = world(LANDSCAPE, [box(100, 0, 1080, 76), box(832, 8, 340, 652), box(100, 656, 1080, 64)]);
    expect(result.x).toBe(0);
    expect(result.y).toBeCloseTo(76 / 1.125, 2);
    expect(result.x + result.width, '世界的右边 = 面板的左边（连同那条缝）').toBeCloseTo((832 - 100) / 1.125, 2);
    expect(result.y + result.height).toBeCloseTo(640 - 64 / 1.125, 2);
  });

  it('贴着左边的面板：世界在它右边', () => {
    const result = world(LANDSCAPE, [box(108, 8, 300, 400)]);
    expect(result.x).toBeCloseTo((8 + 300) / 1.125, 2);
    expect(result.y).toBe(0);
  });

  it('横贯左右、悬在上半边的界面：算作顶部的一整条', () => {
    const result = world(PORTRAIT, [box(0, 140, 390, 60)]);
    expect(result.y).toBeCloseTo((200 - 129.5) / (390 / 640), 2);
    expect(result.width).toBe(640);
  });
});

describe('世界区域：同时贴几条边的界面', () => {
  it('竖屏的 HUD 压住了画布底边：同时贴左、右、下，算作底部的一整条', () => {
    // 画布 390×585 从 57.5 开始，底边在 642.5；HUD 在 620–700，压住了 22.5 像素
    const canvas = box(0, 57.5, 390, 585);
    const result = computeWorld(640, 960, 390 / 640, canvas, [box(0, 620, 390, 80)]);
    expect(result.x).toBe(0);
    expect(result.width).toBe(640);
    expect(result.y + result.height).toBeCloseTo((620 - 57.5) / (390 / 640), 2);
  });

  it('角落里的小块界面：取最窄的那条边', () => {
    // 左上角一块 300×80：高 80 比宽 300 窄，所以算作顶部的一整条
    const result = world(LANDSCAPE, [box(100, 0, 300, 80)]);
    expect(result.y).toBeCloseTo(80 / 1.125, 2);
    expect(result.x, '不算作左侧的障碍').toBe(0);
    expect(result.width).toBe(960);
  });

  it('横屏的 HUD 压住了画布右边：算作右侧的一整条', () => {
    // 窗口 1180×720：画布还是 1080 宽，但右边只剩 100，HUD（80 宽）压住了画布 20 像素
    const result = world(LANDSCAPE, [box(1180 - 80, 195, 80, 330)]);
    expect(result.x + result.width).toBeCloseTo((1100 - 100) / 1.125, 2);
    expect(result.y).toBe(0);
    expect(result.height).toBe(640);
  });
});

describe('世界区域：界面占得太多时', () => {
  it('竖屏的面板加操作栏占到画布高度的六成：照常全部让开，不被「每边最多一半」截断', () => {
    // 面板顶边在 373；画布底边在 129.5 + 585
    const result = world(PORTRAIT, [box(8, 373, 374, 269), box(0, 650, 390, 64.5)]);
    expect(result).toEqual({ x: 0, y: 0, width: 640, height: 960 - (129.5 + 585 - 373) / (390 / 640) });
  });

  it('两边都很宽时按比例一起让，给世界保底五分之一', () => {
    const result = world(LANDSCAPE, [box(100, 100, 600, 300), box(1180 - 600, 100, 600, 300)]);
    expect(result.x).toBeCloseTo(960 * 0.4, 2);
    expect(result.width).toBeCloseTo(960 * 0.2, 2);
    expect(result.y).toBe(0);
    expect(result.height).toBe(640);
  });

  it('整块画布都被盖住时，世界也不小于五分之一，更不会是负数', () => {
    const result = world(PORTRAIT, [box(0, 129.5, 390, 585)]);
    expect(result.x).toBe(0);
    expect(result.y).toBeCloseTo(960 * 0.8, 2);
    expect(result.width).toBe(640);
    expect(result.height).toBeCloseTo(960 * 0.2, 2);
  });
});
