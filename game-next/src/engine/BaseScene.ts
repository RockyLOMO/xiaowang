import Phaser from 'phaser';
import type { AppServices } from '../app/services';
import { SERVICES_KEY } from '../app/services';
import { LAYOUT_EVENT, type Layout } from './layout';
import { SceneScope } from './SceneScope';

/**
 * 世界场景的基类（docs/9 §11.2）。
 *
 * - 每次进入场景都是一个新的 SceneScope（在 Phaser 的 init() 里创建）；场景 SHUTDOWN 时自动清理它登记的一切。
 *   场景的事件源要等启动之后才存在，所以不能在构造函数里建。
 * - 布局变化（转屏、改窗口大小）时把画面整个重画一遍：先清掉旧的图层和旧的 scope，
 *   再按新的布局调用 render()。状态都在运行时的快照里，重画不会丢。
 * - 素材包在场景运行期间持有引用，场景结束时释放。
 *
 * 子类在 create() 的第一行调用 begin()，在 render(layout) 里画东西。子类不要覆盖 init()。
 */
export abstract class BaseScene extends Phaser.Scene {
  private runScope: SceneScope | null = null;
  /** 当前这次绘制的根容器：所有画面都放在它下面，重画时整个销毁 */
  protected root: Phaser.GameObjects.Container | null = null;
  private currentLayout: Layout | null = null;
  /**
   * 画面上有东西的位置（游戏逻辑坐标），只给测试和调试用：例如「 home 这栋建筑」「台灯」「草莓碗」的中心。
   * 场景重画时清空重来；通过只读调试快照对外发布（测试构建里才有）。不在画面上画任何东西。
   */
  readonly hitAreas = new Map<string, { x: number; y: number }>();

  /** 登记一个可点东西的位置，测试按名字找到它再真实点击 */
  protected markHit(name: string, x: number, y: number): void {
    this.hitAreas.set(name, { x: Math.round(x), y: Math.round(y) });
  }

  constructor(
    key: string,
    private readonly requiredPacks: readonly string[] = [],
  ) {
    super(key);
  }

  /** Phaser 每次启动场景（包括 restart）都会先调用这里：建一个新的作用域 */
  init(): void {
    this.beginScope();
  }

  private beginScope(): void {
    this.runScope?.dispose();
    this.runScope = new SceneScope(this);
  }

  /** 当前这次进入的作用域：登记订阅、timer、tween，下次重画或场景结束时清理 */
  protected get scope(): SceneScope {
    if (!this.runScope) this.beginScope();
    return this.runScope!;
  }

  private get services(): AppServices | undefined {
    return this.game.registry.get(SERVICES_KEY) as AppServices | undefined;
  }

  /** 应用服务：运行时、界面、素材、音频…… */
  protected get svc(): AppServices {
    const services = this.services;
    if (!services) throw new Error('游戏还没有初始化完成');
    return services;
  }

  /** 当前布局（横屏或竖屏预设下的世界区域） */
  protected get layout(): Layout {
    return this.currentLayout ?? this.svc.layout.current;
  }

  /** 子类的 create() 第一行调用 */
  protected begin(): void {
    this.input.setTopOnly(true);
    this.rerender();
  }

  /** 重画：清掉上一次的图层和作用域，按当前布局重新 render() */
  protected rerender(): void {
    this.root?.destroy(true);
    this.root = null;
    this.beginScope();
    // 新的作用域要重新登记布局监听，否则下一次转屏就收不到了
    this.scope.on(this.game.events, LAYOUT_EVENT, () => this.rerender());
    this.input.setTopOnly(true);
    // DOM 弹窗打开着的时候（比如转屏时正好有弹窗），世界不接受输入
    this.input.enabled = !this.svc.ui.modalOpen;
    this.root = this.add.container(0, 0);
    this.hitAreas.clear();
    this.currentLayout = this.svc.layout.current;
    for (const pack of this.requiredPacks) this.scope.own(this.svc.assets.acquire(pack));
    this.render(this.currentLayout);
    this.svc.debug.requestPublish();
  }

  /** 画画面。布局变化时会被再次调用，所以只依赖快照里的状态，不要在这里保存状态 */
  protected abstract render(layout: Layout): void;

  /** 把游戏对象加进这次的图层（场景结束时随图层一起销毁）。名字不叫 add：那是 Phaser 自己的工厂 */
  protected attach<T extends Phaser.GameObjects.GameObject>(object: T): T {
    this.root!.add(object);
    return object;
  }

  /** 指针按下（鼠标和触摸走同一套事件），登记在当前作用域上 */
  protected onPointerDown(handler: (pointer: Phaser.Input.Pointer, over: Phaser.GameObjects.GameObject[]) => void): void {
    this.scope.on(this.input, Phaser.Input.Events.POINTER_DOWN, handler);
  }

  /** 场景退出（不是重画）时执行一次：用来收起这个场景自己的界面面板 */
  protected onceShutdown(cleanup: () => void): void {
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, cleanup);
  }

  /** 页面上的 CSS 坐标 → 游戏逻辑坐标。触控热区换算、测试里换算点击位置都用它 */
  screenToGame(clientX: number, clientY: number): { x: number; y: number } {
    const box = this.scale.canvas.getBoundingClientRect();
    const unit = box.width > 0 ? this.scale.width / box.width : 1;
    return { x: (clientX - box.left) * unit, y: (clientY - box.top) * unit };
  }

  /** 一个交互对象至少要有这么大的逻辑尺寸，屏幕上的热区才够 48 个 CSS 像素 */
  protected minHitSize(): number {
    return Math.ceil(48 / Math.max(0.05, this.layout.scale));
  }
}
