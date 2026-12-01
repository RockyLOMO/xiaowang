/**
 * 布局（docs/9 §11.2）。
 *
 * 画布按横屏 / 竖屏两个预设等比缩放。HUD 等 DOM 界面盖在画布上（或落在画布外的留白里），
 * 世界区域 = 画布扣掉被这些界面盖住的部分，所以无论窗口多大、有没有留白，世界里的东西都不会被挡住。
 * 所有尺寸换算都以「画布在页面上的实际 CSS 尺寸」为准，不混用 CSS 像素和设备像素。
 */
import Phaser from 'phaser';
import { LANDSCAPE, PORTRAIT } from './config';
import { computeWorld, type Rect } from './worldRect';

// 世界区域的算法是纯函数，单独放在 worldRect.ts 里（可以在 Node 里单测）；这里保留原来的导出名
export { computeWorld } from './worldRect';
export type { Rect } from './worldRect';

export type LayoutMode = 'landscape' | 'portrait';

export interface Layout {
  mode: LayoutMode;
  /** 游戏逻辑尺寸 */
  width: number;
  height: number;
  /** 画布上 1 个逻辑像素等于多少 CSS 像素（触控热区换算要用） */
  scale: number;
  /** 画布左上角在页面上的位置（CSS 像素） */
  canvasLeft: number;
  canvasTop: number;
  /** 世界可以使用的区域（逻辑坐标） */
  world: Rect;
}

/** 布局变化时在 game.events 上广播的事件名 */
export const LAYOUT_EVENT = 'xw-layout';

export function presetFor(mode: LayoutMode): { width: number; height: number } {
  return mode === 'portrait' ? PORTRAIT : LANDSCAPE;
}

/** 窗口比高度窄就用竖屏预设，否则横屏 */
export function pickMode(viewportWidth: number, viewportHeight: number): LayoutMode {
  return viewportWidth < viewportHeight ? 'portrait' : 'landscape';
}

export function sameLayout(a: Layout, b: Layout): boolean {
  const wa = a.world;
  const wb = b.world;
  return a.mode === b.mode && a.width === b.width && a.height === b.height && Math.abs(a.scale - b.scale) < 1e-4 && Math.abs(a.canvasLeft - b.canvasLeft) < 0.5 && Math.abs(a.canvasTop - b.canvasTop) < 0.5 && wa.x === wb.x && wa.y === wb.y && wa.width === wb.width && wa.height === wb.height;
}

/**
 * 监听窗口变化，维护当前布局并在变化时通知场景。
 * 换预设的顺序：先按窗口方向 scale.resize →（Phaser 发出 RESIZE）→ 等界面按新模式排好 → 测量 → 广播。
 */
export class LayoutEngine {
  private value: Layout;
  private listeners = new Set<(layout: Layout) => void>();
  private frame = 0;
  private stopped = false;

  constructor(
    private game: Phaser.Game,
    private obstacles: () => readonly Element[],
  ) {
    this.value = this.measure();
  }

  /** 当前布局 */
  get current(): Layout {
    return this.value;
  }

  start(): void {
    window.addEventListener('resize', this.schedule);
    window.visualViewport?.addEventListener('resize', this.schedule);
    window.addEventListener('orientationchange', this.schedule);
    this.game.scale.on(Phaser.Scale.Events.RESIZE, this.schedule, this);
    this.game.events.once(Phaser.Core.Events.DESTROY, this.stop, this);
    this.schedule();
  }

  stop = (): void => {
    this.stopped = true;
    window.removeEventListener('resize', this.schedule);
    window.visualViewport?.removeEventListener('resize', this.schedule);
    window.removeEventListener('orientationchange', this.schedule);
    this.game.scale.off(Phaser.Scale.Events.RESIZE, this.schedule, this);
    if (this.frame) cancelAnimationFrame(this.frame);
    this.listeners.clear();
  };

  subscribe(listener: (layout: Layout) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  /** 界面的占位变了（面板开关、提示条出现）之后调用：下一帧重新量一遍 */
  refresh(): void {
    this.schedule();
  }

  /** 订阅者数量，调试快照用 */
  get subscriberCount(): number {
    return this.listeners.size;
  }

  private schedule = (): void => {
    if (this.frame || this.stopped) return;
    this.frame = requestAnimationFrame(() => {
      this.frame = 0;
      this.update();
    });
  };

  private update(): void {
    const scale = this.game.scale;
    const mode = pickMode(window.innerWidth, window.innerHeight);
    const preset = presetFor(mode);
    if (scale.width !== preset.width || scale.height !== preset.height) {
      // 换预设后 Phaser 会发出 RESIZE，再一次进入这里；顺带等一帧让界面按新模式排好。
      // 用 setGameSize 而不是 resize：FIT 模式下 resize 只改逻辑尺寸，画布在屏幕上的大小不会跟着变
      scale.setGameSize(preset.width, preset.height);
      this.schedule();
      return;
    }
    // 界面用这个属性决定横排还是竖排；读 getBoundingClientRect 会强制同步排版，所以紧接着测量就是新布局
    document.documentElement.dataset.xwMode = mode;
    const next = this.measure();
    if (sameLayout(next, this.value)) return;
    this.value = next;
    this.game.events.emit(LAYOUT_EVENT, next);
    for (const listener of [...this.listeners]) listener(next);
  }

  private measure(): Layout {
    const scale = this.game.scale;
    const box = scale.canvas.getBoundingClientRect();
    const canvas: Rect = { x: box.left, y: box.top, width: box.width, height: box.height };
    const obstacles = this.obstacles()
      .filter((element) => element.isConnected && !element.hasAttribute('hidden'))
      .map((element) => {
        const rect = element.getBoundingClientRect();
        return { x: rect.left, y: rect.top, width: rect.width, height: rect.height };
      });
    const cssScale = canvas.width > 0 ? canvas.width / scale.width : 1;
    return {
      mode: scale.height > scale.width ? 'portrait' : 'landscape',
      width: scale.width,
      height: scale.height,
      scale: cssScale,
      canvasLeft: canvas.x,
      canvasTop: canvas.y,
      world: computeWorld(scale.width, scale.height, cssScale, canvas, obstacles),
    };
  }
}
