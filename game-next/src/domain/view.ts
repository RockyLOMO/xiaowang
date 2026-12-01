/**
 * 给界面看的只读模型。全部由角色状态推导，不单独保存。
 * 听选题的视图里没有正确答案；答案只在领域层的冻结目标里，由命令处理对照。
 */
import type { ContentCatalog } from './content/catalog';
import type { StoryStep } from './content/types';
import type { Outcome, SceneId, Subject, Tier } from './model/base';
import type { Look, Slot } from './model/look';
import type { CharacterState, PlacedFurniture, Settings } from './model/state';
import type { ChallengeInstance, RewardQuote, StepStatus } from './tasks/challenge';
import { buildOffers, skillGate, type Offer } from './learning/scope';
import { petActions, type PetActionView } from './pet/rules';
import { levelFromXP, type LevelView } from './progression/levels';
import { sceneList } from './progression/unlocks';
import { sortForRender } from './room/rules';
import { activeStories, storyStepScene } from './story/engine';
import { normalizeCountWorking, type CountWorking } from './tasks/activities';

export interface StepProgress {
  status: StepStatus;
  outcome: Outcome | null;
  wrongAttempts: number;
  hintLevel: number;
  /** 是否已经看过中文意思（实质提示） */
  revealed: boolean;
}

export interface ListenSelectView extends StepProgress {
  kind: 'listenSelect';
  id: string;
  skillIds: string[];
  tier: Tier;
  /** 英文指令原文 */
  text: string;
  zh: string;
  slot: Slot;
  candidates: string[];
  /** 提示时划掉的错误选项 */
  hidden: string[];
  words: string[];
}

export interface CountObjectsView extends StepProgress {
  kind: 'countObjects';
  id: string;
  skillIds: string[];
  tier: Tier;
  text: string;
  zh: string;
  trays: { id: string; capacity: number }[];
  prePlaced: { tray: string; item: string; count: number }[];
  targets: { tray: string; item: string; count: number }[];
  working: CountWorking;
  words: string[];
}

export type GoalView = ListenSelectView | CountObjectsView;

export interface ChallengeView {
  id: string;
  sequence: number;
  templateId: string;
  scene: SceneId;
  npc: string;
  title: string;
  label: string;
  tier: Tier;
  quote: RewardQuote;
  /** 是否必须按顺序做 */
  ordered: boolean;
  steps: GoalView[];
  /** 所有步骤都做完或跳过了，可以交付 */
  ready: boolean;
  /** 现在轮到哪一步；有序的委托才有意义 */
  current: number;
}

export interface StoryView {
  id: string;
  title: string;
  summary: string;
  /** 讲这段故事的居民 */
  npc: string;
  stepIndex: number;
  total: number;
  step: StoryStep;
  text: string;
  scene: SceneId;
  /** 当前步骤已经做了几次 / 一共要几次 */
  count: number;
  need: number;
}

export interface ProfessionView {
  id: string;
  label: string;
  scene: SceneId;
  level: number;
  xp: number;
  xpToNext: number | null;
}

export interface SkillView {
  id: string;
  label: string;
  subject: Subject;
  /** 推荐档 */
  tier: Tier;
  /** 已开放的档（不超过家长上限） */
  unlocked: Tier;
  ceiling: Tier;
  allowed: boolean;
  counts: Record<Outcome, number>;
}

export interface CharacterView {
  id: string;
  nickname: string;
  createdAt: number;
  look: Look;
  coins: number;
  stars: number;
  stickers: string[];
  town: LevelView;
  professions: ProfessionView[];
  scenes: { id: SceneId; unlocked: boolean; name: string }[];
  ownedItems: string[];
  ownedThemes: string[];
  /** 小屋里摆着的家具，已经按绘制顺序排好 */
  room: { themeId: string; furniture: PlacedFurniture[] };
  /** 拥有但没摆出来的家具 */
  storage: { instanceId: string; furnitureId: string }[];
  pet: { kind: string; name: string; accessory: string; affinity: number; sleeping: boolean; actions: PetActionView[] };
  settings: Settings;
  wishes: string[];
  stories: StoryView[];
  challenge: ChallengeView | null;
  skills: SkillView[];
}

const ZERO_COUNTS: Record<Outcome, number> = { independent: 0, hinted: 0, skipped: 0 };

export function challengeView(instance: ChallengeInstance, catalog: ContentCatalog): ChallengeView {
  const template = catalog.challenges.get(instance.templateId);
  const steps: GoalView[] = instance.goals.map((goal, index) => {
    const step = instance.steps[index];
    const progress: StepProgress = { status: step.status, outcome: step.outcome, wrongAttempts: step.wrongAttempts, hintLevel: step.hintLevel, revealed: step.revealed };
    if (goal.kind === 'listenSelect') {
      const hidden = Array.isArray(step.working) ? (step.working as unknown[]).filter((entry): entry is string => typeof entry === 'string') : [];
      // 注意：这里刻意不带上 correct
      return { kind: 'listenSelect', id: goal.id, skillIds: goal.skillIds, tier: goal.tier, text: goal.prompt.text, zh: goal.prompt.zh, slot: goal.slot, candidates: goal.candidates, hidden, words: goal.words, ...progress };
    }
    return {
      kind: 'countObjects',
      id: goal.id,
      skillIds: goal.skillIds,
      tier: goal.tier,
      text: goal.prompt.text,
      zh: goal.prompt.zh,
      trays: goal.trays,
      prePlaced: goal.prePlaced,
      targets: goal.targets,
      working: normalizeCountWorking(goal, step.working),
      words: goal.words,
      ...progress,
    };
  });
  const current = steps.findIndex((step) => step.status === 'active');
  return {
    id: instance.id,
    sequence: instance.sequence,
    templateId: instance.templateId,
    scene: instance.scene,
    npc: instance.npc,
    title: template?.title ?? instance.templateId,
    label: template?.label ?? '',
    tier: instance.tier,
    quote: instance.quote,
    ordered: template?.ordered === true,
    steps,
    ready: current < 0,
    current: Math.max(0, current),
  };
}

export function buildCharacterView(state: CharacterState, catalog: ContentCatalog): CharacterView {
  const { progress } = state;
  const placedIds = new Set(state.room.furniture.map((entry) => entry.instanceId));
  return {
    id: state.profile.id,
    nickname: state.profile.nickname,
    createdAt: state.profile.createdAt,
    look: state.profile.look,
    coins: state.inventory.coins,
    stars: state.inventory.stars,
    stickers: [...progress.stickers],
    town: levelFromXP(progress.townXP, catalog.economy.townLevel),
    professions: catalog.raw.professions.professions.map((def) => ({
      id: def.id,
      label: def.label,
      scene: def.scene,
      ...levelFromXP(progress.professionXP[def.id] ?? 0, catalog.economy.professionLevel),
    })),
    scenes: sceneList(state, catalog),
    ownedItems: [...state.inventory.ownedItems],
    ownedThemes: [...state.inventory.ownedThemes],
    room: { themeId: state.room.themeId, furniture: sortForRender(catalog.furniture, state.room.furniture) },
    storage: state.inventory.furniture.filter((entry) => !placedIds.has(entry.instanceId)),
    pet: { kind: state.pet.kind, name: state.pet.name, accessory: state.pet.accessory, affinity: state.pet.affinity, sleeping: state.pet.sleeping, actions: petActions(state.pet, catalog.pets.get(state.pet.kind), catalog) },
    settings: state.settings,
    wishes: [...state.quests.wishes],
    stories: activeStories(state, catalog).map(({ def, state: story }) => {
      const step = def.steps[story.stepIndex]!;
      return {
        id: def.id,
        title: def.title,
        summary: def.summary,
        npc: def.npc,
        stepIndex: story.stepIndex,
        total: def.steps.length,
        step,
        text: def.stepTexts[story.stepIndex] ?? '',
        scene: storyStepScene(step),
        count: story.count,
        need: step.type === 'place' || step.type === 'pet' ? step.count : 1,
      };
    }),
    challenge: state.challenges.active ? challengeView(state.challenges.active, catalog) : null,
    skills: catalog.raw.learning.families.map((family) => {
      const gate = skillGate(catalog, state.settings, family.id);
      const stats = state.learning[family.id];
      return {
        id: family.id,
        label: family.label,
        subject: family.subject,
        tier: stats?.tier ?? 1,
        unlocked: Math.min(stats?.unlocked ?? 1, gate.ceiling) as Tier,
        ceiling: gate.ceiling,
        allowed: gate.allowed,
        counts: stats?.counts ?? ZERO_COUNTS,
      };
    }),
  };
}

/** 各个场景现在能接的委托（带推荐权重），心愿板用 */
export function offersForScenes(state: CharacterState, catalog: ContentCatalog, now: number): Record<SceneId, Offer[]> {
  const out = {} as Record<SceneId, Offer[]>;
  for (const scene of ['town', 'home', 'salon', 'bakery', 'shop'] as const) out[scene] = buildOffers(state, catalog, scene, now);
  return out;
}
