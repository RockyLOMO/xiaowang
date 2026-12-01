/**
 * 内容包里各个 JSON 文件的结构（docs/9 §10.1）。
 * 运行时只读这些数据；校验见 validate.ts，查询见 catalog.ts。这里不 import 任何引擎或浏览器的东西。
 */
import type { Curriculum, SceneId, Subject, Tier } from '../model/base';
import { SLOTS, type EyeId, type SkinId, type Slot } from '../model/look';

/** 物品的槽位：角色身上的 11 个，加上宠物饰品 petAcc */
export const ITEM_SLOTS = [...SLOTS, 'petAcc'] as const;
export type ItemSlot = (typeof ITEM_SLOTS)[number];

// ───────────────────────── 旧工程保留的七个文件 ─────────────────────────

/** items.json：穿搭物品、家具、房间主题。原有 ID、价格、所有权保持不变。 */
export interface ItemsFile {
  version: string;
  categories: { id: string; label: string; slots: string[] }[];
  items: ItemDef[];
  furniture: FurnitureDef[];
  roomThemes: RoomThemeDef[];
}

export interface ItemDef {
  id: string;
  slot: ItemSlot;
  /** 英文说法，听选题目里念出来的就是它，例如 "pink dress" */
  en: string;
  zh: string;
  price: number;
  /** 这件物品对应的英文词（skills.json 的 words） */
  words: string[];
  tags: string[];
  /** 物品图标；「不戴」这类空槽位物品没有图标 */
  assetId?: string;
  /** 空槽位物品：不画任何图层 */
  none?: boolean;
  color?: string;
  accent?: string;
  shade?: string;
  trim?: string;
  gradient?: string;
  glass?: boolean;
  hairStyle?: string;
  variant?: string;
}

export interface FurnitureDef {
  id: string;
  name: string;
  en: string;
  zh: string;
  /** 占地大小（格子数） */
  w: number;
  h: number;
  artW: number;
  artH: number;
  price: number;
  rooms: string[];
  wall?: boolean;
  layer?: 'rug';
  rotatable?: boolean;
  interactive?: string[];
  canHoldPet?: boolean;
  words: string[];
  assetId: string;
}

export interface RoomThemeDef {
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

/** skills.json：英语词表和句型。verified=false 表示还没有对照教材人工校验。 */
export interface SkillsFile {
  version: string;
  verified: boolean;
  words: WordDef[];
  patterns: PatternDef[];
}

export interface WordDef {
  id: string;
  en: string;
  zh: string;
  theme: string;
  gradeHint?: string;
}

export interface PatternDef {
  id: string;
  /** 句型里的 {a} {b} {art} {artA} 会被替换成真实内容 */
  en: string;
  zh: string;
  /** 句型需要几个目标物 */
  slots: number;
  /** 句型适用的目标类别；没有限制时省略 */
  kinds?: string[];
  /** 可选的补充规则，例如 {prep} 只能取这些值 */
  extra?: Record<string, string[]>;
}

/** recipes.json */
export interface RecipesFile {
  version: string;
  ingredients: IngredientDef[];
  toppings: string[];
  recipes: RecipeDef[];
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
  vessel: string;
  process: string[];
  toppings: string[];
  known: boolean;
  ingredients: { id: string; count: number }[];
  assetId: string;
}

/** npcs.json */
export interface NpcsFile {
  version: string;
  npcs: NpcDef[];
}

export interface NpcDef {
  id: string;
  name: string;
  en: string;
  species: string;
  role?: string;
  likes?: string[];
  home: string;
  /** 居民的造型。内容校验保证肤色、眼睛颜色合法，衣服都是免费的已有物品 */
  look: { appearance: { skin: SkinId; eyes: EyeId }; outfit: Partial<Record<Slot, string>> };
  hello: string[];
  bye: string[];
  lines: string[];
}

/** economy.json：起始值沿用旧工程，新增五档奖励、长度系数、等级曲线（docs/9 §8.1、§9.2） */
export interface EconomyFile {
  version: string;
  startCoins: number;
  maxProfiles: number;
  maxActiveWishes: number;
  restDefaultMinutes: number;
  /** 奖励规则的版本号：接单时写进报价，规则调整后旧委托仍按原版本结算 */
  rewardPolicyVersion: number;
  tiers: RewardTier[];
  /** 短委托 1；两到三个实质阶段的组合任务 1.3 或 1.6 */
  lengthFactors: number[];
  /** 跳过全部学习目标、只完成生活交付时的小额感谢上限 */
  lifeThanksCoins: number;
  /** 伙伴每个动作第一次做时的小小奖励；重复互动不再发 */
  petFirstActionCoins: number;
  /** 星星币的面额；找零必须能用这些面额凑出来 */
  denominations: number[];
  townLevel: { max: number; base: number; step: number };
  professionLevel: { max: number; base: number; step: number };
}

export interface RewardTier {
  tier: Tier;
  baseCoins: number;
  independentBonus: number;
  townXP: number;
  professionXP: number;
}

/** scenes.json：场景、后续区域、贴纸、宠物等 */
export interface ScenesFile {
  version: string;
  scenes: { id: string; name: string; unlock: string; unlockHint?: string }[];
  comingSoon: { id: string; name: string; unlock: string; hint: string }[];
  stickers: { id: string; name: string; unlock: { type: string; id?: string; count?: number; subject?: string; all?: boolean } }[];
  pets: PetDef[];
  petActions: { id: string; en: string }[];
}

export interface PetDef {
  id: string;
  name: string;
  en: string;
  defaultName: string;
  favorite: string;
  actions: string[];
  color: string;
  stroke: string;
  sound: string;
}

/** quests.json：旧任务引擎的定义。新引擎不执行它，只作为故事迁移和旧档导入的对照。 */
export interface QuestsFile {
  version: string;
  templates: { id: string; kind: string; scene: string; title: string; reward?: { coins?: number[]; stars?: number } }[];
}

// ───────────────────────── 新增的文件 ─────────────────────────

/** challenges.json：委托模板（docs/9 §10.1） */
export interface ChallengesFile {
  version: number;
  templates: ChallengeTemplate[];
}

/** 通用活动的种类。每个种类在 domain/tasks/activities 里有一个纯函数的规则实现。 */
export const ACTIVITY_KINDS = ['listenSelect', 'countObjects'] as const;
export type ActivityKind = (typeof ACTIVITY_KINDS)[number];

export interface ChallengeTemplate {
  id: string;
  scene: SceneId;
  profession: string | null;
  /** 发出委托的居民 */
  npc: string;
  /** 这类委托训练的技能族，全部都要在允许的档位内 */
  skills: string[];
  tier: Tier;
  /** 生成器的 ID，对应 domain/generators 里的一个纯函数 */
  generator: string;
  lengthFactor: number;
  rewardPolicy: 'standard';
  contentVersion: number;
  steps: { kind: ActivityKind; required: boolean }[];
  /** true 表示必须按步骤顺序做（先做第一步，再做第二步）；false 或省略时任意顺序都可以 */
  ordered?: boolean;
  /** 给孩子看的标题 */
  title: string;
  /** 给家长看的技能说明 */
  label: string;
}

/** learning-levels.json：技能族的分档（docs/9 §4） */
export interface LearningLevelsFile {
  version: number;
  families: SkillFamily[];
}

export interface SkillFamily {
  id: string;
  subject: Subject;
  label: string;
  /** 这个技能族属于哪个课程范围；g1 的技能在 g1 和 both 下可用，g2 的只在 g2 和 both 下可用 */
  curriculum: Curriculum;
  /** 已经有真实题目的最高档。没有实现的档位不出现，也不展示高额奖励。 */
  maxImplementedTier: Tier;
  /** 出现这个技能族之前，下面这些技能族至少要有过独立完成的证据 */
  prerequisites?: string[];
  tiers: { tier: Tier; label: string; implemented: boolean; plan: string }[];
}

/** professions.json：职业、所属场景和等级曲线的展示信息 */
export interface ProfessionsFile {
  version: number;
  professions: ProfessionDef[];
}

export interface ProfessionDef {
  id: string;
  scene: SceneId;
  label: string;
  description: string;
}

/** characters.json：纸娃娃骨架。由素材流水线根据 art-src/character/parts.json 生成，不要手改。 */
export interface CharactersFile {
  version: number;
  rig: {
    id: string;
    templateWidth: number;
    templateHeight: number;
    anchors: Record<string, [number, number]>;
  };
  /** 固定的层序，从小到大。数据不能重排它。 */
  layers: { key: string; order: number }[];
  bodies: { skin: string; back: string; front: string }[];
  eyes: { eyes: string; open: string }[];
  eyesClosed: string;
  mouthDefault: string;
  /** 脚下的影子 */
  shadow: string;
  /** 发色物品和帧名里的颜色关键字。发型部件的帧名带 {color} 占位，运行时按当前发色替换 */
  hairColors: { itemId: string; key: string }[];
  parts: RigPart[];
}

export interface RigPart {
  id: string;
  itemId: string;
  kind: string;
  slot: Slot;
  rig: string;
  /** 这个部件画在哪几层（从后到前） */
  layers: string[];
  anchor: string;
  offset: [number, number];
  coverTags: string[];
  /** 用到的帧。发型这类要按颜色取帧的部件，帧名里带 {style} {color} 占位 */
  assetIds: string[];
  /** 发型部件：帧名里的 {style} 换成它 */
  styleKey?: string;
  /** 空槽位物品不画任何东西 */
  none?: boolean;
}

/** stories.json：新引擎的故事。只包含已经实现的故事，步骤种类是白名单。 */
export interface StoriesFile {
  version: number;
  stories: StoryDef[];
}

/**
 * 故事步骤（白名单）。运行时只认这几种，不执行 JSON 里的任何脚本。
 * - talk：和居民说几句话
 * - place / pet：摆几件家具、照顾几次伙伴（自由玩法，不算学科测评）
 * - visit：进入某个场景
 * - challenge：在该场景完成一份委托（奖励由故事发，委托自己不再发工资）
 * - choice：让孩子选一个分支，选中的故事立即开始
 * - buy / use：在精品店买一件东西，然后在小屋穿上或摆出来
 */
export type StoryStep =
  | { type: 'talk'; lines: string[] }
  | { type: 'place'; count: number }
  | { type: 'pet'; count: number }
  | { type: 'visit'; scene: SceneId }
  | { type: 'challenge'; template: string; scene: SceneId }
  | { type: 'choice'; prompt: string; options: { label: string; scene: SceneId; story: string }[] }
  | { type: 'buy' }
  | { type: 'use' };

export interface StoryDef {
  id: string;
  title: string;
  summary: string;
  npc: string;
  prereq: { anyStories?: string[]; allStories?: string[] };
  /** 同一组里的故事互斥：完成其中一段，其余的自动关闭（例如换装和甜品二选一） */
  exclusiveGroup?: string;
  /** 玩家可以跳过整段故事；跳过后不发奖励，但后续故事照样可接 */
  skippable: boolean;
  steps: StoryStep[];
  /** 每一步给孩子看的一句话 */
  stepTexts: string[];
  reward: { coins: number; townXP: number; stars: number; sticker?: string; unlock?: string[] };
}

/** 一整套内容：旧文件原样读入，新文件校验后使用 */
export interface ContentBundle {
  items: ItemsFile;
  skills: SkillsFile;
  recipes: RecipesFile;
  npcs: NpcsFile;
  economy: EconomyFile;
  scenes: ScenesFile;
  quests: QuestsFile;
  challenges: ChallengesFile;
  learning: LearningLevelsFile;
  professions: ProfessionsFile;
  characters: CharactersFile;
  stories: StoriesFile;
}

export type ContentFileKey = keyof ContentBundle;
