import { afterEach, describe, expect, it, vi } from 'vitest';
import { DEBUG_BRIDGE_ENABLED, publishDebugSnapshot, type DebugSnapshot } from '../../src/app/debugSnapshot';

const base: DebugSnapshot = {
  phaser: '0.0.0-test',
  renderer: 'canvas',
  scenes: ['Boot'],
  width: 960,
  height: 640,
  pointer: null,
  scene: 'Boot',
  mode: 'landscape',
  world: { x: 0, y: 0, width: 960, height: 640 },
  persistent: true,
  hitAreas: { 'building:home': { x: 190, y: 210 } },
  resources: { textures: 0, textureBytes: 0, tweens: 0, timers: 0, scopes: 0, listeners: 0, domNodes: 0 },
  character: null,
  challenge: null,
};

type TestWindow = { __xiaowangDebug?: DebugSnapshot };

/** 单测跑在 Node 里没有 window：临时放一个空对象充当全局 window */
function fakeWindow(): TestWindow {
  const candidate = {} as TestWindow;
  vi.stubGlobal('window', candidate);
  return candidate;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('调试桥开关', () => {
  it('测试环境下开启（正式构建里 vite.config.ts 会把它替换成 false）', () => {
    expect(DEBUG_BRIDGE_ENABLED).toBe(true);
  });
});

describe('publishDebugSnapshot', () => {
  it('发布之前全局上没有快照', () => {
    const window = fakeWindow();
    expect(window.__xiaowangDebug).toBeUndefined();
  });

  it('发布后是一份冻结的只读快照，嵌套的字段（数组、对象、数组里的对象）也冻结', () => {
    const window = fakeWindow();
    publishDebugSnapshot({
      ...base,
      scenes: ['Boot', 'Town'],
      pointer: { x: 1, y: 2 },
      challenge: { id: 'ch1', templateId: 't', scene: 'salon', storyId: null, tier: 1, ordered: false, ready: false, steps: [{ goalId: 'g1', kind: 'listenSelect', status: 'active', correct: ['dress_pink'] }] },
    });
    const snapshot = window.__xiaowangDebug!;
    expect(snapshot).toMatchObject({ phaser: '0.0.0-test', renderer: 'canvas', width: 960, height: 640, scene: 'Boot' });
    expect(Object.isFrozen(snapshot)).toBe(true);
    expect(Object.isFrozen(snapshot.scenes)).toBe(true);
    expect(Object.isFrozen(snapshot.pointer)).toBe(true);
    expect(Object.isFrozen(snapshot.world)).toBe(true);
    expect(Object.isFrozen(snapshot.challenge)).toBe(true);
    expect(Object.isFrozen(snapshot.challenge!.steps)).toBe(true);
    expect(Object.isFrozen(snapshot.challenge!.steps[0])).toBe(true);
    expect(Object.isFrozen(snapshot.challenge!.steps[0]!.correct)).toBe(true);
  });

  it('和传入的对象不共享引用：事后改输入不影响已发布的快照', () => {
    const window = fakeWindow();
    const scenes = ['Boot'];
    const pointer = { x: 1, y: 2 };
    publishDebugSnapshot({ ...base, scenes, pointer });
    const first = window.__xiaowangDebug!;
    scenes.push('Town');
    pointer.x = 99;
    expect(first.scenes).toEqual(['Boot']);
    expect(first.pointer).toEqual({ x: 1, y: 2 });
  });

  it('再次发布是整份替换，旧的那份保持不变', () => {
    const window = fakeWindow();
    publishDebugSnapshot({ ...base, scenes: ['Boot'], pointer: { x: 1, y: 2 } });
    const first = window.__xiaowangDebug!;
    publishDebugSnapshot({ ...base, scenes: ['Town'], pointer: null });
    expect(window.__xiaowangDebug?.scenes).toEqual(['Town']);
    expect(window.__xiaowangDebug?.pointer).toBeNull();
    expect(window.__xiaowangDebug).not.toBe(first);
    expect(first.scenes).toEqual(['Boot']);
  });

  it('pointer 为 null 时保持 null；角色和委托为空时保持 null', () => {
    const window = fakeWindow();
    publishDebugSnapshot({ ...base, pointer: null });
    expect(window.__xiaowangDebug?.pointer).toBeNull();
    expect(window.__xiaowangDebug?.character).toBeNull();
    expect(window.__xiaowangDebug?.challenge).toBeNull();
  });
});
