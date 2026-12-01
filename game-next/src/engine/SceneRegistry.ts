/**
 * 场景登记（docs/9 §11.2）：整页只有一个 Phaser.Game，同一时间只有一个世界场景处于激活状态。
 * Boot 和 Loader 不是世界场景：Boot 只做启动检查，Loader 只负责加载资源、不画任何东西。
 */
import type { SceneId } from '../domain/model/base';

export const SCENE_KEY = {
  Boot: 'Boot',
  Loader: 'Loader',
  Town: 'Town',
  Home: 'Home',
  Salon: 'Salon',
  Bakery: 'Bakery',
  Shop: 'Shop',
} as const;

export type SceneKey = (typeof SCENE_KEY)[keyof typeof SCENE_KEY];

/** 可以进入的世界场景，顺序就是它们在 type 里的顺序 */
export const WORLD_SCENES: readonly SceneId[] = ['town', 'home', 'salon', 'bakery', 'shop'];

const KEY_OF: Record<SceneId, SceneKey> = {
  town: SCENE_KEY.Town,
  home: SCENE_KEY.Home,
  salon: SCENE_KEY.Salon,
  bakery: SCENE_KEY.Bakery,
  shop: SCENE_KEY.Shop,
};

/** 每个世界场景需要先加载的素材包。common 是常驻包：角色、图标、宠物、界面 sprite。 */
export const SCENE_PACKS: Record<SceneId, readonly string[]> = {
  town: ['common', 'town'],
  home: ['common', 'home'],
  salon: ['common'],
  bakery: ['common', 'bakery'],
  shop: ['common'],
};

export function keyForScene(scene: SceneId): SceneKey {
  return KEY_OF[scene];
}

/** 场景 key 对应的世界场景；Boot、Loader 返回 null */
export function sceneForKey(key: string): SceneId | null {
  for (const scene of WORLD_SCENES) {
    if (KEY_OF[scene] === key) return scene;
  }
  return null;
}
