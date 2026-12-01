/**
 * DOM 界面的根（docs/9 §2.1、§11.2）：盖在画布上（或落在画布外留白里）的那一层。
 *
 * 世界、角色、动画在 Phaser 画布里；可滚动列表、表单、说明文字、可访问的操作面板在这里，
 * 用原生 DOM + CSS，不引入前端框架。
 *
 * 结构（从下到上）：
 *   故事提示条、HUD、场景面板   ← 会盖住画布，所以算作布局里的「障碍物」，世界区域会避开它们
 *   弹窗                       ← 打开时世界输入暂停、背景不可聚焦
 *   轻提示、加载遮罩
 */
import type { AppSnapshot } from '../app/store';
import { button, clear, el, emojiSafe, icon, iconButton, show } from './dom';
import type { Layout } from '../engine/layout';
import { keyForScene } from '../engine/SceneRegistry';
import type { SceneId } from '../domain/model/base';
import type { CharacterView } from '../domain/view';
import { LoadingOverlay } from './LoadingOverlay';
import { ModalHost } from './Modal';

export type HudAction = 'town' | 'mute' | 'parent';

export interface UiHandlers {
  onHud(action: HudAction): void;
  /** 故事提示条上的「带我去」 */
  onStoryGo(scene: SceneId): void;
  /** 故事提示条上的「聊聊」 */
  onStoryTalk(storyId: string): void;
  /** 居民的名字（提示条上显示「米米兔：…」） */
  npcName(npcId: string): string;
}

export class UiRoot {
  readonly root: HTMLElement;
  readonly hud: HTMLElement;
  readonly panelLayer: HTMLElement;
  readonly storyBar: HTMLElement;
  readonly storyPill: HTMLElement;
  readonly dock: HTMLElement;
  readonly modal: ModalHost;
  readonly loading: LoadingOverlay;

  private readonly modalLayer: HTMLElement;
  private readonly toastElement: HTMLElement;
  private toastTimer = 0;
  private handlers: UiHandlers | null = null;
  private readonly modalWatchers = new Set<(open: boolean) => void>();
  private panelCleanup: (() => void) | null = null;
  /** 刚关掉一个面板、还没回到事件循环：这时又打开同一种面板算重画，要保住滚动位置（见 showPanel） */
  private panelJustClosed = false;
  private dockCleanup: (() => void) | null = null;
  /** 最近一次布局：界面元素开关时先按它把自己重新摆好 */
  private lastLayout: Layout | null = null;
  /** 界面元素的占位变了（面板开关、提示条出现）之后，请布局引擎重新量一次 */
  requestLayoutUpdate: () => void = (): void => undefined;
  /** 打开家长中心。由 GameApp 接上（家长中心的代码在 ui/ParentCenter.ts） */
  onParentCenter: () => void = (): void => undefined;

  private readonly coinsValue: HTMLElement;
  private readonly starsValue: HTMLElement;
  private readonly levelValue: HTMLElement;
  private readonly townButton: HTMLElement;
  private readonly muteButton: HTMLElement;
  private readonly notice: HTMLElement;

  constructor(parent: HTMLElement) {
    this.root = el('div', { class: 'xw-ui', id: 'xw-ui' });
    // 故事提示条：外层是贴着画布顶边的一整条（算作布局障碍，世界区域为它让位），里面才是看得见的圆角条
    this.storyBar = el('div', { class: 'xw-story', attrs: { role: 'status' } });
    this.storyPill = el('div', { class: 'xw-story-pill' });
    this.storyBar.append(this.storyPill);
    this.hud = el('header', { class: 'xw-hud', attrs: { 'data-testid': 'hud', 'aria-label': '状态栏' } });
    this.panelLayer = el('div', { class: 'xw-panel', attrs: { 'data-testid': 'panel' } });
    this.dock = el('div', { class: 'xw-dock', attrs: { 'data-testid': 'dock', role: 'toolbar', 'aria-label': '场景操作' } });
    this.modalLayer = el('div', { class: 'xw-modal-layer' });
    this.toastElement = el('div', { class: 'xw-toast', attrs: { role: 'status', 'aria-live': 'polite' } });
    show(this.storyBar, false);
    show(this.panelLayer, false);
    show(this.dock, false);
    show(this.modalLayer, false);
    show(this.toastElement, false);
    this.root.append(this.storyBar, this.hud, this.panelLayer, this.dock, this.modalLayer, this.toastElement);
    parent.append(this.root);
    this.loading = new LoadingOverlay(this.root);

    this.townButton = iconButton('house', '回小镇', () => this.handlers?.onHud('town'), { testId: 'hud-town' });
    this.notice = el('span', { class: 'xw-hud-notice', text: '这次不会保存', attrs: { title: '浏览器没有允许保存数据，这次玩的内容刷新后就没了' } });
    this.coinsValue = el('b', { text: '0' });
    this.starsValue = el('b', { text: '0' });
    this.levelValue = el('b', { text: 'Lv 1' });
    this.muteButton = iconButton('sound', '关声音', () => this.handlers?.onHud('mute'), { testId: 'hud-mute' });
    const muteHost = this.muteButton;
    this.hud.append(
      this.townButton,
      this.notice,
      el('div', { class: 'xw-chip', attrs: { 'data-testid': 'coins', 'aria-label': '星星币' } }, [icon('coin', 26), this.coinsValue]),
      el('div', { class: 'xw-chip', attrs: { 'data-testid': 'stars', 'aria-label': '星章' } }, [icon('star', 26), this.starsValue]),
      el('div', { class: 'xw-chip', attrs: { 'data-testid': 'level', title: '小镇等级' } }, [this.levelValue]),
      muteHost,
      iconButton('lock', '家长中心', () => this.handlers?.onHud('parent'), { testId: 'hud-parent' }),
    );
    this.modal = new ModalHost(this.modalLayer, (open) => this.onModal(open));
  }

  setHandlers(handlers: UiHandlers): void {
    this.handlers = handlers;
  }

  /** 订阅弹窗的开关（世界场景据此暂停、恢复输入） */
  onModalToggle(watcher: (open: boolean) => void): () => void {
    this.modalWatchers.add(watcher);
    return (): void => {
      this.modalWatchers.delete(watcher);
    };
  }

  get modalOpen(): boolean {
    return this.modal.isOpen;
  }

  get panelOpen(): boolean {
    return !this.panelLayer.hidden;
  }

  /** 会盖住画布、世界需要避开的界面元素 */
  obstacles(): Element[] {
    return [this.hud, this.storyBar, this.panelLayer, this.dock].filter((element) => !element.hidden && element.childElementCount > 0);
  }

  // ───────────────────────── HUD 与故事提示条 ─────────────────────────

  setMuted(muted: boolean): void {
    this.muteButton.replaceChildren(icon(muted ? 'mute' : 'sound', 26));
    this.muteButton.setAttribute('aria-label', muted ? '打开声音' : '关声音');
  }

  /** 按最新的快照刷新 HUD 和故事提示条 */
  render(snapshot: AppSnapshot, scene: string): void {
    const view = snapshot.view;
    this.coinsValue.textContent = String(view?.coins ?? 0);
    this.starsValue.textContent = String(view?.stars ?? 0);
    this.levelValue.textContent = `Lv ${view?.town.level ?? 1}`;
    // 还在启动界面、加载中、或者已经在小镇里：不显示「回小镇」
    show(this.townButton, view !== null && scene !== 'Boot' && scene !== 'Town');
    show(this.notice, !snapshot.persistent);
    if (view) this.setMuted(!view.settings.sound);
    this.renderStory(view, scene);
  }

  private renderStory(view: CharacterView | null, scene: string): void {
    const story = view?.stories[0];
    if (!story || !view) {
      if (!this.storyBar.hidden) {
        show(this.storyBar, false);
        this.nudge();
      }
      return;
    }
    const npcName = this.handlers?.npcName(story.npc) ?? '米米兔';
    const progress = story.need > 1 ? `（${story.count}/${story.need}）` : '';
    const next = el('span', { class: 'xw-story-text', text: emojiSafe(`${npcName}：${story.text}${progress}`) });
    const hadButton = this.storyBar.querySelector('button') !== null;
    // scene 是场景的 key（例如 Home），story.scene 是场景 ID（例如 home）：统一成 key 再比
    const elsewhere = keyForScene(story.scene) !== scene;
    const needsButton = story.step.type === 'talk' || story.step.type === 'choice' || elsewhere;
    const buttonChanged = hadButton !== needsButton || this.storyBar.hidden;
    this.storyPill.replaceChildren(next);
    if (story.step.type === 'talk' || story.step.type === 'choice') {
      this.storyPill.append(button(story.step.type === 'choice' ? '选一选' : '聊聊', () => this.handlers?.onStoryTalk(story.id), { class: 'xw-btn-primary', testId: story.step.type === 'choice' ? 'story-choice' : 'story-talk' }));
    } else if (elsewhere) {
      this.storyPill.append(button('带我去', () => this.handlers?.onStoryGo(story.scene), { class: 'xw-btn-primary', testId: 'story-go' }));
    }
    show(this.storyBar, true);
    if (buttonChanged) this.nudge();
  }

  // ───────────────────────── 场景面板 ─────────────────────────

  /**
   * 场景底部的一条操作栏（画布内、贴着画布底边）：放这个场景的入口按钮，例如「家具箱」「接委托」。
   * 同一时间只有一个；场景退出时调用它返回的函数。
   */
  showDock(build: (bar: HTMLElement) => (() => void) | void, options: { testId?: string } = {}): () => void {
    this.hideDock();
    this.dock.setAttribute('data-testid', options.testId ?? 'dock');
    const cleanup = build(this.dock) ?? null;
    this.dockCleanup = cleanup;
    const wasHidden = this.dock.hidden;
    show(this.dock, this.dock.childElementCount > 0);
    if (wasHidden) this.nudge();
    return (): void => {
      if (this.dockCleanup === cleanup) this.hideDock();
    };
  }

  hideDock(): void {
    const wasOpen = !this.dock.hidden;
    const cleanup = this.dockCleanup;
    this.dockCleanup = null;
    cleanup?.();
    clear(this.dock);
    show(this.dock, false);
    if (wasOpen) this.nudge();
  }

  /**
   * 显示场景面板（任务板、家具箱、衣柜……）。同一时间只有一个。
   * build 返回的清理函数在面板被替换或关闭时调用。
   */
  showPanel(build: (container: HTMLElement) => (() => void) | void, options: { className?: string; testId?: string } = {}): () => void {
    // 面板是同一个节点，不处理的话上一个面板滚到了哪里会被带进下一个里。所以：
    // - 场景重画是「关掉面板，紧接着在同一次调用里再打开同一种面板」（见 BaseScene.rerender）：这时保住滚动位置，
    //   孩子在竖屏里把家具面板滚到底、连着按方向键，不会每按一下就跳回顶部；
    // - 其它情况（换了一种面板，或者真的关掉以后又打开）从头看起。
    const keepScroll = this.panelJustClosed && this.panelLayer.dataset.testid === (options.testId ?? 'panel');
    this.closePanel();
    this.panelLayer.className = `xw-panel${options.className ? ` ${options.className}` : ''}`;
    if (options.testId) this.panelLayer.setAttribute('data-testid', options.testId);
    else this.panelLayer.setAttribute('data-testid', 'panel');
    const cleanup = build(this.panelLayer) ?? null;
    this.panelCleanup = cleanup;
    const wasHidden = this.panelLayer.hidden;
    show(this.panelLayer, this.panelLayer.childElementCount > 0);
    // 要等它显示出来才能复位：隐藏着的节点没有布局，写 scrollTop 不起作用
    if (!keepScroll) this.panelLayer.scrollTop = 0;
    if (wasHidden) this.nudge();
    return (): void => {
      if (this.panelCleanup === cleanup) this.closePanel();
    };
  }

  closePanel(): void {
    const wasOpen = !this.panelLayer.hidden;
    const cleanup = this.panelCleanup;
    this.panelCleanup = null;
    cleanup?.();
    clear(this.panelLayer);
    show(this.panelLayer, false);
    if (!wasOpen) return;
    // 刚关掉一个面板：当前这次调用还没结束就又打开同一种面板的话，算作重画（见 showPanel）。
    // 回到事件循环之后就不算了
    this.panelJustClosed = true;
    queueMicrotask(() => {
      this.panelJustClosed = false;
    });
    this.nudge();
  }

  // ───────────────────────── 弹窗、轻提示 ─────────────────────────

  /** 界面元素的占位变了：先按上一次的布局把自己重新摆好，再请布局引擎重量 */
  private nudge(): void {
    if (this.lastLayout) this.place(this.lastLayout);
    this.requestLayoutUpdate();
  }

  toast(message: string, duration = 2400): void {
    this.toastElement.textContent = emojiSafe(message);
    show(this.toastElement, true);
    window.clearTimeout(this.toastTimer);
    this.toastTimer = window.setTimeout(() => show(this.toastElement, false), duration);
  }

  /** 弹窗打开或关闭：背景（画布和其它界面）是否不可交互、不可聚焦 */
  private onModal(open: boolean): void {
    for (const element of [document.querySelector('#game-root canvas'), this.hud, this.panelLayer, this.dock, this.storyBar]) {
      if (element instanceof HTMLElement) element.inert = open;
    }
    for (const watcher of this.modalWatchers) watcher(open);
  }

  /**
   * 按最新布局摆放界面元素：面板贴着画布的右边（横屏）或下边（竖屏），轻提示落在世界区域的下方。
   * HUD 由 CSS 按横竖屏固定在窗口边缘，这里不动它。
   */
  place(layout: Layout): void {
    this.lastLayout = layout;
    const unit = layout.scale;
    const canvasWidth = layout.width * unit;
    const canvasHeight = layout.height * unit;
    const canvasRight = layout.canvasLeft + canvasWidth;
    const canvasBottom = layout.canvasTop + canvasHeight;
    const worldWidth = layout.world.width * unit;
    const worldHeight = layout.world.height * unit;
    const portrait = layout.mode === 'portrait';
    // 底部操作栏：贴着画布底边、和画布一样宽
    this.dock.style.left = `${layout.canvasLeft}px`;
    this.dock.style.width = `${Math.max(0, canvasWidth)}px`;
    const dockHeight = this.dock.hidden ? 0 : this.dock.offsetHeight;
    this.dock.style.top = `${canvasBottom - dockHeight}px`;
    // 面板不能压住底部操作栏：它的下边缘停在操作栏上面
    const panelBottom = canvasBottom - dockHeight - (dockHeight > 0 ? 8 : 0);
    const style = this.panelLayer.style;
    const hudBox = this.hud.getBoundingClientRect();
    if (!portrait) {
      // HUD 竖着贴在窗口右边；它压住画布的那部分宽度要先扣掉
      const hudOverlap = hudBox.width > 0 ? Math.max(0, canvasRight - Math.max(hudBox.left, layout.canvasLeft)) : 0;
      const width = Math.round(Math.max(240, Math.min(340, canvasWidth * 0.34)));
      style.left = `${canvasRight - hudOverlap - width - 8}px`;
      style.top = `${layout.canvasTop + 8}px`;
      style.height = `${Math.max(0, panelBottom - 8 - (layout.canvasTop + 8))}px`;
      style.width = `${width}px`;
      style.right = 'auto';
      style.bottom = 'auto';
      style.maxHeight = '';
    } else {
      const hudOverlap = hudBox.height > 0 ? Math.max(0, canvasBottom - Math.max(hudBox.top, layout.canvasTop)) : 0;
      style.left = `${layout.canvasLeft + 8}px`;
      style.width = `${Math.max(0, canvasWidth - 16)}px`;
      style.top = 'auto';
      style.right = 'auto';
      style.height = 'auto';
      style.bottom = `calc(100% - ${Math.min(panelBottom, canvasBottom - hudOverlap) - (hudOverlap > 0 ? 8 : 0)}px)`;
      style.maxHeight = `${Math.max(120, Math.round(canvasHeight * 0.46))}px`;
    }
    // 故事提示条：横贯画布顶边的一整条，世界区域从它下面开始（所以它不依赖 world，不会自己挤自己）；
    // 里面的圆角条靠左，最宽到世界区域的右边界，不会伸到面板底下
    this.storyBar.style.left = `${layout.canvasLeft}px`;
    this.storyBar.style.top = `${layout.canvasTop}px`;
    this.storyBar.style.width = `${Math.max(0, canvasWidth)}px`;
    this.storyPill.style.maxWidth = `${Math.max(120, worldWidth - 16)}px`;
    this.toastElement.style.left = `${layout.canvasLeft + layout.world.x * unit}px`;
    this.toastElement.style.width = `${Math.max(0, worldWidth)}px`;
    this.toastElement.style.top = `${layout.canvasTop + layout.world.y * unit + Math.max(0, worldHeight - 96)}px`;
  }
}
