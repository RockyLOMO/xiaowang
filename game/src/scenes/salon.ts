import { openOutfitMemory } from '../activities/outfitMemory';
import { bilingual, ITEM_CATEGORY_EN } from '../ui/bilingual';
/**
 * 闪耀美妆衣帽间：自由装扮 / 接待客人（英语听选）/ 时装秀 / 拍照。
 * - 自由模式没有任务限制，也没有错误提示；可以试穿还没买的衣服，离开试衣间自动恢复原样。
 * - 营业模式听客人的英文愿望来打扮她：听错只会重复或缩小选项，不扣奖励。
 * - P1 难度星级：接待客人可以选 ★ 轻松单（1 件）/ ★★ 进阶单（2 件）/ ★★★ 派对大单（3 件）。
 *   心愿板上有这个星级的心愿就接它；没有就来一位临时客人，按星级发星星币。
 *   三星单不看中文提示、一次听对，另有「听音辨词」的额外奖励。
 */
import type { Game } from '../game';
import type { Scene } from '../ui/shell';
import type { Child } from '../ui/dom';
import type { EnglishTarget, EnglishWish, Expression, ItemCategory, ItemDef, Look, Outfit, Pose, Slot, Species, StickerPlacement, Tier } from '../core/types';
import { draftOf, offerWishes, subjectLook, subjectOutfit } from '../core/quests';
import { makeEnglishWish } from '../core/english';
import { fashionMatch } from '../core/progress';
import { Rng, makeId } from '../core/rng';
import { rewardText, tierLabel, tierOf, tierReward } from '../core/tiers';
import { h, mount, svgNode, downloadBlob } from '../ui/dom';
import { burst, candyBtn, celebrate, flyCoinsFrom, flyCoinsToHud, openModal, toast, type ModalHandle } from '../ui/feedback';
import { artNode } from '../ui/art';
import { hintBubble, npcAvatar, priceTag, sceneHint, tabBar } from '../ui/kit';
import { backgroundMarkup, composePhotoSVG } from '../renderers/backgrounds';
import { renderCharacterSVG } from '../renderers/character';
import { renderPetSVG } from '../renderers/pets';
import { renderSticker } from '../renderers/registry';

type Tab = 'free' | 'serve' | 'show' | 'photo';
type Subject = 'self' | 'pet' | string;

interface ServeState {
  source: 'quest' | 'local';
  npc: string;
  targets: EnglishTarget[];
  wish: EnglishWish;
  /** 难度星级：心愿按模板的，临时客人按孩子选的 */
  tier: Tier;
  wrong: number;
  zh: boolean;
  read: boolean;
  hinted: boolean;
  done: boolean;
  questId?: string;
}

const EXPRESSIONS: Array<{ id: Expression; label: string }> = [
  { id: 'smile', label: '😊 微笑' },
  { id: 'happy', label: '😄 大笑' },
  { id: 'wink', label: '😉 眨眼' },
  { id: 'surprised', label: '😮 惊喜' },
];
const POSES: Array<{ id: Pose; label: string }> = [
  { id: 'stand', label: '🙆 站好' },
  { id: 'wave', label: '👋 打招呼' },
  { id: 'twirl', label: '💃 转圈' },
  { id: 'jump', label: '⬆️ 跳起来' },
];
const NUDGES = ['别着急，再听一听客人想要什么～', '好像不是这一件哦，看看客人指的地方？', '没关系，我把中文小提示打开啦～'];
const THEME_BG: Record<string, string> = { forest: 'garden', starry: 'starry', birthday: 'castle', rainy: 'rainbow', ocean: 'seaside', dessert: 'candy_shop', ice: 'snow_castle', rainbow: 'rainbow_park', pets: 'pet_meadow', tea_garden: 'moon_garden' };
const DRESS_SLOTS: Slot[] = ['dress', 'shoes', 'hairStyle', 'hairColor'];
const EXTRA_SLOTS: Slot[] = ['crown', 'bag', 'wings', 'wand', 'lips', 'blush', 'eyeshadow'];

/** 把 SVG 照画到画布上导出 PNG；失败时返回 null（调用方保留搭配快照） */
async function rasterize(svg: string): Promise<Blob | null> {
  try {
    const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml;charset=utf-8' }));
    const img = new Image();
    const loaded = new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = () => reject(new Error('SVG_DECODE_FAILED'));
    });
    img.src = url;
    await loaded;
    const canvas = document.createElement('canvas');
    canvas.width = 640;
    canvas.height = 800;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.drawImage(img, 0, 0, 640, 800);
    URL.revokeObjectURL(url);
    return await new Promise<Blob | null>((resolve) => canvas.toBlob((b) => resolve(b), 'image/png'));
  } catch {
    return null;
  }
}

export function salonScene(game: Game): Scene {
  const c = () => game.content;
  /** 衣橱网格每行的高度范围（像素）：可用高度够放几行就放几行，见 fitWardrobe */
  const ROW_MIN = 80;
  const ROW_MAX = 132;
  let root: HTMLElement | null = null;
  let stageEl: HTMLElement | null = null;
  let tab: Tab = 'free';
  let category: ItemCategory = 'dress';
  let subject: Subject = 'self';
  let tryOn = false;
  let overlay: Partial<Outfit> = {};
  let petTry: string | null = null;
  let theme = 'starry';
  let serve: ServeState | null = null;
  /** 接待客人时孩子选的难度星级（下一份心愿或临时客人按它来） */
  let serveTier: Tier = 1;
  /** 角色「开心地跳一下」跳到什么时候为止 */
  let celebrateUntil = 0;
  let lastWord = 'Click an item to dress up!';
  const photo = {
    background: 'castle',
    expression: 'smile' as Expression,
    pose: 'stand' as Pose,
    stickers: [] as StickerPlacement[],
    placing: null as string | null,
    caption: true,
  };
  const off = game.subscribe(() => draw());

  const isPet = (): boolean => subject === 'pet';
  const speciesOf = (id: string): Species | undefined => c().npcs.get(id)?.species;
  const lookOf = (id: string): Look => {
    const npc = c().npcs.get(id);
    return npc ? { appearance: npc.look.appearance, outfit: subjectOutfit(game.s, id, c()) } : subjectLook(game.s, 'self', c());
  };

  /** 舞台上展示的造型：自己的、某位居民的，或试衣间里的临时造型 */
  const shownLook = (): Look => {
    const base = subjectLook(game.s, subject, c());
    return tryOn && !isPet() ? { appearance: base.appearance, outfit: { ...base.outfit, ...overlay } } : base;
  };

  const speak = (text: string): void => {
    lastWord = text;
    game.speakAction(text);
    // 舞台下面那行「刚才读到的单词」同步更新：换装是先保存、后朗读，那时界面已经画完了
    const shown = stageEl?.querySelector<HTMLElement>('.last-word span');
    if (shown && !isPet()) shown.textContent = text;
  };

  // ───────────────────── 衣橱 ─────────────────────
  const tile = (item: ItemDef, current: Record<string, string>, targets: Set<string>): HTMLElement => {
    const owned = !!item.none || game.s.inventory.ownedItems.includes(item.id);
    const selected = current[item.slot] === item.id;
    return h(
      'button',
      {
        type: 'button',
        class: `item-tile${selected ? ' selected' : ''}${owned ? '' : ' locked'}${targets.has(item.id) ? ' is-target' : ''}`,
        'aria-label': `${item.en}，${item.zh}${owned ? '' : `，还没拥有，${item.price} 星星币`}${selected ? '，穿着中' : ''}`,
        onclick: (e: MouseEvent) => onItem(item, e.currentTarget as HTMLElement),
      },
      owned ? null : priceTag(item.price),
      h('span', { class: 'item-svg-thumb' }, artNode(c(), item.assetId, { size: 56 })),
      h('span', { class: 'item-en-label' }, item.en),
      h('span', { class: 'item-zh-label' }, item.zh),
    );
  };

  const wardrobe = (): HTMLElement => {
    const cats = isPet() ? [{ id: 'pet' as ItemCategory, label: '🐾 宠物饰品' }] : c().raw.items.categories;
    const activeCat = isPet() ? 'pet' : category;
    // 接待客人时衣橱里标「穿着中」的是客人身上的，不是我自己身上的
    const current: Record<string, string> =
      isPet() ? { petAcc: petTry ?? game.s.pet.accessory } : tab === 'serve' && serve ? subjectOutfit(game.s, serve.npc, c()) : shownLook().outfit;
    const targets = new Set(tab === 'serve' && serve?.zh ? serve.targets.map((t) => t.itemId) : []);
    return h(
      'section',
      { class: 'glass-card wardrobe', 'aria-label': '衣橱' },
      h(
        'div',
        { class: 'cat-tabs' },
        cats.map((ct) =>
          h(
            'button',
            {
              type: 'button',
              class: `cat-tab${ct.id === activeCat ? ' active' : ''}${tab === 'serve' && serve && serve.wrong >= 2 && serve.targets.some((t) => c().categoryOf(t.slot) === ct.id) ? ' hint' : ''}`,
              onclick: () => {
                game.audio.click();
                category = ct.id;
                draw();
              },
            },
            bilingual(ITEM_CATEGORY_EN[ct.id], ct.label.replace(/^\S+\s+/, ''), game.s.settings.languageMode),
          ),
        ),
      ),
      h('div', { class: 'items-grid' }, ...c().itemsInCategory(activeCat).map((item) => tile(item, current, targets))),
    );
  };

  const onItem = (item: ItemDef, tileEl: Element | null): void => {
    const owned = !!item.none || game.s.inventory.ownedItems.includes(item.id);
    if (tab === 'serve') {
      serveApply(item, owned, tileEl);
      return;
    }
    if (isPet()) {
      if (!owned) {
        toast('这件小饰品在精品店有售～', 'gentle');
        return;
      }
      petTry = item.id;
      void game.do({ type: 'petAccessory', itemId: item.id }).then((ok) => {
        if (ok) {
          game.audio.sparkle();
          speak(item.en);
        }
      });
      return;
    }
    if (!owned && !tryOn) {
      unlockModal(item);
      return;
    }
    if (tryOn) {
      // 试衣间：只改界面上的临时造型，不写存档
      overlay = { ...overlay, [item.slot]: item.id };
      game.audio.sparkle();
      speak(item.en);
      draw();
      return;
    }
    void game.do({ type: 'setOutfit', subject, outfit: { ...shownLook().outfit, [item.slot]: item.id } }).then((ok) => {
      if (!ok) return;
      game.audio.sparkle();
      speak(item.en);
      if (stageEl) burst(stageEl, ['✨', '💖', '⭐️', '🌸'], 10);
    });
  };

  const unlockModal = (item: ItemDef): void => {
    const s = game.s;
    const preview = h('div', { class: 'unlock-preview' });
    preview.innerHTML = renderCharacterSVG({ appearance: s.profile.appearance, outfit: { ...s.profile.outfit, [item.slot]: item.id } }, c(), { expression: 'happy' });
    openModal({
      title: '还没拥有这一件',
      className: 'modal-unlock',
      content: h(
        'div',
        { class: 'unlock-body' },
        preview,
        h('div', { class: 'unlock-name' }, item.zh, h('div', { class: 'muted' }, item.en)),
        h(
          'div',
          { class: 'unlock-price' },
          s.inventory.coins >= item.price
            ? `精品店售价 ${item.price} 星星币（你有 ${s.inventory.coins}）`
            : `精品店售价 ${item.price} 星星币，还差 ${item.price - s.inventory.coins} 个（接一个心愿就能赚到）`,
        ),
      ),
      actions: [
        {
          label: '👗 先试试看',
          variant: 'purple',
          onClick: () => {
            tryOn = true;
            overlay = { [item.slot]: item.id };
            game.audio.sparkle();
            speak(item.en);
            draw();
          },
        },
        { label: '🛍️ 去精品店', variant: 'gold', onClick: () => game.goScene('shop') },
        { label: '再看看', variant: 'cream' },
      ],
    });
  };

  // ───────────────────── 舞台 ─────────────────────
  const stage = (): HTMLElement => {
    const box = h('section', { class: `salon-stage glass-card stage-${tab}` });
    stageEl = box;
    if (tab === 'photo') {
      box.appendChild(photoStage());
      return box;
    }
    if (tab === 'show') {
      box.appendChild(h('div', { class: 'stage-backdrop', html: `<svg viewBox="0 0 320 400" preserveAspectRatio="xMidYMid slice">${backgroundMarkup(THEME_BG[theme] ?? 'castle')}</svg>` }));
    }
    const holder = h('div', { class: 'stage-box' });
    if (isPet()) {
      const def = c().petDef(game.s.pet.kind);
      if (def) holder.innerHTML = renderPetSVG(game.s.pet.kind, def, { accessory: petTry ?? game.s.pet.accessory, happy: true, size: 280 });
    } else if (tab === 'serve') {
      // 刚接待完的那一下：角色开心地跳一下（跳完之前舞台怎么重画都带着这个动作，跳完自动恢复）
      const celebrating = Date.now() < celebrateUntil ? ' is-celebrate' : '';
      if (serve) holder.innerHTML = renderCharacterSVG(lookOf(serve.npc), c(), { species: speciesOf(serve.npc), expression: serve.done ? 'happy' : 'smile', label: c().npcs.get(serve.npc)?.name, className: `is-alive${celebrating}` });
    } else {
      holder.innerHTML = renderCharacterSVG(shownLook(), c(), { species: speciesOf(subject), expression: tab === 'show' ? 'happy' : 'smile', label: c().npcs.get(subject)?.name ?? game.s.profile.nickname, className: 'is-alive' });
    }
    box.appendChild(holder);
    if (tab === 'serve') {
      box.appendChild(serveBubble());
    } else {
      box.appendChild(
        h(
          'div',
          { class: 'last-word', role: 'button', tabindex: 0, onclick: () => game.speakEn(lastWord), onkeydown: (e: KeyboardEvent) => e.key === 'Enter' && game.speakEn(lastWord) },
          '🔊 ',
          h('span', null, isPet() ? `${c().petDef(game.s.pet.kind)?.en ?? 'pet'}` : lastWord),
        ),
      );
    }
    return box;
  };

  const serveBubble = (): HTMLElement => {
    if (!serve) return h('div', { class: 'speech serve-speech' }, h('p', null, '暂时没有客人。可以先自由装扮，或者请一位客人进来。'));
    const sv = serve;
    const npc = c().npcs.get(sv.npc);
    if (sv.done) {
      return h('div', { class: 'speech serve-speech done' }, h('b', null, npc?.name ?? ''),
        h('p', { class: 'serve-en', lang: 'en' }, 'Thank you! I love it!'),
        h('p', { class: 'muted' }, '谢谢！我很喜欢！'),
        h('p', { class: 'serve-recap', lang: 'en' }, sv.wish.sentence),
        candyBtn('🔊 复听原句', 'cream', () => game.speakEn(sv.wish.sentence)));
    }
    const outfit = subjectOutfit(game.s, sv.npc, c());
    const readFirst = !game.s.settings.voice || typeof speechSynthesis === 'undefined' || typeof SpeechSynthesisUtterance === 'undefined';
    return h(
      'div',
      { class: 'speech serve-speech' },
      h(
        'div',
        { class: 'row between wrap' },
        h('b', null, npc?.name ?? ''),
        h('span', { class: `tier-badge tier-${sv.tier}`, 'data-tier': sv.tier }, tierLabel(sv.tier)),
      ),
      readFirst || sv.read
        ? h('p', { class: 'serve-en', lang: 'en' }, ...sv.wish.parts.map((p) => (p.key ? h('span', { class: 'kw-highlight' }, p.text) : p.text)))
        : h('p', null, '听听客人想换什么。'),
      h(
        'div',
        { class: 'row wrap' },
        readFirst ? null : candyBtn('🔊 再听一遍', 'purple', () => game.speakEn(sv.wish.sentence)),
        readFirst || sv.read ? null : candyBtn('看英文', 'cream', () => {
          sv.read = true;
          sv.hinted = true;
          draw();
        }),
        candyBtn(sv.zh ? '🙈 收起提示' : '💡 中文提示', 'cream', () => {
          sv.zh = !sv.zh;
          sv.hinted = true;
          draw();
        }),
      ),
      sv.zh
        ? h('div', { class: 'zh-hint-box' }, '💡 ', sv.wish.zh, h('div', { class: 'row wrap' }, ...sv.targets.map((t) => h('span', { class: 'target-chip' }, artNode(c(), c().item(t.itemId)!.assetId, { size: 34 }), t.zh))))
        : null,
      h(
        'div',
        { class: 'checklist-row' },
        ...sv.targets.map((t) => {
          const done = outfit[t.slot as Slot] === t.itemId;
          return h('span', { class: `check-chip${done ? ' done' : ''}` },
            done ? '✅ ' : '⭕️ ', done || sv.zh ? t.en : '等待选择');
        }),
      ),
    );
  };

  // ───────────────────── 右侧：自由装扮 ─────────────────────
  const subjectChip = (id: Subject, label: Child, title: string): HTMLElement =>
    h(
      'button',
      {
        type: 'button',
        class: `subject-chip${subject === id ? ' active' : ''}`,
        'aria-pressed': subject === id ? 'true' : 'false',
        title,
        onclick: () => {
          game.audio.click();
          subject = id;
          tryOn = false;
          overlay = {};
          category = id === 'pet' ? 'pet' : 'dress';
          draw();
        },
      },
      label,
    );

  const randomOutfit = (): void => {
    const s = game.s;
    const pick = <T,>(list: T[]): T => list[Math.floor(Math.random() * list.length)];
    const pool = (slot: Slot) => c().itemsInCategory(c().categoryOf(slot)).filter((i) => i.slot === slot && s.inventory.ownedItems.includes(i.id));
    const outfit = { ...shownLook().outfit };
    for (const slot of DRESS_SLOTS) {
      const list = pool(slot);
      if (list.length) outfit[slot] = pick(list).id;
    }
    for (const slot of EXTRA_SLOTS) {
      const list = pool(slot);
      if (list.length && Math.random() > 0.3) outfit[slot] = pick(list).id;
    }
    void game.do({ type: 'setOutfit', subject, outfit }).then((ok) => ok && game.audio.sparkle());
  };

  const resetMakeup = (): void => {
    const outfit = { ...shownLook().outfit, lips: 'lips_natural', blush: 'blush_none', eyeshadow: 'eyes_none' };
    void game.do({ type: 'setOutfit', subject, outfit }).then((ok) => {
      if (ok) {
        game.audio.pop();
        toast('🧼 卸好妆啦，清清爽爽～');
      }
    });
  };

  const presetsModal = (): void => {
    const input = h('input', { class: 'text-input', type: 'text', maxlength: 8, placeholder: '给这套搭配起个名字', 'aria-label': '搭配方案名称' }) as HTMLInputElement;
    const list = h('div', { class: 'preset-list' });
    const paint = () => {
      const presets = game.s.inventory.presets;
      mount(
        list,
        presets.length
          ? h(
              'ul',
              null,
              ...presets.map((p) =>
                h(
                  'li',
                  { class: 'preset-row' },
                  h(
                    'button',
                    {
                      type: 'button',
                      class: 'preset-thumb',
                      title: `穿上「${p.name}」`,
                      onclick: () => void game.do({ type: 'setOutfit', subject, outfit: p.outfit }),
                    },
                    thumb(p.outfit),
                  ),
                  h('span', { class: 'preset-name' }, p.name),
                  h('button', { type: 'button', class: 'icon-pill-btn', 'aria-label': `删除搭配${p.name}`, onclick: () => void game.do({ type: 'deletePreset', presetId: p.id }) }, '✕'),
                ),
              ),
            )
          : h('p', { class: 'muted' }, '还没有保存的搭配。最多可以存 20 套。'),
      );
    };
    const thumb = (outfit: Outfit): HTMLElement => {
      const el = h('span', { class: 'preset-bust' });
      el.innerHTML = renderCharacterSVG({ appearance: game.s.profile.appearance, outfit }, c(), { still: true, shadow: false }).replace('viewBox="0 0 320 400"', 'viewBox="58 6 204 204"');
      return el;
    };
    const handle: ModalHandle = openModal({
      title: '💾 搭配方案',
      className: 'modal-wide',
      content: h('div', null, h('div', { class: 'row' }, input, candyBtn('💾 保存现在的搭配', 'purple', () => void game.do({ type: 'savePreset', name: input.value, outfit: shownLook().outfit }))), list),
      actions: [{ label: '知道啦', variant: 'pink' }],
    });
    paint();
    const offSub = game.subscribe(paint);
    const originalClose = handle.close;
    handle.close = () => {
      offSub();
      originalClose();
    };
  };

  const freeSide = (): Child[] => [
    h('div', { class: 'subject-chips', role: 'group', 'aria-label': '给谁打扮' },
      subjectChip('self', bilingual('Me', '我自己', game.s.settings.languageMode), '打扮我自己'),
      ...[...c().npcs.keys()].map((id) => {
        const chip = subjectChip(id, '', `打扮${c().npcs.get(id)?.name ?? ''}`);
        chip.replaceChildren(npcAvatar(game, id, 44, true));
        return chip;
      }),
      subjectChip('pet', bilingual('Pet', '宠物', game.s.settings.languageMode), `给${game.s.pet.name}戴饰品`),
    ),
    wardrobe(),
    isPet()
      ? h('p', { class: 'muted small' }, '给小伙伴挑一件小饰品吧。')
      : h(
          'div',
          { class: 'salon-actions' },
          tryOn
            ? candyBtn('🚪 离开试衣间（恢复原样）', 'gold', () => {
                tryOn = false;
                overlay = {};
                draw();
              })
            : candyBtn('👗 试衣间', 'cream', () => {
                tryOn = true;
                overlay = {};
                toast('试衣间：可以试穿还没买的衣服，离开时自动恢复');
                draw();
              }, { title: '试穿还没买的衣服' }),
          tryOn ? null : candyBtn('🎲 随机穿搭', 'purple', randomOutfit),
          tryOn ? null : candyBtn('🧼 一键卸妆', 'cream', resetMakeup),
          tryOn ? null : candyBtn('💾 搭配方案', 'cream', presetsModal),
          candyBtn('📸 去拍照', 'pink', () => {
            tab = 'photo';
            draw();
          }),
        ),
  ];

  // ───────────────────── 右侧：接待客人 ─────────────────────
  /** 临时来的客人（不在心愿板上的营业单）：星级决定她想要几件东西 */
  const makeLocalCustomer = (tier: Tier): ServeState => {
    const rng = new Rng(`local:${Date.now()}`);
    const npc = rng.pick([...c().npcs.keys()].filter((id) => c().npcs.get(id)?.role !== 'guide'));
    const worn = subjectOutfit(game.s, npc, c());
    const pool = c().raw.items.items.filter((i) => !i.none && i.slot !== 'petAcc' && i.slot !== 'hairStyle' && game.s.inventory.ownedItems.includes(i.id) && worn[i.slot as Slot] !== i.id);
    const targets: EnglishTarget[] = [];
    // 想要几件：一星 1 件；二星 2 件（多半是一条裙子加一件配饰）；三星 3 件（整套造型）。同一个部位只要一件
    const want = tier;
    for (const item of rng.shuffle(pool)) {
      if (targets.length >= want) break;
      if (!targets.some((t) => t.slot === item.slot)) targets.push({ slot: item.slot, itemId: item.id, en: item.en, zh: item.zh });
    }
    return { source: 'local', npc, targets, wish: makeEnglishWish(targets, rng, c()), tier, wrong: 0, zh: false, read: false, hinted: false, done: false };
  };

  /** 找出当前该接待的客人：优先正在进行的心愿，其次临时来的客人 */
  const resolveServe = (prev: ServeState | null): ServeState | null => {
    const s = game.s;
    const q = s.quests.find((x) => x.kind === 'wish' && x.status === 'active' && x.scene === 'salon');
    if (!q) return prev;
    if (prev?.questId === q.questId) return prev;
    const draft = draftOf(q, s, c());
    const step = draft?.steps.find((x) => x.type === 'dress');
    const items = step && step.type === 'dress' ? (step.items ?? []) : [];
    const targets = items.flatMap((id) => {
      const item = c().item(id);
      return item && item.slot !== 'petAcc' ? [{ slot: item.slot, itemId: id, en: item.en, zh: item.zh }] : [];
    });
    if (!targets.length) return prev;
    return { source: 'quest', npc: q.npc, targets, wish: makeEnglishWish(targets, new Rng(q.questId), c()), tier: tierOf(c(), q.templateId), wrong: 0, zh: false, read: false, hinted: false, done: false, questId: q.questId };
  };

  /**
   * 把「现在该接待的客人」请上台。
   * - 做到一半的客人不动（听错的次数、看过的提示都要留着）；她的心愿要是被放弃了她就离开，不会再有奖励；
   * - 舞台上没有客人，或者上一位已经道过谢、孩子又点了「请下一位客人」时，换成现在该接待的那位。
   * 道谢的画面要留到孩子自己请下一位为止，不能刚说完「谢谢」就被下一位顶掉。
   */
  const syncServe = (): void => {
    const current = serve;
    if (current?.source === 'quest' && current.questId && !current.done && !game.s.quests.some((q) => q.questId === current.questId)) {
      // 她的心愿不在了：要的东西都已经穿上，说明心愿刚完成（道谢和奖励由 afterServe 接着处理）；
      // 还有没有穿上的，就是心愿被放弃了，客人离开
      const served = current.targets.every((t) => subjectOutfit(game.s, current.npc, c())[t.slot as Slot] === t.itemId);
      if (!served) serve = null;
    }
    if (!serve || !serve.done) serve = resolveServe(serve);
  };

  /** 进「接待客人」。不指定星级时用孩子上次选的 */
  const enterServe = async (tier?: Tier): Promise<void> => {
    tab = 'serve';
    subject = 'self';
    tryOn = false;
    category = 'dress';
    if (tier) serveTier = tier;
    const s = game.s;
    // 做到一半的客人不打扰；上一位已经道过谢、或者舞台上没有客人时才请下一位
    if (!serve || serve.done) {
      serve = null;
      if (!s.quests.some((x) => x.kind === 'wish' && x.status === 'active' && x.scene === 'salon')) {
        // 没有客人：从心愿板请一位（她的心愿就成了这次营业），优先孩子选的那个星级的心愿；
        // 心愿板上没有美妆间的心愿时，来一位临时客人。多看一些候选，三星心愿排在后面也能被找到
        const offers = offerWishes(s, c(), 24, 'english').filter((o) => o.scene === 'salon');
        const offer = offers.find((o) => tierOf(c(), o.templateId) === serveTier) ?? offers[0];
        if (offer) await game.do({ type: 'startQuest', templateId: offer.templateId, seed: offer.seed });
        else serve = makeLocalCustomer(serveTier);
      }
    }
    draw();
    if (serve && !serve.done) game.speakEn(serve.wish.sentence);
  };

  /** 一个控件的中心（页面坐标）。要趁它还在页面上时取：保存后界面会重画，原来的元素就不在了 */
  const centerOf = (el: Element | null): { x: number; y: number } | null => {
    const r = el?.getBoundingClientRect();
    return r && r.width ? { x: r.left + r.width / 2, y: r.top + r.height / 2 } : null;
  };

  /** 角色开心地跳一下。舞台每次保存后都会重画，所以记一个「跳到什么时候」，重画时照样带着这个动作，跳完再恢复 */
  const celebrateActor = (): void => {
    celebrateUntil = Date.now() + 720;
    draw();
    window.setTimeout(() => {
      celebrateUntil = 0;
      if (root) draw();
    }, 740);
  };

  const serveApply = (item: ItemDef, owned: boolean, tileEl: Element | null): void => {
    const sv = serve;
    if (!sv || sv.done) return;
    if (!owned) {
      toast('这一件我们还没有哦，先选别的吧', 'gentle');
      return;
    }
    const isTarget = sv.targets.some((t) => t.itemId === item.id);
    if (!isTarget) {
      sv.wrong += 1;
      if (sv.wrong >= 2) {
        const outfit = subjectOutfit(game.s, sv.npc, c());
        const next = sv.targets.find((target) => outfit[target.slot as Slot] !== target.itemId);
        if (next) category = c().categoryOf(next.slot);
      }
      if (sv.wrong >= 3) sv.zh = true;
      game.audio.gentle();
      toast(NUDGES[Math.min(sv.wrong - 1, NUDGES.length - 1)], 'gentle');
      draw();
      return;
    }
    // 金币从这个衣橱格子的位置飞出来：先记下位置，保存以后格子会被重画
    const origin = centerOf(tileEl);
    const current = subjectOutfit(game.s, sv.npc, c());
    void game.do({ type: 'setOutfit', subject: sv.npc, outfit: { ...current, [item.slot]: item.id } }).then((ok) => {
      if (!ok || !root || tab !== 'serve' || serve !== sv) return;
      game.speakEn(item.en);
      if (stageEl) burst(stageEl, ['✨', '💖', '🌟'], 12);
      const wasDone = sv.done;
      afterServe(origin);
      draw();
      if (!wasDone && sv.done) celebrateActor();
    });
  };
  const afterServe = (origin: { x: number; y: number } | null): void => {
    const sv = serve;
    if (!sv || sv.done) return;
    const s = game.s;
    // 心愿：她要的都穿上了才算完成。心愿被放弃的情况在 syncServe 里已经让她离开了
    const finished =
      sv.source === 'quest'
        ? sv.targets.every((t) => subjectOutfit(s, sv.npc, c())[t.slot as Slot] === t.itemId) && !s.quests.some((q) => q.questId === sv.questId)
        : sv.targets.every((t) => subjectOutfit(s, sv.npc, c())[t.slot as Slot] === t.itemId);
    if (!finished) return;
    sv.done = true;
    const outcome = sv.wrong || sv.hinted ? 'hinted' : 'independent';
    if (sv.source === 'local') {
      // 临时客人：按星级发一次奖励；三星单一次听对另有听音辨词的额外奖励
      if (origin) flyCoinsToHud(origin.x, origin.y, sv.tier * 2);
      else flyCoinsFrom(stageEl, sv.tier * 2);
      void game.do({ type: 'localOrder', orderId: makeId('lo'), tier: sv.tier, outcome, skillIds: sv.wish.skillIds });
    } else {
      void game.do({ type: 'learning', skillIds: sv.wish.skillIds, outcome, label: '客人的愿望' }).then((ok) =>
        // 心愿的奖励已经由任务发了；三星心愿一次听对时再补一份听音辨词的额外奖励
        ok && sv.tier === 3 && outcome === 'independent' ? game.do({ type: 'orderBonus', key: sv.questId ?? '', outcome: 'independent' }) : Promise.resolve(false),
      );
    }
    game.audio.fanfare();
    celebrate();
    game.speakEn('Thank you! I love it!');
  };

  const serveSide = (): Child[] => [
    h('section', { class: 'glass-card serve-info' },
      h('h3', { class: 'section-title' }, '接待客人'),
      h('p', { class: 'muted small' }, '听一听客人想要什么，帮她换上。听不懂可以点「中文提示」，不会扣奖励。'),
      h(
        'div',
        { class: 'row wrap' },
        !serve || serve.done
          ? candyBtn('🔔 请下一位客人', 'pink', () => void enterServe())
          : candyBtn('客人先坐坐，我去忙别的', 'cream', () => {
              tab = 'free';
              draw();
            }),
      ),
      // 难度星级：星星越多，客人想要的东西越多，星星币也越多
      h(
        'div',
        { class: 'tier-picker', role: 'group', 'aria-label': '接待客人的难度星级' },
        ([1, 2, 3] as Tier[]).map((tier) =>
          h(
            'button',
            {
              type: 'button',
              class: `mini-chip tier-pick${serveTier === tier ? ' active' : ''}`,
              'aria-pressed': serveTier === tier ? 'true' : 'false',
              disabled: !serve || serve.done ? null : true,
              onclick: () => void enterServe(tier),
            },
            `${tierLabel(tier)} · ${tier} 件 · ${rewardText(tierReward(c(), tier))}`,
          ),
        ),
      ),
    ),
    wardrobe(),
  ];

  // ───────────────────── 右侧：时装秀 ─────────────────────
  const catwalk = (): void => {
    const s = game.s;
    const t = c().fashionTheme(theme);
    if (!t) return;
    const challenge = c().raw.quests.templates.find((x) => x.kind === 'challenge' && x.steps[0].type === 'catwalk' && x.steps[0].theme === theme);
    const started = !!challenge && (s.progress.storyFlags[`done:${challenge.id}`] || s.quests.some((q) => q.templateId === challenge.id));
    game.audio.sparkle();
    celebrate();
    const run = () => {
      const m = fashionMatch({ appearance: s.profile.appearance, outfit: s.profile.outfit }, t, c());
      if (m.count >= t.need) void game.emit({ type: 'catwalk', theme });
      else toast(`很漂亮！再搭配一件主题单品（${t.hint}）会更闪耀哦～自由创作也很棒！`, 'gentle');
    };
    if (challenge && !started) void game.do({ type: 'startQuest', templateId: challenge.id }).then((ok) => ok && run());
    else run();
  };

  const showSide = (): Child[] => {
    const s = game.s;
    const t = c().fashionTheme(theme);
    const done = !!t && !!s.progress.storyFlags[`done:challenge_${t.id}`];
    const m = t ? fashionMatch({ appearance: s.profile.appearance, outfit: s.profile.outfit }, t, c()) : { count: 0 };
    return [
      h(
        'div',
        { class: 'theme-tabs', role: 'tablist', 'aria-label': '时装秀主题' },
        ...c().raw.scenes.fashionThemes.map((th) =>
          h(
            'button',
            {
              type: 'button',
              role: 'tab',
              class: `theme-tab${th.id === theme ? ' active' : ''}`,
              'aria-selected': th.id === theme ? 'true' : 'false',
              onclick: () => {
                game.audio.click();
                theme = th.id;
                draw();
              },
            },
            `${th.icon} ${th.name}${s.progress.storyFlags[`done:challenge_${th.id}`] ? ' ✓' : ''}`,
          ),
        ),
      ),
      t
        ? h(
            'section',
            { class: 'glass-card' },
            h('h3', { class: 'section-title' }, `${t.icon} ${t.name}主题时装秀${done ? '（已完成）' : ''}`),
            h('p', { class: 'muted' }, t.hint),
            h('p', null, '身上已有 ', h('b', null, `${m.count} 件`), ` 主题单品（${t.need} 件就很闪耀）`),
            candyBtn('🚶‍♀️ 走秀！', 'gold', catwalk),
          )
        : null,
      wardrobe(),
    ];
  };

  // ───────────────────── 拍照 ─────────────────────
  const photoSvg = (): string =>
    composePhotoSVG({
      background: photo.background,
      look: shownLook(),
      expression: photo.expression,
      pose: photo.pose,
      stickers: photo.stickers,
      stickerArt: (id) => renderSticker(c(), id, { size: 96 }),
      caption: photo.caption ? game.s.profile.nickname : undefined,
      content: c(),
    });

  const photoStage = (): HTMLElement => {
    const node = svgNode(photoSvg(), { class: 'photo-canvas', role: 'img', 'aria-label': '照片预览' });
    node.addEventListener('click', (e) => {
      const rect = node.getBoundingClientRect();
      const x = (e.clientX - rect.left) / rect.width;
      const y = (e.clientY - rect.top) / rect.height;
      if (photo.placing) {
        photo.stickers.push({ id: photo.placing, x, y, size: 56 });
        photo.placing = null;
        game.audio.pop();
      } else {
        // 没有选中贴纸时，点一下已有的贴纸就取下来
        const idx = photo.stickers.findIndex((s) => Math.hypot(s.x - x, s.y - y) < 0.1);
        if (idx >= 0) photo.stickers.splice(idx, 1);
      }
      draw();
    });
    return h('div', { class: 'photo-wrap' }, node, h('p', { class: 'muted small center' }, photo.placing ? '点一下照片，把贴纸贴上去' : '先选一枚贴纸，再点照片贴上去；点贴纸可以取下来'));
  };

  const takePhoto = async (): Promise<void> => {
    const s = game.s;
    const svg = photoSvg();
    const png = await rasterize(svg);
    const ok = await game.do({
      type: 'savePhoto',
      photo: { sceneId: 'salon', createdAt: Date.now(), background: photo.background, expression: photo.expression, pose: photo.pose, look: shownLook(), subjectName: s.profile.nickname, stickers: photo.stickers.map((x) => ({ ...x })), svg, ...(png ? { png } : {}) },
    });
    if (!ok) return;
    game.audio.camera();
    const saved = game.s.album[game.s.album.length - 1];
    openModal({
      title: '📸 咔嚓！',
      className: 'modal-photo',
      content: h(
        'div',
        null,
        h('p', null, '照片已经存进魔法贴纸图鉴的相册啦。'),
        png
          ? null
          : h('p', { class: 'muted' }, '这台设备的图片导出没有成功，不过搭配快照已经保存，相册里仍然能看到这张照片。'),
      ),
      actions: [
        ...(png && saved
          ? [
              {
                label: '⬇️ 下载图片',
                variant: 'gold' as const,
                keepOpen: true,
                onClick: () => {
                  if (!downloadBlob(`${s.profile.nickname}的照片.png`, png)) toast('下载没有成功，照片仍保存在相册里', 'gentle');
                },
              },
            ]
          : []),
        { label: '📖 去相册看看', variant: 'pink', onClick: () => game.goScene('album') },
        { label: '再拍一张', variant: 'cream' },
      ],
    });
    photo.stickers = [];
  };

  const photoSide = (): Child[] => {
    const owned = game.s.progress.stickers;
    const group = (label: string, inner: HTMLElement): HTMLElement => h('div', { class: 'opt-group' }, h('h4', { class: 'opt-title' }, label), inner);
    const chipBtn = (label: string, active: boolean, onClick: () => void, className = 'mini-chip'): HTMLElement =>
      h('button', { type: 'button', class: `${className}${active ? ' active' : ''}`, 'aria-pressed': active ? 'true' : 'false', onclick: () => { onClick(); draw(); } }, label);
    return [
      group(
        '背景',
        h(
          'div',
          { class: 'row wrap' },
          ...c().raw.scenes.photoBackgrounds.map((b) => chipBtn(b.name, photo.background === b.id, () => (photo.background = b.id), 'mini-chip theme-chip')),
        ),
      ),
      group('表情', h('div', { class: 'row wrap' }, ...EXPRESSIONS.map((x) => chipBtn(x.label, photo.expression === x.id, () => (photo.expression = x.id))))),
      group('动作', h('div', { class: 'row wrap' }, ...POSES.map((x) => chipBtn(x.label, photo.pose === x.id, () => (photo.pose = x.id))))),
      group(
        '贴纸',
        owned.length
          ? h(
              'div',
              { class: 'sticker-picker' },
              ...owned.map((id) =>
                h(
                  'button',
                  {
                    type: 'button',
                    class: `sticker-pick${photo.placing === id ? ' active' : ''}`,
                    'aria-pressed': photo.placing === id ? 'true' : 'false',
                    'aria-label': `贴纸：${c().stickers.get(id)?.name ?? id}`,
                    onclick: () => (photo.placing = photo.placing === id ? null : id),
                  },
                  stickerNodeLocal(id),
                ),
              ),
            )
          : h('p', { class: 'muted' }, '还没有贴纸。完成任务、发现隐藏星星都能获得贴纸。'),
      ),
      h('label', { class: 'check-label' }, h('input', { type: 'checkbox', checked: photo.caption, onchange: (e: Event) => (photo.caption = (e.target as HTMLInputElement).checked) }), ' 在照片上写昵称'),
      h('div', { class: 'salon-actions' }, candyBtn('📸 咔嚓！保存到相册', 'pink', () => void takePhoto())),
    ];
  };

  const stickerNodeLocal = (id: string): HTMLElement => {
    const el = h('span', { class: 'sticker' });
    el.innerHTML = renderSticker(c(), id, { size: 56 });
    return el;
  };

  /** 时装秀和照片拍的都是自己，所以这两个页签固定为「我自己」 */
  const switchTab = (id: Tab): void => {
    if (id === 'serve') {
      void enterServe();
      return;
    }
    tab = id;
    if (id === 'show' || id === 'photo') {
      subject = 'self';
      category = 'dress';
      tryOn = false;
      overlay = {};
    }
    draw();
  };

  // ───────────────────── 整体绘制 ─────────────────────
  const draw = (): void => {
    if (!root) return;
    if (tab === 'serve') syncServe();
    const hint = sceneHint(game, 'salon');
    const sideNodes = side();
    mount(
      root,
      h(
        'div',
        { class: 'salon' },
        h(
          'div',
          { class: 'sub-header-row' },
          tabBar<Tab>(
            [
              { id: 'free', label: bilingual('Dress Up', '自由装扮', game.s.settings.languageMode) },
              { id: 'serve', label: bilingual('Help a Guest', '接待客人', game.s.settings.languageMode) },
              { id: 'show', label: bilingual('Fashion Show', '时装秀', game.s.settings.languageMode) },
              { id: 'photo', label: bilingual('Take a Photo', '拍照', game.s.settings.languageMode) },
            ],
            tab,
            switchTab,
            game,
          ),
          candyBtn(bilingual('Outfit Memory', '搭配记忆', game.s.settings.languageMode), 'cream', () => openOutfitMemory(game)),
          hint && tab !== 'serve' ? hintBubble(game, hint) : null,
        ),
        h('div', { class: 'salon-layout' }, stage(), h('div', { class: `salon-side${sideNodes.some((node) => node instanceof HTMLElement && node.classList.contains('wardrobe')) ? ' has-wardrobe' : ''}` }, ...sideNodes)),
      ),
    );
    fitWardrobe();
  };

  const side = (): Child[] => (tab === 'serve' ? serveSide() : tab === 'show' ? showSide() : tab === 'photo' ? photoSide() : freeSide());

  /** 衣橱网格只露出整行：按可用高度算出能放几行、每行多高，行高和网格高度写进样式（矮屏上也不会留半截卡片） */
  const fitWardrobe = (): void => {
    const grid = root?.querySelector<HTMLElement>('.items-grid');
    const card = grid?.parentElement;
    const tabs = card?.querySelector<HTMLElement>('.cat-tabs');
    if (!grid || !card || !tabs) return;
    const cardStyle = getComputedStyle(card);
    const gap = parseFloat(getComputedStyle(grid).rowGap) || 10;
    const avail = card.clientHeight - parseFloat(cardStyle.paddingTop) - parseFloat(cardStyle.paddingBottom) - tabs.offsetHeight - (parseFloat(cardStyle.rowGap) || 0);
    if (avail <= 0) return;
    const rows = Math.max(1, Math.floor((avail + gap) / (ROW_MIN + gap)));
    const row = Math.min(ROW_MAX, Math.floor((avail - (rows - 1) * gap) / rows));
    grid.style.setProperty('--row', `${row}px`);
    grid.style.maxHeight = `${rows * row + (rows - 1) * gap}px`;
  };

  return {
    mount(view) {
      root = view;
      window.addEventListener('resize', fitWardrobe);
      draw();
    },
    unmount() {
      window.removeEventListener('resize', fitWardrobe);
      off();
      root = null;
      stageEl = null;
    },
  };
}
