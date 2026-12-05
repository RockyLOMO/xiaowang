/**
 * 领域类型定义。
 * 规则核心（src/core）只依赖这里的内容类型与存档类型，不接触 IndexedDB 和 DOM。
 */

// ───────────────────── 场景 ─────────────────────
export type SceneId = 'town' | 'home' | 'salon' | 'bakery' | 'shop' | 'album' | 'garden';
export const SCENE_IDS: readonly SceneId[] = ['town', 'home', 'salon', 'bakery', 'shop', 'album', 'garden'];
export type RoomId = 'home' | 'bakery';

/** 难度星级：1 轻松单 / 2 进阶单 / 3 派对大单。星级越高，要听和算的越多，星星币也越多 */
export type Tier = 1 | 2 | 3;
export const TIERS: readonly Tier[] = [1, 2, 3];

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
export type PetKind = 'cat' | 'rabbit' | 'dog' | 'duck';
export type PetActionId = 'feed' | 'pet' | 'play' | 'brush' | 'wash' | 'sleep';

// ───────────────────── 静态内容 ─────────────────────
export type ItemCategory = 'hair' | 'dress' | 'makeup' | 'accessory' | 'shoes' | 'pet';
export const HAIR_STYLES = ['long', 'twin', 'bob', 'buns', 'curly', 'pony', 'side_pony', 'braids', 'half_up', 'short_curls'] as const;
export interface ItemDef {
  id: string;
  slot: Slot | 'petAcc';
  en: string;
  zh: string;
  price: number;
  color?: string;
  accent?: string;
  shade?: string;
  hairStyle?: (typeof HAIR_STYLES)[number];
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
  /** 能做的互动，第一个是点一下家具时的动作；键名只能是 FURNITURE_INTERACTIONS 里的 */
  interactive: string[];
  canHoldPet?: boolean;
  words: string[];
  assetId: string;
}
/** 家具互动的全部键名：睡觉、开灯、打开、坐下、摆茶点、去美妆间、听音乐、烤一烤；P1 新增：鲜花开放（bloom）、搓泡泡（bubbles） */
export const FURNITURE_INTERACTIONS = ['sleep', 'light', 'open', 'sit', 'tea', 'mirror', 'music', 'bake', 'bloom', 'bubbles'] as const;
export interface RoomTheme {
  id: string;
  name: string;
  price: number;
  /** 建号时可以免费选的主题（只能从这几套里选；后面新加的主题都要在精品店买） */
  starter?: boolean;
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
  discovery: { coins: number; stars: number };
  petFirstAction: { coins: number; stars: number };
  shopHelp: { coins: [number, number]; stars: number };
  /** 三档难度星级的奖励：散客订单按接单时选的档位发；心愿模板的 reward 和它所在档位一致（单测核对） */
  tierRewards: Record<'1' | '2' | '3', RewardRange>;
  /** 三星单里没看中文提示、没听错就答对的「听音辨词」额外奖励 */
  listenBonus: RewardRange;
  /** 星光英语屋：一组题全部独立完成（没听错、没看提示）时的奖励 */
  englishRound: { word: RewardRange; sentence: RewardRange };
  /** 魔法花园的花束订单 */
  gardenBouquet: { tier1: RewardRange; tier2: RewardRange };
}

/** 一段星星币区间（按事件 id 确定，同一事件金额固定）和星星数 */
export interface RewardRange {
  coins: [number, number];
  stars: number;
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
export const PLAY_QUEST_SCENES = { sharing: 'bakery', bouquet: 'garden', sorting: 'home', pairs: 'home', treasure: 'town', puzzle: 'town' } as const;
export type PlayQuestMode = keyof typeof PLAY_QUEST_SCENES;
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
  | { type: 'interact'; key: string }
  /** 在魔法花园采摘某种花（跨场景故事用） */
  | { type: 'harvest'; flower: FlowerId }
  | { type: 'activity'; mode: PlayQuestMode; tier: Tier; flower?: FlowerId };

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
  /** 难度星级；不写按 1 算 */
  tier?: Tier;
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
export type MathTemplateId = 'add20' | 'change' | 'mul' | 'share' | 'count' | 'add100' | 'shape' | 'measure' | 'compare' | 'sub' | 'pattern' | 'time';
export const CASHIER_MATH_TEMPLATE_IDS: readonly MathTemplateId[] = ['add20', 'change', 'mul', 'share', 'count', 'add100', 'shape', 'measure'];
export const MATH_TEMPLATE_IDS: readonly MathTemplateId[] = [...CASHIER_MATH_TEMPLATE_IDS, 'compare', 'sub', 'pattern', 'time'];
export type MathTopic = 'add' | 'sub' | 'mul' | 'div' | 'count' | 'shape' | 'measure' | 'compare' | 'pattern' | 'time';
export type MathInput = 'money' | 'keypad' | 'objects' | 'shapes' | 'ruler';
/** 图形题里的四种图形（苏教版一年级下「认识图形」） */
export type ShapeKind = 'rectangle' | 'square' | 'triangle' | 'circle';
export const SHAPE_KINDS: readonly ShapeKind[] = ['rectangle', 'square', 'triangle', 'circle'];
export type MathHint =
  | { kind: 'make10'; a: number; b: number; need: number; rem: number }
  | { kind: 'change'; paid: number; total: number; change: number }
  | { kind: 'mul'; qty: number; unit: number }
  | { kind: 'share'; total: number; groups: number; each: number }
  | { kind: 'count'; have: number; need: number; add: number }
  | { kind: 'add100'; a: number; b: number }
  /** 图形分类：shapes 是打乱后的排列，ask 是要数的图形（一种，或两种求和），counts 是每种图形的数量 */
  | { kind: 'shape'; shapes: ShapeKind[]; ask: ShapeKind[]; counts: Record<ShapeKind, number> }
  /** 厘米测量：物体从直尺的 start 刻度到 end 刻度 */
  | { kind: 'measure'; start: number; end: number; length: number }
  | { kind: 'compare' | 'sub'; counts: [number, number] }
  | { kind: 'pattern'; flowers: FlowerId[]; cue: number }
  | { kind: 'time'; hour: number; minute: number };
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
  /** 答案后面的单位；不写时按知识点是「元」还是「颗」 */
  unit?: string;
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
export type RoomTime = 'morning' | 'day' | 'evening' | 'night';
export type RoomWeather = 'sunny' | 'rainy' | 'snowy';

export interface RoomRecord {
  roomId: string;
  characterId: string;
  themeId: string;
  furniture: PlacedFurniture[];
  ambience: { time: RoomTime; weather: RoomWeather };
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
  /** 声音包里没有这一段、或播放失败时，是否自动改用设备自带的语音（旧存档没有这一项，按 true 处理） */
  voiceFallback: boolean;
  languageMode: 'en-zh' | 'en' | 'zh-en';
  actionVoice: boolean;
  chineseNarration: boolean;
  migrateLegacyAsked?: boolean;
}

// ───────────────────── 魔法花园 ─────────────────────
export const FLOWER_IDS = ['rose', 'tulip', 'sunflower', 'lily', 'daisy', 'lavender', 'carnation', 'bluebell'] as const;
export type FlowerId = (typeof FLOWER_IDS)[number];
/** 花圃里一块地的阶段：0 空地 / 1 刚播种 / 2 发芽 / 3 开花，可以采摘 */
export type PlantStage = 0 | 1 | 2 | 3;
export interface GardenPlot {
  id: number;
  flower: FlowerId | null;
  stage: PlantStage;
}
/** 花园里每个角色一份的记录：花圃、花篮里已有的花、包好的花束数 */
export interface GardenRecord {
  characterId: string;
  plots: GardenPlot[];
  flowers: Record<FlowerId, number>;
  bouquets: number;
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
  /** P1 新增；这个功能上线之前存的档没有这一项，读取时补成 4 块空花圃 */
  garden?: GardenRecord;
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
  | { type: 'interact'; key: string }
  | { type: 'harvest'; flower: FlowerId }
  | { type: 'activity'; mode: PlayQuestMode };

export type Action =
  | { type: 'claimWelcomeFurniture' }
  | { type: 'completeActivity'; questId: string; stepIndex: number; mode: PlayQuestMode; values: (string | number)[] }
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
  | { type: 'setAmbience'; room: RoomId; time?: RoomTime; weather?: RoomWeather }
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
  /** tier：散客订单接单时选的难度星级（不写按 1），决定这单的奖励 */
  | { type: 'orderServed'; orderId: string; source: 'walkin' | 'quest'; recipe: string; toppings: string[]; math?: { templateId: MathTemplateId; outcome: Outcome }; tier?: Tier }
  /** 美妆间里不在心愿板上的临时客人：按难度星级发一次奖励；三星单独立听对时另有额外奖励 */
  | { type: 'localOrder'; orderId: string; tier: Tier; outcome: Outcome; skillIds: string[] }
  /** 心愿里的三星单：没看中文提示、没听错就完成时的「听音辨词」额外奖励（同一单只发一次） */
  | { type: 'orderBonus'; key: string; outcome: Outcome }
  /** 星光英语屋做完一组题：整组都独立完成才发奖励；第几组记在指标里，同一组只发一次 */
  | { type: 'englishSet'; topic: string; mode: 'word' | 'sentence'; independent: boolean }
  | { type: 'shopHelp'; orderId: string; outcome: Outcome }
  // 魔法花园：播种 → 浇水 / 晒太阳 → 采摘 → 包花束
  | { type: 'gardenPlant'; plot: number; flower: FlowerId }
  | { type: 'gardenCare'; plot: number }
  | { type: 'gardenHarvest'; plot: number }
  | { type: 'gardenBouquet'; orderId: string; tier: 1 | 2; used: Partial<Record<FlowerId, number>>; outcome: Outcome; skillIds?: string[] }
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
