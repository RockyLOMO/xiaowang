/**
 * 关键画面用的最小状态和规则（纯函数，可以在 Node 里单测）。
 *
 * 这只是 E1 美术小样里「让区域真的能点」用的一小段逻辑，不是玩法原型：
 * 一份固定订单，把食材放进碗里，做好了送给兔兔，换下一份。全部只在内存里，刷新就没了。
 */
import type { Expression } from './palette.ts';
import type { Order } from './fixtures.ts';

export type FoodId = 'strawberry' | 'blueberry' | 'cream' | 'dough' | 'egg';
export const FOODS: FoodId[] = ['strawberry', 'blueberry', 'cream', 'dough', 'egg'];
export const FOOD_LABEL: Record<FoodId, string> = { strawberry: '草莓', blueberry: '蓝莓', cream: '奶油', dough: '面团', egg: '鸡蛋' };

export type Phase = 'mixing' | 'ready' | 'served';

export interface SceneState {
  order: Order;
  orderIndex: number;
  /** 碗里的东西，按放进去的先后 */
  bowl: FoodId[];
  coins: number;
  phase: Phase;
  expression: Expression;
  /** 连续点错的次数 */
  wrongStreak: number;
  muted: boolean;
}

export interface AddResult {
  state: SceneState;
  /** 这次点击算不算数 */
  accepted: boolean;
  /** 现在还差的第一样东西（做提示用）；不缺了就是 null */
  hint: FoodId | null;
}

/** 送给客人一次给几枚金币 */
export const SERVE_REWARD = 3;
/** 连续点错几次才出手势提示 */
export const WRONG_HINT_AFTER = 2;

export const countIn = (list: FoodId[], food: FoodId): number => list.filter((x) => x === food).length;

/** 订单里某样食材还差几个 */
export function missing(state: SceneState, food: FoodId): number {
  const line = state.order.lines.find((l) => l.food === food);
  return line ? Math.max(0, line.count - countIn(state.bowl, food)) : 0;
}

/** 现在还差的第一样食材 */
export function nextNeeded(state: SceneState): FoodId | null {
  for (const line of state.order.lines) if (missing(state, line.food) > 0) return line.food;
  return null;
}

export function createInitialState(orders: Order[], orderIndex = 0, muted = false): SceneState {
  return { order: orders[orderIndex % orders.length], orderIndex: orderIndex % orders.length, bowl: [], coins: 0, phase: 'mixing', expression: 'expectant', wrongStreak: 0, muted };
}

/** 放一样食材：订单要的才进碗；不要的只算点错，碗不变 */
export function addIngredient(state: SceneState, food: FoodId): AddResult {
  if (state.phase !== 'mixing') return { state, accepted: false, hint: nextNeeded(state) };
  if (missing(state, food) > 0) {
    const bowl = [...state.bowl, food];
    const hint = nextNeeded({ ...state, bowl });
    return {
      accepted: true,
      hint,
      // 放对了但还差东西：还是期待的样子；齐了：开心，可以送了
      state: { ...state, bowl, wrongStreak: 0, expression: hint ? 'expectant' : 'happy', phase: hint ? 'mixing' : 'ready' },
    };
  }
  return { accepted: false, hint: nextNeeded(state), state: { ...state, wrongStreak: state.wrongStreak + 1 } };
}

/** 撤销：拿走最后放进去的一样。已经送出去了就不能撤。撤完不再「做好」，表情也回到期待 */
export function undo(state: SceneState): SceneState {
  if (state.phase === 'served' || state.bowl.length === 0) return state;
  return { ...state, bowl: state.bowl.slice(0, -1), phase: 'mixing', expression: 'expectant' };
}

/** 送给客人。只有「做好了」才收得到；重复点不会重复发币 */
export function serve(state: SceneState): SceneState | null {
  if (state.phase !== 'ready') return null;
  return { ...state, phase: 'served', coins: state.coins + SERVE_REWARD, expression: 'happy' };
}

/** 做下一份：只有送出去之后才能开始 */
export function nextOrder(state: SceneState, orders: Order[]): SceneState {
  if (state.phase !== 'served') return state;
  const orderIndex = (state.orderIndex + 1) % orders.length;
  return { ...state, order: orders[orderIndex], orderIndex, bowl: [], phase: 'mixing', expression: 'expectant', wrongStreak: 0 };
}

export const canServe = (state: SceneState): boolean => state.phase === 'ready';
export const canUndo = (state: SceneState): boolean => state.phase !== 'served' && state.bowl.length > 0;

// ───────────────────── 一个很小的内存状态盒 ─────────────────────

export interface Store<T> {
  get(): T;
  set(next: T): void;
  subscribe(listener: (state: T) => void): () => void;
}

export function createStore<T>(initial: T): Store<T> {
  let current = initial;
  const listeners = new Set<(state: T) => void>();
  return {
    get: () => current,
    set: (next) => {
      current = next;
      for (const listener of listeners) listener(current);
    },
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}
