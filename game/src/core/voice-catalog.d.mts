/**
 * 统一语音目录（src/core/voice-catalog.mjs）的手写类型声明。
 * 这个模块是纯 ESM、零 import 的：浏览器运行时和 Node 生成脚本共用同一份。
 */

export interface CatalogEntry {
  /** 片段 id = 声音包里 mp3 的文件名（不含 .mp3）：/^[a-z0-9_-]+$/，全目录唯一 */
  id: string;
  /** 展示并朗读的英文（已去掉首尾空白、空白统一成单个空格；不含 {petName} 之类的占位符） */
  text: string;
  /** 来源类别：word / item / furniture / phrase / recipe / ingredient / pet / pet-action / npc / number / fragment / ui / feedback / tutorial / scene-title / tab / room / pet-play / town / npc-line / quest / english-room / find / puzzle / clock / plates / sharing / bouquet / garden / kitchen / bakery-order / cashier / math-result / salon-wish / shop */
  category: string;
  /** 1 = 第一批（单词、宠物、找物、动态题干、固定界面 / 反馈 / 教程、核心场景台词）；2 = 其余 */
  tier: 1 | 2;
  /**
   * sentence = 一段完整的音频；fragment = 用来拼动态句子的片段。
   * 第二批（tier 2）的片段有两种：多件心愿的句框和「冠词 + 物品名」（fr-wish-*，结尾标点跟着最后一件物品走），
   * 以及甜品屋点单的「N serving(s) of」和句框（fr-servings-* / fr-with / fr-order-please / fr-and / fr-can-i-have）。
   * 片段的文本不能只有标点：生成脚本要求每段至少 0.25 秒。
   */
  kind: 'sentence' | 'fragment';
}

/** 去首尾空白、空白统一成单个空格、转小写（查表和算哈希都用它） */
export function normalizeText(text: string): string;

/** 片段 id：normalizeText 后把 /[^a-z0-9_-]+/g 换成 -，再去掉结尾的 - */
export function clipId(text: string): string;

/** 朗读文本的哈希：FNV-1a 32 位，8 位小写十六进制，对 normalizeText(text) 计算 */
export function textHash(text: string): string;

/**
 * 目录里的全部片段，按 id 排序。
 * raw = public/content 的 7 个 JSON 解析后的对象（{ items, skills, recipes, npcs, economy, scenes, quests }）。
 * 同一段英文只留第一个来源；id 重复、或者同一段英文被安了两个不同的 id 时抛 Error。
 */
export function catalogEntries(raw: unknown): CatalogEntry[];

export interface VoiceCatalog {
  entries: CatalogEntry[];
  byId: Map<string, CatalogEntry>;
  /**
   * 这段展示文本要播哪些片段（按顺序）；没有计划时返回 null，调用方退回系统 TTS。
   * 整句优先；否则按锚定在整段规范化文本上的规则拼片段：
   * 加减法题干、奖励金额、多件心愿（两件 / 三件）、甜品屋点单（1–3 份、每份 1–9 份、可加顶料）。
   * 片段规则只引用目录里真实存在的 id；有一个对不上就整句放弃，不会播一半。
   */
  plan(text: string): string[] | null;
}

export function createCatalog(raw: unknown): VoiceCatalog;
