/**
 * 领域类型定义。
 * 规则核心（src/core）只依赖这里的内容类型与存档类型，不接触 IndexedDB 和 DOM。
 */

// ───────────────────── 场景 ─────────────────────
export type SceneId = 'town' | 'home' | 'salon' | 'bakery' | 'shop' | 'album';
export const SCENE_IDS: readonly SceneId[] = ['town', 'home', 'salon', 'bakery', 'shop', 'album'];
export type RoomId = 'home' | 'bakery';

// ───────────────────── 角色外观 ─────────────────────
/** 造型槽位：发型、发色、裙子、鞋子、皇冠、包包、翅膀、魔法棒、眼影、腮红、口红 */
export const SLOTS = [
  'hairStyle', 'hairColor', 'dress', 'shoes', 'crown', 'bag', 'wings', 'wand', 'lips', 'blush', 'eyeshadow',
] as const;
export type Slot = (typeof SLOTS)[number];
export type Outfit = Record<Slot, string>;

export interface Appearance {
  skin: string;
  eyes: string;
}
export interface Look {
  appearance: Appearance;
  outfit: Outfit;
}
export type Expression = 'smile' | 'happy' | 'wink' | 'surprised' | 'sleepy';
export type Pose = 'stand' | 'wave' | 'twirl' | 'jump' | 'sit';
export type Species = 'human' | 'rabbit' | 'bear' | 'kitty' | 'fox' | 'sheep';
export type PetKind = 'cat' | 'rabbit' | 'dog';
export type PetActionId = 'feed' | 'pet' | 'play' | 'brush' | 'wash' | 'sleep';

// ───────────────────── 静态内容 ─────────────────────
export type ItemCategory = 'hair' | 'dress' | 'makeup' | 'accessory' | 'shoes' | 'pet';
export interface ItemDef {
  id: string;
  slot: Slot | 'petAcc';
  en: string;
  zh: string;
  price: number;
  color?: string;
  accent?: string;
  shade?: string;
  hairStyle?: 'long' | 'twin' | 'bob' | 'buns' | 'curly' | 'pony';
  trim?: 'none' | 'starry' | 'ruffle' | 'lace' | 'polka' | 'bows' | 'hearts';
  gradient?: 'aurora';
  glass?: boolean;
  variant?: string;
  /** 「不戴 / 卸掉」这类空槽位物品 */
  none?: boolean;
  /** 关联的英语词 id（skills.json words[].id） */
  words: string[];
  /** 时装秀主题标签 */
  tags: string[];
  assetId: string;
}
export interface FurnitureDef {
  id: string;
  name: string;
  en: string;
  zh: string;
  w: number;
  h: number;
  artW: number;
  artH: number;
  price: number;
  rooms: RoomId[];
  wall?: boolean;
  layer?: 'rug';
  rotatable?: boolean;
  interactive: string[];
  canHoldPet?: boolean;
  words: string[];
  assetId: string;
}
export interface RoomTheme {
  id: string;
  name: string;
  price: number;
  wall: string;
  wallPattern: string;
  floor: string;
  floorLine: string;
  curtain: string;
  accent: string;
  assetId: string;
}
export interface ItemsContent {
  version: string;
  categories: { id: ItemCategory; label: string; slots: string[] }[];
  items: ItemDef[];
  furniture: FurnitureDef[];
  roomThemes: RoomTheme[];
}

export interface WordDef {
  id: string;
  en: string;
  zh: string;
  theme: string;
  gradeHint: string;
}
export interface PatternDef {
  id: string;
  en: string;
  zh: string;
  slots: number;
  kinds?: string[];
}
export interface SkillsContent {
  version: string;
  verified: boolean;
  note: string;
  words: WordDef[];
  patterns: PatternDef[];
}

export interface IngredientDef {
  id: string;
  en: string;
  zh: string;
  color: string;
  icon: string;
}
export interface RecipeDef {
  id: string;
  name: string;
  en: string;
  price: number;
  vessel: 'plate' | 'cup' | 'glass';
  process: string[];
  toppings: string[];
  known: boolean;
  ingredients: { id: string; count: number }[];
  assetId: string;
}
export interface RecipesContent {
  version: string;
  ingredients: IngredientDef[];
  toppings: string[];
  recipes: RecipeDef[];
}

export interface NpcDef {
  id: string;
  name: string;
  en: string;
  species: Species;
  role?: string;
  likes: string[];
  home: string;
  look: Look;
  hello: string[];
  bye: string[];
  lines: string[];
}
export interface NpcsContent {
  version: string;
  npcs: NpcDef[];
}

export interface EconomyContent {
  version: string;
  note: string;
  startCoins: number;
  maxProfiles: number;
  maxActiveWishes: number;
  maxPresets: number;
  maxPhotos: number;
  restDefaultMinutes: number;
  walkinOrder: { coins: [number, number]; stars: number };
  discovery: { coins: number; stars: number };
  petFirstAction: { coins: number; stars: number };
  shopHelp: { coins: [number, number]; stars: number };
}

export interface SceneDef {
  id: SceneId;
  name: string;
  icon: string;
  unlock: string;
  unlockHint?: string;
}
export interface ComingSoonDef {
  id: string;
  name: string;
  icon: string;
  unlock: string;
  hint: string;
}
export interface PhotoBackground {
  id: string;
  name: string;
  assetId: string;
}
export interface FashionTheme {
  id: string;
  name: string;
  icon: string;
  tags: string[];
  hint: string;
  need: number;
}
export type StickerUnlock =
  | { type: 'story'; id: string }
  | { type: 'metric'; id: string; count: number }
  | { type: 'recipes'; count: number }
  | { type: 'learning'; subject: 'english' | 'math'; count: number }
  | { type: 'friends'; count: number }
  | { type: 'friend'; npc: string; count: number }
  | { type: 'petFavorite' }
  | { type: 'wishes'; count: number }
  | { type: 'discoveries'; count?: number; all?: boolean };
export interface StickerDef {
  id: string;
  name: string;
  art: { src: 'icon' | 'food' | 'item' | 'npc' | 'pet' | 'furn'; id?: string; kind?: PetKind };
  unlock: StickerUnlock;
}
export interface DiscoveryDef {
  id: string;
  scene: string;
  x: number;
  y: number;
  hint: string;
}
export type MilestoneCondition =
  | { type: 'always' }
  | { type: 'story'; id: string }
  | { type: 'wishes'; count: number }
  | { type: 'recipes'; count: number };
export interface MilestoneDef {
  id: string;
  name: string;
  desc: string;
  condition: MilestoneCondition;
  goals: { label: string }[];
}
export interface PetDef {
  id: PetKind;
  name: string;
  en: string;
  defaultName: string;
  favorite: PetActionId;
  actions: PetActionId[];
  color: string;
  stroke: string;
  sound: string;
}
export interface PetActionDef {
  id: PetActionId;
  label: string;
  en: string;
}
export interface ScenesContent {
  version: string;
  scenes: SceneDef[];
  comingSoon: ComingSoonDef[];
  photoBackgrounds: PhotoBackground[];
  fashionThemes: FashionTheme[];
  stickers: StickerDef[];
  discoveries: DiscoveryDef[];
  milestones: MilestoneDef[];
  pets: PetDef[];
  petActions: PetActionDef[];
}

// ───────────────────── 任务 ─────────────────────
/** 运行时允许执行的白名单步骤类型；不从 JSON 执行任意脚本 */
export type StepDef =
  | { type: 'talk'; npc: string }
  | { type: 'visit'; scene: string }
  | { type: 'place'; furniture?: string; room?: string }
  | { type: 'dress'; subject?: string; items?: string[]; anyChange?: boolean }
  | { type: 'catwalk'; theme: string }
  | { type: 'cook'; recipe?: string; toppings?: string[]; any?: boolean; distinct?: boolean }
  | { type: 'pay'; templates?: string[]; optional?: boolean }
  | { type: 'serve'; scene: string }
  | { type: 'buy'; kind: 'item' | 'furniture' | 'theme'; maxPrice?: number }
  | { type: 'photo'; background?: string }
  | { type: 'pet'; actions?: string[] }
  | { type: 'petPlace'; furniture: string; relation: string }
  | { type: 'find'; discovery: string }
  | { type: 'interact'; key: string };

export type QuestKind = 'story' | 'wish' | 'challenge';
export interface Reward {
  coins?: [number, number];
  stars?: number;
  sticker?: string;
  items?: string[];
  unlock?: string[];
}
export interface ParamPick {
  pool: 'npc' | 'item' | 'recipe' | 'topping' | 'furniture' | 'list' | 'petAction' | 'background';
  slot?: string;
  category?: string;
  owned?: boolean;
  excludeWorn?: boolean;
  known?: boolean;
  priceMax?: number;
  priceMin?: number;
  paid?: boolean;
  placed?: boolean;
  flag?: string;
  rooms?: string[];
  values?: string[];
  distinct?: string[];
}
export interface QuestTemplate {
  id: string;
  kind: QuestKind;
  scene: SceneId;
  npc?: string;
  npcPool?: string[];
  title: string;
  summary?: string;
  prereq?: { allStories?: string[]; anyStories?: string[] };
  autoStart?: boolean;
  skippable?: boolean;
  repeat: 'once' | 'refill';
  params?: { name: string; pick: ParamPick }[];
  steps: StepDef[];
  stepTexts?: string[];
  choiceOf?: { label: string; template: string }[];
  reward: Reward;
  learning?: { subject: 'english' | 'math'; from?: 'targets' | 'preposition' };
}
export interface QuestsContent {
  version: string;
  note: string;
  templates: QuestTemplate[];
}

export interface RawContent {
  items: ItemsContent;
  skills: SkillsContent;
  recipes: RecipesContent;
  npcs: NpcsContent;
  economy: EconomyContent;
  scenes: ScenesContent;
  quests: QuestsContent;
}

// ───────────────────── 数学与英语题目 ─────────────────────
export type MathTemplateId = 'add20' | 'change' | 'mul' | 'share' | 'count' | 'add100';
export const MATH_TEMPLATE_IDS: readonly MathTemplateId[] = ['add20', 'change', 'mul', 'share', 'count', 'add100'];
export type MathTopic = 'add' | 'sub' | 'mul' | 'div' | 'count';
export type MathInput = 'money' | 'keypad' | 'objects';
export type MathHint =
  | { kind: 'make10'; a: number; b: number; need: number; rem: number }
  | { kind: 'change'; paid: number; total: number; change: number }
  | { kind: 'mul'; qty: number; unit: number }
  | { kind: 'share'; total: number; groups: number; each: number }
  | { kind: 'count'; have: number; need: number; add: number }
  | { kind: 'add100'; a: number; b: number };
export interface MathTask {
  templateId: MathTemplateId;
  level: number;
  topic: MathTopic;
  label: string;
  question: string;
  speech: string;
  answer: number;
  answerLabel: string;
  input: MathInput[];
  hint: MathHint;
}
export type Outcome = 'independent' | 'hinted' | 'skipped';

export interface EnglishPart {
  text: string;
  key: boolean;
}
export interface EnglishTarget {
  slot: string;
  itemId: string;
  en: string;
  zh: string;
}
export interface EnglishWish {
  patternId: string;
  sentence: string;
  parts: EnglishPart[];
  zh: string;
  targets: EnglishTarget[];
  skillIds: string[];
}

// ───────────────────── 存档记录 ─────────────────────
export const SCHEMA_VERSION = 1;

export interface ProfileRecord {
  characterId: string;
  nickname: string;
  appearance: Appearance;
  outfit: Outfit;
  themeId: string;
  createdAt: number;
  updatedAt: number;
  lastScene: string;
  tutorialDone: boolean;
  revision: number;
  schemaVersion: number;
}
export interface ProgressRecord {
  characterId: string;
  unlocks: string[];
  storyFlags: Record<string, boolean>;
  milestones: string[];
  claimedEventIds: string[];
  stickers: string[];
  discovered: string[];
  visited: Record<string, number>;
  wishCursor: number;
  metrics: Record<string, number>;
  compat: { unknownItemIds: string[]; legacy?: string };
}
export interface WardrobePreset {
  id: string;
  name: string;
  outfit: Outfit;
}
export interface CustomRecipe {
  id: string;
  name: string;
  recipe: string;
  toppings: string[];
  createdAt: number;
}
export interface InventoryRecord {
  characterId: string;
  coins: number;
  stars: number;
  ownedItems: string[];
  ownedThemes: string[];
  /** 每个实例只出现一次；未摆放在房间里的实例视为「收纳中」 */
  furniture: { instanceId: string; furnitureId: string }[];
  recipes: string[];
  presets: WardrobePreset[];
  customRecipes: CustomRecipe[];
}
export interface PlacedFurniture {
  instanceId: string;
  furnitureId: string;
  x: number;
  y: number;
  /** 0/1/2/3：地毯可四向旋转；其它家具 0=正向 2=镜像 */
  rotation: number;
  z: number;
  state: Record<string, string | boolean>;
  placedAt: number;
}
export type PetSpot =
  | { kind: 'floor'; x: number; y: number }
  | { kind: 'furniture'; instanceId: string; relation: 'on' | 'under' };
export interface RoomRecord {
  roomId: string;
  characterId: string;
  themeId: string;
  furniture: PlacedFurniture[];
  ambience: { time: 'day' | 'night'; weather: 'sunny' | 'rainy' };
  petSpot: PetSpot;
  layouts: { id: string; name: string; themeId: string; furniture: PlacedFurniture[] }[];
}
export interface PetRecord {
  characterId: string;
  kind: PetKind;
  name: string;
  accessory: string;
  affinity: number;
  mood: number;
  firstActions: string[];
  unlockedActions: string[];
  favoriteFound: boolean;
  sleeping: boolean;
}
export interface NpcRecord {
  characterId: string;
  outfits: Record<string, Outfit>;
  friendship: Record<string, number>;
  flags: Record<string, boolean>;
}
export type QuestStatus = 'active' | 'completed' | 'claimed' | 'skipped';
export interface StepState {
  done: string[];
  flag: boolean;
}
export interface QuestRecord {
  questId: string;
  characterId: string;
  templateId: string;
  kind: QuestKind;
  title: string;
  scene: string;
  npc: string;
  params: Record<string, string>;
  seed: number;
  stepIndex: number;
  stepState: StepState;
  cooked: string[];
  status: QuestStatus;
  createdAt: number;
}
export interface StickerPlacement {
  id: string;
  x: number;
  y: number;
  size: number;
}
export interface AlbumRecord {
  photoId: string;
  characterId: string;
  sceneId: string;
  createdAt: number;
  background: string;
  expression: Expression;
  pose: Pose;
  look: Look;
  subjectName: string;
  stickers: StickerPlacement[];
  /** 渲染所需的完整快照（导出图片失败时仍可显示） */
  svg: string;
  png?: Blob;
}
export interface SkillStat {
  independent: number;
  hinted: number;
  skipped: number;
}
export interface LearningRecord {
  characterId: string;
  skills: Record<string, SkillStat>;
  levels: Record<string, number>;
  streaks: Record<string, number>;
  recent: { at: number; skillId: string; outcome: Outcome; label: string }[];
}
export interface SettingsRecord {
  characterId: string;
  sound: boolean;
  bgm: boolean;
  motion: boolean;
  voice: boolean;
  restMinutes: number;
  curriculum: 'g1' | 'g2' | 'both';
  subjectRatio: 'even' | 'math' | 'english';
  parentPin: string;
  /** 单个英语单词和物品名用哪套声音朗读：素材清单里的声音包 id，或 'system'（设备自带语音） */
  voiceEn: string;
  migrateLegacyAsked?: boolean;
}

/** 一个角色的完整存档快照 */
export interface SaveData {
  profile: ProfileRecord;
  progress: ProgressRecord;
  inventory: InventoryRecord;
  rooms: RoomRecord[];
  pet: PetRecord;
  npcs: NpcRecord;
  quests: QuestRecord[];
  album: AlbumRecord[];
  learning: LearningRecord;
  settings: SettingsRecord;
}

// ───────────────────── 事件与动作 ─────────────────────
/** 场景提交的游戏事件，由规则核心推进任务、累计指标 */
export type GameEvent =
  | { type: 'talk'; npc: string }
  | { type: 'visit'; scene: string }
  | { type: 'place'; room: string; furniture: string }
  | { type: 'dress'; subject: string; slot: string; itemId: string }
  | { type: 'catwalk'; theme: string }
  | { type: 'cook'; recipe: string; toppings: string[] }
  | { type: 'pay'; templateId: MathTemplateId; outcome: Outcome }
  | { type: 'serve'; scene: string; recipe?: string }
  | { type: 'buy'; kind: string; id: string; price: number }
  | { type: 'photo'; background: string }
  | { type: 'pet'; action: string }
  | { type: 'petPlace'; furniture: string; relation: string }
  | { type: 'find'; discovery: string }
  | { type: 'interact'; key: string };

export type Action =
  | { type: 'event'; event: GameEvent }
  | { type: 'visit'; scene: string }
  | { type: 'setOutfit'; subject: string; outfit: Outfit }
  | { type: 'setAppearance'; appearance: Appearance }
  | { type: 'startQuest'; templateId: string; seed?: string; doneSteps?: number }
  | { type: 'skipQuest'; questId: string }
  | { type: 'skipQuestStep'; questId: string }
  | { type: 'rotateWishes' }
  | { type: 'buy'; kind: 'item' | 'furniture' | 'theme'; id: string }
  | { type: 'place'; room: RoomId; instanceId: string; x: number; y: number; rotation: number; z: number }
  | { type: 'storeFurniture'; room: RoomId; instanceId: string }
  | { type: 'setFurnitureState'; room: RoomId; instanceId: string; state: Record<string, string | boolean> }
  | { type: 'setRoomTheme'; room: RoomId; themeId: string }
  | { type: 'setAmbience'; room: RoomId; time?: 'day' | 'night'; weather?: 'sunny' | 'rainy' }
  | { type: 'saveLayout'; room: RoomId; name: string; layoutId?: string }
  | { type: 'applyLayout'; room: RoomId; layoutId: string }
  | { type: 'deleteLayout'; room: RoomId; layoutId: string }
  | { type: 'setPetSpot'; spot: PetSpot }
  | { type: 'petAction'; action: PetActionId; practice?: 'independent' | 'hinted' }
  | { type: 'petAccessory'; itemId: string }
  | { type: 'renamePet'; name: string }
  | { type: 'savePreset'; name: string; outfit: Outfit; presetId?: string }
  | { type: 'deletePreset'; presetId: string }
  | { type: 'savePhoto'; photo: Omit<AlbumRecord, 'photoId' | 'characterId'> & { photoId?: string } }
  | { type: 'deletePhoto'; photoId: string }
  | { type: 'saveCustomRecipe'; recipe: Omit<CustomRecipe, 'id' | 'createdAt'> }
  | { type: 'deleteCustomRecipe'; id: string }
  | { type: 'learning'; skillIds: string[]; outcome: Outcome; label?: string }
  | { type: 'orderServed'; orderId: string; source: 'walkin' | 'quest'; recipe: string; toppings: string[]; math?: { templateId: MathTemplateId; outcome: Outcome } }
  | { type: 'shopHelp'; orderId: string; outcome: Outcome }
  | { type: 'setSettings'; patch: Partial<SettingsRecord> }
  | { type: 'setNickname'; nickname: string }
  | { type: 'finishTutorial' };

export type JournalEntry =
  | { kind: 'reward'; coins: number; stars: number; label: string; questId?: string }
  | { kind: 'sticker'; id: string }
  | { kind: 'milestone'; id: string }
  | { kind: 'unlock'; id: string }
  | { kind: 'learned'; recipeId: string }
  | { kind: 'purchase'; id: string; price: number }
  | { kind: 'petFavorite' }
  | { kind: 'questDone'; templateId: string; title: string; choiceOf?: { label: string; template: string }[] };

export interface RuleContext {
  now: number;
  journal: JournalEntry[];
}

export class RuleError extends Error {
  constructor(public readonly code: string, message?: string) {
    super(message ?? code);
    this.name = 'RuleError';
  }
}
