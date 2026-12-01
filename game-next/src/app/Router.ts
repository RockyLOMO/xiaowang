/**
 * 路由（docs/9 §11.2）：去某个世界场景。
 *
 * 顺序是固定的：先加载资源 → 恢复任务实例（SceneEntered）→ 再启动场景。
 * 加载失败时原来的场景原样保留，由加载遮罩提供重试；不会带着缺失的资源启动场景。
 * 同一时间只有一个世界场景处于激活状态。
 */
import Phaser from 'phaser';
import type { SceneId } from '../domain/model/base';
import { keyForScene, SCENE_KEY, SCENE_PACKS } from '../engine/SceneRegistry';
import type { LoadResult, LoaderTask } from '../engine/scenes/LoaderScene';
import type { AppServices } from './services';

/** 场景切换完成后在 game.events 上广播 */
export const SCENE_CHANGE_EVENT = 'xw-scene-change';

export class Router {
  private busy = false;
  private current: string = SCENE_KEY.Boot;

  constructor(
    private game: Phaser.Game,
    private services: () => AppServices,
  ) {}

  /** 当前世界场景的 key；还在启动阶段时是 Boot */
  get scene(): string {
    return this.current;
  }

  async go(target: SceneId): Promise<boolean> {
    const services = this.services();
    if (this.busy) return false;
    const key = keyForScene(target);
    if (this.current === key && this.game.scene.isActive(key)) return true;
    // 场景能不能进由领域规则决定：内容里要真的实现了，故事要求的解锁也要满足
    const unlocked = services.runtime.store.get().view?.scenes.find((scene) => scene.id === target)?.unlocked ?? false;
    if (!unlocked) {
      services.ui.toast('完成新手故事后这里才会开门');
      return false;
    }
    this.busy = true;
    try {
      services.ui.closePanel();
      const missing = SCENE_PACKS[target].filter((pack) => !services.assets.isPackLoaded(pack));
      if (missing.length > 0 && !(await this.preload(missing))) return false;
      // 进场景之前先告诉领域层：故事里的「去某地看看」靠这一步推进
      const entered = await services.runtime.dispatch({ type: 'SceneEntered', scene: target });
      if (!entered.ok) {
        services.ui.toast(entered.message);
        return false;
      }
      const from = this.current;
      this.current = key;
      if (this.game.scene.isActive(from)) this.game.scene.stop(from);
      this.game.scene.start(key);
      // 地址栏带上场景，刷新后回到同一个地方（Hash 路由，任意 hash 都不会 404）
      if (location.hash !== `#/${target}`) history.replaceState(null, '', `#/${target}`);
      this.game.events.emit(SCENE_CHANGE_EVENT);
      services.debug.requestPublish();
      return true;
    } finally {
      this.busy = false;
    }
  }

  /** 确保这些包已经加载；失败时留在原场景等用户重试。用户放弃时返回 false */
  async preload(packs: readonly string[]): Promise<boolean> {
    const services = this.services();
    const missing = packs.filter((pack) => !services.assets.isPackLoaded(pack) && services.assets.hasPack(pack));
    // 清单里没有的包当作加载失败，让调用方决定怎么办
    if (packs.some((pack) => !services.assets.hasPack(pack))) return false;
    if (missing.length === 0) return true;
    services.ui.loading.show();
    try {
      for (;;) {
        const result = await this.load(missing);
        if (result.ok) return true;
        services.debug.requestPublish();
        const retry = await new Promise<boolean>((resolve) => services.ui.loading.fail(result.failed, () => resolve(true), () => resolve(false)));
        if (!retry) return false;
        services.ui.loading.show();
      }
    } finally {
      services.ui.loading.hide();
    }
  }

  private load(packs: readonly string[]): Promise<LoadResult> {
    return new Promise((resolve) => {
      // SceneManager.start 只是把「启动这个场景」排进队列，不会停掉别的场景：Loader 和当前场景并行运行
      this.game.scene.start(SCENE_KEY.Loader, { packs, resolve } satisfies LoaderTask);
    });
  }
}
