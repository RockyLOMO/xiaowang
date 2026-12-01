import type { Offer } from '../domain/learning/scope';
import type { SceneId } from '../domain/model/base';
import type { CharacterView } from '../domain/view';

/** 角色选择列表里的一项 */
export interface CharacterSummary {
  id: string;
  nickname: string;
  createdAt: number;
}

/** 整个应用的只读快照。界面只读它；要改状态只能提交命令。 */
export interface AppSnapshot {
  phase: 'loading' | 'ready';
  /** false 表示这次是临时试玩（浏览器不让用 IndexedDB），刷新后不会保留 */
  persistent: boolean;
  characters: readonly CharacterSummary[];
  characterId: string | null;
  view: CharacterView | null;
  /** 各场景现在能接的委托 */
  offers: Record<SceneId, Offer[]> | null;
  /** 启动失败时的说明 */
  error: string | null;
}

export const INITIAL_SNAPSHOT: AppSnapshot = Object.freeze({
  phase: 'loading',
  persistent: true,
  characters: [],
  characterId: null,
  view: null,
  offers: null,
  error: null,
});

export type Subscriber<S> = (state: S) => void;

/** 不可变的只读模型：每次提交后整份替换，订阅者拿到的是新对象。 */
export class Store<S> {
  private current: S;
  private readonly subscribers = new Set<Subscriber<S>>();

  constructor(initial: S) {
    this.current = initial;
  }

  get(): S {
    return this.current;
  }

  /** 整份替换；和当前是同一个对象时什么都不做 */
  set(next: S): void {
    if (Object.is(next, this.current)) return;
    this.current = next;
    for (const subscriber of [...this.subscribers]) {
      try {
        subscriber(next);
      } catch (error) {
        console.error('[xiaowang] 状态订阅者出错', error);
      }
    }
  }

  subscribe(subscriber: Subscriber<S>): () => void {
    this.subscribers.add(subscriber);
    return () => {
      this.subscribers.delete(subscriber);
    };
  }

  get subscriberCount(): number {
    return this.subscribers.size;
  }
}
