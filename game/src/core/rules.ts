/**
 * 规则核心入口：所有会改变存档的动作都从这里进入，场景不能自己改金币或发奖励。
 * applyAction 是同步纯函数——存储层在同一个事务里调用它，成功才落盘，抛错整体回滚。
 */
import { SYSTEM_VOICE, type Content } from './content';
import type { FlowerId, MathTemplateId, Outcome, PlantStage, Tier } from './types';
import type {
  Action,
  Appearance,
  GameEvent,
  Look,
  PetKind,
  RoomId,
  RoomRecord,
  RuleContext,
  SaveData,
  Slot,
  StickerPlacement,
  QuestTemplate,
} from './types';
import { FLOWER_IDS, PLAY_QUEST_SCENES, RuleError, SLOTS, SCENE_IDS } from './types';
import { Rng, clone, hashSeed, makeId } from './rng';
import { bump, evaluateMilestones, evaluateStickers, gardenReady } from './progress';
import { adjustLevel, levelCapFor, recordLearning } from './learning';
import { canPlace, normalizeRotation, roomKey } from './room';
import { isSafeSvg } from './sanitize';
import { advanceQuest, canStart, draftOf, instantiate, makeQuestRecord, orderQuests, resolveParams, subjectOf, subjectOutfit } from './quests';
import { defaultGarden, flowerCounts, HARVEST_YIELD, MAX_FLOWERS } from './garden';
import { englishTopic } from './englishTopics';
import { validActivityProof } from './playActivities';
import { isTier, tierReward } from './tiers';
import {
  DEFAULT_THEME,
  NICKNAME_MAX,
  PET_NAME_MAX,
  PRESET_NAME_MAX,
  STARTER_DRESS_IDS,
  STARTER_SHOE_IDS,
  cleanText,
  defaultSettings,
  homeStarterFurniture,
  WELCOME_FURNITURE_FLAG,
  welcomeFurniture,
  homeStarterPlacement,
  makeRoom,
  normalizeAppearance,
  normalizeOutfit,
} from './default';

const MAX_CLAIMED_EVENTS = 3000;
const MAX_CUSTOM_RECIPES = 30;
const MAX_LAYOUTS = 3;
const MAX_SVG_LENGTH = 600_000;
const MAX_PNG_BYTES = 4 * 1024 * 1024;

/** 奖励里的星星币按事件 id 确定，同一事件重复触发时金额也一致、且只发一次 */
function rewardCoins(range: [number, number] | undefined, eventId: string): number {
  if (!range) return 0;
  const lo = Math.min(range[0], range[1]);
  const hi = Math.max(range[0], range[1]);
  return lo + (hashSeed(eventId) % (hi - lo + 1));
}

function grantReward(
  save: SaveData,
  ctx: RuleContext,
  eventId: string,
  reward: { coins?: [number, number]; stars?: number; sticker?: string; items?: string[]; unlock?: string[] },
  label: string,
  questId?: string,
): boolean {
  if (save.progress.claimedEventIds.includes(eventId)) return false;
  const coins = rewardCoins(reward.coins, eventId);
  const stars = reward.stars ?? 0;
  save.inventory.coins += coins;
  save.inventory.stars += stars;
  if (reward.sticker && !save.progress.stickers.includes(reward.sticker)) {
    save.progress.stickers.push(reward.sticker);
    ctx.journal.push({ kind: 'sticker', id: reward.sticker });
  }
  for (const id of reward.items ?? []) {
    if (save.inventory.ownedItems.includes(id)) continue;
    save.inventory.ownedItems.push(id);
  }
  for (const u of reward.unlock ?? []) {
    if (save.progress.unlocks.includes(u)) continue;
    save.progress.unlocks.push(u);
    ctx.journal.push({ kind: 'unlock', id: u });
  }
  save.progress.claimedEventIds.push(eventId);
  // 永久性的幂等键（宠物首次互动、发现）一直保留；订单 / 任务键只留最近的
  if (save.progress.claimedEventIds.length > MAX_CLAIMED_EVENTS) {
    const permanent = save.progress.claimedEventIds.filter((id) => id.startsWith('pet:') || id.startsWith('find:'));
    const recent = save.progress.claimedEventIds.filter((id) => !id.startsWith('pet:') && !id.startsWith('find:'));
    save.progress.claimedEventIds = [...permanent, ...recent.slice(-MAX_CLAIMED_EVENTS / 2)];
  }
  if (coins || stars) ctx.journal.push({ kind: 'reward', coins, stars, label, questId });
  return true;
}

export function roomOf(save: SaveData, room: RoomId): RoomRecord {
  let rec = save.rooms.find((r) => r.roomId === roomKey(save.profile.characterId, room));
  if (!rec) {
    rec = makeRoom(save.profile.characterId, room, DEFAULT_THEME);
    save.rooms.push(rec);
  }
  return rec;
}

function assertOwnedItem(save: SaveData, content: Content, itemId: string, slot: Slot): void {
  const item = content.item(itemId);
  if (!item || item.slot !== slot) throw new RuleError('UNKNOWN_ITEM', '这个物品不存在');
  if (!item.none && !save.inventory.ownedItems.includes(itemId)) throw new RuleError('NOT_OWNED', '还没有这件物品哦');
}

function applyEvent(save: SaveData, event: GameEvent, content: Content, ctx: RuleContext): void {
  const p = save.progress;
  switch (event.type) {
    case 'visit':
      p.visited[event.scene] = (p.visited[event.scene] ?? 0) + 1;
      break;
    case 'dress':
      bump(p, 'dressChanges');
      break;
    case 'place':
      bump(p, 'placed');
      break;
    case 'cook':
      bump(p, 'cooks');
      if (content.recipes.has(event.recipe) && !save.inventory.recipes.includes(event.recipe)) {
        save.inventory.recipes.push(event.recipe);
        ctx.journal.push({ kind: 'learned', recipeId: event.recipe });
      }
      break;
    case 'serve':
      if (event.scene === 'salon') bump(p, 'customersServed');
      break;
    case 'buy':
      if (event.kind === 'item') bump(p, 'bought');
      break;
    case 'photo':
      bump(p, 'photos');
      break;
    case 'pet':
      bump(p, 'petActions');
      break;
    case 'catwalk':
      bump(p, 'catwalks');
      break;
    case 'talk':
      if (content.npcs.has(event.npc)) save.npcs.friendship[event.npc] = (save.npcs.friendship[event.npc] ?? 0) + 1;
      break;
    case 'interact':
      if (event.key === 'weather:rainy') bump(p, 'rainPlayed');
      else if (event.key === 'time:night') bump(p, 'nightPlayed');
      break;
    case 'find': {
      const def = content.raw.scenes.discoveries.find((d) => d.id === event.discovery);
      if (def && !p.discovered.includes(def.id)) {
        p.discovered.push(def.id);
        bump(p, 'discoveries');
        const d = content.raw.economy.discovery;
        grantReward(save, ctx, `find:${def.id}`, { coins: [d.coins, d.coins], stars: d.stars }, '隐藏星星');
      }
      break;
    }
    case 'harvest':
      bump(p, 'harvests');
      break;
    case 'pay':
    case 'petPlace':
      break;
  }
  for (const q of save.quests) advanceQuest(q, save, content, event);
}

/**
 * 魔法花园：去过美妆间和甜品魔法屋之后自动开放。
 * 每次操作收尾时都查一遍，所以花园上线之前就已经两个店都去过的存档，下一次操作时就会开放。
 */
function syncUnlocks(save: SaveData, ctx: RuleContext): boolean {
  const p = save.progress;
  if (p.unlocks.includes('garden') || !gardenReady(p.visited)) return false;
  p.unlocks.push('garden');
  ctx.journal.push({ kind: 'unlock', id: 'garden' });
  return true;
}

/** 这个角色的花园记录；读不到时（更早的存档）补成 4 块空花圃 */
function gardenOf(save: SaveData): NonNullable<SaveData['garden']> {
  if (!save.garden) save.garden = defaultGarden(save.profile.characterId);
  return save.garden;
}

const isOutcome = (value: unknown): value is Outcome => value === 'independent' || value === 'hinted' || value === 'skipped';
const isFlower = (value: unknown): value is FlowerId => (FLOWER_IDS as readonly unknown[]).includes(value);

/** 场景报上来的技能 id 里只留下真实存在的英语单词，别把不认识的东西写进练习记录 */
function wordSkills(skillIds: readonly string[], content: Content): string[] {
  return skillIds.filter((id) => id.startsWith('en.word.') && !!content.word(id.slice('en.word.'.length)));
}

/** 动作里的难度星级：不写按 fallback 算，写错了这次操作不算 */
function tierArg(value: unknown, fallback: Tier): Tier {
  if (value === undefined) return fallback;
  if (!isTier(value)) throw new RuleError('INVALID_TIER');
  return value;
}

/** 重复提交同一单时直接拒绝：奖励本来就只发一次，但花不能扣两次、练习记录不能记两次 */
function assertFresh(save: SaveData, eventId: string): void {
  if (save.progress.claimedEventIds.includes(eventId)) throw new RuleError('ORDER_DONE', '这一单已经完成啦');
}

/** 三星单的「听音辨词」额外奖励：没看中文提示、没听错就答对才有，同一单只发一次 */
function grantBonus(save: SaveData, ctx: RuleContext, key: string, content: Content): void {
  grantReward(save, ctx, `bonus:${key}`, content.raw.economy.listenBonus, '听音辨词奖励');
}

function completeQuest(save: SaveData, q: SaveData['quests'][number], content: Content, ctx: RuleContext): void {
  const template = content.templates.get(q.templateId);
  q.status = 'claimed';
  if (!template) return;
  if (q.kind !== 'wish') save.progress.storyFlags[`done:${template.id}`] = true;
  else bump(save.progress, 'wishes');
  // 方位小游戏（Put the cat on the bed!）：完成即记录一次独立的方位词练习
  if (template.learning?.from === 'preposition') {
    const step = draftOf(q, save, content)?.steps.find((x) => x.type === 'petPlace');
    if (step && step.type === 'petPlace') {
      const words = content.furniture.get(step.furniture)?.words ?? [];
      recordLearning(
        save.learning,
        [`en.word.${step.relation}`, `en.word.${save.pet.kind}`, ...words.map((w) => `en.word.${w}`)],
        'independent',
        ctx.now,
        '方位小游戏',
      );
    }
  }
  grantReward(save, ctx, `quest:${q.questId}`, template.reward, q.title, q.questId);
  ctx.journal.push({ kind: 'questDone', templateId: template.id, title: q.title, choiceOf: template.choiceOf });
}

function startQuestInternal(
  save: SaveData,
  template: QuestTemplate,
  seed: string,
  doneSteps: number,
  content: Content,
  ctx: RuleContext,
): void {
  const params = resolveParams(template, new Rng(seed), save, content);
  if (!params) throw new RuleError('QUEST_PARAMS', '这个心愿暂时生成不了，换一个试试吧');
  const draft = instantiate(template, params, save, content);
  const q = makeQuestRecord(draft, save, seed, doneSteps, ctx.now);
  if (template.kind !== 'story') save.progress.wishCursor += 1;
  save.progress.storyFlags[`started:${template.id}`] = true;
  save.quests.push(q);
  // 已经全部拥有的东西不用再买：购买步骤自动跳过
  for (const step of draft.steps.slice(q.stepIndex)) {
    if (step.type !== 'buy') break;
    let allOwned = true;
    const ownedItem = (id: string) => {
      const item = content.item(id);
      return !!item && (!!item.none || save.inventory.ownedItems.includes(id));
    };
    if (step.kind === 'item') allOwned = content.raw.items.items.every((i) => i.price > (step.maxPrice ?? 0) || ownedItem(i.id));
    else if (step.kind === 'furniture') {
      const owned = new Set(save.inventory.furniture.map((f) => f.furnitureId));
      allOwned = content.raw.items.furniture.every((f) => f.price > (step.maxPrice ?? 0) || owned.has(f.id));
    } else allOwned = content.raw.items.roomThemes.every((t) => t.price > (step.maxPrice ?? 0) || save.inventory.ownedThemes.includes(t.id));
    if (!allOwned) break;
    if (q.stepIndex < draft.steps.length) q.stepIndex++;
  }
  advanceQuest(q, save, content);
}

/**
 * 收尾：推进任务、给完成的任务发奖（完成与发奖同一次提交）、自动开始后续故事、
 * 评估贴纸与里程碑。循环到不再变化为止。
 */
function settle(save: SaveData, content: Content, ctx: RuleContext): void {
  for (let guard = 0; guard < 24; guard++) {
    let changed = false;
    if (syncUnlocks(save, ctx)) changed = true;
    for (const q of save.quests) {
      if (advanceQuest(q, save, content)) changed = true;
    }
    for (const q of save.quests) {
      if (q.status === 'completed') {
        completeQuest(save, q, content, ctx);
        changed = true;
      }
    }
    save.quests = save.quests.filter((q) => q.status === 'active');
    for (const t of content.raw.quests.templates) {
      if (!t.autoStart || save.progress.storyFlags[`started:${t.id}`]) continue;
      if (!canStart(t, save, content).ok) continue;
      startQuestInternal(save, t, `${t.id}:${save.profile.characterId}`, 0, content, ctx);
      changed = true;
    }
    // 自动开始的故事排到心愿前面，和重新读取存档后的顺序一致
    orderQuests(save.quests);
    if (evaluateStickers(save, content, ctx.journal).length) changed = true;
    if (evaluateMilestones(save, content, ctx.journal).length) changed = true;
    if (!changed) break;
  }
}

export interface NewProfileInput {
  characterId: string;
  nickname: string;
  appearance: Appearance;
  outfit: Partial<Record<string, string>>;
  themeId: string;
  petKind: PetKind;
  petName: string;
}

/** 创建正式角色：确认后才会调用，得到一份完整的新存档 */
export function createNewSave(input: NewProfileInput, content: Content, now = Date.now()): SaveData {
  const id = input.characterId;
  const { outfit } = normalizeOutfit(input.outfit, content);
  const themeId = content.roomThemes.has(input.themeId) ? input.themeId : DEFAULT_THEME;
  const petDef = content.petDef(input.petKind) ?? content.raw.scenes.pets[0];
  const eco = content.raw.economy;
  const save: SaveData = {
    profile: {
      characterId: id,
      nickname: cleanText(input.nickname, NICKNAME_MAX) || '苏小莓',
      appearance: normalizeAppearance(input.appearance),
      outfit,
      themeId,
      createdAt: now,
      updatedAt: now,
      lastScene: 'home',
      tutorialDone: false,
      revision: 0,
      schemaVersion: 1,
    },
    progress: {
      characterId: id,
      unlocks: [],
      storyFlags: { [WELCOME_FURNITURE_FLAG]: true },
      milestones: [],
      claimedEventIds: [],
      stickers: [],
      discovered: [],
      visited: {},
      wishCursor: 0,
      metrics: {},
      compat: { unknownItemIds: [] },
    },
    inventory: {
      characterId: id,
      coins: eco.startCoins,
      stars: 0,
      ownedItems: content.raw.items.items.filter((i) => i.price === 0).map((i) => i.id),
      ownedThemes: [themeId],
      furniture: [...homeStarterFurniture(), ...welcomeFurniture()],
      recipes: content.raw.recipes.recipes.filter((r) => r.known).map((r) => r.id),
      presets: [],
      customRecipes: [],
    },
    rooms: [makeRoom(id, 'home', themeId, homeStarterPlacement(now)), makeRoom(id, 'bakery', DEFAULT_THEME)],
    pet: {
      characterId: id,
      kind: petDef.id,
      name: cleanText(input.petName, PET_NAME_MAX) || petDef.defaultName,
      accessory: 'petacc_none',
      affinity: 0,
      mood: 80,
      firstActions: [],
      unlockedActions: ['feed', 'pet', 'play'],
      favoriteFound: false,
      sleeping: false,
    },
    npcs: { characterId: id, outfits: {}, friendship: {}, flags: {} },
    quests: [],
    album: [],
    learning: { characterId: id, skills: {}, levels: {}, streaks: {}, recent: [] },
    settings: defaultSettings(id, eco.restDefaultMinutes, content.defaultVoice()),
    garden: defaultGarden(id),
  };
  const ctx: RuleContext = { now, journal: [] };
  const intro = content.templates.get('story_new_home');
  if (intro) startQuestInternal(save, intro, `${intro.id}:${id}`, 0, content, ctx);
  settle(save, content, ctx);
  save.profile.revision = 1;
  return save;
}

/** 角色创建向导里可选的初始穿搭范围 */
export function starterChoices(content: Content): { dresses: string[]; shoes: string[] } {
  const all = new Set(content.raw.items.items.filter((i) => i.price === 0).map((i) => i.id));
  return {
    dresses: STARTER_DRESS_IDS.filter((id) => all.has(id)),
    shoes: STARTER_SHOE_IDS.filter((id) => all.has(id)),
  };
}

/** 应用一个动作；失败时抛 RuleError，调用方不得保存 */
export function applyAction(save: SaveData, action: Action, content: Content, ctx: RuleContext): void {
  switch (action.type) {
    case 'event':
      if (action.event.type === 'activity') throw new RuleError('ACTIVITY_PROOF_REQUIRED');
      applyEvent(save, action.event, content, ctx);
      break;

    case 'completeActivity': {
      const quest = save.quests.find((entry) => entry.questId === action.questId && entry.status === 'active');
      const step = quest && draftOf(quest, save, content)?.steps[quest.stepIndex];
      if (!quest || quest.stepIndex !== action.stepIndex || step?.type !== 'activity' || step.mode !== action.mode ||
        save.profile.lastScene !== PLAY_QUEST_SCENES[step.mode]) throw new RuleError('ACTIVITY_EXPIRED', '这局心愿已换了，请重新开始。');
      if (!Array.isArray(action.values) || !validActivityProof(step.mode, step.tier, quest.questId, quest.stepIndex, action.values, step.flower)) {
        throw new RuleError('ACTIVITY_INCOMPLETE', '再看看心愿要求。');
      }
      advanceQuest(quest, save, content, { type: 'activity', mode: step.mode });
      bump(save.progress, `activity.${step.mode}`);
      break;
    }

    case 'visit': {
      if (!(SCENE_IDS as readonly string[]).includes(action.scene)) throw new RuleError('UNKNOWN_SCENE');
      save.profile.lastScene = action.scene;
      applyEvent(save, { type: 'visit', scene: action.scene }, content, ctx);
      break;
    }

    case 'setOutfit': {
      const subject = action.subject === 'self' ? 'self' : action.subject;
      if (subject !== 'self' && !content.npcs.has(subject)) throw new RuleError('UNKNOWN_NPC');
      const next = normalizeOutfit(action.outfit, content);
      if (next.unknownIds.length) throw new RuleError('UNKNOWN_ITEM', '有不认识的物品');
      for (const slot of SLOTS) assertOwnedItem(save, content, next.outfit[slot], slot);
      const prev = subjectOutfit(save, subject, content);
      // 客人的愿望即将全部满足：换好后由客人道谢（serve 事件），顺便推进「接待客人」类的故事步骤
      const satisfied = subject !== 'self' && save.quests.some((q) => {
        const template = content.templates.get(q.templateId);
        if (!template || template.scene !== 'salon' || q.status !== 'active') return false;
        const draft = draftOf(q, save, content);
        const step = draft?.steps[q.stepIndex];
        if (!step || step.type !== 'dress' || !step.items || subjectOf(step, q) !== subject) return false;
        return step.items.every((id) => {
          const item = content.item(id);
          return !!item && item.slot !== 'petAcc' && next.outfit[item.slot] === id;
        });
      });
      if (subject === 'self') save.profile.outfit = next.outfit;
      else save.npcs.outfits[subject] = next.outfit;
      for (const slot of SLOTS) {
        if (prev[slot] !== next.outfit[slot]) {
          applyEvent(save, { type: 'dress', subject, slot, itemId: next.outfit[slot] }, content, ctx);
        }
      }
      if (satisfied) applyEvent(save, { type: 'serve', scene: 'salon' }, content, ctx);
      break;
    }

    case 'setAppearance':
      save.profile.appearance = normalizeAppearance(action.appearance);
      break;

    case 'startQuest': {
      const template = content.templates.get(action.templateId);
      if (!template) throw new RuleError('UNKNOWN_QUEST');
      const check = canStart(template, save, content);
      if (!check.ok) throw new RuleError('QUEST_BLOCKED', check.reason);
      const starterBranch = template.id === 'story_new_home_cook' || template.id === 'story_new_home_dress';
      if (action.doneSteps && !starterBranch) throw new RuleError('INVALID_QUEST_STEP');
      startQuestInternal(save, template, action.seed ?? makeId('s', ctx.now), starterBranch && action.doneSteps === 3 ? 3 : 0, content, ctx);
      break;
    }

    case 'skipQuest': {
      const q = save.quests.find((x) => x.questId === action.questId);
      if (!q) throw new RuleError('UNKNOWN_QUEST');
      q.status = 'skipped';
      break;
    }

    case 'skipQuestStep': {
      const q = save.quests.find((x) => x.questId === action.questId);
      const template = q ? content.templates.get(q.templateId) : undefined;
      if (!q || !template) throw new RuleError('UNKNOWN_QUEST');
      if (!template.skippable) throw new RuleError('NOT_SKIPPABLE', '这一步不能跳过哦');
      if (q.stepIndex < template.steps.length) {
        q.stepIndex++;
        q.stepState = { done: [], flag: false };
        bump(save.progress, 'skippedSteps');
      }
      break;
    }

    case 'rotateWishes':
      save.progress.wishCursor += 1;
      break;

    case 'claimWelcomeFurniture': {
      if (save.progress.storyFlags[WELCOME_FURNITURE_FLAG]) break;
      for (const item of welcomeFurniture()) {
        if (content.furniture.has(item.furnitureId) && !save.inventory.furniture.some((f) => f.furnitureId === item.furnitureId)) {
          save.inventory.furniture.push(item);
        }
      }
      save.progress.storyFlags[WELCOME_FURNITURE_FLAG] = true;
      break;
    }

    case 'buy': {
      const id = action.id;
      let price = -1;
      let owned = false;
      if (action.kind === 'item') {
        const item = content.item(id);
        if (!item) throw new RuleError('UNKNOWN_ITEM');
        price = item.price;
        owned = !!item.none || save.inventory.ownedItems.includes(id);
      } else if (action.kind === 'furniture') {
        const def = content.furniture.get(id);
        if (!def) throw new RuleError('UNKNOWN_ITEM');
        price = def.price;
        owned = save.inventory.furniture.some((f) => f.furnitureId === id);
      } else {
        const theme = content.roomThemes.get(id);
        if (!theme) throw new RuleError('UNKNOWN_ITEM');
        price = theme.price;
        owned = save.inventory.ownedThemes.includes(id);
      }
      if (owned) throw new RuleError('ALREADY_OWNED', '已经拥有啦');
      if (save.inventory.coins < price) {
        throw new RuleError('INSUFFICIENT', `还差 ${price - save.inventory.coins} 个星星币`);
      }
      // 交易原子提交：扣钱与发货在同一个动作里完成，任何一步失败都不会只扣钱
      save.inventory.coins -= price;
      if (action.kind === 'item') save.inventory.ownedItems.push(id);
      else if (action.kind === 'furniture') save.inventory.furniture.push({ instanceId: makeId('f', ctx.now), furnitureId: id });
      else save.inventory.ownedThemes.push(id);
      ctx.journal.push({ kind: 'purchase', id, price });
      applyEvent(save, { type: 'buy', kind: action.kind, id, price }, content, ctx);
      break;
    }

    case 'place': {
      const room = roomOf(save, action.room);
      const inst = save.inventory.furniture.find((f) => f.instanceId === action.instanceId);
      const def = inst ? content.furniture.get(inst.furnitureId) : undefined;
      if (!inst || !def) throw new RuleError('UNKNOWN_ITEM');
      if (!def.rooms.includes(action.room)) throw new RuleError('CANNOT_PLACE', '这件家具不属于这个房间');
      if (save.rooms.some((other) => other.roomId !== room.roomId && other.furniture.some((p) => p.instanceId === inst.instanceId))) {
        throw new RuleError('CANNOT_PLACE', '请先从另一个房间收纳这件家具');
      }
      const rotation = normalizeRotation(def, action.rotation);
      if (!canPlace(content.furniture, room.furniture, def, action.x, action.y, rotation, inst.instanceId)) {
        throw new RuleError('CANNOT_PLACE', '这里放不下哦');
      }
      const z = Math.max(-5, Math.min(5, Math.trunc(action.z) || 0));
      const moving = room.furniture.find((p) => p.instanceId === inst.instanceId);
      if (moving) {
        Object.assign(moving, { x: action.x, y: action.y, rotation, z, placedAt: ctx.now });
      } else {
        room.furniture.push({
          instanceId: inst.instanceId,
          furnitureId: inst.furnitureId,
          x: action.x,
          y: action.y,
          rotation,
          z,
          state: {},
          placedAt: ctx.now,
        });
      }
      applyEvent(save, { type: 'place', room: action.room, furniture: def.id }, content, ctx);
      break;
    }

    case 'storeFurniture': {
      const room = roomOf(save, action.room);
      const before = room.furniture.length;
      room.furniture = room.furniture.filter((p) => p.instanceId !== action.instanceId);
      if (room.furniture.length === before) throw new RuleError('NOT_FOUND', '这件家具不在这里');
      break;
    }

    case 'setFurnitureState': {
      const room = roomOf(save, action.room);
      const placed = room.furniture.find((p) => p.instanceId === action.instanceId);
      if (!placed) throw new RuleError('NOT_FOUND', '这件家具不在这里');
      for (const [key, value] of Object.entries(action.state)) {
        if (key.length > 24) continue;
        if (typeof value === 'boolean') placed.state[key] = value;
        else if (typeof value === 'string') placed.state[key] = value.slice(0, 24);
      }
      break;
    }

    case 'setRoomTheme': {
      if (!content.roomThemes.has(action.themeId)) throw new RuleError('UNKNOWN_ITEM');
      if (!save.inventory.ownedThemes.includes(action.themeId)) throw new RuleError('NOT_OWNED', '还没有这个主题哦');
      roomOf(save, action.room).themeId = action.themeId;
      break;
    }

    case 'setAmbience': {
      const room = roomOf(save, action.room);
      if (action.time) {
        room.ambience.time = action.time;
        applyEvent(save, { type: 'interact', key: `time:${action.time}` }, content, ctx);
      }
      if (action.weather) {
        room.ambience.weather = action.weather;
        applyEvent(save, { type: 'interact', key: `weather:${action.weather}` }, content, ctx);
      }
      break;
    }

    case 'saveLayout': {
      const room = roomOf(save, action.room);
      const name = cleanText(action.name, PRESET_NAME_MAX) || '我的方案';
      const layout = { id: action.layoutId ?? makeId('l', ctx.now), name, themeId: room.themeId, furniture: clone(room.furniture) };
      const idx = room.layouts.findIndex((l) => l.id === layout.id);
      if (idx >= 0) room.layouts[idx] = layout;
      else {
        if (room.layouts.length >= MAX_LAYOUTS) room.layouts.shift();
        room.layouts.push(layout);
      }
      break;
    }

    case 'applyLayout': {
      const room = roomOf(save, action.room);
      const layout = room.layouts.find((l) => l.id === action.layoutId);
      if (!layout) throw new RuleError('NOT_FOUND', '找不到这个方案');
      const away = new Set(save.rooms.filter((other) => other.roomId !== room.roomId).flatMap((other) => other.furniture.map((p) => p.instanceId)));
      if (layout.furniture.some((p) => away.has(p.instanceId))) throw new RuleError('CANNOT_PLACE', '请先收纳方案中摆在另一个房间的家具');
      room.furniture = clone(layout.furniture);
      if (save.inventory.ownedThemes.includes(layout.themeId)) room.themeId = layout.themeId;
      break;
    }

    case 'deleteLayout': {
      const room = roomOf(save, action.room);
      room.layouts = room.layouts.filter((l) => l.id !== action.layoutId);
      break;
    }

    case 'setPetSpot': {
      const home = roomOf(save, 'home');
      const spot = action.spot;
      if (spot.kind === 'floor') {
        const { x, y } = spot;
        if (!(Number.isFinite(x) && Number.isFinite(y)) || x < 0 || x > 1 || y < 0 || y > 1) {
          throw new RuleError('INVALID_SPOT');
        }
        home.petSpot = { kind: 'floor', x, y };
      } else {
        const placed = home.furniture.find((p) => p.instanceId === spot.instanceId);
        const def = placed ? content.furniture.get(placed.furnitureId) : undefined;
        if (!placed || !def?.canHoldPet) throw new RuleError('INVALID_SPOT', '这里不能待哦');
        home.petSpot = { kind: 'furniture', instanceId: placed.instanceId, relation: spot.relation };
        applyEvent(save, { type: 'petPlace', furniture: def.id, relation: spot.relation }, content, ctx);
      }
      break;
    }

    case 'petAction': {
      const def = content.petDef(save.pet.kind);
      if (!def || !def.actions.includes(action.action)) throw new RuleError('INVALID_PET_ACTION');
      if (!save.pet.unlockedActions.includes(action.action)) throw new RuleError('INVALID_PET_ACTION', '还没有解锁这个动作');
      if (action.practice) {
        recordLearning(save.learning, [`en.pet.${action.action}`], action.practice, ctx.now, '宠物心愿');
      }
      if (action.action === 'sleep') save.pet.sleeping = !save.pet.sleeping;
      save.pet.affinity = Math.min(999, save.pet.affinity + 1);
      save.pet.mood = 100;
      const eco = content.raw.economy;
      if (!save.pet.firstActions.includes(action.action)) {
        save.pet.firstActions.push(action.action);
        grantReward(
          save,
          ctx,
          `pet:${save.profile.characterId}:first:${action.action}`,
          { coins: [eco.petFirstAction.coins, eco.petFirstAction.coins], stars: eco.petFirstAction.stars },
          '和小伙伴互动',
        );
      }
      if (action.action === def.favorite && !save.pet.favoriteFound) {
        save.pet.favoriteFound = true;
        ctx.journal.push({ kind: 'petFavorite' });
        if (!save.pet.unlockedActions.includes('wash')) {
          save.pet.unlockedActions.push('wash');
          ctx.journal.push({ kind: 'unlock', id: 'pet.wash' });
        }
      }
      if (save.pet.affinity >= 5 && !save.pet.unlockedActions.includes('brush')) {
        save.pet.unlockedActions.push('brush');
        ctx.journal.push({ kind: 'unlock', id: 'pet.brush' });
      }
      if (save.pet.affinity >= 2 && !save.pet.unlockedActions.includes('sleep')) {
        save.pet.unlockedActions.push('sleep');
        ctx.journal.push({ kind: 'unlock', id: 'pet.sleep' });
      }
      applyEvent(save, { type: 'pet', action: action.action }, content, ctx);
      break;
    }

    case 'petAccessory': {
      const item = content.item(action.itemId);
      if (!item || item.slot !== 'petAcc') throw new RuleError('UNKNOWN_ITEM');
      if (!item.none && !save.inventory.ownedItems.includes(item.id)) throw new RuleError('NOT_OWNED', '还没有这件物品哦');
      save.pet.accessory = item.id;
      break;
    }

    case 'renamePet':
      save.pet.name = cleanText(action.name, PET_NAME_MAX) || save.pet.name;
      break;

    case 'savePreset': {
      const outfit = normalizeOutfit(action.outfit, content);
      if (outfit.unknownIds.length) throw new RuleError('UNKNOWN_ITEM');
      const name = cleanText(action.name, PRESET_NAME_MAX) || '我的搭配';
      const presets = save.inventory.presets;
      const idx = action.presetId ? presets.findIndex((p) => p.id === action.presetId) : -1;
      if (idx >= 0) presets[idx] = { ...presets[idx], name, outfit: outfit.outfit };
      else {
        if (presets.length >= content.raw.economy.maxPresets) throw new RuleError('PRESET_FULL', '搭配方案存满啦');
        presets.push({ id: makeId('w', ctx.now), name, outfit: outfit.outfit });
      }
      break;
    }

    case 'deletePreset':
      save.inventory.presets = save.inventory.presets.filter((p) => p.id !== action.presetId);
      break;

    case 'savePhoto': {
      const bg = content.background(action.photo.background);
      if (!bg) throw new RuleError('INVALID_PHOTO');
      if (typeof action.photo.svg !== 'string' || !action.photo.svg.length || action.photo.svg.length > MAX_SVG_LENGTH) {
        throw new RuleError('INVALID_PHOTO', '照片数据不正确');
      }
      if (!isSafeSvg(action.photo.svg)) throw new RuleError('INVALID_PHOTO', '照片数据不正确');
      const look = normalizeLookSafe(action.photo.look, content);
      const stickers: StickerPlacement[] = (action.photo.stickers ?? [])
        .filter((s) => s && typeof s.id === 'string')
        .slice(0, 8)
        .map((s) => ({
          id: s.id.slice(0, 48),
          x: clamp01(s.x),
          y: clamp01(s.y),
          size: Math.max(16, Math.min(200, Number(s.size) || 48)),
        }));
      const png = action.photo.png && action.photo.png.size <= MAX_PNG_BYTES ? action.photo.png : undefined;
      // 相册满了：删掉最早拍的一张（按拍摄时间找，不依赖数组顺序）
      if (save.album.length >= content.raw.economy.maxPhotos) {
        let oldest = save.album[0];
        for (const photo of save.album) if ((Number(photo.createdAt) || 0) < (Number(oldest.createdAt) || 0)) oldest = photo;
        save.album = save.album.filter((a) => a !== oldest);
      }
      const now = ctx.now;
      save.album.push({
        photoId: action.photo.photoId ?? makeId('p', now),
        characterId: save.profile.characterId,
        sceneId: action.photo.sceneId,
        createdAt: now,
        background: bg.id,
        expression: action.photo.expression,
        pose: action.photo.pose,
        look: look.look,
        subjectName: cleanText(action.photo.subjectName, NICKNAME_MAX),
        stickers,
        svg: action.photo.svg,
        ...(png ? { png } : {}),
      });
      applyEvent(save, { type: 'photo', background: bg.id }, content, ctx);
      break;
    }

    case 'deletePhoto':
      save.album = save.album.filter((a) => a.photoId !== action.photoId);
      break;

    case 'saveCustomRecipe': {
      const def = content.recipes.get(action.recipe.recipe);
      if (!def) throw new RuleError('UNKNOWN_RECIPE');
      const toppings = action.recipe.toppings.filter((t) => content.raw.recipes.toppings.includes(t)).slice(0, 8);
      if (save.inventory.customRecipes.length >= MAX_CUSTOM_RECIPES) save.inventory.customRecipes.shift();
      save.inventory.customRecipes.push({
        id: makeId('r', ctx.now),
        name: cleanText(action.recipe.name, 12) || def.name,
        recipe: def.id,
        toppings,
        createdAt: ctx.now,
      });
      break;
    }

    case 'deleteCustomRecipe':
      save.inventory.customRecipes = save.inventory.customRecipes.filter((r) => r.id !== action.id);
      break;

    case 'learning':
      recordLearning(save.learning, action.skillIds, action.outcome, ctx.now, action.label);
      for (const id of action.skillIds) {
        if (id.startsWith('math.')) {
          adjustLevel(save.learning, id, action.outcome, levelCapFor(save.settings.curriculum, id.slice(5) as MathTemplateId));
        }
      }
      break;

    case 'orderServed': {
      const def = content.recipes.get(action.recipe);
      if (!def) throw new RuleError('UNKNOWN_RECIPE');
      const tier = tierArg(action.tier, 1);
      // 心愿 / 故事订单的奖励来自任务本身；散客订单按接单时选的难度星级，按订单号只发一次奖励、只计一次「完成订单」
      const eventId = `order:${action.orderId}`;
      const first = action.source === 'walkin' && !save.progress.claimedEventIds.includes(eventId);
      if (action.source === 'walkin') grantReward(save, ctx, eventId, tierReward(content, tier), `${def.name}订单`);
      if (first) bump(save.progress, 'orders');
      applyEvent(save, { type: 'cook', recipe: def.id, toppings: [...action.toppings] }, content, ctx);
      if (action.math) {
        applyEvent(save, { type: 'pay', templateId: action.math.templateId, outcome: action.math.outcome }, content, ctx);
        recordLearning(save.learning, [`math.${action.math.templateId}`], action.math.outcome, ctx.now, def.name);
        adjustLevel(
          save.learning,
          `math.${action.math.templateId}`,
          action.math.outcome,
          levelCapFor(save.settings.curriculum, action.math.templateId),
        );
      } else {
        applyEvent(save, { type: 'serve', scene: 'bakery', recipe: def.id }, content, ctx);
      }
      break;
    }

    case 'shopHelp': {
      // 精品店「帮忙收银」：一次百以内加法的练习，奖励只发一次
      const eco = content.raw.economy;
      grantReward(save, ctx, `shophelp:${action.orderId}`, { coins: eco.shopHelp.coins, stars: eco.shopHelp.stars }, '帮忙收银');
      recordLearning(save.learning, ['math.add100'], action.outcome, ctx.now, '帮忙收银');
      adjustLevel(save.learning, 'math.add100', action.outcome, levelCapFor(save.settings.curriculum, 'add100'));
      applyEvent(save, { type: 'pay', templateId: 'add100', outcome: action.outcome }, content, ctx);
      break;
    }

    // ───────────────────── P1：难度星级、英语屋、魔法花园 ─────────────────────
    case 'localOrder': {
      // 美妆间里不在心愿板上的临时客人：按难度星级发一次奖励，记一次英语练习
      if (typeof action.orderId !== 'string' || !action.orderId) throw new RuleError('INVALID_ORDER');
      if (!isOutcome(action.outcome)) throw new RuleError('INVALID_OUTCOME');
      const tier = tierArg(action.tier, 1);
      const key = `local:${action.orderId}`;
      assertFresh(save, key);
      const skillIds = wordSkills(action.skillIds, content);
      recordLearning(save.learning, skillIds, action.outcome, ctx.now, '客人的愿望');
      grantReward(save, ctx, key, tierReward(content, tier), '客人的愿望');
      if (tier === 3 && action.outcome === 'independent') grantBonus(save, ctx, key, content);
      applyEvent(save, { type: 'serve', scene: 'salon' }, content, ctx);
      break;
    }

    case 'orderBonus': {
      // 心愿里的三星单：没看中文提示、没听错就完成时的「听音辨词」额外奖励。用了提示就什么都不发，也不提示
      if (typeof action.key === 'string' && action.key && action.outcome === 'independent') grantBonus(save, ctx, action.key, content);
      break;
    }

    case 'englishSet': {
      // 星光英语屋做完一组题。整组都独立完成才发奖励；第几组记在指标里，所以同一组不会发两次。
      const topic = englishTopic(action.topic);
      if (!topic) throw new RuleError('UNKNOWN_TOPIC');
      if (!action.independent) break;
      const key = `en:${topic.id}`;
      const round = (save.progress.metrics[key] ?? 0) + 1;
      const mode = action.mode === 'sentence' ? 'sentence' : 'word';
      if (grantReward(save, ctx, `en-set:${topic.id}:${round}`, content.raw.economy.englishRound[mode], `英语屋 · ${topic.title}`)) {
        bump(save.progress, key);
        bump(save.progress, 'englishSets');
      }
      break;
    }

    case 'gardenPlant': {
      const plot = gardenOf(save).plots[action.plot];
      if (!plot) throw new RuleError('NO_SUCH_PLOT');
      if (!isFlower(action.flower)) throw new RuleError('UNKNOWN_FLOWER');
      if (plot.stage !== 0) throw new RuleError('PLOT_BUSY', '这块花圃已经种上花啦');
      plot.flower = action.flower;
      plot.stage = 1;
      break;
    }

    case 'gardenCare': {
      const plot = gardenOf(save).plots[action.plot];
      if (!plot) throw new RuleError('NO_SUCH_PLOT');
      if (!plot.flower || plot.stage < 1 || plot.stage > 2) throw new RuleError('PLOT_NOT_READY', plot.stage === 3 ? '花已经开啦，快来采摘' : '这块花圃还没有种花哦');
      plot.stage = (plot.stage + 1) as PlantStage;
      break;
    }

    case 'gardenHarvest': {
      const garden = gardenOf(save);
      const plot = garden.plots[action.plot];
      if (!plot) throw new RuleError('NO_SUCH_PLOT');
      if (!plot.flower || plot.stage !== 3) throw new RuleError('PLOT_NOT_READY', '花还没开呢，再浇浇水、晒晒太阳吧');
      const flower = plot.flower;
      plot.flower = null;
      plot.stage = 0;
      garden.flowers[flower] = Math.min(MAX_FLOWERS, garden.flowers[flower] + HARVEST_YIELD);
      applyEvent(save, { type: 'harvest', flower }, content, ctx);
      break;
    }

    case 'gardenBouquet': {
      const garden = gardenOf(save);
      if (typeof action.orderId !== 'string' || !action.orderId) throw new RuleError('INVALID_ORDER');
      if (!isOutcome(action.outcome)) throw new RuleError('INVALID_OUTCOME');
      const tier = tierArg(action.tier, 1);
      if (tier === 3) throw new RuleError('INVALID_TIER');
      const key = `bouquet:${action.orderId}`;
      assertFresh(save, key);
      // 花篮里的花才拿得出来：每一种都不能超过现有的，花束里至少要有一朵
      const used = flowerCounts();
      for (const id of FLOWER_IDS) {
        const count = action.used?.[id];
        if (count === undefined) continue;
        if (!Number.isInteger(count) || count < 0) throw new RuleError('INVALID_BOUQUET');
        used[id] = count;
        if (count > garden.flowers[id]) throw new RuleError('NOT_ENOUGH_FLOWERS', '花篮里的花还不够，去苗圃再种一些吧');
      }
      if (!FLOWER_IDS.some((id) => used[id] > 0)) throw new RuleError('EMPTY_BOUQUET', '花束里还没有花哦');
      for (const id of FLOWER_IDS) garden.flowers[id] -= used[id];
      garden.bouquets += 1;
      bump(save.progress, 'bouquets');
      const skillIds = wordSkills(action.skillIds ?? [], content);
      if (action.skillIds?.includes('math.count')) skillIds.push('math.count');
      recordLearning(save.learning, skillIds, action.outcome, ctx.now, '花束订单');
      for (const id of skillIds) {
        if (id.startsWith('math.')) adjustLevel(save.learning, id, action.outcome, levelCapFor(save.settings.curriculum, id.slice(5) as MathTemplateId));
      }
      grantReward(save, ctx, key, content.raw.economy.gardenBouquet[`tier${tier}`], '花束订单');
      break;
    }

    case 'setSettings': {
      const patch: Record<string, unknown> = { ...action.patch };
      delete patch.characterId;
      if ('parentPin' in patch) patch.parentPin = cleanText(String(patch.parentPin ?? ''), 8).replace(/\D/g, '');
      if ('restMinutes' in patch) patch.restMinutes = Math.max(0, Math.min(180, Math.trunc(Number(patch.restMinutes) || 0)));
      // 英语朗读的声音包：只接受「设备自带」或清单里能用的声音包，别的值当作没有改这一项
      if ('voiceEn' in patch) {
        const id = typeof patch.voiceEn === 'string' ? patch.voiceEn : '';
        if (id === SYSTEM_VOICE || content.voice(id)) patch.voiceEn = id;
        else delete patch.voiceEn;
      }
      if ('languageMode' in patch && !['en-zh', 'en', 'zh-en'].some((mode) => mode === patch.languageMode)) delete patch.languageMode;
      for (const key of ['actionVoice', 'chineseNarration', 'voiceFallback']) if (key in patch && typeof patch[key] !== 'boolean') delete patch[key];
      Object.assign(save.settings, patch);
      break;
    }

    case 'setNickname':
      save.profile.nickname = cleanText(action.nickname, NICKNAME_MAX) || save.profile.nickname;
      break;

    case 'finishTutorial':
      save.profile.tutorialDone = true;
      break;
  }
  settle(save, content, ctx);
  save.profile.updatedAt = ctx.now;
}

function clamp01(v: number): number {
  return Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : 0.5;
}

function normalizeLookSafe(look: Look, content: Content): { look: Look } {
  const outfit = normalizeOutfit(look?.outfit, content).outfit;
  return { look: { appearance: normalizeAppearance(look?.appearance), outfit } };
}
