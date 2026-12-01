/**
 * 角色状态的默认值与整理。
 * 新建角色、读取存档、导入备份都经过这里：缺的字段补默认值，不认识的物品 ID 不写进造型而是记下来。
 * 这里的每个读取都是防御性的：存档里任何一个字段缺失或类型不对，都不会让游戏打不开。
 */
import type { ContentCatalog } from '../content/catalog';
import { cleanText } from '../errors';
import { canPlace, findFreeSpot, normalizeRotation } from '../room/rules';
import { isTier, OUTCOMES, type Outcome, type Tier } from './base';
import { DEFAULT_THEME, PET_NAME_MAX, cleanNickname, normalizeLook, type Look } from './look';
import { defaultSettings, sanitizeSettings } from './settings';
import { autoStartStories } from '../story/engine';
import type {
  CharacterState,
  FurnitureInstance,
  PetRecord,
  PlacedFurniture,
  Progress,
  QuestState,
  RoomState,
  SkillAttempt,
  SkillStats,
  StoryState,
} from './state';
import type { ChallengeInstance } from '../tasks/challenge';

/** 关闭的委托最多留这么多份；再早的会被裁剪 */
export const CLOSED_CHALLENGE_LIMIT = 24;

export function newSkillStats(): SkillStats {
  return { tier: 1, unlocked: 1, current: [], recent: [], cooldown: 0, counts: { independent: 0, hinted: 0, skipped: 0 }, lastAt: 0 };
}

/** 新家自带的免费基础家具（永远保留，不消耗金币） */
export const STARTER_FURNITURE = ['bed', 'table', 'rug', 'lamp'] as const;

/** 新家自带家具的初始摆位（格子坐标，房间蓝图见 domain/room/rules.ts） */
const STARTER_PLACEMENT: { furnitureId: string; x: number; y: number }[] = [
  { furnitureId: 'bed', x: 1, y: 4 },
  { furnitureId: 'table', x: 8, y: 5 },
  { furnitureId: 'rug', x: 4, y: 5 },
  { furnitureId: 'lamp', x: 10, y: 3 },
];

export interface NewCharacterInput {
  id: string;
  nickname: unknown;
  look: Partial<Look> | null;
  themeId?: unknown;
  pet: { kind: unknown; name: unknown };
}

export function newPet(kind: unknown, name: unknown, catalog: ContentCatalog): PetRecord {
  const def = (typeof kind === 'string' ? catalog.pets.get(kind) : undefined) ?? catalog.pets.get('cat') ?? [...catalog.pets.values()][0];
  if (!def) throw new Error('CONTENT_NO_PETS');
  const noneAccessory = catalog.itemsBySlot.get('petAcc')?.find((item) => item.none)?.id;
  return {
    kind: def.id,
    name: cleanText(name, PET_NAME_MAX) || def.defaultName,
    accessory: noneAccessory ?? '',
    affinity: 0,
    firstActions: [],
    favoriteFound: false,
    sleeping: false,
    mood: 80,
  };
}

/** 新建一个角色。只认内容里存在的物品；传进来的造型不合法的部分会被换回默认值。 */
export function createCharacterState(input: NewCharacterInput, catalog: ContentCatalog, now: number): CharacterState {
  const { look, unknownIds } = normalizeLook(input.look, catalog);
  const requestedTheme = typeof input.themeId === 'string' ? catalog.themes.get(input.themeId) : undefined;
  const pickedTheme = requestedTheme && requestedTheme.price === 0 ? requestedTheme.id : DEFAULT_THEME;

  const furniture: RoomState['furniture'] = [];
  const owned: FurnitureInstance[] = [];
  for (const entry of STARTER_PLACEMENT) {
    const def = catalog.furniture.get(entry.furnitureId);
    if (!def) continue;
    const instanceId = `f_${def.id}`;
    furniture.push({ instanceId, furnitureId: def.id, x: entry.x, y: entry.y, rotation: 0 });
    owned.push({ instanceId, furnitureId: def.id });
  }
  // 自带家具的默认摆位在当前的蓝图里放不下时，挪到第一个空位
  for (const item of furniture) {
    const def = catalog.furniture.get(item.furnitureId)!;
    if (!canPlace(catalog.furniture, furniture, def, item.x, item.y, item.rotation, item.instanceId)) {
      const spot = findFreeSpot(catalog.furniture, furniture.filter((other) => other !== item), def);
      if (spot) {
        item.x = spot.x;
        item.y = spot.y;
        item.rotation = spot.rotation;
      }
    }
  }

  const firstStory = catalog.raw.stories.stories.find((story) => !story.prereq.anyStories?.length && !story.prereq.allStories?.length);
  const quests: QuestState = {
    stories: firstStory ? { [firstStory.id]: { status: 'active', stepIndex: 0, count: 0 } } : {},
    wishes: [],
  };
  return {
    profile: { id: input.id, nickname: cleanNickname(input.nickname), createdAt: now, look, themeId: pickedTheme },
    inventory: {
      coins: catalog.economy.startCoins,
      stars: 0,
      ownedItems: catalog.raw.items.items.filter((item) => item.price === 0).map((item) => item.id),
      ownedThemes: [pickedTheme],
      furniture: owned,
      recipes: catalog.raw.recipes.recipes.filter((recipe) => recipe.known).map((recipe) => recipe.id),
    },
    progress: {
      townXP: 0,
      professionXP: {},
      unlockedScenes: [],
      claimed: [],
      stickers: [],
      metrics: {},
      challengeSequence: 0,
      closedThrough: 0,
      closedAfter: [],
      purchases: [],
      playMs: 0,
      unknownItemIds: unknownIds,
    },
    settings: defaultSettings(catalog.economy.restDefaultMinutes),
    learning: {},
    room: { themeId: pickedTheme, furniture },
    pet: newPet(input.pet.kind, input.pet.name, catalog),
    quests,
    challenges: { active: null, closed: [] },
  };
}

// ───────────────────────── 读取存档时的整理 ─────────────────────────

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
function rec(value: unknown): Record<string, unknown> {
  return isRecord(value) ? value : {};
}
function list(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}
function toInt(value: unknown, fallback = 0): number {
  return typeof value === 'number' && Number.isInteger(value) ? value : fallback;
}
function toStrList(value: unknown): string[] {
  return list(value).filter((entry): entry is string => typeof entry === 'string');
}
function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}
function unique<T>(values: readonly T[]): T[] {
  return [...new Set(values)];
}

function toAttempt(value: unknown): SkillAttempt | null {
  if (!isRecord(value) || !OUTCOMES.includes(value.outcome as Outcome) || typeof value.fingerprint !== 'string') return null;
  return { outcome: value.outcome as Outcome, fingerprint: value.fingerprint, at: toInt(value.at) };
}

function toChallenge(value: unknown, catalog: ContentCatalog): ChallengeInstance | null {
  if (!isRecord(value)) return null;
  if (typeof value.id !== 'string' || !value.id) return null;
  if (typeof value.templateId !== 'string' || !catalog.challenges.has(value.templateId)) return null;
  if (!isTier(value.tier) || !isRecord(value.quote) || !Array.isArray(value.goals) || !Array.isArray(value.steps)) return null;
  if (value.goals.length !== value.steps.length || value.goals.length === 0) return null;
  if (value.status !== 'active' && value.status !== 'completed' && value.status !== 'cancelled') return null;
  if (!Number.isInteger(value.sequence) || (value.sequence as number) < 1) return null;
  return value as unknown as ChallengeInstance;
}

/** 委托实例在结构上是否完整（导入备份时也会用） */
export function looksLikeChallenge(value: unknown, catalog: ContentCatalog): value is ChallengeInstance {
  return toChallenge(value, catalog) !== null;
}

/**
 * 把读出来的记录整理成完整、合法的角色状态。以「新建角色的默认值」为底，再把存档里有的内容盖上去。
 * 以后新增字段只需要在默认值里加，旧存档不会打不开。
 */
export function normalizeCharacterState(raw: Partial<CharacterState> | null | undefined, catalog: ContentCatalog): CharacterState {
  const src = (raw ?? {}) as unknown as Record<string, unknown>;
  const profile = rec(src.profile);
  const petIn = rec(src.pet);
  const base = createCharacterState(
    {
      id: typeof profile.id === 'string' ? profile.id : '',
      nickname: profile.nickname,
      look: (profile.look as Partial<Look> | null | undefined) ?? null,
      themeId: profile.themeId,
      pet: { kind: petIn.kind, name: petIn.name },
    },
    catalog,
    toInt(profile.createdAt),
  );
  const inv = rec(src.inventory);
  const prog = rec(src.progress);
  const set = rec(src.settings);
  const learn = rec(src.learning);
  const room = rec(src.room);
  const quest = rec(src.quests);
  const chall = rec(src.challenges);

  // ── 背包：不认识的物品记到兼容记录里 ──
  const unknown = new Set<string>(toStrList(prog.unknownItemIds));
  const ownedItems = new Set(base.inventory.ownedItems);
  for (const id of toStrList(inv.ownedItems)) {
    if (catalog.items.has(id)) ownedItems.add(id);
    else unknown.add(id);
  }
  const furniture: FurnitureInstance[] = [...base.inventory.furniture];
  const instanceIds = new Set(furniture.map((entry) => entry.instanceId));
  const addInstance = (instanceId: string, furnitureId: string): void => {
    if (!instanceId || instanceIds.has(instanceId)) return;
    furniture.push({ instanceId, furnitureId });
    instanceIds.add(instanceId);
  };
  for (const entry of list(inv.furniture)) {
    if (!isRecord(entry)) continue;
    if (typeof entry.furnitureId !== 'string' || !catalog.furniture.has(entry.furnitureId)) continue;
    if (typeof entry.instanceId === 'string') addInstance(entry.instanceId, entry.furnitureId);
  }

  // ── 房间：摆着的家具必须存在；放不下的挪到空位，实在放不下就收回仓库 ──
  const defs = catalog.furniture;
  const placed: PlacedFurniture[] = [];
  const seenInstances = new Set<string>();
  list(room.furniture).forEach((entry, index) => {
    if (!isRecord(entry) || typeof entry.furnitureId !== 'string') return;
    const def = defs.get(entry.furnitureId);
    if (!def) return;
    const instanceId = typeof entry.instanceId === 'string' && entry.instanceId ? entry.instanceId : `f_restore_${index}`;
    if (seenInstances.has(instanceId)) return;
    seenInstances.add(instanceId);
    placed.push({
      instanceId,
      furnitureId: def.id,
      x: toInt(entry.x),
      y: toInt(entry.y),
      rotation: normalizeRotation(def, toInt(entry.rotation)),
    });
    addInstance(instanceId, def.id);
  });
  // 按摆放顺序逐件确认，只和「已经确认保留的」比较：先来的留在原地；
  // 和它重叠或放不下的挪到第一个空位，实在放不下的收回仓库（东西还在背包里）。
  const kept: PlacedFurniture[] = [];
  for (const item of placed) {
    const def = defs.get(item.furnitureId)!;
    if (canPlace(defs, kept, def, item.x, item.y, item.rotation)) {
      kept.push(item);
      continue;
    }
    const spot = findFreeSpot(defs, kept, def);
    if (spot) kept.push({ ...item, x: spot.x, y: spot.y, rotation: spot.rotation });
  }
  const roomTheme = typeof room.themeId === 'string' ? catalog.themes.get(room.themeId) : undefined;
  const themeId = roomTheme ? roomTheme.id : base.room.themeId;
  const ownedThemes = unique([themeId, ...toStrList(inv.ownedThemes).filter((id) => catalog.themes.has(id))]);
  const { look, unknownIds: unknownLook } = normalizeLook((profile.look as Partial<Look> | null | undefined) ?? null, catalog);
  for (const id of unknownLook) unknown.add(id);

  // ── 设置：逐项核对取值（和家长中心修改设置用的是同一个函数） ──
  const settings = sanitizeSettings(base.settings, set, catalog);

  // ── 学习：只保留内容里还有的技能族，档位不超过内容和已开放的档 ──
  const learning: Record<string, SkillStats> = {};
  for (const [id, value] of Object.entries(learn)) {
    const family = catalog.families.get(id);
    if (!family || !isRecord(value)) continue;
    const unlocked = clamp(isTier(value.unlocked) ? value.unlocked : 1, 1, family.maxImplementedTier) as Tier;
    const tier = clamp(isTier(value.tier) ? value.tier : unlocked, 1, unlocked) as Tier;
    const counts = rec(value.counts);
    learning[id] = {
      tier,
      unlocked,
      current: list(value.current).map(toAttempt).filter((entry): entry is SkillAttempt => entry !== null).slice(-8),
      recent: list(value.recent).map(toAttempt).filter((entry): entry is SkillAttempt => entry !== null).slice(-5),
      cooldown: clamp(toInt(value.cooldown), 0, 3),
      counts: {
        independent: Math.max(0, toInt(counts.independent)),
        hinted: Math.max(0, toInt(counts.hinted)),
        skipped: Math.max(0, toInt(counts.skipped)),
      },
      lastAt: toInt(value.lastAt),
    };
  }

  // ── 进度 ──
  const professionXP: Record<string, number> = {};
  for (const [id, xp] of Object.entries(rec(prog.professionXP))) {
    if (catalog.professions.has(id) && typeof xp === 'number' && xp >= 0) professionXP[id] = Math.floor(xp);
  }
  const metrics: Record<string, number> = {};
  for (const [key, value] of Object.entries(rec(prog.metrics))) {
    if (typeof value === 'number' && value >= 0) metrics[key] = Math.floor(value);
  }
  const sequence = Math.max(0, toInt(prog.challengeSequence));
  const closedThrough = clamp(toInt(prog.closedThrough), 0, sequence);
  const closedAfter = unique(
    toStrList(prog.closedAfter)
      .map(Number)
      .filter((value) => Number.isInteger(value) && value > closedThrough && value <= sequence),
  ).sort((a, b) => a - b);
  const progress: Progress = {
    townXP: Math.max(0, toInt(prog.townXP)),
    professionXP,
    unlockedScenes: unique(toStrList(prog.unlockedScenes)),
    claimed: unique(toStrList(prog.claimed)),
    stickers: unique(toStrList(prog.stickers).filter((id) => catalog.stickers.has(id))),
    metrics,
    challengeSequence: sequence,
    closedThrough,
    closedAfter,
    purchases: list(prog.purchases)
      .filter(
        (entry): entry is { requestId: string; itemId: string; at: number } =>
          isRecord(entry) && typeof entry.requestId === 'string' && typeof entry.itemId === 'string',
      )
      .map((entry) => ({ requestId: entry.requestId, itemId: entry.itemId, at: toInt(entry.at) }))
      .slice(-64),
    playMs: Math.max(0, toInt(prog.playMs)),
    unknownItemIds: [...unknown],
  };

  // ── 故事和愿望单 ──
  const stories: Record<string, StoryState> = { ...base.quests.stories };
  for (const [id, value] of Object.entries(rec(quest.stories))) {
    const def = catalog.stories.get(id);
    if (!def || !isRecord(value)) continue;
    const status: StoryState['status'] =
      value.status === 'done' || value.status === 'skipped' || value.status === 'closed' ? value.status : 'active';
    stories[id] = { status, stepIndex: clamp(toInt(value.stepIndex), 0, def.steps.length), count: Math.max(0, toInt(value.count)) };
  }
  // 愿望单里可以放衣物、家具和房间主题
  const wishes = unique(
    toStrList(quest.wishes).filter((id) => catalog.items.has(id) || defs.has(id) || catalog.themes.has(id)),
  ).slice(0, catalog.economy.maxActiveWishes);

  // ── 委托 ──
  const active = toChallenge(chall.active, catalog);
  const closed = list(chall.closed)
    .map((entry) => toChallenge(entry, catalog))
    .filter((entry): entry is ChallengeInstance => entry !== null && entry.status !== 'active')
    .slice(-CLOSED_CHALLENGE_LIMIT);

  // ── 伙伴 ──
  const petDef = typeof petIn.kind === 'string' ? catalog.pets.get(petIn.kind) : undefined;
  const pet: PetRecord = petDef ? { ...newPet(petDef.id, petIn.name, catalog) } : base.pet;
  if (petDef) {
    pet.affinity = Math.max(0, toInt(petIn.affinity));
    pet.firstActions = unique(toStrList(petIn.firstActions)).filter((action) => petDef.actions.includes(action));
    pet.favoriteFound = petIn.favoriteFound === true;
    pet.sleeping = petIn.sleeping === true;
    pet.mood = clamp(toInt(petIn.mood, 80), 0, 100);
    if (typeof petIn.accessory === 'string' && catalog.items.get(petIn.accessory)?.slot === 'petAcc') pet.accessory = petIn.accessory;
  }

  // 内容更新后新增的故事，如果前置已经满足，读档时就自动接上
  return autoStartStories(
    {
      profile: { ...base.profile, nickname: cleanNickname(profile.nickname), look, themeId: pickedThemeOf(profile, catalog) },
      inventory: {
        coins: Math.max(0, toInt(inv.coins, base.inventory.coins)),
        stars: Math.max(0, toInt(inv.stars)),
        ownedItems: [...ownedItems],
        ownedThemes,
        furniture,
        recipes: unique(toStrList(inv.recipes).filter((id) => catalog.recipes.has(id))),
      },
      progress,
      settings,
      learning,
      room: { themeId, furniture: kept },
      pet,
      quests: { stories, wishes },
      challenges: { active: active && active.status === 'active' ? active : null, closed },
    },
    catalog,
  );
}

function pickedThemeOf(profile: Record<string, unknown>, catalog: ContentCatalog): string {
  return typeof profile.themeId === 'string' && catalog.themes.has(profile.themeId) ? profile.themeId : DEFAULT_THEME;
}
