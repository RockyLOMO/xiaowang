/**
 * 只读调试快照（docs/9 §14.4：测试环境可暴露只读快照，生产构建剔除调试入口）。
 *
 * - 开发服务器（npm run dev）和测试构建（vite build --mode test）里存在 window.__xiaowangDebug；
 * - 正式构建（npm run build）里 DEBUG_BRIDGE_ENABLED 恒为 false，相关代码被整体剔除，
 *   scripts/check-dist.mjs 在每次 test:all 时核对 dist 里没有残留；
 * - 这里只有只读信息：不发币、不改存档。禁止往这里加任何写入接口。
 */

export const DEBUG_BRIDGE_ENABLED: boolean = __XW_DEBUG__;

export interface DebugSnapshot {
  readonly phaser: string;
  readonly renderer: 'webgl' | 'canvas';
  /** 当前处于激活状态的场景 key */
  readonly scenes: readonly string[];
  /** 游戏逻辑尺寸（横屏 960×640；竖屏预设由 P0-R 的布局重算实现） */
  readonly width: number;
  readonly height: number;
  /** 最近一次在画布上按下时的游戏逻辑坐标 */
  readonly pointer: { readonly x: number; readonly y: number } | null;
}

declare global {
  interface Window {
    /** 仅调试构建存在；对象和嵌套字段全部冻结。 */
    __xiaowangDebug?: DebugSnapshot;
  }
}

/** 用一份新的冻结快照替换旧的（整份替换，不提供原地修改）。 */
export function publishDebugSnapshot(snapshot: DebugSnapshot): void {
  if (!DEBUG_BRIDGE_ENABLED) return;
  const frozen: DebugSnapshot = Object.freeze({
    ...snapshot,
    scenes: Object.freeze([...snapshot.scenes]),
    pointer: snapshot.pointer ? Object.freeze({ ...snapshot.pointer }) : null,
  });
  window.__xiaowangDebug = frozen;
}
