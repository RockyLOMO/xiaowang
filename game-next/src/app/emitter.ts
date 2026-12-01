/** 很小的类型化事件源。应用层和引擎共用，不依赖 Phaser。 */

type Handler<Event> = (event: Event) => void;

export class Emitter<Events extends Record<string, unknown>> {
  private readonly handlers = new Map<keyof Events, Set<Handler<never>>>();

  /** 订阅；返回取消订阅的函数 */
  on<Key extends keyof Events>(type: Key, handler: Handler<Events[Key]>): () => void {
    let set = this.handlers.get(type);
    if (!set) {
      set = new Set();
      this.handlers.set(type, set);
    }
    set.add(handler as Handler<never>);
    return () => {
      set!.delete(handler as Handler<never>);
    };
  }

  /** 广播。处理函数里的异常不会打断其它处理函数 */
  emit<Key extends keyof Events>(type: Key, event: Events[Key]): void {
    for (const handler of [...(this.handlers.get(type) ?? [])]) {
      try {
        handler(event as never);
      } catch (error) {
        console.error(`[xiaowang] 事件 ${String(type)} 的处理函数出错`, error);
      }
    }
  }

  /** 当前订阅数，调试和泄漏检查用 */
  get listenerCount(): number {
    let total = 0;
    for (const set of this.handlers.values()) total += set.size;
    return total;
  }
}
