import Phaser from 'phaser';

type Disposer = () => void;
/** 任意事件监听器的形状：不引入 any，也不约束调用方的参数。 */
type AnyListener = (...args: never[]) => unknown;

/**
 * 场景作用域（docs/9 §11.2）。
 *
 * 场景在一次运行期间登记的东西全部放在这里：事件订阅、timer、tween、音频 token、DOM 监听、
 * 其它需要清理的资源。场景 SHUTDOWN / DESTROY 时按后进先出的顺序统一清理；
 * 被包装过的异步回调在作用域结束后再被调用会被直接忽略（取消未完成的资源回调）。
 *
 * 每次进入场景都是一个新的 SceneScope（由 BaseScene 在 START 时创建），
 * 所以反复进出同一个场景不会让订阅、timer、tween 越积越多。
 */
export class SceneScope {
  /** 当前还在生效的作用域数。反复进出场景后它应该回到基线，否则就是泄漏（调试快照会报出来） */
  private static alive = 0;
  private readonly disposers = new Set<Disposer>();
  private disposed = false;

  constructor(private readonly scene: Phaser.Scene) {
    SceneScope.alive += 1;
    const dispose = (): void => this.dispose();
    // 构造函数里 this.events 还没有被注入（要等场景启动），this.sys.events 从 super() 返回后就一直存在
    scene.sys.events.once(Phaser.Scenes.Events.SHUTDOWN, dispose);
    scene.sys.events.once(Phaser.Scenes.Events.DESTROY, dispose);
  }

  static get aliveCount(): number {
    return SceneScope.alive;
  }

  /** 作用域是否仍然有效（场景还在运行）。 */
  get active(): boolean {
    return !this.disposed;
  }

  /** 尚未清理的登记条目数，供调试快照和泄漏检查用。 */
  get size(): number {
    return this.disposers.size;
  }

  /** 登记一个清理函数。作用域已经结束时立即执行，不留到以后。 */
  own(disposer: Disposer): void {
    if (this.disposed) {
      disposer();
      return;
    }
    this.disposers.add(disposer);
  }

  /**
   * 包一层回调：作用域结束后再被调用就忽略。
   * 用于加载完成回调、音频结束回调、延时回调这类「回来时场景可能已经换了」的场合。
   */
  guard<Args extends unknown[], R>(fn: (...args: Args) => R): (...args: Args) => R | undefined {
    return (...args: Args): R | undefined => (this.disposed ? undefined : fn(...args));
  }

  /** 订阅 Phaser 的事件源（场景事件、游戏事件、输入插件等），作用域结束时注销。 */
  on(emitter: Phaser.Events.EventEmitter, event: string, fn: AnyListener, context?: unknown): void {
    if (this.disposed) return;
    emitter.on(event, fn, context);
    this.own(() => emitter.off(event, fn, context));
  }

  /** 同 on，但只触发一次；没等到就结束时同样注销。 */
  once(emitter: Phaser.Events.EventEmitter, event: string, fn: AnyListener, context?: unknown): void {
    if (this.disposed) return;
    const wrapped = (...args: unknown[]): void => {
      this.disposers.delete(off);
      fn(...(args as never[]));
    };
    const off = (): void => {
      emitter.off(event, wrapped, context);
    };
    emitter.once(event, wrapped, context);
    this.own(off);
  }

  /** 监听 DOM 事件（document、window、界面元素），作用域结束时移除。 */
  listen(target: EventTarget, type: string, listener: EventListenerOrEventListenerObject, options?: AddEventListenerOptions): void {
    if (this.disposed) return;
    target.addEventListener(type, listener, options);
    this.own(() => target.removeEventListener(type, listener, options));
  }

  /** 延时调用一次；作用域清理时取消。作用域已结束时返回 null，不会执行。 */
  after(ms: number, fn: () => void, args?: unknown[]): Phaser.Time.TimerEvent | null {
    return this.timer({ delay: ms, loop: false, callback: fn, args });
  }

  /** 每隔 ms 调用一次，直到作用域清理。作用域已结束时返回 null。 */
  every(ms: number, fn: () => void, args?: unknown[]): Phaser.Time.TimerEvent | null {
    return this.timer({ delay: ms, loop: true, callback: fn, args });
  }

  /** 创建一个归属于本作用域的 tween；作用域清理时移除。作用域已结束时返回 null。 */
  tween(config: Phaser.Types.Tweens.TweenBuilderConfig): Phaser.Tweens.Tween | null {
    if (this.disposed) return null;
    const tween = this.scene.tweens.add(config);
    this.own(() => {
      tween.remove();
    });
    return tween;
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    SceneScope.alive -= 1;
    const pending = [...this.disposers].reverse();
    this.disposers.clear();
    for (const disposer of pending) disposer();
  }

  private timer(config: Phaser.Types.Time.TimerEventConfig): Phaser.Time.TimerEvent | null {
    if (this.disposed) return null;
    const callback = (config.callback ?? ((): void => undefined)) as (...args: unknown[]) => unknown;
    const timer = this.scene.time.addEvent({ ...config, callback: this.guard(callback) as () => void });
    this.own(() => {
      this.scene.time.removeEvent(timer);
    });
    return timer;
  }
}
