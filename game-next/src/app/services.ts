/**
 * 应用服务：整个游戏共用的各个对象。Phaser 的 registry 里只放这一份服务引用（不放存档）。
 * 场景通过 game.registry 取到它。
 */
import type { SceneId } from '../domain/model/base';
import type { Result } from '../domain/errors';
import type { AssetRegistry } from '../engine/AssetRegistry';
import type { AudioService } from '../engine/AudioService';
import type { LayoutEngine } from '../engine/layout';
import type { AppRuntime } from './runtime';
import type { DebugPublisher } from './debugSnapshot';
import type { SessionController } from './session';
import type { UiRoot } from '../ui/UiRoot';

export interface AppServices {
  runtime: AppRuntime;
  ui: UiRoot;
  layout: LayoutEngine;
  assets: AssetRegistry;
  audio: AudioService;
  debug: DebugPublisher;
  session: SessionController;
  /** 运行时启动完成（存储、内容都就绪，或者带着错误信息结束） */
  ready: Promise<Result<void>>;
  /** 去某个世界场景：先加载资源，再启动场景 */
  go(scene: SceneId): Promise<boolean>;
  /** 只加载素材包（不切换场景）。失败时给出重试；用户放弃时返回 false */
  preload(packs: readonly string[]): Promise<boolean>;
  /** 当前世界场景的 key；还在启动或加载界面时返回 'Boot' */
  currentScene(): string;
}

export const SERVICES_KEY = 'xw-services';
