/**
 * 内容目录：把校验过的内容包整理成按 ID 查询的结构。
 * 纯数据，没有任何 I/O；由 ContentLoader（运行时）或内容校验的单测（`npm run content:check`，即 tests/unit/content.test.ts）从 JSON 构造。
 */
import { SCENE_IDS, type SceneId, type Tier } from '../model/base';
import { validateContent } from './validate';
import type { ContentIssue } from './schema';
import type {
  ChallengeTemplate,
  CharactersFile,
  ContentBundle,
  EconomyFile,
  IngredientDef,
  ItemDef,
  ItemSlot,
  FurnitureDef,
  NpcDef,
  PatternDef,
  PetDef,
  ProfessionDef,
  QuestsFile,
  RecipeDef,
  RoomThemeDef,
  SkillFamily,
  StoryDef,
  WordDef,
} from './types';

export class ContentCatalog {
  readonly raw: ContentBundle;
  readonly economy: EconomyFile;
  readonly characters: CharactersFile;
  readonly quests: QuestsFile;
  readonly items: ReadonlyMap<string, ItemDef>;
  readonly itemsBySlot: ReadonlyMap<ItemSlot, readonly ItemDef[]>;
  readonly furniture: ReadonlyMap<string, FurnitureDef>;
  readonly themes: ReadonlyMap<string, RoomThemeDef>;
  readonly words: ReadonlyMap<string, WordDef>;
  readonly patterns: ReadonlyMap<string, PatternDef>;
  readonly ingredients: ReadonlyMap<string, IngredientDef>;
  readonly recipes: ReadonlyMap<string, RecipeDef>;
  readonly npcs: ReadonlyMap<string, NpcDef>;
  readonly pets: ReadonlyMap<string, PetDef>;
  readonly stickers: ReadonlySet<string>;
  readonly challenges: ReadonlyMap<string, ChallengeTemplate>;
  readonly families: ReadonlyMap<string, SkillFamily>;
  readonly professions: ReadonlyMap<string, ProfessionDef>;
  readonly stories: ReadonlyMap<string, StoryDef>;

  /** 构造前必须已经通过 validateContent；issues 不为空时拒绝构造，免得带着坏内容运行。 */
  constructor(raw: ContentBundle, issues: readonly ContentIssue[] = validateContent(raw)) {
    if (issues.length) {
      throw new Error(`内容校验没有通过，不能构造内容目录：\n${issues.map((issue) => `  ${issue.path}: ${issue.message}`).join('\n')}`);
    }
    this.raw = raw;
    this.economy = raw.economy;
    this.characters = raw.characters;
    this.quests = raw.quests;
    this.items = new Map(raw.items.items.map((item) => [item.id, item]));
    const bySlot = new Map<ItemSlot, ItemDef[]>();
    for (const item of raw.items.items) {
      const list = bySlot.get(item.slot) ?? [];
      list.push(item);
      bySlot.set(item.slot, list);
    }
    this.itemsBySlot = bySlot;
    this.furniture = new Map(raw.items.furniture.map((def) => [def.id, def]));
    this.themes = new Map(raw.items.roomThemes.map((theme) => [theme.id, theme]));
    this.words = new Map(raw.skills.words.map((word) => [word.id, word]));
    this.patterns = new Map(raw.skills.patterns.map((pattern) => [pattern.id, pattern]));
    this.ingredients = new Map(raw.recipes.ingredients.map((ing) => [ing.id, ing]));
    this.recipes = new Map(raw.recipes.recipes.map((recipe) => [recipe.id, recipe]));
    this.npcs = new Map(raw.npcs.npcs.map((npc) => [npc.id, npc]));
    this.pets = new Map(raw.scenes.pets.map((pet) => [pet.id, pet]));
    this.stickers = new Set(raw.scenes.stickers.map((sticker) => sticker.id));
    this.challenges = new Map(raw.challenges.templates.map((template) => [template.id, template]));
    this.families = new Map(raw.learning.families.map((family) => [family.id, family]));
    this.professions = new Map(raw.professions.professions.map((profession) => [profession.id, profession]));
    this.stories = new Map(raw.stories.stories.map((story) => [story.id, story]));
  }

  /** 这个场景在当前版本里是否真的实现了（没实现的区域不显示成可以进入） */
  sceneImplemented(scene: string): scene is SceneId {
    return (SCENE_IDS as readonly string[]).includes(scene);
  }

  /** 某个技能族当前允许的最高档：取内容实现、家长上限两者中较小的 */
  ceilingOf(familyId: string, parentCap: Tier): Tier {
    const family = this.families.get(familyId);
    return Math.min(family?.maxImplementedTier ?? 1, parentCap) as Tier;
  }
}
