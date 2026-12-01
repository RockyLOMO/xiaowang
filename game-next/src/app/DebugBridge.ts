/**
 * 调试桥：把引擎和运行时的只读信息收集成快照，按动画帧合并后发布到 window.__xiaowangDebug。
 * 正式构建里 GameApp 不会创建它（用的是 debugSnapshot.ts 里的空实现），所以这段代码不会进正式包。
 */
import Phaser from 'phaser';
import type { AppRuntime } from './runtime';
import { DEBUG_BRIDGE_ENABLED, publishDebugSnapshot, type DebugChallenge, type DebugChallengeStep, type DebugPointer, type DebugPublisher, type DebugSnapshot } from './debugSnapshot';
import { SceneScope } from '../engine/SceneScope';
import type { LayoutEngine } from '../engine/layout';

export interface DebugBridgeDeps {
  /** 纹理数量和解码后的字节数 */
  textures(): { count: number; bytes: number };
  /** 订阅者总数（运行时事件 + 布局订阅） */
  listeners(): number;
  /** 界面层的根元素（数 DOM 节点用） */
  uiRoot(): HTMLElement;
}

export class DebugBridge implements DebugPublisher {
  private frame = 0;
  private pointer: DebugPointer | null = null;

  constructor(
    private game: Phaser.Game,
    private runtime: AppRuntime,
    private layout: LayoutEngine,
    private deps: DebugBridgeDeps,
  ) {
    if (!DEBUG_BRIDGE_ENABLED) return;
    game.canvas.addEventListener('pointerdown', this.onPointerDown);
    game.events.on('xw-layout', this.requestPublish, this);
    runtime.store.subscribe(() => this.requestPublish());
  }

  private onPointerDown = (event: PointerEvent): void => {
    const box = this.game.canvas.getBoundingClientRect();
    const unit = box.width > 0 ? this.game.scale.width / box.width : 1;
    this.pointer = { x: Math.round((event.clientX - box.left) * unit), y: Math.round((event.clientY - box.top) * unit) };
    this.requestPublish();
  };

  requestPublish = (): void => {
    if (!DEBUG_BRIDGE_ENABLED || this.frame) return;
    this.frame = requestAnimationFrame(() => {
      this.frame = 0;
      publishDebugSnapshot(this.build());
    });
  };

  /** 立刻发布一次，不等动画帧 */
  publishNow(): void {
    if (DEBUG_BRIDGE_ENABLED) publishDebugSnapshot(this.build());
  }

  private build(): DebugSnapshot {
    const active = this.game.scene.getScenes(true);
    let tweens = 0;
    let timers = 0;
    for (const scene of active) {
      // 这两个是 Phaser 内部的数组，这里只用来数个数
      tweens += (scene.tweens as unknown as { tweens: unknown[] }).tweens.length;
      timers += (scene.time as unknown as { _active: unknown[] })._active.length;
    }
    const state = this.runtime.currentState;
    const view = this.runtime.store.get().view;
    const instance = state?.challenges.active ?? null;
    const layout = this.layout.current;
    const textures = this.deps.textures();
    const scenes = active.map((scene) => scene.scene.key);
    // 各个场景登记的「可点东西的位置」：测试按名字找到它们，再像孩子一样真实点击
    const hitAreas: Record<string, { x: number; y: number }> = {};
    for (const scene of active) {
      const areas = (scene as { hitAreas?: ReadonlyMap<string, { x: number; y: number }> }).hitAreas;
      if (!areas) continue;
      for (const [name, point] of areas) hitAreas[name] = { x: point.x, y: point.y };
    }
    const challenge: DebugChallenge | null =
      instance && view?.challenge
        ? {
            id: instance.id,
            templateId: instance.templateId,
            scene: instance.scene,
            storyId: instance.storyId,
            tier: instance.tier,
            ordered: view.challenge.ordered,
            ready: view.challenge.ready,
            steps: instance.goals.map((goal, index): DebugChallengeStep => {
              const base = { goalId: goal.id, kind: goal.kind, status: instance.steps[index]!.status };
              if (goal.kind === 'listenSelect') {
                const hidden = instance.steps[index]!.working;
                return { ...base, candidates: goal.candidates, correct: goal.correct, hidden: Array.isArray(hidden) ? hidden : [] };
              }
              return { ...base, trays: goal.trays.map((tray) => tray.id), prePlaced: goal.prePlaced, targets: goal.targets };
            }),
          }
        : null;
    return {
      phaser: Phaser.VERSION,
      renderer: this.game.renderer.type === Phaser.WEBGL ? 'webgl' : 'canvas',
      scenes,
      scene: scenes.filter((key) => key !== 'Loader').at(-1) ?? 'Boot',
      mode: layout.mode,
      width: this.game.scale.width,
      height: this.game.scale.height,
      world: { x: layout.world.x, y: layout.world.y, width: layout.world.width, height: layout.world.height },
      pointer: this.pointer,
      hitAreas,
      persistent: this.runtime.persistent,
      resources: {
        textures: textures.count,
        textureBytes: textures.bytes,
        tweens,
        timers,
        scopes: SceneScope.aliveCount,
        listeners: this.deps.listeners(),
        domNodes: this.deps.uiRoot().querySelectorAll('*').length,
      },
      character:
        state && view
          ? {
              id: state.profile.id,
              nickname: state.profile.nickname,
              coins: state.inventory.coins,
              stars: state.inventory.stars,
              townLevel: view.town.level,
              challenge: instance?.id ?? null,
              // 穿着的裙子：端到端测试用来确认「刷新后装扮还在」
              dress: state.profile.look.outfit.dress,
              stickers: state.progress.stickers.length,
              playMs: state.progress.playMs,
            }
          : null,
      challenge,
    };
  }
}
