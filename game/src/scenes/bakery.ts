/**
 * 甜甜圈魔法屋：营业 / 自由厨房 / 店铺布置。
 * 营业时可以选「直接端给客人」（不算账），也可以进收银台算一算；
 * 客人没有会离开的倒计时，食材免费且无限。
 */
import type { Game } from '../game';
import type { MathTask, MathTemplateId, Outcome, RecipeDef, StepDef } from '../core/types';
import { draftOf, questStepScene } from '../core/quests';
import { generateMathTask } from '../core/mathgen';
import { levelCapFor, levelOf, templatesForCurriculum } from '../core/learning';
import { Rng, makeId } from '../core/rng';
import type { Scene } from '../ui/shell';
import { h, mount } from '../ui/dom';
import { candyBtn } from '../ui/feedback';
import { artNode, svgSpan } from '../ui/art';
import { npcAvatar, sceneHint, tabBar } from '../ui/kit';
import { Kitchen } from '../activities/kitchen';
import { Cashier } from '../activities/cashier';
import { RoomEditor } from '../activities/roomEditor';
import { renderFoodSVG } from '../renderers/food';

type Tab = 'serve' | 'free' | 'shop';
type Phase = 'cook' | 'choose' | 'math' | 'done';

interface OrderItem {
  recipe: string;
  toppings: string[];
  qty: number;
}

interface Order {
  id: string;
  source: 'walkin' | 'quest';
  npc: string;
  items: OrderItem[];
  /** 结账要练的数学模板；undefined 表示由系统按家长设置挑选 */
  mathTemplate?: MathTemplateId;
  payOptional: boolean;
  questId?: string;
  line: string;
}

const MUL_RANGE: Array<[number, number, number]> = [
  [2, 3, 4],
  [2, 5, 6],
  [2, 9, 9],
];

function pairsOf<T>(list: T[]): Array<[T, T]> {
  const out: Array<[T, T]> = [];
  for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) out.push([list[i], list[j]]);
  return out;
}

export function bakeryScene(game: Game): Scene {
  const c = () => game.content;
  let root: HTMLElement | null = null;
  let tab: Tab = 'serve';
  let order: Order | null = null;
  let phase: Phase = 'cook';
  let itemIndex = 0;
  let made: Array<{ recipe: string; toppings: string[] }> = [];
  let kitchen: Kitchen | null = null;
  let cashier: Cashier | null = null;
  let completing = false;
  let freeRecipe: string | null = null;
  let freeKitchen: Kitchen | null = null;
  let freeReady = false;
  let shop: RoomEditor | null = null;
  /** 接单时已经学会的食谱，用来在完成时告诉玩家「你学会了新甜品」 */
  let wasKnown = new Set<string>();
  const off = game.subscribe(() => draw());

  const known = (): RecipeDef[] => game.s.inventory.recipes.map((id) => c().recipes.get(id)).filter((r): r is RecipeDef => !!r);
  const level = (templateId: MathTemplateId): number => levelOf(game.s.learning, `math.${templateId}`, levelCapFor(game.s.settings.curriculum, templateId));

  const itemLine = (it: OrderItem): string => {
    const def = c().recipes.get(it.recipe);
    const tops = it.toppings.map((t) => c().ingredients.get(t)?.zh ?? '').join('、');
    return `${it.qty > 1 ? `${it.qty} 份` : '一份'}${def?.name ?? it.recipe}${tops ? `（加${tops}）` : ''}`;
  };

  // ───────────────────── 订单生成 ─────────────────────
  /** 正在进行、当前要在魔法屋里做甜品的心愿或故事（跨场景的故事按当前步骤算） */
  const questOrder = (): Order | null => {
    const s = game.s;
    const q = s.quests.find(
      (x) => x.status === 'active' && questStepScene(x, s, c()) === 'bakery' && draftOf(x, s, c())?.steps.slice(x.stepIndex).some((st) => st.type === 'cook'),
    );
    if (!q) return null;
    const draft = draftOf(q, s, c());
    if (!draft) return null;
    const rest = draft.steps.slice(q.stepIndex);
    let i = rest.findIndex((st) => st.type === 'cook');
    if (i < 0) return null;
    const items: OrderItem[] = [];
    while (i < rest.length && rest[i].type === 'cook') {
      const st = rest[i] as Extract<StepDef, { type: 'cook' }>;
      let recipe = st.recipe;
      if (!recipe) {
        // 「任意甜品」：要求各不相同的时候避开这个任务里已经做过的
        const pool = c().raw.recipes.recipes.filter((r) => !st.distinct || !q.cooked.includes(r.id));
        recipe = pool[Math.floor(Math.random() * pool.length)]?.id ?? 'cake';
      }
      items.push({ recipe, toppings: st.toppings ? [...st.toppings] : [], qty: 1 });
      i++;
    }
    const pay = rest[i];
    const mathTemplate = pay?.type === 'pay' ? (pay.templates?.[0] as MathTemplateId | undefined) : undefined;
    const payOptional = pay?.type === 'pay' ? !!pay.optional : true;
    if (mathTemplate === 'mul') items[0].qty = mulQty();
    return {
      id: q.questId,
      source: 'quest',
      npc: q.npc || c().templates.get(q.templateId)?.npc || 'bear',
      items,
      mathTemplate,
      payOptional,
      questId: q.questId,
      line: `${items.map(itemLine).join('，还有')}，可以帮我做吗？`,
    };
  };

  const mulQty = (): number => {
    const [qmin, qmax] = MUL_RANGE[level('mul')];
    return qmin + Math.floor(Math.random() * (qmax - qmin + 1));
  };

  /** 散客：按家长设置的难度范围和课程范围挑一种结账练习，再据此决定点什么 */
  const walkInOrder = (): Order => {
    const s = game.s;
    const rng = new Rng(makeId('o'));
    const menu = known();
    const weights: Record<string, number> = { add20: 3, change: 3, mul: 2, share: 1, count: 2, add100: 0 };
    const pool = templatesForCurriculum(s.settings.curriculum).filter((t) => weights[t] > 0);
    const total = pool.reduce((n, t) => n + weights[t], 0);
    let roll = rng.next() * total;
    let templateId: MathTemplateId = pool[0] ?? 'change';
    for (const t of pool) {
      roll -= weights[t];
      if (roll <= 0) {
        templateId = t;
        break;
      }
    }
    const one = (r: RecipeDef, qty = 1): OrderItem[] => [{ recipe: r.id, toppings: [], qty }];
    let items: OrderItem[];
    const lv = level(templateId);
    switch (templateId) {
      case 'add20': {
        const hi = [15, 18, 20][lv];
        const pairs = pairsOf(menu).filter(([a, b]) => a.price + b.price > 10 && a.price + b.price <= hi);
        if (pairs.length) {
          const [a, b] = rng.pick(pairs);
          items = [...one(a), ...one(b)];
          break;
        }
        templateId = 'change';
        items = changeItems(rng, level('change'));
        break;
      }
      case 'change':
        items = changeItems(rng, lv);
        break;
      case 'mul': {
        const [, qmax, umax] = MUL_RANGE[lv];
        const list = menu.filter((r) => r.price <= umax);
        items = one(rng.pick(list.length ? list : menu), rng.int(2, qmax));
        break;
      }
      case 'share':
        items = one(c().recipes.get('pudding') ?? menu[0]);
        break;
      default:
        items = one(rng.pick(menu));
    }
    const npc = rng.pick([...c().npcs.keys()].filter((id) => id !== c().guide().id));
    return { id: makeId('order'), source: 'walkin', npc, items, mathTemplate: templateId, payOptional: true, line: `${items.map(itemLine).join('，还有')}，谢谢！` };
  };

  function changeItems(rng: Rng, lv: number): OrderItem[] {
    const menu = known();
    const one = (r: RecipeDef, qty = 1): OrderItem[] => [{ recipe: r.id, toppings: [], qty }];
    if (lv === 0) return one(rng.pick(menu.filter((r) => r.price >= 4 && r.price <= 9)) ?? menu[0]);
    if (lv === 1) {
      const pairs = pairsOf(menu).filter(([a, b]) => a.price + b.price >= 11 && a.price + b.price <= 18);
      if (pairs.length) {
        const [a, b] = rng.pick(pairs);
        return [...one(a), ...one(b)];
      }
    }
    const options: Array<[RecipeDef, number]> = [];
    for (const r of menu) for (let q = 2; q <= 6; q++) if (r.price * q >= 21 && r.price * q <= 45) options.push([r, q]);
    if (options.length) {
      const [r, q] = rng.pick(options);
      return one(r, q);
    }
    return one(rng.pick(menu.filter((r) => r.price >= 4 && r.price <= 9)) ?? menu[0]);
  }

  /** 这道结账题和订单严格对应：名字、单价、数量都来自订单 */
  const mathTask = (o: Order, templateId: MathTemplateId): MathTask => {
    const first = c().recipes.get(o.items[0].recipe) ?? c().raw.recipes.recipes[0];
    const lv = level(templateId);
    if (templateId === 'mul') {
      // 难度档的单价上限比这份甜品便宜时，按甜品价格抬到能容纳它的最低一档
      const fit = first.price <= MUL_RANGE[0][2] ? 0 : first.price <= MUL_RANGE[1][2] ? 1 : 2;
      return generateMathTask('mul', new Rng(o.id), Math.max(lv, fit), { names: [first.name], prices: [first.price], qty: o.items[0].qty });
    }
    if (o.items.length === 1 && o.items[0].qty > 1) {
      return generateMathTask('change', new Rng(o.id), Math.max(lv, 2), { names: [`${o.items[0].qty} 份${first.name}`], prices: [first.price * o.items[0].qty] });
    }
    const names = o.items.map((it) => c().recipes.get(it.recipe)?.name ?? it.recipe);
    const prices = o.items.map((it) => c().recipes.get(it.recipe)?.price ?? 0);
    return generateMathTask(templateId, new Rng(o.id), lv, { names, prices });
  };

  // ───────────────────── 营业流程 ─────────────────────
  const startItem = (): void => {
    if (!order) return;
    const it = order.items[itemIndex];
    kitchen?.destroy();
    kitchen = new Kitchen(game, { recipe: it.recipe, requiredToppings: it.toppings, onReady: readyItem });
  };

  const readyItem = (): void => {
    if (!order || !kitchen) return;
    made.push({ recipe: order.items[itemIndex].recipe, toppings: [...kitchen.session.toppings] });
    kitchen.destroy();
    kitchen = null;
    itemIndex += 1;
    if (itemIndex < order.items.length) startItem();
    else phase = 'choose';
    draw();
  };

  const complete = async (math?: { templateId: MathTemplateId; outcome: Outcome }): Promise<void> => {
    const o = order;
    if (!o || completing) return;
    completing = true;
    for (const [i, it] of o.items.entries()) {
      const last = i === o.items.length - 1;
      await game.do({
        type: 'orderServed',
        orderId: o.id,
        source: o.source,
        recipe: it.recipe,
        toppings: made[i]?.toppings ?? [],
        math: last && math ? math : undefined,
      });
    }
    completing = false;
    phase = 'done';
    if (o.source === 'walkin') game.speakZh('太好吃啦！谢谢小掌柜！');
    draw();
  };

  const nextOrder = (): void => {
    order = questOrder() ?? walkInOrder();
    phase = 'cook';
    itemIndex = 0;
    made = [];
    cashier = null;
    wasKnown = new Set(game.s.inventory.recipes);
    startItem();
    if (order.source === 'quest') void game.emit({ type: 'talk', npc: order.npc });
    const arrived = order;
    window.setTimeout(() => game.speakZh(`${c().npcs.get(arrived.npc)?.name ?? ''}：我想要${arrived.line}`), 350);
    draw();
  };

  /** 进入收银台：这道题和订单严格对应，同一订单重试时题目不变 */
  const startMath = (): void => {
    if (!order) return;
    const templateId = resolveTemplate(order);
    cashier = new Cashier(game, mathTask(order, templateId), {
      onDone: (outcome) => void complete({ templateId, outcome }),
      onSkip: () => void complete({ templateId, outcome: 'skipped' }),
      skipLabel: '跳过算账，直接上菜',
    });
    phase = 'math';
    draw();
  };

  const resolveTemplate = (o: Order): MathTemplateId => {
    if (o.mathTemplate) return o.mathTemplate;
    const s = game.s;
    const allowed = templatesForCurriculum(s.settings.curriculum);
    const candidates = (o.items.length >= 2 ? ['add20', 'change'] : ['change', 'count', 'share']).filter((t) => allowed.includes(t as MathTemplateId));
    return (candidates[Math.floor(Math.random() * candidates.length)] as MathTemplateId | undefined) ?? 'change';
  };

  const tray = (): HTMLElement =>
    h(
      'div',
      { class: 'serving-tray' },
      h('div', { class: 'tray-title' }, '✨ 金边蕾丝托盘'),
      h(
        'div',
        { class: 'tray-items-row' },
        ...(order
          ? order.items.map((it, i) =>
              i < made.length
                ? h('span', { class: 'tray-item-slot pop' }, svgSpan(renderFoodSVG(c().recipes.get(it.recipe)!, made[i].toppings, 72)))
                : h(
                    'span',
                    { class: `tray-item-slot ${i === itemIndex ? 'current' : 'waiting'}` },
                    svgSpan(renderFoodSVG(c().recipes.get(it.recipe)!, it.toppings, 64)),
                    h('span', { class: 'tray-name' }, `${c().recipes.get(it.recipe)?.name ?? ''}${it.qty > 1 ? ` ×${it.qty}` : ''}`),
                    h('span', { class: 'tray-status' }, i === itemIndex ? '正在做…' : '等一等'),
                  ),
            )
          : [h('span', { class: 'tray-empty-hint' }, '暂无订单')]),
      ),
    );

  const customerCard = (): HTMLElement => {
    const npc = c().npcs.get(order?.npc ?? 'bear');
    const done = phase === 'done';
    const required = order?.items.flatMap((it) => it.toppings) ?? [];
    return h(
      'section',
      { class: 'glass-card bakery-stage' },
      h(
        'div',
        { class: 'customer-row' },
        h('div', { class: `customer-avatar-wrap${done ? ' customer-bounce' : ''}` }, npcAvatar(game, order?.npc ?? 'bear', 104, done)),
        h(
          'div',
          { class: 'speech-bubble' },
          h('div', { class: 'customer-name-tag' }, npc?.name ?? ''),
          h('p', { class: 'order-text' }, done ? '太好吃啦！算得又准又快，谢谢小掌柜 💖' : `我想要${order?.line ?? ''}`),
          order
            ? h(
                'div',
                { class: 'order-visual-chips' },
                ...order.items.map((it, i) => h('span', { class: `order-chip${i < made.length ? ' fulfilled' : ''}` }, svgSpan(renderFoodSVG(c().recipes.get(it.recipe)!, it.toppings, 30)), `${c().recipes.get(it.recipe)?.name ?? ''}${it.qty > 1 ? ` ×${it.qty}` : ''}`)),
                ...[...new Set(required)].map((t) => h('span', { class: 'order-chip topping' }, `+${c().ingredients.get(t)?.zh ?? ''}`)),
              )
            : null,
          h('div', { class: 'row' }, candyBtn('🔊 听客人点单', 'cream', () => order && game.speakZh(`我想要${order.line}`))),
        ),
      ),
      tray(),
    );
  };

  const servePanel = (): HTMLElement => {
    const right = h('section', { class: 'glass-card bakery-work' });
    if (!order) {
      right.appendChild(h('p', { class: 'muted' }, '正在准备……'));
      return h('div', { class: 'bakery-layout' }, customerCard(), right);
    }
    const o = order;
    if (phase === 'cook' && kitchen) {
      right.appendChild(
        h('div', { class: 'step-pill-bar' },
          h('span', { class: 'step-pill done' }, '① 听客人点单'),
          h('span', { class: 'step-pill active' }, `② 制作（第 ${itemIndex + 1} / ${o.items.length} 份）`),
          h('span', { class: 'step-pill' }, '③ 上菜 / 收银'),
        ),
      );
      right.appendChild(kitchen.el);
    } else if (phase === 'choose') {
      const simple = candyBtn('🍓 直接端给客人', 'mint', () => void complete());
      const mathBtn = candyBtn('🛎️ 算一算账', 'gold', () => startMath());
      right.append(
        h('div', { class: 'step-pill-bar' }, h('span', { class: 'step-pill done' }, '① 听客人点单'), h('span', { class: 'step-pill done' }, '② 制作'), h('span', { class: 'step-pill active' }, '③ 上菜 / 收银')),
        h(
          'div',
          { class: 'serve-choice' },
          h('p', null, h('b', null, '甜品都做好啦！'), '想把它们端给客人，还是当一回小掌柜算算账？'),
          h('p', { class: 'muted small' }, o.payOptional ? '两种都可以，不算账也照样有奖励。' : '这位客人想请你帮忙算一算。算不出来也没关系，收银台里有魔法提示，还可以跳过。'),
          h('div', { class: 'row wrap' }, o.payOptional ? simple : null, mathBtn),
        ),
      );
    } else if (phase === 'math' && cashier) {
      right.append(h('div', { class: 'step-pill-bar' }, h('span', { class: 'step-pill done' }, '① 听客人点单'), h('span', { class: 'step-pill done' }, '② 制作'), h('span', { class: 'step-pill active' }, '③ 趣味小收银')), cashier.el);
    } else {
      right.appendChild(
        h(
          'div',
          { class: 'order-done' },
          h('div', { class: 'order-done-art' }, ...made.map((m) => svgSpan(renderFoodSVG(c().recipes.get(m.recipe)!, m.toppings, 80)))),
          h('p', null, h('b', null, '🎉 上菜成功！'), ' ', o.source === 'walkin' ? '散客留下了星星币。' : '客人给的心愿奖励已经在你的口袋里啦。'),
          h('p', { class: 'muted small' }, made.some((m) => !wasKnown.has(m.recipe)) ? '这道甜品你已经学会啦，以后在自由厨房也能做。' : '每做一次甜品，都会更熟练一点。'),
          h('div', { class: 'row wrap' }, candyBtn('🍰 招待下一位客人', 'gold', () => nextOrder()), candyBtn('🛍️ 去精品店逛逛', 'pink', () => game.goScene('shop')), candyBtn('🏠 回家', 'cream', () => game.goScene('home'))),
        ),
      );
    }
    return h('div', { class: 'bakery-layout' }, customerCard(), right);
  };

  // ───────────────────── 自由厨房 ─────────────────────
  const freePanel = (): HTMLElement => {
    const s = game.s;
    const picker = h(
      'div',
      { class: 'recipe-picker' },
      ...c().raw.recipes.recipes.map((r) => {
        const knownRecipe = s.inventory.recipes.includes(r.id);
        return h(
          'button',
          {
            type: 'button',
            class: `recipe-tile${freeRecipe === r.id ? ' selected' : ''}`,
            'aria-pressed': freeRecipe === r.id ? 'true' : 'false',
            onclick: () => {
              freeRecipe = r.id;
              freeReady = false;
              freeKitchen?.destroy();
              freeKitchen = new Kitchen(game, { recipe: r.id, requiredToppings: [], onReady: onFreeReady });
              draw();
            },
          },
          h('span', { class: 'furn-tile-art' }, artNode(c(), r.assetId, { size: 60 })),
          h('span', { class: 'opt-name' }, r.name),
          h('span', { class: 'opt-sub' }, knownRecipe ? r.en : `✨ 新食谱 · ${r.en}`),
        );
      }),
    );
    const right = h('section', { class: 'glass-card bakery-work' });
    if (!freeRecipe || !freeKitchen) {
      right.appendChild(h('p', { class: 'muted' }, '选一个配方，想做哪个都可以，食材不限量。'));
    } else if (freeReady && freeKitchen) {
      const toppings = [...freeKitchen.session.toppings];
      const def = c().recipes.get(freeRecipe)!;
      right.append(
        h('div', { class: 'order-done' }, h('div', { class: 'order-done-art' }, svgSpan(renderFoodSVG(def, toppings, 110))), h('p', null, h('b', null, `${def.name}做好啦！`)), h('p', { class: 'muted' }, '把它存进你的食谱册，或者再做一个不一样的。')),
        h('div', { class: 'row wrap' },
          candyBtn('📷 存进我的食谱册', 'pink', () => {
            void game.do({ type: 'saveCustomRecipe', recipe: { name: toppings.length ? `${def.name}·${toppings.map((t) => c().ingredients.get(t)?.zh ?? '').join('')}` : def.name, recipe: def.id, toppings } });
          }),
          candyBtn('🔁 再做一个', 'cream', () => {
            freeKitchen?.destroy();
            freeKitchen = new Kitchen(game, { recipe: def.id, requiredToppings: [], onReady: onFreeReady });
            freeReady = false;
            draw();
          }),
        ),
      );
    } else {
      right.append(h('p', { class: 'muted small' }, '自由厨房：随意加料，做出属于你自己的配方。'), freeKitchen.el);
    }
    return h('div', { class: 'free-layout' }, h('section', { class: 'glass-card' }, h('h3', { class: 'section-title' }, '📖 选一个配方'), picker), right);
  };

  const onFreeReady = (): void => {
    freeReady = true;
    if (freeRecipe && freeKitchen) void game.emit({ type: 'cook', recipe: freeRecipe, toppings: [...freeKitchen.session.toppings] });
    draw();
  };

  // ───────────────────── 店铺布置 ─────────────────────
  const shopPanel = (): HTMLElement => {
    const host = h('div', { class: 'shop-room' });
    if (!shop) shop = new RoomEditor(game, 'bakery');
    shop.mount(host);
    return host;
  };

  const dropShop = (): void => {
    shop?.unmount();
    shop = null;
  };

  const switchTab = (id: Tab): void => {
    if (id === tab) return;
    if (tab === 'shop') dropShop();
    tab = id;
    if (id === 'serve' && !order) nextOrder();
    draw();
  };

  const draw = (): void => {
    if (!root) return;
    // 这个订单对应的心愿已经不在了（比如在别处完成或被放弃）：不再继续这份订单
    const current = order;
    if (current?.questId && phase !== 'done' && !completing && !game.s.quests.some((q) => q.questId === current.questId)) phase = 'done';
    const hint = sceneHint(game, 'bakery');
    mount(
      root,
      h(
        'div',
        { class: 'bakery' },
        h('div', { class: 'bakery-awning', 'aria-hidden': 'true' }),
        h(
          'div',
          { class: 'sub-header-row' },
          tabBar<Tab>(
            [
              { id: 'serve', label: '🧁 营业' },
              { id: 'free', label: '🍦 自由厨房' },
              { id: 'shop', label: '🏬 店铺布置' },
            ],
            tab,
            switchTab,
            game,
          ),
          hint && tab === 'serve' ? h('div', { class: 'scene-hint', role: 'status' }, '🐰 ', hint) : null,
        ),
        h('div', { class: 'bakery-body' }, tab === 'serve' ? servePanel() : tab === 'free' ? freePanel() : shopPanel()),
      ),
    );
  };

  return {
    mount(view) {
      root = view;
      if (!order) nextOrder();
      else draw();
    },
    unmount() {
      off();
      kitchen?.destroy();
      freeKitchen?.destroy();
      dropShop();
      root = null;
    },
  };
}
