/**
 * 宠物的规则（docs/9 §6.4）。基础护理免费；宠物不会因为离线挨饿、病死或扣好感。
 * 重复互动能增进感情，但不发工资，也不能代替有效的学习委托。
 */
import type { ContentCatalog } from '../content/catalog';
import type { CharacterState } from '../model/state';
import type { PetDef } from '../content/types';

/** 每个动作第一次做时的奖励（星星币），之后不再发 */
export const PET_FIRST_ACTION_COINS = 2;
/** 亲密度达到这些值时解锁的动作 */
export const SLEEP_AT_AFFINITY = 2;
export const BRUSH_AT_AFFINITY = 5;

export interface PetActionView {
  id: string;
  en: string;
  unlocked: boolean;
}

export const PET_ACTION_LABELS: Record<string, string> = {
  feed: '喂食',
  pet: '摸摸',
  play: '玩球',
  brush: '梳毛',
  wash: '洗澡',
  sleep: '睡觉',
};

/** 这个伙伴现在能做哪些动作 */
export function petActions(pet: CharacterState['pet'], def: PetDef | undefined, catalog: ContentCatalog): PetActionView[] {
  const known = catalog.raw.scenes.petActions;
  return (def?.actions ?? []).map((id) => ({
    id,
    en: known.find((action) => action.id === id)?.en ?? id,
    unlocked: petActionUnlocked(pet, id),
  }));
}

export function petActionUnlocked(pet: CharacterState['pet'], action: string): boolean {
  switch (action) {
    case 'sleep':
      return pet.affinity >= SLEEP_AT_AFFINITY;
    case 'brush':
      return pet.affinity >= BRUSH_AT_AFFINITY;
    case 'wash':
      return pet.favoriteFound;
    default:
      return true;
  }
}

export function petDefOf(state: CharacterState, catalog: ContentCatalog): PetDef | undefined {
  return catalog.pets.get(state.pet.kind);
}

/** 每个动作第一次做时的稳定 key，记在 progress.claimed 里，保证只发一次 */
export function petFirstActionKey(action: string): string {
  return `pet:first:${action}`;
}
