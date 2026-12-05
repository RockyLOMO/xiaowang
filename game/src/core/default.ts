/**
 * 默认值与数据整理。
 * 任何进入存档的外部数据（新建角色、导入、旧档迁移）都经过这里的 normalize：
 * 不认识的物品 ID 不会写进造型，而是保留在「兼容记录」里。
 */
import { SYSTEM_VOICE, type Content } from './content';
import { normalizeGarden } from './garden';
import type {
  Appearance,
  Look,
  Outfit,
  PetKind,
  PlacedFurniture,
  RoomRecord,
  RoomTheme,
  RoomTime,
  RoomWeather,
  SaveData,
  SettingsRecord,
} from './types';
import { SLOTS } from './types';
import { clone } from './rng';
import { canPlace, findFreeSpot } from './room';
import { orderQuests } from './quests';

export const DEFAULT_OUTFIT: Outfit = {
  hairStyle: 'hair_long',
  hairColor: 'hairc_yellow',
  dress: 'dress_pink',
  shoes: 'shoes_pink',
  crown: 'crown_gold',
  bag: 'bag_none',
  wings: 'wings_none',
  wand: 'wand_none',
  lips: 'lips_natural',
  blush: 'blush_pink',
  eyeshadow: 'eyes_none',
};

export const DEFAULT_APPEARANCE: Appearance = { skin: 'peach', eyes: 'violet' };
export const SKIN_IDS = ['peach', 'cream', 'honey', 'cocoa'] as const;
export const EYE_IDS = ['violet', 'brown', 'blue', 'green'] as const;
export const DEFAULT_THEME = 'strawberry';
export const FAIRY_NAMES = [
  '苏小莓', '小星莓', '草莓酱', '甜甜', '朵朵', '小彩虹', '桃桃', '布丁', '月亮', '花花', '奶糖', '小云朵',
];

/** 角色创建时可选的免费初始穿搭：3 套衣服、2 种鞋、头饰 / 包包 */
export const STARTER_DRESS_IDS = ['dress_pink', 'dress_blue', 'dress_yellow'];
export const STARTER_SHOE_IDS = ['shoes_pink', 'shoes_white'];

export function newOutfit(patch?: Partial<Record<string, string>>): Outfit {
  return { ...DEFAULT_OUTFIT, ...(patch ?? {}) };
}

export function normalizeAppearance(input?: Partial<Appearance> | null): Appearance {
  const skin = input?.skin;
  const eyes = input?.eyes;
  return {
    skin: skin && (SKIN_IDS as readonly string[]).includes(skin) ? skin : DEFAULT_APPEARANCE.skin,
    eyes: eyes && (EYE_IDS as readonly string[]).includes(eyes) ? eyes : DEFAULT_APPEARANCE.eyes,
  };
}

export function normalizeOutfit(
  input: Partial<Record<string, string>> | null | undefined,
  content: Content,
): { outfit: Outfit; unknownIds: string[] } {
  const outfit = { ...DEFAULT_OUTFIT };
  const unknownIds: string[] = [];
  if (input) {
    for (const slot of SLOTS) {
      const id = input[slot];
      if (typeof id !== 'string' || !id) continue;
      const item = content.item(id);
      if (item && item.slot === slot) outfit[slot] = id;
      else unknownIds.push(id);
    }
  }
  return { outfit, unknownIds };
}

export function normalizeLook(
  look: Partial<Look> | null | undefined,
  content: Content,
): { look: Look; unknownIds: string[] } {
  const { outfit, unknownIds } = normalizeOutfit(look?.outfit, content);
  return { look: { appearance: normalizeAppearance(look?.appearance), outfit }, unknownIds };
}

export function defaultSettings(characterId: string, restMinutes: number, voiceEn: string = SYSTEM_VOICE): SettingsRecord {
  return {
    characterId,
    sound: true,
    bgm: true,
    motion: true,
    voice: true,
    restMinutes,
    curriculum: 'both',
    subjectRatio: 'even',
    parentPin: '',
    voiceEn,
    voiceFallback: true,
    languageMode: 'en-zh',
    actionVoice: true,
    chineseNarration: false,
  };
}

export function themeOf(content: Content, themeId: string): RoomTheme {
  return content.roomThemes.get(themeId) ?? content.raw.items.roomThemes[0];
}

export function makeRoom(
  characterId: string,
  room: 'home' | 'bakery',
  themeId: string,
  furniture: PlacedFurniture[] = [],
): RoomRecord {
  return {
    roomId: `${characterId}:${room}`,
    characterId,
    themeId,
    furniture,
    ambience: { time: 'day', weather: 'sunny' },
    petSpot: { kind: 'floor', x: 0.5, y: 0.86 },
    layouts: [],
  };
}

/** 新家自带的免费基础家具（永远保留，不消耗金币） */
export function homeStarterFurniture(): { instanceId: string; furnitureId: string }[] {
  return [
    { instanceId: 'f_bed', furnitureId: 'bed' },
    { instanceId: 'f_table', furnitureId: 'table' },
    { instanceId: 'f_rug', furnitureId: 'rug' },
    { instanceId: 'f_lamp', furnitureId: 'lamp' },
  ];
}

export const WELCOME_FURNITURE_FLAG = 'grant:welcome-furniture-v1';
const WELCOME_FURNITURE = ['wardrobe', 'sofa', 'bookshelf', 'clock', 'teddy', 'plant', 'toybox', 'petbed', 'cushion', 'cloud_chair'];

export function welcomeFurniture() {
  return WELCOME_FURNITURE.map((id) => ({ instanceId: 'welcome_' + id, furnitureId: id }));
}

export function homeStarterPlacement(now: number): PlacedFurniture[] {
  const base = [
    { instanceId: 'f_bed', furnitureId: 'bed', x: 0, y: 2, rotation: 0 },
    { instanceId: 'f_table', furnitureId: 'table', x: 7, y: 3, rotation: 0 },
    { instanceId: 'f_rug', furnitureId: 'rug', x: 3, y: 3, rotation: 0 },
    { instanceId: 'f_lamp', furnitureId: 'lamp', x: 9, y: 1, rotation: 0 },
  ];
  return base.map((p, i) => ({ ...p, z: 0, state: {}, placedAt: now + i }));
}

export const PET_KINDS: readonly PetKind[] = ['cat', 'rabbit', 'dog', 'duck'];

export const ROOM_TIMES: readonly RoomTime[] = ['morning', 'day', 'evening', 'night'];
export const ROOM_WEATHERS: readonly RoomWeather[] = ['sunny', 'rainy', 'snowy'];

/** 根据真实世界本地时间自动判断时段：早晨 / 白天 / 傍晚 / 夜晚 */
export function autoRoomTime(date = new Date()): RoomTime {
  const mins = date.getHours() * 60 + date.getMinutes();
  if (mins >= 5 * 60 && mins < 9 * 60) return 'morning';
  if (mins >= 9 * 60 && mins < 17 * 60) return 'day';
  if (mins >= 17 * 60 && mins < 19 * 60 + 30) return 'evening';
  return 'night';
}

/** 冬季（12 月、1 月、2 月） */
export function isWinterSeason(date = new Date()): boolean {
  const m = date.getMonth();
  return m === 11 || m === 0 || m === 1;
}

/** 随机切换天气：晴天概率最大；冬季随机池包含雪天 */
export function randomRoomWeather(date = new Date(), rand = Math.random()): RoomWeather {
  if (isWinterSeason(date)) {
    if (rand < 0.6) return 'sunny';
    if (rand < 0.8) return 'snowy';
    return 'rainy';
  }
  return rand < 0.75 ? 'sunny' : 'rainy';
}

export const NICKNAME_MAX = 12;
export const PET_NAME_MAX = 8;
export const PRESET_NAME_MAX = 8;

/** 去掉控制字符并限制长度；昵称只通过 textContent 显示 */
export function cleanText(text: unknown, max: number): string {
  if (typeof text !== 'string') return '';
  return text.replace(/[\u0000-\u001f\u007f<>]/g, '').trim().slice(0, max);
}

/**
 * 补全存档缺省字段：读取、导入、迁移后都会调用。
 * 以后新增字段只需要在这里补默认值，不会破坏旧存档。
 * 注意：就地整理并返回同一个对象；调用方传入的必须是刚读出来、可以独占的数据。
 */
export function fillSaveDefaults(save: SaveData, content: Content): SaveData {
  const s = save;
  const compatUnknown = new Set<string>(s.progress?.compat?.unknownItemIds ?? []);

  const pushUnknown = (ids: string[]) => {
    for (const id of ids) compatUnknown.add(id);
  };

  // 角色
  const look = normalizeLook(
    { appearance: s.profile?.appearance, outfit: s.profile?.outfit },
    content,
  );
  pushUnknown(look.unknownIds);
  s.profile = {
    characterId: String(s.profile?.characterId ?? ''),
    nickname: cleanText(s.profile?.nickname, NICKNAME_MAX) || '苏小莓',
    appearance: look.look.appearance,
    outfit: look.look.outfit,
    themeId: s.profile?.themeId ?? DEFAULT_THEME,
    createdAt: Number(s.profile?.createdAt) || 0,
    updatedAt: Number(s.profile?.updatedAt) || 0,
    lastScene: typeof s.profile?.lastScene === 'string' ? s.profile.lastScene : 'home',
    tutorialDone: !!s.profile?.tutorialDone,
    revision: Number(s.profile?.revision) || 0,
    schemaVersion: 1,
  };
  if (!content.roomThemes.has(s.profile.themeId)) s.profile.themeId = DEFAULT_THEME;

  // 进度
  const p = s.progress ?? ({} as SaveData['progress']);
  s.progress = {
    characterId: s.profile.characterId,
    unlocks: Array.isArray(p.unlocks) ? [...new Set(p.unlocks.filter((u) => typeof u === 'string'))] : [],
    storyFlags: p.storyFlags && typeof p.storyFlags === 'object' ? { ...p.storyFlags } : {},
    milestones: Array.isArray(p.milestones) ? [...new Set(p.milestones.filter((m) => typeof m === 'string'))] : [],
    claimedEventIds: Array.isArray(p.claimedEventIds) ? p.claimedEventIds.filter((c) => typeof c === 'string') : [],
    stickers: Array.isArray(p.stickers) ? [...new Set(p.stickers.filter((x) => typeof x === 'string' && content.stickers.has(x)))] : [],
    discovered: Array.isArray(p.discovered)
      ? [...new Set(p.discovered.filter((x) => typeof x === 'string'))]
      : [],
    visited: p.visited && typeof p.visited === 'object' ? { ...p.visited } : {},
    wishCursor: Number(p.wishCursor) || 0,
    metrics: p.metrics && typeof p.metrics === 'object' ? { ...p.metrics } : {},
    compat: { unknownItemIds: [...compatUnknown], ...(p.compat?.legacy ? { legacy: p.compat.legacy } : {}) },
  };

  // 背包
  const inv = s.inventory ?? ({} as SaveData['inventory']);
  const knownItems = new Set(content.items.keys());
  const unknownOwned = (Array.isArray(inv.ownedItems) ? inv.ownedItems : []).filter((id) => !knownItems.has(id));
  pushUnknown(unknownOwned);
  const recipes = content.raw.recipes.recipes.map((r) => r.id);
  s.inventory = {
    characterId: s.profile.characterId,
    coins: Math.max(0, Math.trunc(Number(inv.coins) || 0)),
    stars: Math.max(0, Math.trunc(Number(inv.stars) || 0)),
    ownedItems: Array.isArray(inv.ownedItems)
      ? [...new Set(inv.ownedItems.filter((id: string) => knownItems.has(id)))]
      : [],
    ownedThemes: Array.isArray(inv.ownedThemes)
      ? [...new Set(inv.ownedThemes.filter((id: string) => content.roomThemes.has(id)))]
      : [],
    furniture: Array.isArray(inv.furniture)
      ? inv.furniture.filter((f) => f && content.furniture.has(f.furnitureId))
      : [],
    recipes: Array.isArray(inv.recipes) ? [...new Set(inv.recipes.filter((id: string) => recipes.includes(id)))] : [],
    presets: Array.isArray(inv.presets) ? inv.presets : [],
    customRecipes: Array.isArray(inv.customRecipes) ? inv.customRecipes : [],
  };
  s.inventory.presets = s.inventory.presets.map((preset) => {
    const norm = normalizeOutfit(preset.outfit, content);
    pushUnknown(norm.unknownIds);
    return { id: String(preset.id), name: cleanText(preset.name, PRESET_NAME_MAX) || '我的搭配', outfit: norm.outfit };
  });
  for (const id of content.raw.items.items) {
    if (id.price === 0 && !s.inventory.ownedItems.includes(id.id)) s.inventory.ownedItems.push(id.id);
  }
  for (const f of homeStarterFurniture()) {
    if (!s.inventory.furniture.some((x) => x.instanceId === f.instanceId)) s.inventory.furniture.push(f);
  }
  if (!s.inventory.ownedThemes.includes(s.profile.themeId)) s.inventory.ownedThemes.push(s.profile.themeId);

  // 房间
  const defs = content.furniture;
  const rooms: RoomRecord[] = Array.isArray(s.rooms) ? s.rooms : [];
  for (const key of ['home', 'bakery'] as const) {
    if (!rooms.some((r) => r?.roomId === `${s.profile.characterId}:${key}`)) {
      rooms.push(makeRoom(s.profile.characterId, key, key === 'home' ? s.profile.themeId : DEFAULT_THEME));
    }
  }
  s.rooms = rooms
    .filter((r) => r && typeof r.roomId === 'string')
    .map((r, i) => {
      const placed = (Array.isArray(r.furniture) ? r.furniture : []).filter(
        (p): p is PlacedFurniture => !!p && defs.has(p.furnitureId),
      );
      return {
        roomId: r.roomId,
        characterId: s.profile.characterId,
        themeId: content.roomThemes.has(r.themeId) ? r.themeId : DEFAULT_THEME,
        furniture: placed.map((p, j) => ({
          instanceId: String(p.instanceId || `f_${i}_${j}`),
          furnitureId: p.furnitureId,
          x: Number(p.x) || 0,
          y: Number(p.y) || 0,
          rotation: Number(p.rotation) || 0,
          z: Number(p.z) || 0,
          state: p.state && typeof p.state === 'object' ? { ...p.state } : {},
          placedAt: Number(p.placedAt) || j,
        })),
        ambience: {
          time: ROOM_TIMES.includes(r.ambience?.time as RoomTime) ? (r.ambience.time as RoomTime) : 'day',
          weather: ROOM_WEATHERS.includes(r.ambience?.weather as RoomWeather) ? (r.ambience.weather as RoomWeather) : 'sunny',
        },
        petSpot: r.petSpot && typeof r.petSpot === 'object' ? clone(r.petSpot) : { kind: 'floor' as const, x: 0.5, y: 0.86 },
        layouts: Array.isArray(r.layouts) ? clone(r.layouts) : [],
      };
    });
  // 摆放的实例必须存在于背包里
  const instanceIds = new Set(s.inventory.furniture.map((f) => f.instanceId));
  for (const room of s.rooms) {
    for (const p of room.furniture) {
      if (!instanceIds.has(p.instanceId)) {
        s.inventory.furniture.push({ instanceId: p.instanceId, furnitureId: p.furnitureId });
        instanceIds.add(p.instanceId);
      }
    }
    // 被压住 / 越界的家具挪到能放下的位置
    const defs2 = content.furniture;
    for (const p of room.furniture) {
      const def = defs2.get(p.furnitureId);
      if (!def) continue;
      if (!canPlace(defs2, room.furniture, def, p.x, p.y, p.rotation, p.instanceId)) {
        const spot = findFreeSpot(defs2, room.furniture, def);
        if (spot) {
          p.x = spot.x;
          p.y = spot.y;
          p.rotation = 0;
        }
      }
    }
  }

  // 宠物
  const pet = s.pet ?? ({} as SaveData['pet']);
  const petDef = content.petDef(pet.kind);
  const kind: PetKind = petDef ? petDef.id : 'rabbit';
  const def = content.petDef(kind)!;
  const unlocked = Array.isArray(pet.unlockedActions) ? pet.unlockedActions.filter((a) => def.actions.includes(a as never)) : [];
  s.pet = {
    characterId: s.profile.characterId,
    kind,
    name: cleanText(pet.name, PET_NAME_MAX) || def.defaultName,
    accessory: content.item(pet.accessory ?? '')?.slot === 'petAcc' ? pet.accessory : 'petacc_none',
    affinity: Math.max(0, Math.trunc(Number(pet.affinity) || 0)),
    mood: Math.max(0, Math.min(100, Number(pet.mood) || 80)),
    firstActions: Array.isArray(pet.firstActions) ? [...new Set(pet.firstActions)] : [],
    unlockedActions: unlocked.length ? unlocked : ['feed', 'pet', 'play'],
    favoriteFound: !!pet.favoriteFound,
    sleeping: !!pet.sleeping,
  };

  // 居民
  const npcs = s.npcs ?? ({} as SaveData['npcs']);
  const outfits: Record<string, Outfit> = {};
  for (const [id, outfit] of Object.entries(npcs.outfits ?? {})) {
    if (!content.npcs.has(id)) continue;
    const norm = normalizeOutfit(outfit as Partial<Record<string, string>>, content);
    pushUnknown(norm.unknownIds);
    outfits[id] = norm.outfit;
  }
  s.npcs = {
    characterId: s.profile.characterId,
    outfits,
    friendship: { ...(npcs.friendship ?? {}) },
    flags: { ...(npcs.flags ?? {}) },
  };

  s.quests = orderQuests(
    (Array.isArray(s.quests) ? s.quests : []).filter((q) => q && content.templates.has(q.templateId) && q.status === 'active'),
  );

  // 任务和照片是按主键（随机 id）从 IndexedDB 读回的，这里恢复成固定顺序：
  // 照片按拍摄时间从早到晚（相册满了时淘汰最旧的一张，靠的就是这个顺序）
  s.album = (Array.isArray(s.album) ? s.album.filter((a) => a && typeof a.photoId === 'string') : []).sort(
    (a, b) => (Number(a.createdAt) || 0) - (Number(b.createdAt) || 0) || (a.photoId < b.photoId ? -1 : a.photoId > b.photoId ? 1 : 0),
  );

  const lr = s.learning ?? ({} as SaveData['learning']);
  s.learning = {
    characterId: s.profile.characterId,
    skills: lr.skills && typeof lr.skills === 'object' ? clone(lr.skills) : {},
    levels: lr.levels && typeof lr.levels === 'object' ? { ...lr.levels } : {},
    streaks: lr.streaks && typeof lr.streaks === 'object' ? { ...lr.streaks } : {},
    recent: Array.isArray(lr.recent) ? lr.recent : [],
  };

  // 花园（P1 新增）：这个功能上线之前存的档没有这一项，补成 4 块空花圃
  s.garden = normalizeGarden(s.garden, s.profile.characterId);

  const st = s.settings ?? ({} as SaveData['settings']);
  s.settings = {
    ...defaultSettings(s.profile.characterId, content.raw.economy.restDefaultMinutes, content.defaultVoice()),
    ...(st && typeof st === 'object' ? st : {}),
    characterId: s.profile.characterId,
  };
  s.settings.restMinutes = Math.max(0, Math.min(180, Math.trunc(Number(s.settings.restMinutes) || 0)));
  if (!['g1', 'g2', 'both'].includes(s.settings.curriculum)) s.settings.curriculum = 'both';
  if (!['even', 'math', 'english'].includes(s.settings.subjectRatio)) s.settings.subjectRatio = 'even';
  s.settings.parentPin = typeof s.settings.parentPin === 'string' ? s.settings.parentPin.replace(/\D/g, '').slice(0, 8) : '';
  // 英语朗读的声音包：旧存档里没有这一项，或者存的是这个版本不认识的声音包，就用默认的那一套
  if (s.settings.voiceEn !== SYSTEM_VOICE && !content.voice(String(s.settings.voiceEn))) s.settings.voiceEn = content.defaultVoice();
  // 系统语音兜底：旧存档没有这一项，按开启处理
  s.settings.voiceFallback = s.settings.voiceFallback !== false;
  if (!['en-zh', 'en', 'zh-en'].includes(s.settings.languageMode)) s.settings.languageMode = 'en-zh';
  s.settings.actionVoice = s.settings.actionVoice !== false;
  s.settings.chineseNarration = s.settings.chineseNarration === true;
  return s;
}
