/**
 * 只读调试桥（docs/9 §14.4：测试环境可暴露只读快照，生产构建剔除调试入口）。
 *
 * - 开发服务器（npm run dev）和测试构建（vite build --mode test）里存在 window.__xiaowangDebug；
 * - 正式构建（npm run build）里 DEBUG_BRIDGE_ENABLED 恒为 false，相关代码被整体剔除，
 *   scripts/check-dist.mjs 在每次 test:all 时核对 dist 里没有残留；
 * - 这里只有只读信息：不发币、不改存档。禁止往这里加任何写入接口。
 *
 * 这个文件不依赖 Phaser，可以在 Node 里单测发布逻辑；收集引擎信息的 DebugBridge 在 DebugBridge.ts。
 */

export const DEBUG_BRIDGE_ENABLED: boolean = __XW_DEBUG__;

export interface DebugRect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export interface DebugPointer {
  readonly x: number;
  readonly y: number;
}

/** 资源计数：反复进出场景之后不应该持续增长 */
export interface DebugResources {
  readonly textures: number;
  /** 纹理解码后占用的字节数（不是下载大小） */
  readonly textureBytes: number;
  readonly tweens: number;
  readonly timers: number;
  readonly scopes: number;
  readonly listeners: number;
  readonly domNodes: number;
}

/** 当前委托的答案。只给端到端测试和调试用，让测试能像孩子一样真实作答 */
export interface DebugChallengeStep {
  readonly goalId: string;
  readonly kind: string;
  readonly status: string;
  readonly candidates?: readonly string[];
  readonly correct?: readonly string[];
  readonly hidden?: readonly string[];
  readonly trays?: readonly string[];
  readonly prePlaced?: readonly { tray: string; item: string; count: number }[];
  readonly targets?: readonly { tray: string; item: string; count: number }[];
}

export interface DebugChallenge {
  readonly id: string;
  readonly templateId: string;
  readonly scene: string;
  readonly storyId: string | null;
  readonly tier: number;
  readonly ordered: boolean;
  readonly ready: boolean;
  readonly steps: readonly DebugChallengeStep[];
}

export interface DebugCharacter {
  readonly id: string;
  readonly nickname: string;
  readonly coins: number;
  readonly stars: number;
  readonly townLevel: number;
  readonly challenge: string | null;
  /** 现在穿的裙子（物品 ID） */
  readonly dress: string;
  /** 贴纸数量 */
  readonly stickers: number;
  /** 已经记进存档的前台游戏时长（毫秒）。端到端测试用它确认「弹休息提醒之前先保存了」 */
  readonly playMs: number;
}

export interface DebugSnapshot {
  readonly phaser: string;
  readonly renderer: 'webgl' | 'canvas';
  /** 当前处于激活状态的场景 key */
  readonly scenes: readonly string[];
  /** 游戏逻辑尺寸（横屏 960×640，竖屏 640×960） */
  readonly width: number;
  readonly height: number;
  /** 最近一次在画布上按下时的游戏逻辑坐标 */
  readonly pointer: DebugPointer | null;
  /** 当前世界场景的 key（不含 Loader） */
  readonly scene: string;
  readonly mode: 'landscape' | 'portrait';
  /** 世界可以使用的区域（逻辑坐标） */
  readonly world: DebugRect;
  /**
   * 画面上可点东西的位置（游戏逻辑坐标），名字由场景登记，例如 building:home、furniture:f_lamp、bowl:strawberry。
   * 只读，只用来让测试像孩子一样真实点击画布；不提供任何写入。
   */
  readonly hitAreas: Readonly<Record<string, DebugPointer>>;
  readonly persistent: boolean;
  readonly resources: DebugResources;
  readonly character: DebugCharacter | null;
  readonly challenge: DebugChallenge | null;
}

declare global {
  interface Window {
    /** 仅调试构建存在；对象和嵌套字段全部冻结。 */
    __xiaowangDebug?: DebugSnapshot;
  }
}

function deepFreeze<T>(value: T): T {
  if (typeof value === 'object' && value !== null && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const key of Object.keys(value as object)) deepFreeze((value as Record<string, unknown>)[key]);
  }
  return value;
}

/** 用一份新的冻结快照替换旧的（整份替换，不提供原地修改）。 */
export function publishDebugSnapshot(snapshot: DebugSnapshot): void {
  if (!DEBUG_BRIDGE_ENABLED) return;
  window.__xiaowangDebug = deepFreeze(structuredClone(snapshot));
}

/** 调试桥对外的接口。正式构建里用的是什么都不做的空实现 */
export interface DebugPublisher {
  requestPublish(): void;
}

export const noopDebug: DebugPublisher = {
  requestPublish: (): void => undefined,
};
