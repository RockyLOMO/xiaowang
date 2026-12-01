import Phaser from 'phaser';
import { SERVICES_KEY, type AppServices } from '../../app/services';
import { SCENE_KEY } from '../SceneRegistry';

export interface LoadResult {
  ok: boolean;
  /** 加载失败的包 */
  failed: string[];
}

export interface LoaderTask {
  packs: readonly string[];
  resolve: (result: LoadResult) => void;
}

/**
 * 加载场景：和当前场景并行启动，自己不画任何东西（docs/9 §11.2）。
 * 加载期间原来的场景保持可见；失败时由界面提供重试，不改变原来的场景。
 */
export class LoaderScene extends Phaser.Scene {
  private task: LoaderTask | null = null;

  constructor() {
    super(SCENE_KEY.Loader);
  }

  init(data: LoaderTask): void {
    this.task = data;
  }

  preload(): void {
    const task = this.task;
    const services = this.game.registry.get(SERVICES_KEY) as AppServices | undefined;
    if (!task || !services) {
      this.scene.stop();
      return;
    }
    const assets = services.assets;
    const failedFiles: string[] = [];
    // 清单里根本没有的包（内容还没做）：直接算失败，不让场景带着缺失的资源启动
    const missing = assets.missingPacks([...new Set(task.packs)]);
    this.load.on(Phaser.Loader.Events.FILE_LOAD_ERROR, (file: Phaser.Loader.File) => {
      failedFiles.push(file.key);
    });
    this.load.on(Phaser.Loader.Events.PROGRESS, (progress: number) => {
      services.ui.loading.progress(progress);
    });
    let files = 0;
    for (const packId of task.packs) files += assets.enqueue(this.load, packId);
    if (files === 0) {
      // 没有东西要加载：不等加载器，直接收尾
      queueMicrotask(() => this.finish(task, missing, []));
      return;
    }
    this.load.once(Phaser.Loader.Events.COMPLETE, () => this.finish(task, missing, failedFiles));
  }

  private finish(task: LoaderTask, missing: readonly string[], failedFiles: readonly string[]): void {
    if (this.task !== task) return;
    this.task = null;
    const failedPacks = new Set(missing);
    const services = this.game.registry.get(SERVICES_KEY) as AppServices | undefined;
    if (services) {
      const assets = services.assets;
      for (const key of failedFiles) {
        // 图集的文件键是「包名@图集名」，普通图片的键是 assetId
        failedPacks.add(key.includes('@') ? (key.split('@')[0] ?? key) : (assets.packIdOf(key) ?? key));
      }
      for (const packId of task.packs) {
        if (failedPacks.has(packId)) assets.forget(packId);
        else assets.markLoaded(packId);
      }
    }
    this.scene.stop();
    task.resolve({ ok: failedPacks.size === 0, failed: [...failedPacks] });
  }
}
