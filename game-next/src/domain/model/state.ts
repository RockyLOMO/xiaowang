/**
 * 一个角色的全部持久化状态（docs/9 §12.1）。
 * 这些记录存在 IndexedDB 的不同表里；领域层只看到整理好的 CharacterState，不知道任何存储细节。
 * 所有记录都是不可变数据：命令处理时产生新的对象，不就地修改。
 */
import type { Curriculum, Outcome, Subject, Tier } from './base';
import type { ChallengeInstance } from '../tasks/challenge';
import type { Look } from './look';

export interface Profile {
  id: string;
  nickname: string;
  createdAt: number;
  look: Look;
  themeId: string;
}

export interface FurnitureInstance {
  instanceId: string;
  furnitureId: string;
}

export interface Inventory {
  coins: number;
  stars: number;
  /** 永久拥有的穿搭物品（衣服不损耗，买了就能一直穿） */
  ownedItems: string[];
  ownedThemes: string[];
  /** 拥有的家具实例；摆在哪里记录在房间里 */
  furniture: FurnitureInstance[];
  recipes: string[];
}

export interface PurchaseLog {
  requestId: string;
  itemId: string;
  at: number;
}

export interface Progress {
  townXP: number;
  professionXP: Record<string, number>;
  /** 已经解锁的场景（例如精品店由新手故事解锁） */
  unlockedScenes: string[];
  /** 一次性奖励的稳定 key，例如 story:story_new_home、pet:first:pet。记在这里的永远不会再发一次 */
  claimed: string[];
  stickers: string[];
  /** 各种计数：完成过的委托数、买过的东西、照顾伙伴的次数……供家长报告和贴纸条件使用 */
  metrics: Record<string, number>;
  /** 委托序号：每接一份加一，持久且单调 */
  challengeSequence: number;
  /** 连续关闭水位：序号不超过它的委托永远不能再结算 */
  closedThrough: number;
  /** 水位之后已经关闭的序号（稀疏集合，有界） */
  closedAfter: number[];
  /** 购买请求的去重记录（有界）：同一个 requestId 只会扣一次钱 */
  purchases: PurchaseLog[];
  /** 前台游戏时长累计（毫秒），只在页面可见时计 */
  playMs: number;
  /** 存档里有、但当前内容不认识的物品 ID（旧档或降级后遗留），原样保留 */
  unknownItemIds: string[];
}

export interface Settings {
  curriculum: Curriculum;
  subjectRatio: 'even' | 'math' | 'english';
  /** 英语题的呈现方式：只听、听加读、只读 */
  englishMode: 'listening' | 'listenRead' | 'reading';
  /** 各科的难度上限 */
  tierCap: Record<Subject, Tier>;
  /** 允许练习的技能族；空数组表示全部 */
  skillWhitelist: string[];
  /** 是否自动调整推荐难度 */
  autoAdjust: boolean;
  sound: boolean;
  bgm: boolean;
  voice: boolean;
  /** 没有本地语音文件时，允许用系统朗读代替 */
  systemVoice: boolean;
  reducedMotion: boolean;
  /** 休息提醒间隔（分钟），0 表示关闭 */
  restMinutes: number;
  /** 本次游戏时间上限（分钟），0 表示不限制 */
  sessionLimitMinutes: number;
  /** 家长 PIN，只用来防误触；空字符串表示没有设置 */
  parentPin: string;
}

export interface PetRecord {
  kind: string;
  name: string;
  accessory: string;
  /** 亲密度：只增不降，离线也不会减少 */
  affinity: number;
  /** 第一次做过的动作（每个动作只奖励一次） */
  firstActions: string[];
  /** 有没有发现它最喜欢的动作；发现后解锁洗澡 */
  favoriteFound: boolean;
  sleeping: boolean;
  mood: number;
}

export type Rotation = 0 | 1 | 2 | 3;

export interface PlacedFurniture {
  instanceId: string;
  furnitureId: string;
  x: number;
  y: number;
  rotation: Rotation;
}

export interface RoomState {
  themeId: string;
  furniture: PlacedFurniture[];
}

export interface SkillAttempt {
  outcome: Outcome;
  fingerprint: string;
  at: number;
}

/** 每个角色、每个技能族一份（docs/9 §4.5） */
export interface SkillStats {
  /** 当前推荐的档位 */
  tier: Tier;
  /** 已经开放过的最高档；只增不降，不超过内容实现和家长上限 */
  unlocked: Tier;
  /** 当前档最近 8 次有效尝试，用来判断能否开放更高一档 */
  current: SkillAttempt[];
  /** 最近 5 次有效尝试，用来判断是否该推荐低一档 */
  recent: SkillAttempt[];
  /** 升降档之后的冷却：还剩几个有效任务不再调整 */
  cooldown: number;
  counts: Record<Outcome, number>;
  lastAt: number;
}

/**
 * active 进行中；done 走完；skipped 玩家自己跳过的；closed 被分支选择关掉的
 * （例如选了「帮客人换装」，「做甜品」那条就关闭）。done / skipped / closed 都算「经过了」。
 */
export type StoryStatus = 'active' | 'done' | 'skipped' | 'closed';

export interface StoryState {
  status: StoryStatus;
  /** 进行到第几步 */
  stepIndex: number;
  /** 当前步骤已经累计的次数（摆了几件家具、摸了几次伙伴） */
  count: number;
}

export interface QuestState {
  stories: Record<string, StoryState>;
  /** 愿望单里的商品 ID，最多 3 个 */
  wishes: string[];
}

export interface ChallengeSet {
  /** 同一时间最多一份进行中的委托 */
  active: ChallengeInstance | null;
  /** 最近关闭的委托（有界）。重复的结算请求靠它们返回原结果 */
  closed: ChallengeInstance[];
}

export interface CharacterState {
  profile: Profile;
  inventory: Inventory;
  progress: Progress;
  settings: Settings;
  learning: Record<string, SkillStats>;
  room: RoomState;
  pet: PetRecord;
  quests: QuestState;
  challenges: ChallengeSet;
}
