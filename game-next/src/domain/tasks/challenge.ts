/**
 * 委托实例、目标快照和证据（docs/9 §11.5）。
 * 接单时把目标、答案、奖励报价全部冻结进实例；之后的每一步都由领域层对照快照判定，
 * 界面只上报孩子实际做了什么，不能上报金额、是否独立完成这类结论。
 */
import type { Modality, Outcome, SceneId, Tier } from '../model/base';
import type { Slot } from '../model/look';

/** 奖励报价：接单时固定，界面预览和最终结算用的都是这一份 */
export interface RewardQuote {
  policyVersion: number;
  tier: Tier;
  lengthFactor: number;
  baseCoins: number;
  independentBonus: number;
  townXP: number;
  professionXP: number;
  /** 谁发钱：standard 是委托自己发；story 是所属故事发，委托只记学习证据、不再发工资 */
  owner: 'standard' | 'story';
}

/** 一道题的说法。audio 是本地语音文件对应的英文原文；没有这个文件时就没有语音。 */
export interface Prompt {
  /** 英文原文 */
  text: string;
  /** 中文意思：提示和无声回退时用 */
  zh: string;
}

export interface BaseGoal {
  id: string;
  skillIds: string[];
  tier: Tier;
  prompt: Prompt;
  /** 题目指纹：由目标和语义参数算出，同一个指纹的短期重复不算新的独立证据 */
  fingerprint: string;
  /** 这道题涉及的英语单词（按 en.word.* 另外记一份词汇证据） */
  words: string[];
}

/** 听选：听（或读）一句指令，从候选里选出正确的物品 */
export interface ListenSelectGoal extends BaseGoal {
  kind: 'listenSelect';
  /** 要换的槽位 */
  slot: Slot;
  /** 候选物品 ID，顺序就是展示顺序 */
  candidates: string[];
  /** 正确的物品 ID（可能不止一个都算对） */
  correct: string[];
}

/** 数物：把对数量的东西放到盘子里 */
export interface CountObjectsGoal extends BaseGoal {
  kind: 'countObjects';
  /** 盘子；capacity 是最多能放几个 */
  trays: { id: string; capacity: number }[];
  /** 一开始盘子里就有的 */
  prePlaced: { tray: string; item: string; count: number }[];
  /** 目标数量：每个盘子里每种东西各要几个 */
  targets: { tray: string; item: string; count: number }[];
}

export type GoalSnapshot = ListenSelectGoal | CountObjectsGoal;

/** 一步的证据：解决这一步时实际考到的知识点和结果 */
export interface StepEvidence {
  goalId: string;
  skillIds: string[];
  tier: Tier;
  outcome: Outcome;
  /** 这一步实际借助的通道。没有声音的英语题记 reading，不能算独立听力 */
  modality: Modality;
  fingerprint: string;
  words: string[];
}

export type StepStatus = 'active' | 'solved' | 'skipped';

/** 一步的进行状态，随实例一起持久化，刷新后可以接着做 */
export interface StepState {
  status: StepStatus;
  /** 解决时的结果；还没解决或跳过时为 null */
  outcome: Outcome | null;
  /** 第一次做对之前错了几次 */
  wrongAttempts: number;
  /** 用到的提示等级 1–5；3 及以上属于实质提示 */
  hintLevel: number;
  /** 是否看过答案（中文意思、正确目标） */
  revealed: boolean;
  /** 这一步的临时操作状态，例如盘子里已经放了几个。刷新后靠它恢复现场 */
  working: unknown;
  evidence: StepEvidence | null;
}

export type SettlementKind = 'independent' | 'hinted' | 'mixed' | 'partial' | 'lifeThanks';

export interface Settlement {
  kind: SettlementKind;
  coins: number;
  townXP: number;
  professionXP: number;
}

export type ChallengeStatus = 'active' | 'completed' | 'cancelled';

export interface ChallengeInstance {
  /** 实例 ID：角色 ID 加序号，稳定且不重复 */
  id: string;
  sequence: number;
  templateId: string;
  scene: SceneId;
  professionId: string | null;
  storyId: string | null;
  npc: string;
  contentVersion: number;
  seed: string;
  tier: Tier;
  quote: RewardQuote;
  goals: GoalSnapshot[];
  /** 与 goals 一一对应 */
  steps: StepState[];
  status: ChallengeStatus;
  acceptedAt: number;
  closedAt: number | null;
  settlement: Settlement | null;
}

/** 界面上报的实际动作。没有金额、没有「我独立完成了」这类结论 */
export type StepInput =
  | { type: 'choose'; candidateId: string }
  | { type: 'add'; tray: string; item: string }
  | { type: 'remove'; tray: string; item: string }
  | { type: 'submit' };
