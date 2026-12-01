/**
 * 故事引擎（docs/9 §3、§13 的「新手故事」）。
 * 故事是线性的步骤表，步骤种类是白名单；运行时只根据玩家已经做的事推进，不执行 JSON 里的任何脚本。
 * 故事的奖励只发一次；故事里的委托由故事发奖励，委托自己不再发工资。
 */
import type { ContentCatalog } from '../content/catalog';
import type { StoryDef, StoryStep } from '../content/types';
import type { SceneId } from '../model/base';
import type { CharacterState, StoryState } from '../model/state';
import type { DomainEvent } from '../events';
import { addCoins } from '../economy/rewards';

export interface StoryProgress {
  def: StoryDef;
  state: StoryState;
}

/** 这一步要在哪个场景里完成 */
export function storyStepScene(step: StoryStep): SceneId {
  switch (step.type) {
    case 'visit':
    case 'challenge':
      return step.scene;
    case 'buy':
      return 'shop';
    default:
      return 'home';
  }
}

function passed(status: StoryState['status'] | undefined): boolean {
  // 走完或玩家跳过都算「经过了」：跳过不发奖励，但后续故事照样可接。
  // 被分支选择关掉的（closed）不算：那只是说明玩家选了另一条，另一条还没做完。
  return status === 'done' || status === 'skipped';
}

function prereqMet(stories: Record<string, StoryState>, def: StoryDef): boolean {
  const all = def.prereq.allStories ?? [];
  const any = def.prereq.anyStories ?? [];
  if (!all.every((id) => passed(stories[id]?.status))) return false;
  return any.length === 0 || any.some((id) => passed(stories[id]?.status));
}

/** 未完成的故事里，选择分支还没选的选项指向的故事。它们要等玩家来选，不自动开始。 */
function pendingChoiceTargets(stories: Record<string, StoryState>, catalog: ContentCatalog): Set<string> {
  const targets = new Set<string>();
  for (const [id, story] of Object.entries(stories)) {
    const def = catalog.stories.get(id);
    const step = def?.steps[story.stepIndex];
    if (story.status === 'active' && step?.type === 'choice') {
      for (const option of step.options) targets.add(option.story);
    }
  }
  return targets;
}

function setStories(state: CharacterState, stories: Record<string, StoryState>): CharacterState {
  return { ...state, quests: { ...state.quests, stories } };
}

/** 同一个互斥组里的其它故事（二选一的另一条分支） */
function siblingsOf(catalog: ContentCatalog, def: StoryDef): StoryDef[] {
  if (def.exclusiveGroup === undefined) return [];
  return catalog.raw.stories.stories.filter((other) => other.exclusiveGroup === def.exclusiveGroup && other.id !== def.id);
}

/** 把前置条件已经满足、还没开始过的故事自动设为进行中 */
export function autoStartStories(state: CharacterState, catalog: ContentCatalog): CharacterState {
  const stories = state.quests.stories;
  const waiting = pendingChoiceTargets(stories, catalog);
  const next: Record<string, StoryState> = { ...stories };
  let changed = false;
  for (const def of catalog.raw.stories.stories) {
    if (next[def.id] || waiting.has(def.id) || !prereqMet(next, def)) continue;
    next[def.id] = { status: 'active', stepIndex: 0, count: 0 };
    changed = true;
  }
  return changed ? setStories(state, next) : state;
}

/** 现在正在进行的故事，按内容里的先后顺序 */
export function activeStories(state: CharacterState, catalog: ContentCatalog): StoryProgress[] {
  const out: StoryProgress[] = [];
  for (const def of catalog.raw.stories.stories) {
    const story = state.quests.stories[def.id];
    if (story?.status === 'active') out.push({ def, state: story });
  }
  return out;
}

/** 故事完成：发一次奖励、解锁场景、关闭同组的其它分支 */
function completeStory(state: CharacterState, def: StoryDef, catalog: ContentCatalog, events: DomainEvent[]): CharacterState {
  let next = state;
  const key = `story:${def.id}`;
  const reward = def.reward;
  // 稳定 key 保证同一段故事永远只发一次奖励，哪怕这条路径被重复触发
  if (!next.progress.claimed.includes(key)) {
    next = {
      ...next,
      inventory: addCoins(next.inventory, reward.coins, reward.stars),
      progress: {
        ...next.progress,
        townXP: next.progress.townXP + reward.townXP,
        claimed: [...next.progress.claimed, key],
        stickers: reward.sticker !== undefined && !next.progress.stickers.includes(reward.sticker) ? [...next.progress.stickers, reward.sticker] : next.progress.stickers,
        unlockedScenes: reward.unlock ? [...new Set([...next.progress.unlockedScenes, ...reward.unlock])] : next.progress.unlockedScenes,
      },
    };
    events.push({ type: 'StoryDone', storyId: def.id, title: def.title, coins: reward.coins, stars: reward.stars, sticker: reward.sticker });
  }
  const stories: Record<string, StoryState> = {
    ...next.quests.stories,
    [def.id]: { status: 'done', stepIndex: def.steps.length, count: 0 },
  };
  // 二选一的分支：走完一条，另一条关闭（不管它之前有没有开始过）
  for (const other of siblingsOf(catalog, def)) {
    if (stories[other.id]?.status !== 'done') stories[other.id] = { status: 'closed', stepIndex: stories[other.id]?.stepIndex ?? 0, count: 0 };
  }
  return autoStartStories(setStories(next, stories), catalog);
}

/**
 * 玩家主动跳过一段故事。不发奖励；场景解锁照样生效（解锁是进度门槛，不是奖励，
 * 否则跳过之后精品店永远打不开）。如果同组的另一条分支是被选择关掉的，现在重新可以接；
 * 如果那条分支是玩家自己跳过的，就不再翻出来。
 */
export function skipStory(state: CharacterState, def: StoryDef, catalog: ContentCatalog, events: DomainEvent[]): CharacterState {
  const current = state.quests.stories[def.id];
  if (!current || current.status !== 'active') return state;
  let next = state;
  const unlock = def.reward.unlock ?? [];
  if (unlock.length > 0) {
    next = { ...next, progress: { ...next.progress, unlockedScenes: [...new Set([...next.progress.unlockedScenes, ...unlock])] } };
  }
  const stories: Record<string, StoryState> = { ...next.quests.stories, [def.id]: { status: 'skipped', stepIndex: current.stepIndex, count: 0 } };
  for (const other of siblingsOf(catalog, def)) {
    if (stories[other.id]?.status === 'closed') stories[other.id] = { status: 'active', stepIndex: 0, count: 0 };
  }
  events.push({ type: 'StorySkipped', storyId: def.id });
  return autoStartStories(setStories(next, stories), catalog);
}

/**
 * 推进所有「当前这一步满足 matches 的」进行中的故事。
 * place、pet 这类要重复几次的步骤，每满足一次累加，够数才前进。
 * onlyStoryId 给出时只推进这一段故事（例如某份委托只属于它）。
 */
export function advanceStories(
  state: CharacterState,
  catalog: ContentCatalog,
  events: DomainEvent[],
  matches: (step: StoryStep, def: StoryDef) => boolean,
  onlyStoryId?: string,
): CharacterState {
  let next = state;
  for (const { def, state: story } of activeStories(next, catalog)) {
    if (onlyStoryId !== undefined && def.id !== onlyStoryId) continue;
    const step = def.steps[story.stepIndex];
    if (!step || !matches(step, def)) continue;
    const need = step.type === 'place' || step.type === 'pet' ? step.count : 1;
    const count = story.count + 1;
    if (count < need) {
      next = setStories(next, { ...next.quests.stories, [def.id]: { ...story, count } });
      continue;
    }
    const stepIndex = story.stepIndex + 1;
    events.push({ type: 'StoryStep', storyId: def.id, stepIndex });
    next =
      stepIndex >= def.steps.length
        ? completeStory(next, def, catalog, events)
        : setStories(next, { ...next.quests.stories, [def.id]: { status: 'active', stepIndex, count: 0 } });
  }
  return next;
}

/** 在选择分支里选了一项：被选中的故事立刻开始，同组的另一条关闭，当前故事越过这一步（它是最后一步，所以直接完成） */
export function chooseStoryOption(
  state: CharacterState,
  def: StoryDef,
  optionIndex: number,
  catalog: ContentCatalog,
  events: DomainEvent[],
): CharacterState | null {
  const story = state.quests.stories[def.id];
  const step = story && def.steps[story.stepIndex];
  if (!story || story.status !== 'active' || step?.type !== 'choice') return null;
  const option = step.options[optionIndex];
  const chosen = option ? catalog.stories.get(option.story) : undefined;
  if (!option || !chosen) return null;
  const stories: Record<string, StoryState> = { ...state.quests.stories, [chosen.id]: { status: 'active', stepIndex: 0, count: 0 } };
  // 没选的那条分支从此关闭：它可能还没开始过，所以不管之前有没有记录都要写上
  for (const other of siblingsOf(catalog, chosen)) {
    stories[other.id] = { status: 'closed', stepIndex: stories[other.id]?.stepIndex ?? 0, count: 0 };
  }
  events.push({ type: 'StoryChosen', storyId: def.id, option: optionIndex });
  return advanceStories(setStories(state, stories), catalog, events, (candidate) => candidate === step);
}
