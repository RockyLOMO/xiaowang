/**
 * 命令处理总入口：把一条命令作用到当前状态上，返回新的状态。
 * 这里是唯一会改动角色状态的地方。全部是纯函数，不碰存储、不碰界面；
 * 存储层在同一个事务里「读取 → applyCommand → 写回」，所以一条命令要么全部生效，要么全部不生效。
 */
import type { Command, CommandContext, CommandOutcome, CommandReply } from './api';
import type { ContentCatalog } from './content/catalog';
import type { DomainEvent } from './events';
import { fail, ok, type Result } from './errors';
import { addCoins } from './economy/rewards';
import type { SceneId } from './model/base';
import { isEye, isSkin, type Appearance } from './model/look';
import { sanitizeSettings } from './model/settings';
import type { CharacterState, PlacedFurniture } from './model/state';
import { petActionUnlocked, petDefOf, petFirstActionKey } from './pet/rules';
import { sceneUnlocked } from './progression/unlocks';
import { canPlace, normalizeRotation } from './room/rules';
import { advanceStories, chooseStoryOption, skipStory } from './story/engine';
import { acceptChallenge, cancelChallenge, completeChallenge, requestHint, skipStep, submitStep } from './tasks/flow';

/** 一次最多补记多长的游戏时长，防止页面挂起后一下记进好几个小时 */
const MAX_TRACK_MS = 60_000;
/** 购买请求的去重记录保留多久；超过这个时间的旧请求不会再被重放 */
export const PURCHASE_REPLAY_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;
const PURCHASE_LOG_LIMIT = 64;

export function applyCommand(state: CharacterState, command: Command, ctx: CommandContext): Result<CommandOutcome> {
  switch (command.type) {
    case 'SceneEntered':
      return sceneEntered(state, command.scene, ctx);
    case 'UpdateSettings':
      return updateSettings(state, command.patch, ctx);
    case 'TrackTime':
      return trackTime(state, command.ms);
    case 'SetOutfit':
      return setOutfit(state, command.slot, command.itemId, ctx);
    case 'SetAppearance':
      return setAppearance(state, command.appearance);
    case 'PlaceFurniture':
      return placeFurniture(state, command.instanceId, command.x, command.y, command.rotation, ctx);
    case 'StoreFurniture':
      return storeFurniture(state, command.instanceId);
    case 'InteractPet':
      return interactPet(state, command.action, ctx);
    case 'SetPetAccessory':
      return setPetAccessory(state, command.itemId, ctx);
    case 'BuyItem':
      return buyItem(state, command.requestId, command.itemId, ctx);
    case 'AddWish':
      return addWish(state, command.itemId, ctx);
    case 'RemoveWish':
      return removeWish(state, command.itemId);
    case 'StoryTalkDone':
      return storyTalkDone(state, command.storyId, ctx);
    case 'StoryChoice':
      return storyChoice(state, command.storyId, command.option, ctx);
    case 'SkipStory':
      return skipStoryCommand(state, command.storyId, ctx);
    case 'AcceptChallenge':
      return acceptChallenge(state, command, ctx);
    case 'SubmitStep':
      return submitStep(state, command, ctx);
    case 'RequestHint':
      return requestHint(state, command, ctx);
    case 'SkipStep':
      return skipStep(state, command, ctx);
    case 'CompleteChallenge':
      return completeChallenge(state, command, ctx);
    case 'CancelChallenge':
      return cancelChallenge(state, command, ctx);
    default:
      return fail('INVALID_INPUT', '不认识的命令');
  }
}

function done(state: CharacterState, reply: CommandReply, events: DomainEvent[] = []): Result<CommandOutcome> {
  return ok({ state, reply, events });
}

function bump(metrics: Record<string, number>, key: string): Record<string, number> {
  return { ...metrics, [key]: (metrics[key] ?? 0) + 1 };
}

/** 这个东西是不是买来的（免费自带的不算）。用来判断「把新买的东西用起来」这类故事步骤 */
function wasPurchased(state: CharacterState, itemId: string): boolean {
  return state.progress.purchases.some((entry) => entry.itemId === itemId);
}

// ───────────────────────── 场景与设置 ─────────────────────────

function sceneEntered(state: CharacterState, scene: SceneId, ctx: CommandContext): Result<CommandOutcome> {
  if (!ctx.catalog.sceneImplemented(scene)) return fail('NOT_ALLOWED', '这个区域还没有开放');
  if (!sceneUnlocked(state, ctx.catalog, scene)) return fail('LOCKED', '完成新手故事后这里才会开门');
  const events: DomainEvent[] = [];
  const next = advanceStories(state, ctx.catalog, events, (step) => step.type === 'visit' && step.scene === scene);
  return done(next, { type: 'Ignored' }, events);
}

function updateSettings(state: CharacterState, patch: Partial<CharacterState['settings']>, ctx: CommandContext): Result<CommandOutcome> {
  const settings = sanitizeSettings(state.settings, patch, ctx.catalog);
  return done(settings === state.settings ? state : { ...state, settings }, { type: 'Ignored' });
}

function trackTime(state: CharacterState, ms: number): Result<CommandOutcome> {
  if (typeof ms !== 'number' || !(ms > 0)) return done(state, { type: 'Ignored' });
  const add = Math.min(Math.ceil(ms), MAX_TRACK_MS);
  return done({ ...state, progress: { ...state.progress, playMs: state.progress.playMs + add } }, { type: 'Ignored' });
}

// ───────────────────────── 造型 ─────────────────────────

function setOutfit(state: CharacterState, slot: keyof CharacterState['profile']['look']['outfit'], itemId: string, ctx: CommandContext): Result<CommandOutcome> {
  const item = ctx.catalog.items.get(itemId);
  if (!item || item.slot === 'petAcc') return fail('NOT_FOUND', '没有这件物品');
  if (item.slot !== slot) return fail('INVALID_INPUT', '这件物品不是戴在这个位置的');
  // 没买的商品可以试穿（只是预览），但不能永久穿戴
  if (!state.inventory.ownedItems.includes(itemId)) return fail('NOT_OWNED', '还没有买这件物品');
  if (state.profile.look.outfit[slot] === itemId) return done(state, { type: 'Look' });
  const look = { ...state.profile.look, outfit: { ...state.profile.look.outfit, [slot]: itemId } };
  const events: DomainEvent[] = [];
  let next: CharacterState = { ...state, profile: { ...state.profile, look }, progress: { ...state.progress, metrics: bump(state.progress.metrics, 'dressChanges') } };
  if (wasPurchased(state, itemId)) next = advanceStories(next, ctx.catalog, events, (step) => step.type === 'use');
  return done(next, { type: 'Look' }, events);
}

function setAppearance(state: CharacterState, patch: Partial<Appearance>): Result<CommandOutcome> {
  const current = state.profile.look.appearance;
  const appearance: Appearance = {
    skin: isSkin(patch.skin) ? patch.skin : current.skin,
    eyes: isEye(patch.eyes) ? patch.eyes : current.eyes,
  };
  if (appearance.skin === current.skin && appearance.eyes === current.eyes) return done(state, { type: 'Look' });
  return done({ ...state, profile: { ...state.profile, look: { ...state.profile.look, appearance } } }, { type: 'Look' });
}

// ───────────────────────── 房间 ─────────────────────────

function placeFurniture(
  state: CharacterState,
  instanceId: string,
  x: number,
  y: number,
  rotation: number,
  ctx: CommandContext,
): Result<CommandOutcome> {
  const instance = state.inventory.furniture.find((entry) => entry.instanceId === instanceId);
  if (!instance) return fail('NOT_OWNED', '你还没有这件家具');
  const def = ctx.catalog.furniture.get(instance.furnitureId);
  if (!def) return fail('NOT_FOUND', '没有这件家具');
  if (!def.rooms.includes('home')) return fail('NOT_ALLOWED', '这件家具不是摆在小屋里的');
  const turns = normalizeRotation(def, rotation);
  if (!canPlace(ctx.catalog.furniture, state.room.furniture, def, x, y, turns, instanceId)) return fail('CANNOT_PLACE', '这里放不下，换个地方试试');
  const existing = state.room.furniture.find((entry) => entry.instanceId === instanceId);
  if (existing && existing.x === x && existing.y === y && existing.rotation === turns) return done(state, { type: 'Furniture' });
  // 松手只提交一次放置；坐标是整数格子，不写每帧的拖动过程
  const item: PlacedFurniture = { instanceId, furnitureId: def.id, x, y, rotation: turns };
  const furniture = existing ? state.room.furniture.map((entry) => (entry.instanceId === instanceId ? item : entry)) : [...state.room.furniture, item];
  const events: DomainEvent[] = [];
  let next: CharacterState = { ...state, room: { ...state.room, furniture }, progress: { ...state.progress, metrics: bump(state.progress.metrics, 'placed') } };
  next = advanceStories(next, ctx.catalog, events, (step) => step.type === 'place');
  if (wasPurchased(state, def.id)) next = advanceStories(next, ctx.catalog, events, (step) => step.type === 'use');
  return done(next, { type: 'Furniture' }, events);
}

function storeFurniture(state: CharacterState, instanceId: string): Result<CommandOutcome> {
  if (!state.room.furniture.some((entry) => entry.instanceId === instanceId)) return done(state, { type: 'Furniture' });
  return done({ ...state, room: { ...state.room, furniture: state.room.furniture.filter((entry) => entry.instanceId !== instanceId) } }, { type: 'Furniture' });
}

// ───────────────────────── 伙伴 ─────────────────────────

function interactPet(state: CharacterState, action: string, ctx: CommandContext): Result<CommandOutcome> {
  const def = petDefOf(state, ctx.catalog);
  if (!def) return fail('NOT_FOUND', '还没有伙伴');
  if (!def.actions.includes(action)) return fail('NOT_FOUND', '伙伴不会这个动作');
  if (!petActionUnlocked(state.pet, action)) return fail('LOCKED', '多陪陪它，这个动作就会解锁啦');
  const events: DomainEvent[] = [];
  // 睡觉是开关；睡着的时候做别的动作，只是把它轻轻叫醒
  if (action === 'sleep') {
    return done({ ...state, pet: { ...state.pet, sleeping: !state.pet.sleeping } }, { type: 'Pet', action, coins: 0 }, events);
  }
  if (state.pet.sleeping) return done({ ...state, pet: { ...state.pet, sleeping: false } }, { type: 'Pet', action: 'wake', coins: 0 }, events);

  let pet = {
    ...state.pet,
    affinity: state.pet.affinity + 1,
    mood: Math.min(100, state.pet.mood + 5),
    favoriteFound: state.pet.favoriteFound || action === def.favorite,
  };
  let inventory = state.inventory;
  let progress = state.progress;
  // 每个动作只有第一次做有小小奖励；重复互动能增进感情，但不发工资
  const key = petFirstActionKey(action);
  let coins = 0;
  if (!progress.claimed.includes(key)) {
    coins = ctx.catalog.economy.petFirstActionCoins;
    inventory = addCoins(inventory, coins);
    progress = { ...progress, claimed: [...progress.claimed, key] };
    events.push({ type: 'PetReaction', action, coins });
  }
  if (!pet.firstActions.includes(action)) pet = { ...pet, firstActions: [...pet.firstActions, action] };
  progress = { ...progress, metrics: bump(progress.metrics, 'petActions') };
  let next: CharacterState = { ...state, pet, inventory, progress };
  next = advanceStories(next, ctx.catalog, events, (step) => step.type === 'pet');
  return done(next, { type: 'Pet', action, coins }, events);
}

function setPetAccessory(state: CharacterState, itemId: string, ctx: CommandContext): Result<CommandOutcome> {
  const item = ctx.catalog.items.get(itemId);
  if (!item || item.slot !== 'petAcc') return fail('NOT_FOUND', '没有这件饰品');
  if (!state.inventory.ownedItems.includes(itemId)) return fail('NOT_OWNED', '还没有买这件饰品');
  if (state.pet.accessory === itemId) return done(state, { type: 'Look' });
  return done({ ...state, pet: { ...state.pet, accessory: itemId } }, { type: 'Look' });
}

// ───────────────────────── 精品店与愿望单 ─────────────────────────

/** 这件商品玩家是不是已经拥有（家具看有没有实例） */
export function ownsProduct(state: CharacterState, catalog: ContentCatalog, itemId: string): boolean {
  if (catalog.items.has(itemId)) return state.inventory.ownedItems.includes(itemId);
  if (catalog.themes.has(itemId)) return state.inventory.ownedThemes.includes(itemId);
  return state.inventory.furniture.some((entry) => entry.furnitureId === itemId);
}

/** 买一件商品。requestId 用来去重：同一个请求重试多少次都只扣一次钱 */
function buyItem(state: CharacterState, requestId: string, itemId: string, ctx: CommandContext): Result<CommandOutcome> {
  const catalog = ctx.catalog;
  if (typeof requestId !== 'string' || !requestId) return fail('INVALID_INPUT');
  const replay = state.progress.purchases.find((entry) => entry.requestId === requestId);
  if (replay) return done(state, { type: 'Bought', itemId: replay.itemId, price: 0, replay: true });

  const item = catalog.items.get(itemId);
  const furniture = catalog.furniture.get(itemId);
  const theme = catalog.themes.get(itemId);
  const price = item?.price ?? furniture?.price ?? theme?.price;
  if (price === undefined || item?.none) return fail('NOT_FOUND', '没有这件商品');
  let inventory = state.inventory;
  if (item) {
    // 永久道具不能重复付费
    if (inventory.ownedItems.includes(item.id)) return fail('ALREADY_DONE', '已经拥有这件啦');
    inventory = { ...inventory, ownedItems: [...inventory.ownedItems, item.id] };
  } else if (theme) {
    if (inventory.ownedThemes.includes(theme.id)) return fail('ALREADY_DONE', '已经拥有这个主题啦');
    inventory = { ...inventory, ownedThemes: [...inventory.ownedThemes, theme.id] };
  } else if (furniture) {
    // 家具是有数量的库存，可以买多件，每件一个稳定的实例 ID
    const taken = new Set(inventory.furniture.map((entry) => entry.instanceId));
    let serial = inventory.furniture.filter((entry) => entry.furnitureId === furniture.id).length + 1;
    while (taken.has(`f_${furniture.id}_${serial}`)) serial += 1;
    inventory = { ...inventory, furniture: [...inventory.furniture, { instanceId: `f_${furniture.id}_${serial}`, furnitureId: furniture.id }] };
  }
  if (inventory.coins < price) return fail('INSUFFICIENT_COINS', `还差 ${price - inventory.coins} 个星星币`);
  inventory = { ...inventory, coins: inventory.coins - price };

  const purchases = [
    ...state.progress.purchases.filter((entry) => ctx.now - entry.at < PURCHASE_REPLAY_WINDOW_MS),
    { requestId, itemId, at: ctx.now },
  ].slice(-PURCHASE_LOG_LIMIT);
  const events: DomainEvent[] = [{ type: 'Purchase', itemId, price }];
  let next: CharacterState = { ...state, inventory, progress: { ...state.progress, purchases, metrics: bump(state.progress.metrics, 'bought') } };
  next = advanceStories(next, catalog, events, (step) => step.type === 'buy');
  return done(next, { type: 'Bought', itemId, price, replay: false }, events);
}

function addWish(state: CharacterState, itemId: string, ctx: CommandContext): Result<CommandOutcome> {
  const catalog = ctx.catalog;
  if (!catalog.items.has(itemId) && !catalog.furniture.has(itemId) && !catalog.themes.has(itemId)) return fail('NOT_FOUND', '没有这件商品');
  if (state.quests.wishes.includes(itemId)) return done(state, { type: 'Ignored' });
  if (ownsProduct(state, catalog, itemId)) return fail('ALREADY_DONE', '已经拥有啦');
  if (state.quests.wishes.length >= catalog.economy.maxActiveWishes) {
    return fail('LIMIT_EXCEEDED', `愿望单最多放 ${catalog.economy.maxActiveWishes} 个，先去掉一个吧`);
  }
  return done({ ...state, quests: { ...state.quests, wishes: [...state.quests.wishes, itemId] } }, { type: 'Ignored' });
}

function removeWish(state: CharacterState, itemId: string): Result<CommandOutcome> {
  if (!state.quests.wishes.includes(itemId)) return done(state, { type: 'Ignored' });
  return done({ ...state, quests: { ...state.quests, wishes: state.quests.wishes.filter((id) => id !== itemId) } }, { type: 'Ignored' });
}

// ───────────────────────── 故事 ─────────────────────────

function storyTalkDone(state: CharacterState, storyId: string, ctx: CommandContext): Result<CommandOutcome> {
  const story = state.quests.stories[storyId];
  if (!story || story.status !== 'active' || ctx.catalog.stories.get(storyId)?.steps[story.stepIndex]?.type !== 'talk') {
    return fail('NOT_ALLOWED', '现在没有要听的对话');
  }
  const events: DomainEvent[] = [];
  return done(advanceStories(state, ctx.catalog, events, (step) => step.type === 'talk', storyId), { type: 'Story', storyId }, events);
}

function storyChoice(state: CharacterState, storyId: string, option: number, ctx: CommandContext): Result<CommandOutcome> {
  const def = ctx.catalog.stories.get(storyId);
  if (!def) return fail('NOT_FOUND', '没有这段故事');
  const events: DomainEvent[] = [];
  const next = chooseStoryOption(state, def, option, ctx.catalog, events);
  if (!next) return fail('NOT_ALLOWED', '现在没有可选的分支');
  return done(next, { type: 'Story', storyId }, events);
}

function skipStoryCommand(state: CharacterState, storyId: string, ctx: CommandContext): Result<CommandOutcome> {
  const def = ctx.catalog.stories.get(storyId);
  if (!def || !def.skippable) return fail('NOT_ALLOWED', '这段故事不能跳过');
  const events: DomainEvent[] = [];
  const next = skipStory(state, def, ctx.catalog, events);
  if (next === state) return fail('NOT_ALLOWED', '这段故事已经结束了');
  return done(next, { type: 'Story', storyId }, events);
}
