/**
 * R1-A 画面预览的驱动：把 S1 的场景画面（BakeryStageS1）和固定的一组示例订单接起来。
 *
 * 它模仿原版 scenes/bakery.ts 的营业流程（来客 → 一份一份做 → 直接端给客人 / 算账 → 上菜成功 → 选下一单的星级），
 * 但只是画面层面的走法：订单来自 fixtures.ts，不发奖励、不写存档、不推进任务。
 * R1-B 会把 S1 的画面并回 bakery.ts 自己身上，到时候这个文件删掉。
 *
 * 页签：营业（本文件的流程）、自由厨房（同一套厨房画面，没有订单）、店铺布置（原版的 RoomEditor，原样挂进来）。
 */
import type { Game } from '../game';
import type { MathTemplateId, Tier } from '../core/types';
import { generateMathTask } from '../core/mathgen';
import { levelCapFor, levelOf } from '../core/learning';
import { Rng } from '../core/rng';
import { rewardText, tierLabel, tierLevel, tierReward } from '../core/tiers';
import { h, mount, type Child } from '../ui/dom';
import { toast } from '../ui/feedback';
import { npcAvatar } from '../ui/kit';
import { Cashier } from '../activities/cashier';
import { RoomEditor } from '../activities/roomEditor';
import { s1Img, s1RecipeArt } from '../renderers/s1/assets';
import { dishPicture } from '../renderers/s1/dish';
import { flyGhost, floatUp, rectOf, Timers } from '../renderers/s1/motion';
import { BakeryStageS1, type S1Order, type S1Phase, type S1StageDeps, type S1Tab } from '../scenes/bakeryS1/stageS1';
import type { IngredientInfo } from '../scenes/bakeryS1/kitchenS1';
import { PreviewKitchen } from './previewKitchen';
import type { PreviewFixtures } from './fixtures';

/** 和 bakery.ts 的 MUL_RANGE 一样：每一档乘法的单价上限 */
const MUL_UNIT_MAX = [4, 6, 9];
const TIER_NAME: Record<Tier, string> = { 1: '基础散客', 2: '双份甜品单', 3: '派对大订单' };
const NEXT_LABEL: Record<Tier, string> = { 1: '招待下一位客人', 2: '双份甜品单', 3: '派对大订单' };

export class PreviewBakery {
  private readonly stage: BakeryStageS1;
  private readonly deps: S1StageDeps;
  private readonly timers = new Timers();
  private readonly bar: HTMLElement | null;
  private tab: S1Tab = 'serve';
  private order: S1Order | null = null;
  private orderKey = '';
  private phase: S1Phase = 'cook';
  private itemIndex = 0;
  private made: Array<{ recipe: string; toppings: string[] }> = [];
  private wasKnown = new Set<string>();
  private kitchen: PreviewKitchen | null = null;
  private cashier: Cashier | null = null;
  private shop: RoomEditor | null = null;
  private freeRecipe: string | null = null;
  private freeKitchen: PreviewKitchen | null = null;
  private freeReady = false;
  private serving = false;
  private disposed = false;

  constructor(
    private readonly game: Game,
    view: HTMLElement,
    private readonly fixtures: PreviewFixtures,
    options: { bare: boolean; order: string },
  ) {
    this.deps = {
      base: game.base,
      content: game.content,
      audio: game.audio,
      speakEn: (text: string) => game.speakEn(text),
      avatar: (id, size, happy) => npcAvatar(game, id, size, happy),
    };
    this.stage = new BakeryStageS1(this.deps, {
      onTab: (tab) => this.switchTab(tab),
      onTabSound: () => game.audio.page(),
      onLayout: () => {
        this.kitchen?.resize(this.stage);
        this.freeKitchen?.resize(this.stage);
      },
    });
    mount(view, this.stage.el);
    this.bar = options.bare ? null : h('div', { class: 's1-preview-bar', role: 'group', 'aria-label': '画面预览' });
    // 预览条挂在场景里面：样式里的 --s1-* 颜色变量是场景挂上去的
    if (this.bar) this.stage.el.appendChild(this.bar);
    this.start(options.order in fixtures.orders ? options.order : Object.keys(fixtures.orders)[0] ?? '');
  }

  /** 现在的状态（截图脚本核对用） */
  state(): string {
    return JSON.stringify({ tab: this.tab, phase: this.phase, order: this.orderKey, itemIndex: this.itemIndex, made: this.made.length, narrow: this.stage.isNarrow() });
  }

  /** 换一份示例订单，从头看 */
  start(key: string): void {
    const order = this.fixtures.orders[key];
    if (!order) return;
    this.orderKey = key;
    this.order = order;
    this.freeRecipe = null;
    this.dropFreeKitchen();
    if (this.tab !== 'serve') {
      this.shop?.unmount();
      this.shop = null;
      this.tab = 'serve';
    }
    this.stage.setTab('serve');
    this.stage.setStrip(null);
    // 和原版 nextOrder 一样：接单时记下已经学会的食谱
    this.wasKnown = new Set(this.game.s.inventory.recipes);
    this.showOrder();
    this.paintBar();
  }

  destroy(): void {
    this.disposed = true;
    this.timers.clear();
    this.dropKitchen();
    this.dropFreeKitchen();
    this.shop?.unmount();
    this.stage.destroy();
  }

  // ───────────────────── 营业：一份一份做 ─────────────────────

  /** 对应原版 nextOrder 之后的样子 */
  private showOrder(): void {
    const o = this.order;
    if (!o) return;
    this.phase = 'cook';
    this.itemIndex = 0;
    this.made = [];
    this.cashier = null;
    this.dropKitchen();
    this.stage.bubbleEl().classList.remove('is-plain');
    this.renderServe();
    const npc = this.game.content.npcs.get(o.npc);
    if (o.source === 'quest') void this.game.emit({ type: 'talk', npc: o.npc });
    this.timers.later(() => this.game.speakZh(`${npc?.name ?? ''}：我想要${o.line}`), 350);
  }

  private dropKitchen(): void {
    this.kitchen?.destroy();
    this.kitchen = null;
  }

  private renderServe(): void {
    const o = this.order;
    if (!o || this.tab !== 'serve') return;
    const c = this.game.content;
    this.stage.setCustomer(o.npc);
    this.stage.setBubble(...this.bubbleNodes());
    if (this.phase === 'cook') {
      const it = o.items[this.itemIndex];
      const def = c.recipes.get(it.recipe);
      if (!def) return;
      this.stage.setTray(o, this.made, this.itemIndex, false);
      if (!this.kitchen) this.kitchen = new PreviewKitchen(this.game, this.deps, this.stage, def, it.toppings, this.ingredients(), c.raw.recipes.toppings, () => this.readyItem(), { index: this.itemIndex, total: o.items.length });
      else this.kitchen.remount(this.stage);
      return;
    }
    this.stage.setTray(o, this.made, this.itemIndex, this.phase === 'done');
    this.stage.hideTools();
    this.stage.setVessel(null);
    if (this.phase === 'choose') {
      this.stage.setBench([
        h(
          'div',
          { class: 's1-note' },
          h('p', { class: 's1-note-text' }, h('b', null, '甜品都做好啦！'), '想把它们端给客人，还是当一回小掌柜算算账？'),
          h('p', { class: 's1-note-sub' }, o.payOptional ? '两种都可以，不算账也照样有奖励。' : '这位客人想请你帮忙算一算。算不出来也没关系，收银台里有魔法提示，还可以跳过。'),
        ),
        h(
          'div',
          { class: 's1-row s1-choices' },
          o.payOptional ? this.button('s1-btn-mint', '直接端给客人', () => this.serve()) : null,
          this.button('s1-btn-butter', '算一算账', () => this.math()),
        ),
      ]);
    } else if (this.phase === 'math') {
      const host = this.stage.mathHost();
      this.cashier = new Cashier(this.game, this.mathTask(o, o.mathTemplate ?? (o.items.length >= 2 ? 'add20' : 'change')), {
        onDone: () => this.complete(),
        onSkip: () => this.complete(),
        skipLabel: '跳过算账，直接上菜',
      });
      host.appendChild(this.cashier.el);
    } else {
      const walkin = o.source === 'walkin';
      const learned = this.made.some((m) => !this.wasKnown.has(m.recipe));
      this.stage.setBench([
        h(
          'div',
          { class: 's1-note' },
          h('p', { class: 's1-note-text' }, h('b', null, '上菜成功！'), ' ', walkin ? (o.tier === 1 ? '散客留下了星星币。' : `这是${TIER_NAME[o.tier]}，客人留下了 ${rewardText(tierReward(c, o.tier))}星星币。`) : '客人给的心愿奖励已经在你的口袋里啦。'),
          h('p', { class: 's1-note-sub' }, learned ? '这道甜品你已经学会啦，以后在自由厨房也能做。' : '每做一次甜品，都会更熟练一点。'),
          h('p', { class: 's1-note-sub s1-preview-only' }, '（画面预览：没有真的发奖励，右上角的星星币不会变）'),
        ),
        h('p', { class: 's1-note-text' }, '下一位客人想接几星的单？'),
        h(
          'div',
          { class: 's1-row s1-wrap' },
          ...([1, 2, 3] as Tier[]).map((tier) => this.button(tier === 1 ? 's1-btn-butter' : tier === 2 ? 's1-btn-pink' : 's1-btn-mint', NEXT_LABEL[tier], () => this.nextOrder(tier), { stars: '★'.repeat(tier), tier })),
          this.button('', '去精品店逛逛', () => toast('预览里不去别的场景', 'info')),
          this.button('', '回家', () => toast('预览里不去别的场景', 'info')),
        ),
      ]);
    }
  }

  /** 订单气泡：客人名字、星级和奖励、点单的话、每份甜品的小图、听客人点单 */
  private bubbleNodes(): Child[] {
    const o = this.order;
    if (!o) return [];
    const c = this.game.content;
    const npc = c.npcs.get(o.npc);
    const done = this.phase === 'done';
    const required = [...new Set(o.items.flatMap((it) => it.toppings))];
    const def = (id: string) => c.recipes.get(id);
    const name = (it: { recipe: string; qty: number }): string => `${def(it.recipe)?.name ?? it.recipe}${it.qty > 1 ? ` ×${it.qty}` : ''}`;
    return [
      h(
        'div',
        { class: 's1-bubble-head' },
        h('b', { class: 's1-bubble-name' }, npc?.name ?? ''),
        h('span', { class: `tier-badge tier-${o.tier}`, 'data-tier': String(o.tier) }, tierLabel(o.tier)),
        o.source === 'walkin' ? h('span', { class: 'tier-reward' }, `${rewardText(tierReward(c, o.tier))} · ${o.tier} 颗星`) : null,
      ),
      h('p', { class: 's1-order-text' }, done ? (o.tier === 3 ? '太好吃啦！这场派对太棒了，谢谢小掌柜！' : '太好吃啦！算得又准又快，谢谢小掌柜！') : `我想要${o.line}`),
      // 每份甜品一个小标签，后面跟着「听客人点单」（上菜以后标签收起，按钮还在，和原版的气泡一样）
      h(
        'div',
        { class: 's1-order-chips' },
        ...(done
          ? []
          : [
              ...o.items.map((it, i) => {
                const d = def(it.recipe);
                return d ? h('span', { class: `s1-order-chip${i < this.made.length ? ' is-done' : ''}` }, dishPicture(this.game.base, d, it.toppings, 30), name(it)) : null;
              }),
              ...required.map((t) => h('span', { class: 's1-order-chip topping' }, `+${c.ingredients.get(t)?.zh ?? t}`)),
            ]),
        h('button', { type: 'button', class: 's1-btn s1-btn-sm', onclick: () => this.game.speakZh(`我想要${o.line}`) }, s1Img(this.game.base, 's1.ui.sound', { width: 22 }), '听客人点单'),
      ),
    ];
  }

  /** 对应原版 readyItem：这一份做好了；订单里还有下一份就接着做 */
  private readyItem(): void {
    const o = this.order;
    if (!o || !this.kitchen) return;
    this.made.push({ recipe: o.items[this.itemIndex].recipe, toppings: [...this.kitchen.session.toppings] });
    this.dropKitchen();
    this.itemIndex += 1;
    if (this.itemIndex < o.items.length) this.renderServe();
    else {
      this.phase = 'choose';
      this.stage.happy(1200);
      this.renderServe();
    }
  }

  /** 上菜：甜品从托盘飞到顾客手里，顾客道谢（原版 complete 之前的这一段；这里不发币） */
  private serve(): void {
    if (this.serving || !this.order) return;
    this.serving = true;
    const o = this.order;
    const pictures = [...this.stage.el.querySelectorAll<HTMLElement>('.s1-tray-slot > :first-child')];
    const to = this.stage.customerHands();
    pictures.forEach((pic, i) => this.timers.later(() => void flyGhost(pic, rectOf(pic), { left: to.x - 44, top: to.y - 44, width: 88, height: 88 }, 420), i * 90));
    this.timers.later(() => {
      this.stage.happy(2200);
      const fx = this.stage.fxHost();
      const box = this.stage.customerEl().getBoundingClientRect();
      const stageBox = this.stage.stageEl().getBoundingClientRect();
      if (stageBox) {
        (['heart', 'star', 'heart'] as const).forEach((icon, i) => {
          const node = s1Img(this.game.base, `s1.ui.${icon}`, { className: 's1-float-icon' });
          floatUp(node, box.left - stageBox.left + box.width * (0.22 + i * 0.28) - 14, box.top - stageBox.top - 20, fx, 900 + i * 120, 64);
        });
      }
      if (o.source === 'walkin') this.game.speakZh('太好吃啦！谢谢小掌柜！');
    }, 420);
    this.timers.later(
      () => {
        this.serving = false;
        this.phase = 'done';
        if (!this.disposed) this.renderServe();
      },
      1150,
    );
  }

  // ───────────────────── 收银：挂原版的 Cashier ─────────────────────

  /** 和 bakery.ts 的 mathTask 一样：题目和订单严格对应（名字、单价、数量都来自订单）。订单没指定题型时预览固定用一种，不随机 */
  private mathTask(o: S1Order, templateId: MathTemplateId) {
    const c = this.game.content;
    const first = c.recipes.get(o.items[0].recipe) ?? c.raw.recipes.recipes[0];
    const lv = tierLevel(o.tier, templateId, levelOf(this.game.s.learning, `math.${templateId}`, levelCapFor(this.game.s.settings.curriculum, templateId)));
    if (templateId === 'mul') {
      const fit = first.price <= MUL_UNIT_MAX[0] ? 0 : first.price <= MUL_UNIT_MAX[1] ? 1 : 2;
      return generateMathTask('mul', new Rng(o.id), Math.max(lv, fit), { names: [first.name], prices: [first.price], qty: o.items[0].qty });
    }
    if (o.items.length === 1 && o.items[0].qty > 1 && templateId === 'change') {
      return generateMathTask('change', new Rng(o.id), Math.max(lv, 2), { names: [`${o.items[0].qty} 份${first.name}`], prices: [first.price * o.items[0].qty] });
    }
    const names = o.items.map((it) => c.recipes.get(it.recipe)?.name ?? it.recipe);
    const prices = o.items.map((it) => c.recipes.get(it.recipe)?.price ?? 0);
    return generateMathTask(templateId, new Rng(o.id), lv, { names, prices });
  }

  /** 进收银台（对应原版 startMath） */
  private math(): void {
    this.phase = 'math';
    this.renderServe();
  }

  private complete(): void {
    this.cashier = null;
    this.phase = 'done';
    this.stage.happy(2200);
    if (this.order?.source === 'walkin') this.game.speakZh('太好吃啦！谢谢小掌柜！');
    this.renderServe();
  }

  /** 下一位客人：按星级取示例订单 */
  private nextOrder(tier: Tier): void {
    const next = this.fixtures.orders[`tier${tier}`];
    if (!next) {
      toast(`示例订单里没有 ${tier} 星的这一份`, 'info');
      return;
    }
    this.orderKey = `tier${tier}`;
    this.order = next;
    this.wasKnown = new Set(this.game.s.inventory.recipes);
    this.showOrder();
    this.paintBar();
  }

  // ───────────────────── 自由厨房 ─────────────────────

  private dropFreeKitchen(): void {
    this.freeKitchen?.destroy();
    this.freeKitchen = null;
    this.freeReady = false;
  }

  private renderFree(): void {
    const c = this.game.content;
    const base = this.game.base;
    const known = this.game.s.inventory.recipes;
    this.stage.setCustomer(null);
    // 没有客人说话：墙上的气泡当说明卡用（没有尾巴，摆在中间）
    this.stage.bubbleEl().classList.add('is-plain');
    this.stage.setTray(null, [], 0, false);
    if (!this.freeRecipe) {
      // 还没选：一排配方卡（放不下就横向滑动）
      this.stage.setStrip(
        c.raw.recipes.recipes.map((r) =>
          h(
            'button',
            { type: 'button', class: `s1-recipe${s1RecipeArt(r.id) ? '' : ' is-legacy'}`, onclick: () => this.pickFree(r.id) },
            dishPicture(base, r, [], 56),
            h('span', { class: 's1-recipe-name' }, r.name),
            h('span', { class: 's1-recipe-sub' }, known.includes(r.id) ? r.en : `新食谱 · ${r.en}`),
          ),
        ),
      );
      this.stage.setBubble(h('p', { class: 's1-note-text' }, h('b', null, '自由厨房'), '：选一个配方，想做哪个都可以，食材不限量。'));
      // 台面上摆着待机的勺子和烤箱，柜身里一句话
      this.stage.idleTools();
      this.stage.setVessel(null);
      this.stage.setBench([
        h('div', { class: 's1-note s1-free-hint' }, h('p', { class: 's1-note-text' }, h('b', null, '今天想做什么呀？'), '在上面点一个配方，想做几个都可以，做完还能存进你的食谱册。')),
      ]);
      return;
    }
    const def = c.recipes.get(this.freeRecipe)!;
    // 选好了：那一排配方收成一行，只留「换一个配方」，把高度让给厨房（主要动作不用滚动就能看到）
    this.stage.setStrip([
      this.button('s1-btn-sm s1-btn-pink', '换一个配方', () => {
        this.freeRecipe = null;
        this.dropFreeKitchen();
        this.renderFree();
      }),
      h('span', { class: 's1-recipe-name' }, def.name),
      h('span', { class: 's1-recipe-sub' }, def.en),
    ]);
    this.stage.setBubble(
      h('div', { class: 's1-bubble-head' }, h('b', { class: 's1-bubble-name' }, def.name), h('span', { class: 's1-bubble-en' }, def.en)),
      h('p', { class: 's1-order-text' }, `售价 ${def.price} 星星币`),
      h('p', { class: 's1-note-sub' }, '随意加料，做出属于你自己的配方。'),
    );
    if (!this.freeReady) {
      if (!this.freeKitchen) this.freeKitchen = new PreviewKitchen(this.game, this.deps, this.stage, def, [], this.ingredients(), c.raw.recipes.toppings, () => this.onFreeReady());
      else this.freeKitchen.remount(this.stage);
      return;
    }
    this.stage.hideTools();
    this.stage.setVessel(null);
    this.stage.setBench([
      h(
        'div',
        { class: 's1-note' },
        h('p', { class: 's1-note-text' }, h('b', null, `${def.name}做好啦！`)),
        h('p', { class: 's1-note-sub' }, '把它存进你的食谱册，或者再做一个不一样的。（画面预览：不会真的存进去）'),
      ),
      h(
        'div',
        { class: 's1-row s1-choices' },
        this.button('s1-btn-pink', '存进我的食谱册', () => toast('画面预览：不会真的保存', 'info')),
        this.button('', '再做一个', () => {
          this.dropFreeKitchen();
          this.renderFree();
        }),
      ),
    ]);
  }

  private pickFree(id: string): void {
    this.freeRecipe = id;
    this.dropFreeKitchen();
    this.renderFree();
  }

  private onFreeReady(): void {
    this.freeReady = true;
    this.stage.happy(1500);
    this.renderFree();
  }

  // ───────────────────── 页签 ─────────────────────

  private switchTab(tab: S1Tab): void {
    if (tab === this.tab) return;
    if (this.tab === 'shop') {
      this.shop?.unmount();
      this.shop = null;
    }
    this.tab = tab;
    this.stage.setTab(tab);
    // 柜身不再保持营业时的高度：换了个页签，按这里放的东西重新量
    this.stage.resetBench();
    if (tab === 'serve') {
      this.stage.setStrip(null);
      this.renderServe();
    } else if (tab === 'free') this.renderFree();
    else {
      // 店铺布置：原版的房间编辑器，原样挂进来（R1 不重写它）
      this.stage.setStrip(null);
      this.shop = new RoomEditor(this.game, 'bakery');
      this.shop.mount(this.stage.plainHost());
    }
  }

  // ───────────────────── 小工具 ─────────────────────

  private ingredients(): IngredientInfo[] {
    return [...this.game.content.ingredients.values()].map((ing) => ({ id: ing.id, zh: ing.zh, en: ing.en }));
  }

  private button(variant: string, text: string, onClick: () => void, extra: { stars?: string; tier?: Tier } = {}): HTMLButtonElement {
    const props: Record<string, unknown> = { type: 'button', class: `s1-btn${variant ? ` ${variant}` : ''}`, onclick: onClick };
    if (extra.tier) props['data-tier'] = String(extra.tier);
    return h('button', props, extra.stars ? h('span', { class: 's1-stars', 'aria-hidden': 'true' }, extra.stars) : null, h('span', null, text)) as HTMLButtonElement;
  }

  /** 左下角的预览条上列出全部示例订单 */
  private paintBar(): void {
    if (!this.bar) return;
    mount(
      this.bar,
      h('span', { class: 's1-preview-tag' }, 'R1-A 画面预览 · 不发奖励、不存档'),
      ...Object.keys(this.fixtures.orders).map((key) =>
        h(
          'button',
          { type: 'button', class: `s1-preview-pick${key === this.orderKey ? ' is-active' : ''}`, 'aria-pressed': key === this.orderKey ? 'true' : 'false', onclick: () => this.start(key) },
          this.fixtures.orders[key].title,
        ),
      ),
    );
  }
}
