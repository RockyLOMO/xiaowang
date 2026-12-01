/**
 * 解锁规则（docs/9 §8.1）：所有「这里能不能进」的判断都走这里，不在各个场景里各写一份。
 * 已经解锁过的区域不因为新门槛关闭。
 */
import type { ContentCatalog } from '../content/catalog';
import { SCENE_IDS, type SceneId } from '../model/base';
import type { CharacterState } from '../model/state';

/** 场景能不能进：内容里要真的实现了这个场景（没实现的区域不显示成可以进入），故事要求的解锁也要满足 */
export function sceneUnlocked(state: CharacterState, catalog: ContentCatalog, scene: string): scene is SceneId {
  if (!catalog.sceneImplemented(scene)) return false;
  const required = catalog.raw.scenes.scenes.find((entry) => entry.id === scene)?.unlock ?? 'always';
  if (required === 'always') return true;
  return state.progress.unlockedScenes.includes(required);
}

/** 这个版本实现的所有场景及其解锁状态 */
export function sceneList(state: CharacterState, catalog: ContentCatalog): { id: SceneId; unlocked: boolean; name: string }[] {
  return SCENE_IDS.map((id) => ({
    id,
    unlocked: sceneUnlocked(state, catalog, id),
    name: catalog.raw.scenes.scenes.find((scene) => scene.id === id)?.name ?? id,
  }));
}
