/**
 * 内容校验（docs/9 §10.1：每条内容的类型与引用都要经过校验）。
 * `npm run content:check`（tests/unit/content.test.ts）对真实内容包运行它；运行时 ContentLoader 读入 JSON 后也会再调用一次。
 * 返回问题列表；空数组表示内容合法。
 */
import { TIERS } from '../model/base';
import { EYE_IDS, SLOTS, SKIN_IDS } from '../model/look';
import { GENERATOR_IDS } from '../generators/registry';
import { check, type ContentIssue, type Schema } from './schema';
import { ITEM_SLOTS, type ContentBundle, type ContentFileKey } from './types';

const sceneId: Schema = { enum: ['town', 'home', 'salon', 'bakery', 'shop'] };
const nonNegInt: Schema = { num: 'integer', min: 0 };
const posInt: Schema = { num: 'integer', min: 1 };
const strArray: Schema = { array: 'string' };

/** 纸娃娃的层。顺序在 characters.json 里定义，这里是允许出现的层的白名单。 */
export const LAYER_KEYS = [
  'shadow',
  'backFx',
  'backHair',
  'body',
  'legsWear',
  'clothing',
  'arms',
  'face',
  'makeup',
  'frontHair',
  'headWear',
  'handItem',
  'frontFx',
] as const;


const SCHEMAS: Record<ContentFileKey, Schema> = {
  // 旧工程的文件：只校验运行时用到的字段，其余字段原样保留、不做限制
  items: {
    object: {
      version: 'string',
      categories: { array: { object: { id: 'string', label: 'string', slots: { array: 'string' } } } },
      items: {
        array: {
          object: {
            id: 'string',
            slot: { enum: ITEM_SLOTS },
            en: 'string',
            zh: 'string',
            price: nonNegInt,
            words: strArray,
            tags: strArray,
          },
          optional: ['assetId', 'none', 'color', 'accent', 'shade', 'trim', 'gradient', 'glass', 'hairStyle', 'variant'],
        },
      },
      furniture: {
        array: {
          object: {
            id: 'string',
            name: 'string',
            en: 'string',
            zh: 'string',
            w: posInt,
            h: posInt,
            artW: posInt,
            artH: posInt,
            price: nonNegInt,
            rooms: { array: 'string', min: 1 },
            words: strArray,
            assetId: 'string',
          },
          optional: ['wall', 'layer', 'rotatable', 'interactive', 'canHoldPet'],
        },
      },
      roomThemes: {
        array: {
          object: {
            id: 'string',
            name: 'string',
            price: nonNegInt,
            wall: 'string',
            wallPattern: 'string',
            floor: 'string',
            floorLine: 'string',
            curtain: 'string',
            accent: 'string',
            assetId: 'string',
          },
        },
      },
    },
  },
  skills: {
    object: {
      version: 'string',
      verified: 'boolean',
      words: { array: { object: { id: 'string', en: 'string', zh: 'string', theme: 'string' }, optional: ['gradeHint'] } },
      patterns: {
        array: { object: { id: 'string', en: 'string', zh: 'string', slots: nonNegInt }, optional: ['kinds', 'extra'] },
      },
    },
  },
  recipes: {
    object: {
      version: 'string',
      ingredients: { array: { object: { id: 'string', en: 'string', zh: 'string', color: 'string', icon: 'string' } } },
      toppings: strArray,
      recipes: {
        array: {
          object: {
            id: 'string',
            name: 'string',
            en: 'string',
            price: posInt,
            vessel: 'string',
            process: strArray,
            toppings: strArray,
            known: 'boolean',
            ingredients: { array: { object: { id: 'string', count: posInt }, closed: true } },
            assetId: 'string',
          },
        },
      },
    },
  },
  npcs: {
    object: {
      version: 'string',
      npcs: {
        array: {
          object: {
            id: 'string',
            name: 'string',
            en: 'string',
            species: 'string',
            home: 'string',
            look: {
              object: {
                appearance: { object: { skin: 'string', eyes: 'string' }, closed: true },
                outfit: { dict: 'string' },
              },
              closed: true,
            },
            hello: strArray,
            bye: strArray,
            lines: strArray,
          },
          optional: ['role', 'likes'],
        },
      },
    },
  },
  // 扩展过的字段：结构严格校验，多一个字段也报错，防止拼错
  economy: {
    object: {
      version: 'string',
      note: 'string',
      startCoins: nonNegInt,
      maxProfiles: posInt,
      maxActiveWishes: posInt,
      restDefaultMinutes: posInt,
      rewardPolicyVersion: posInt,
      tiers: {
        array: {
          object: {
            tier: { enum: TIERS },
            baseCoins: nonNegInt,
            independentBonus: nonNegInt,
            townXP: nonNegInt,
            professionXP: nonNegInt,
          },
          closed: true,
        },
        min: 5,
        max: 5,
      },
      lengthFactors: { array: 'number', min: 1 },
      lifeThanksCoins: nonNegInt,
      petFirstActionCoins: nonNegInt,
      denominations: { array: posInt, min: 1 },
      townLevel: { object: { max: posInt, base: posInt, step: nonNegInt }, closed: true },
      professionLevel: { object: { max: posInt, base: posInt, step: nonNegInt }, closed: true },
    },
    optional: ['note'],
    closed: true,
  },
  scenes: {
    object: {
      version: 'string',
      scenes: { array: { object: { id: 'string', name: 'string', unlock: 'string' }, optional: ['unlockHint'] } },
      comingSoon: { array: { object: { id: 'string', name: 'string', unlock: 'string', hint: 'string' } } },
      stickers: { array: { object: { id: 'string', name: 'string', unlock: { object: { type: 'string' } } } } },
      pets: {
        array: {
          object: {
            id: 'string',
            name: 'string',
            en: 'string',
            defaultName: 'string',
            favorite: 'string',
            actions: { array: 'string', min: 1 },
            color: 'string',
            stroke: 'string',
            sound: 'string',
          },
        },
      },
      petActions: { array: { object: { id: 'string', en: 'string' } } },
    },
  },
  quests: {
    object: {
      version: 'string',
      templates: { array: { object: { id: 'string', kind: 'string', scene: 'string', title: 'string' }, optional: ['reward'] } },
    },
  },
  challenges: {
    object: {
      version: posInt,
      note: 'string',
      templates: {
        array: {
          object: {
            id: 'string',
            scene: sceneId,
            profession: { union: ['string', 'null'] },
            npc: 'string',
            skills: { array: 'string', min: 1 },
            tier: { enum: TIERS },
            generator: { enum: GENERATOR_IDS },
            lengthFactor: 'number',
            rewardPolicy: { enum: ['standard'] },
            contentVersion: posInt,
            steps: { array: { object: { kind: { enum: ['listenSelect', 'countObjects'] }, required: 'boolean' }, closed: true }, min: 1 },
            ordered: 'boolean',
            title: 'string',
            label: 'string',
          },
          optional: ['ordered'],
          closed: true,
        },
      },
    },
    optional: ['note'],
    closed: true,
  },
  learning: {
    object: {
      version: posInt,
      note: 'string',
      families: {
        array: {
          object: {
            id: 'string',
            subject: { enum: ['en', 'math'] },
            label: 'string',
            curriculum: { enum: ['g1', 'g2', 'both'] },
            maxImplementedTier: { enum: TIERS },
            prerequisites: strArray,
            tiers: {
              array: {
                object: { tier: { enum: TIERS }, label: 'string', implemented: 'boolean', plan: 'string' },
                closed: true,
              },
              min: 5,
              max: 5,
            },
          },
          optional: ['prerequisites'],
          closed: true,
        },
      },
    },
    optional: ['note'],
    closed: true,
  },
  professions: {
    object: {
      version: posInt,
      note: 'string',
      professions: {
        array: {
          object: { id: 'string', scene: sceneId, label: 'string', description: 'string' },
          closed: true,
        },
      },
    },
    optional: ['note'],
    closed: true,
  },
  characters: {
    object: {
      version: posInt,
      rig: {
        object: {
          id: 'string',
          templateWidth: posInt,
          templateHeight: posInt,
          anchors: { dict: { tuple: ['number', 'number'] } },
        },
        closed: true,
      },
      layers: {
        array: { object: { key: 'string', order: 'integer' }, closed: true },
        min: 1,
      },
      bodies: {
        array: { object: { skin: 'string', back: 'string', front: 'string' }, closed: true },
        min: 1,
      },
      eyes: {
        array: { object: { eyes: 'string', open: 'string' }, closed: true },
        min: 1,
      },
      eyesClosed: 'string',
      mouthDefault: 'string',
      shadow: 'string',
      hairColors: { array: { object: { itemId: 'string', key: 'string' }, closed: true } },
      parts: {
        array: {
          object: {
            id: 'string',
            itemId: 'string',
            kind: 'string',
            slot: { enum: SLOTS },
            rig: 'string',
            layers: { array: 'string' },
            anchor: 'string',
            offset: { tuple: ['number', 'number'] },
            coverTags: strArray,
            assetIds: { array: 'string' },
            styleKey: 'string',
            none: 'boolean',
          },
          optional: ['none', 'styleKey'],
          closed: true,
        },
      },
    },
    closed: true,
  },
  stories: {
    object: {
      version: posInt,
      note: 'string',
      stories: {
        array: {
          object: {
            id: 'string',
            title: 'string',
            summary: 'string',
            npc: 'string',
            prereq: { object: { anyStories: { array: 'string' }, allStories: { array: 'string' } }, optional: ['anyStories', 'allStories'], closed: true },
            exclusiveGroup: 'string',
            skippable: 'boolean',
            steps: {
              array: {
                union: [
                  { object: { type: { enum: ['talk'] }, lines: { array: 'string', min: 1 } }, closed: true },
                  { object: { type: { enum: ['place'] }, count: posInt }, closed: true },
                  { object: { type: { enum: ['pet'] }, count: posInt }, closed: true },
                  { object: { type: { enum: ['visit'] }, scene: sceneId }, closed: true },
                  {
                    object: { type: { enum: ['challenge'] }, template: 'string', scene: sceneId },
                    closed: true,
                  },
                  {
                    object: {
                      type: { enum: ['choice'] },
                      prompt: 'string',
                      options: {
                        array: {
                          object: { label: 'string', scene: sceneId, story: 'string' },
                          closed: true,
                        },
                        min: 2,
                      },
                    },
                    closed: true,
                  },
                  { object: { type: { enum: ['buy'] } }, closed: true },
                  { object: { type: { enum: ['use'] } }, closed: true },
                ],
              },
              min: 1,
            },
            stepTexts: { array: 'string', min: 1 },
            reward: {
              object: { coins: nonNegInt, townXP: nonNegInt, stars: nonNegInt, sticker: 'string', unlock: { array: 'string' } },
              closed: true,
              optional: ['sticker', 'unlock'],
            },
          },
          optional: ['exclusiveGroup'],
          closed: true,
        },
      },
    },
    optional: ['note'],
    closed: true,
  },
};

export interface ValidateOptions {
  /** 调用方知道的生成器清单，只做记录；生成器是否真的实现在结构校验里按 GENERATOR_IDS 核对 */
  generators?: readonly string[];
}

/** 校验一整套内容：先看每个文件的结构，再查 ID 是否重复、引用是否存在。 */
export function validateContent(bundle: ContentBundle, _options: ValidateOptions = {}): ContentIssue[] {
  const issues: ContentIssue[] = [];
  for (const key of Object.keys(SCHEMAS) as ContentFileKey[]) {
    check(SCHEMAS[key], bundle[key], key, issues);
  }
  if (issues.length) return issues; // 结构就不对时，后面的引用检查会到处报错，先到这里

  const add = (path: string, message: string): void => {
    issues.push({ path, message });
  };
  /** 按 id 建索引，同时报告重复的 ID */
  const indexById = <T extends { id: string }>(items: readonly T[], path: string): Map<string, T> => {
    const map = new Map<string, T>();
    items.forEach((item, position) => {
      if (map.has(item.id)) add(`${path}[${position}]`, `ID 重复：${item.id}`);
      else map.set(item.id, item);
    });
    return map;
  };

  // ── items / skills ──
  const words = indexById(bundle.skills.words, 'skills.words');
  indexById(bundle.skills.patterns, 'skills.patterns');
  const items = indexById(bundle.items.items, 'items.items');
  bundle.items.items.forEach((item, index) => {
    for (const word of item.words) {
      if (!words.has(word)) add(`items.items[${index}].words`, `引用了不存在的单词 ${word}`);
    }
    if (!item.none && !item.assetId) add(`items.items[${index}]`, '不是空槽位物品，却没有 assetId');
  });
  indexById(bundle.items.furniture, 'items.furniture');
  bundle.items.furniture.forEach((def, index) => {
    for (const word of def.words) {
      if (!words.has(word)) add(`items.furniture[${index}].words`, `引用了不存在的单词 ${word}`);
    }
  });
  const themes = indexById(bundle.items.roomThemes, 'items.roomThemes');

  // ── recipes ──
  const ingredients = indexById(bundle.recipes.ingredients, 'recipes.ingredients');
  indexById(bundle.recipes.recipes, 'recipes.recipes');
  bundle.recipes.recipes.forEach((recipe, index) => {
    for (const line of recipe.ingredients) {
      if (!ingredients.has(line.id)) add(`recipes.recipes[${index}].ingredients`, `引用了不存在的食材 ${line.id}`);
    }
    for (const topping of recipe.toppings) {
      if (!bundle.recipes.toppings.includes(topping)) add(`recipes.recipes[${index}].toppings`, `引用了不存在的顶料 ${topping}`);
    }
  });

  // ── npcs：造型只能用免费物品，槽位要对得上 ──
  const npcs = indexById(bundle.npcs.npcs, 'npcs.npcs');
  bundle.npcs.npcs.forEach((npc, index) => {
    const path = `npcs.npcs[${index}]`;
    if (!SKIN_IDS.includes(npc.look.appearance.skin as never)) add(`${path}.look.appearance.skin`, `未知肤色 ${npc.look.appearance.skin}`);
    if (!EYE_IDS.includes(npc.look.appearance.eyes as never)) add(`${path}.look.appearance.eyes`, `未知眼睛颜色 ${npc.look.appearance.eyes}`);
    for (const [slot, itemId] of Object.entries(npc.look.outfit)) {
      if (!(SLOTS as readonly string[]).includes(slot)) add(`${path}.look.outfit`, `未知槽位 ${slot}`);
      const item = items.get(itemId);
      if (!item) add(`${path}.look.outfit`, `引用了不存在的物品 ${itemId}`);
      else if (item.slot !== slot) add(`${path}.look.outfit`, `${itemId} 不在槽位 ${slot}`);
      else if (item.price !== 0) add(`${path}.look.outfit`, `${itemId} 不是免费物品，居民的默认造型只能用免费物品`);
    }
  });

  // ── economy ──
  bundle.economy.tiers.forEach((tier, index) => {
    if (tier.tier !== index + 1) add(`economy.tiers[${index}]`, `档位顺序不对：应为 ${index + 1}，实际 ${tier.tier}`);
  });
  if (!bundle.economy.denominations.includes(1)) add('economy.denominations', '必须包含面额 1，否则凑不出任意金额');
  if (bundle.economy.lengthFactors[0] !== 1) add('economy.lengthFactors', '第一个长度系数必须是 1（常规短委托）');

  // ── scenes ──
  const petActions = new Set(bundle.scenes.petActions.map((action) => action.id));
  indexById(bundle.scenes.pets, 'scenes.pets');
  bundle.scenes.pets.forEach((pet, index) => {
    for (const action of pet.actions) {
      if (!petActions.has(action)) add(`scenes.pets[${index}].actions`, `引用了不存在的宠物动作 ${action}`);
    }
    if (!petActions.has(pet.favorite)) add(`scenes.pets[${index}].favorite`, `引用了不存在的宠物动作 ${pet.favorite}`);
  });
  const stickers = new Set(bundle.scenes.stickers.map((sticker) => sticker.id));
  if (stickers.size !== bundle.scenes.stickers.length) add('scenes.stickers', '贴纸 ID 有重复');

  // ── learning：技能族 ──
  const families = indexById(bundle.learning.families, 'learning.families');
  bundle.learning.families.forEach((family, index) => {
    const path = `learning.families[${index}]`;
    if (!family.id.startsWith(`${family.subject}.`)) add(path, `ID 必须以 ${family.subject}. 开头，与学科一致`);
    family.tiers.forEach((tier, tierIndex) => {
      if (tier.tier !== tierIndex + 1) add(`${path}.tiers[${tierIndex}]`, `档位顺序不对：应为 ${tierIndex + 1}，实际 ${tier.tier}`);
      // 有真实题目的档位必须是从 D1 开始连续的一段
      if (tier.implemented !== (tier.tier <= family.maxImplementedTier)) {
        add(`${path}.tiers[${tierIndex}]`, `implemented 与 maxImplementedTier=${family.maxImplementedTier} 不一致`);
      }
    });
    for (const prerequisite of family.prerequisites ?? []) {
      if (!families.has(prerequisite)) add(`${path}.prerequisites`, `引用了不存在的技能族 ${prerequisite}`);
      if (prerequisite === family.id) add(`${path}.prerequisites`, '不能把自己设为前置');
    }
  });

  // ── professions ──
  const professions = indexById(bundle.professions.professions, 'professions.professions');

  // ── challenges：委托模板 ──
  const challenges = indexById(bundle.challenges.templates, 'challenges.templates');
  bundle.challenges.templates.forEach((template, index) => {
    const path = `challenges.templates[${index}]`;
    if (template.profession !== null && !professions.has(template.profession)) add(`${path}.profession`, `引用了不存在的职业 ${template.profession}`);
    if (!npcs.has(template.npc)) add(`${path}.npc`, `引用了不存在的居民 ${template.npc}`);
    if (!bundle.economy.lengthFactors.includes(template.lengthFactor)) add(`${path}.lengthFactor`, `长度系数 ${template.lengthFactor} 不在 economy.lengthFactors 里`);
    if (!template.steps.some((step) => step.required)) add(`${path}.steps`, '至少要有一个必做步骤');
    for (const skill of template.skills) {
      const family = families.get(skill);
      if (!family) add(`${path}.skills`, `引用了不存在的技能族 ${skill}`);
      else if (template.tier > family.maxImplementedTier) {
        add(`${path}.skills`, `${skill} 只实现到 D${family.maxImplementedTier}，撑不起 D${template.tier} 的委托`);
      }
    }
  });

  // ── characters：纸娃娃骨架 ──
  const layers = new Set(bundle.characters.layers.map((layer) => layer.key));
  if (layers.size !== bundle.characters.layers.length) add('characters.layers', '层的 key 有重复');
  let lastOrder = -Infinity;
  bundle.characters.layers.forEach((layer, index) => {
    if (layer.order <= lastOrder) add(`characters.layers[${index}]`, '层序必须严格递增');
    lastOrder = layer.order;
    if (!(LAYER_KEYS as readonly string[]).includes(layer.key)) add(`characters.layers[${index}]`, `未知层 ${layer.key}`);
  });
  const bodies = new Set(bundle.characters.bodies.map((body) => body.skin));
  if (bodies.size !== bundle.characters.bodies.length) add('characters.bodies', '肤色有重复');
  bundle.characters.bodies.forEach((body, index) => {
    if (!SKIN_IDS.includes(body.skin as never)) add(`characters.bodies[${index}]`, `未知肤色 ${body.skin}`);
  });
  const eyeVariants = new Set(bundle.characters.eyes.map((eye) => eye.eyes));
  bundle.characters.eyes.forEach((eye, index) => {
    if (!EYE_IDS.includes(eye.eyes as never)) add(`characters.eyes[${index}]`, `未知眼睛颜色 ${eye.eyes}`);
  });
  for (const skin of SKIN_IDS) {
    if (!bodies.has(skin)) add('characters.bodies', `缺少肤色 ${skin} 的身体`);
  }
  for (const eyeColor of EYE_IDS) {
    if (!eyeVariants.has(eyeColor)) add('characters.eyes', `缺少眼睛颜色 ${eyeColor} 的眼睛`);
  }
  indexById(bundle.characters.parts, 'characters.parts');
  const partsByItem = new Map<string, number>();
  bundle.characters.parts.forEach((part, index) => {
    const path = `characters.parts[${index}]`;
    const item = items.get(part.itemId);
    if (!item) {
      add(`${path}.itemId`, `引用了不存在的物品 ${part.itemId}`);
    } else {
      if (item.slot !== part.slot) add(`${path}.slot`, `${part.itemId} 不在槽位 ${part.slot}`);
      if (partsByItem.has(part.itemId)) add(`${path}.itemId`, `物品 ${part.itemId} 有两个部件定义`);
      partsByItem.set(part.itemId, index);
    }
    for (const layer of part.layers) {
      if (!layers.has(layer)) add(`${path}.layers`, `未知层 ${layer}`);
    }
    if (!part.none && part.assetIds.length === 0) add(`${path}.assetIds`, '不是空部件，却没有用到任何帧');
  });
  // 除发型（按发色取帧）和空槽位外，每个可穿戴物品都要有部件定义
  for (const [itemId, item] of items) {
    if (item.slot === 'hairColor' || item.slot === 'petAcc' || item.none) continue;
    if (!partsByItem.has(itemId)) add('characters.parts', `物品 ${itemId}（${item.slot}）没有对应的纸娃娃部件`);
  }
  // 发色：每个发色物品都要有一个帧名关键字；发型部件的前后两层帧名都带颜色占位
  const hairKeys = new Set(bundle.characters.hairColors.map((entry) => entry.key));
  if (hairKeys.size !== bundle.characters.hairColors.length) add('characters.hairColors', '发色关键字有重复');
  for (const [itemId, item] of items) {
    if (item.slot !== 'hairColor') continue;
    if (!bundle.characters.hairColors.some((entry) => entry.itemId === itemId)) add('characters.hairColors', `发色物品 ${itemId} 没有对应的帧名关键字`);
  }
  for (const [itemId, item] of items) {
    if (item.slot !== 'hairStyle') continue;
    const part = bundle.characters.parts[partsByItem.get(itemId) ?? -1];
    if (!part) continue;
    if (part.layers.length !== 2 || part.layers[0] !== 'backHair' || part.layers[1] !== 'frontHair') add(`characters.parts[${partsByItem.get(itemId)}]`, `发型 ${itemId} 应该画在 backHair 和 frontHair 两层`);
    if (part.assetIds.length !== part.layers.length) add(`characters.parts[${partsByItem.get(itemId)}]`, `发型 ${itemId} 的帧数和层数不一致`);
    for (const assetId of part.assetIds) {
      if (!assetId.includes('{color}') || !assetId.includes('{style}')) add(`characters.parts[${partsByItem.get(itemId)}]`, `发型 ${itemId} 的帧名 ${assetId} 要带 {style} 和 {color} 占位`);
    }
  }

  // ── stories：故事 ──
  const stories = indexById(bundle.stories.stories, 'stories.stories');
  bundle.stories.stories.forEach((story, index) => {
    const path = `stories.stories[${index}]`;
    if (!npcs.has(story.npc)) add(`${path}.npc`, `引用了不存在的居民 ${story.npc}`);
    if (story.stepTexts.length !== story.steps.length) add(`${path}.stepTexts`, '每一步都要有一句给孩子看的说明，数量要和 steps 一致');
    for (const prerequisite of [...(story.prereq.allStories ?? []), ...(story.prereq.anyStories ?? [])]) {
      if (!stories.has(prerequisite)) add(`${path}.prereq`, `引用了不存在的故事 ${prerequisite}`);
      if (prerequisite === story.id) add(`${path}.prereq`, '故事不能把自己设为前置');
    }
    if (story.reward.sticker !== undefined && !stickers.has(story.reward.sticker)) {
      add(`${path}.reward.sticker`, `引用了不存在的贴纸 ${story.reward.sticker}`);
    }
    story.steps.forEach((step, stepIndex) => {
      const stepPath = `${path}.steps[${stepIndex}]`;
      if (step.type === 'challenge') {
        const template = challenges.get(step.template);
        if (!template) add(stepPath, `引用了不存在的委托模板 ${step.template}`);
        else if (template.scene !== step.scene) add(stepPath, `委托模板 ${step.template} 属于场景 ${template.scene}，不是 ${step.scene}`);
      }
      if (step.type === 'choice') {
        if (step !== story.steps[story.steps.length - 1]) add(stepPath, '选择分支必须是故事的最后一步');
        for (const option of step.options) {
          const target = stories.get(option.story);
          if (!target) add(stepPath, `引用了不存在的故事 ${option.story}`);
          else {
            const first = target.steps[0];
            if (first.type !== 'visit' || first.scene !== option.scene) add(stepPath, `故事 ${option.story} 的第一步应该是进入 ${option.scene}`);
            if (target === story) add(stepPath, '故事不能分支到自己');
          }
        }
      }
    });
    if (story.exclusiveGroup !== undefined) {
      // 互斥组就是一个二选一的分支：恰好两段故事，完成其中一段，另一段关闭
      const siblings = bundle.stories.stories.filter((other) => other.exclusiveGroup === story.exclusiveGroup);
      if (siblings.length !== 2) add(`${path}.exclusiveGroup`, `互斥组 ${story.exclusiveGroup} 应该恰好有两段故事，实际 ${siblings.length} 段`);
    }
    for (const unlock of story.reward.unlock ?? []) {
      if (!bundle.scenes.scenes.some((scene) => scene.id === unlock)) add(`${path}.reward.unlock`, `引用了不存在的场景 ${unlock}`);
    }
  });
  // 新角色从「没有前置的故事」开始，所以这样的故事必须恰好有一段
  const starters = bundle.stories.stories.filter((story) => !story.prereq.anyStories?.length && !story.prereq.allStories?.length);
  if (starters.length !== 1) add('stories.stories', `应该恰好有一段没有前置的入门故事，实际 ${starters.length} 段`);
  // 新角色的小屋主题必须是免费的
  if (![...themes.values()].some((theme) => theme.price === 0)) add('items.roomThemes', '至少要有一个免费的房间主题，供新角色使用');

  return issues;
}
