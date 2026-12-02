/**
 * S1 的甜甜圈魔法屋画面（营业页）：墙、顾客、订单气泡、台面、柜身。
 *
 * 只负责画面和布局。订单是什么、到了哪一步、做完了几份，都由外面（原版 bakery.ts 的那套流程）算好交过来；
 * 这里不改规则、不发奖励、不写存档。制作部分（食材格、工具、步骤）是另一个类 KitchenS1View，
 * 页面给它留好位置（KitchenSlots），外面把它接上。
 *
 * 布局是按场景实际的宽高现算的（见 layout.ts）：桌面、平板、手机竖屏、窗口拉大缩小都用同一套规则，
 * 不是把一张 1280×800 的图缩到手机上。
 */
import { S1, flattenPalette } from '../../../art-src/s1/palette.mjs';
import type { S1Palette } from '../../../art-src/s1/palette.mjs';
import type { Content } from '../../core/content';
import type { MathTemplateId, Tier } from '../../core/types';
import { h, mount, type Child } from '../../ui/dom';
import { dishPicture } from '../../renderers/s1/dish';
import { S1Character, s1CharacterFor, type S1Mood } from '../../renderers/s1/character';
import { s1Img, s1Url } from '../../renderers/s1/assets';
import { Timers } from '../../renderers/s1/motion';
import { CHAR_ASPECT, bubbleBox, buntingFlags, customerHeight, customerLeft, isNarrow, shelfBox, tileWidth, tilesFit, toolsOnCounter, wallMinHeight, windowBox } from './layout';
import type { S1SceneDeps } from './kitchenS1';
import type { KitchenSlots } from './kitchenS1';

export type S1Tab = 'serve' | 'free' | 'shop';
export type S1Phase = 'cook' | 'choose' | 'math' | 'done';

export interface S1OrderItem {
  recipe: string;
  toppings: string[];
  qty: number;
}

/** 和原版 bakery.ts 的 Order 是同一份数据 */
export interface S1Order {
  id: string;
  source: 'walkin' | 'quest';
  npc: string;
  items: S1OrderItem[];
  mathTemplate?: MathTemplateId;
  payOptional: boolean;
  questId?: string;
  line: string;
  tier: Tier;
}

export interface S1StageHandlers {
  onTab: (tab: S1Tab) => void;
  onTabSound: () => void;
  /** 窄屏 / 宽屏切换了（台面上东西的大小跟着变）：外面接着的厨房要跟着调 */
  onLayout?: (narrow: boolean) => void;
}

export interface S1StageDeps extends S1SceneDeps {
  content: Content;
  /** 没有 S1 图层的居民：用原版头像（外面传 npcAvatar） */
  avatar: (npcId: string, size: number, happy: boolean) => Element;
}

const TABS: Array<{ id: S1Tab; label: string }> = [
  { id: 'serve', label: '营业' },
  { id: 'free', label: '自由厨房' },
  { id: 'shop', label: '店铺布置' },
];

export class BakeryStageS1 {
  readonly el: HTMLElement;
  private readonly stage: HTMLElement;
  private readonly wall: HTMLElement;
  private readonly bunting: HTMLElement;
  private readonly windowDecor: HTMLImageElement;
  private readonly shelfDecor: HTMLImageElement;
  private readonly customerBox: HTMLElement;
  private readonly bubble: HTMLElement;
  private readonly topRow: HTMLElement;
  private readonly tray: HTMLElement;
  private readonly vesselSlot: HTMLElement;
  private readonly tools: HTMLElement;
  private readonly bench: HTMLElement;
  private readonly steps: HTMLElement;
  private readonly stepsRow: HTMLElement;
  /** 「这一份是什么」的小票：宽屏排在步骤那一行的末尾，窄屏立在台面右端 */
  private readonly tagSlot: HTMLElement;
  private readonly tiles: HTMLElement;
  private readonly tilesWrap: HTMLElement;
  private readonly tilesPrev: HTMLButtonElement;
  private readonly tilesNext: HTMLButtonElement;
  private readonly note: HTMLElement;
  private readonly primary: HTMLElement;
  private readonly foot: HTMLElement;
  private readonly toolsHome: HTMLElement;
  private readonly fx: HTMLElement;
  private readonly plain: HTMLElement;
  private readonly timers = new Timers();
  private readonly observer: ResizeObserver | null = null;
  private customer: S1Character | null = null;
  private customerWho: string | null = null;
  private mood: S1Mood = 'expectant';
  private confused = 0;
  private narrow: boolean | null = null;
  private frame = 0;
  /** 柜身至少要多高：按「制作」那一步量到的最大值记着，换了内容（上菜的选择、完成页）也不让它变矮 */
  private benchMin = 0;
  /** 这一单只有一份甜品（窄屏的时候不摆托盘） */
  private traySingle = false;

  constructor(
    private readonly deps: S1StageDeps,
    private readonly handlers: S1StageHandlers,
  ) {
    const base = deps.base;
    // 颜色只有一个来源：S1 调色板。摊平成 --s1-* 变量交给样式表；
    // 样式里要用的几个「调出来的」颜色也在这里算（不用 color-mix()：旧浏览器不认识）
    const root = h('div', { class: 's1-bakery', dataset: { s1Bakery: '' } });
    const vars: Record<string, string> = { ...flattenPalette(S1.palette), ...derivedColors(S1.palette) };
    for (const [name, value] of Object.entries(vars)) root.style.setProperty(name, value);
    this.el = root;
    // 页签：和原版一样的三个页签、一样的 role，换成 S1 的样子
    root.appendChild(
      h(
        'div',
        { class: 'sub-header-row s1-subheader' },
        h(
          'div',
          { class: 'tab-bar s1-tabs', role: 'tablist' },
          ...TABS.map((it) =>
            h(
              'button',
              {
                type: 'button',
                role: 'tab',
                'aria-selected': it.id === 'serve' ? 'true' : 'false',
                class: `tab-btn s1-tab${it.id === 'serve' ? ' active' : ''}`,
                dataset: { s1Tab: it.id },
                onclick: () => {
                  this.handlers.onTabSound();
                  this.handlers.onTab(it.id);
                },
              },
              it.label,
            ),
          ),
        ),
      ),
    );
    this.plain = h('div', { class: 's1-plain', hidden: true });
    // 营业 / 自由厨房共用的舞台：墙 + 柜台（台面上的一排、台面板、柜身）
    this.stage = h('section', { class: 's1-stage', dataset: { s1Stage: '' }, 'aria-label': '甜甜圈魔法屋' });
    this.bunting = h('div', { class: 's1-bunting', 'aria-hidden': 'true' });
    this.windowDecor = s1Img(base, 's1.decor.window', { className: 's1-decor s1-window' });
    this.shelfDecor = s1Img(base, 's1.decor.shelf', { className: 's1-decor s1-shelf' });
    this.customerBox = h('div', { class: 's1-customer' });
    this.bubble = h('div', { class: 's1-bubble', role: 'status', 'aria-live': 'polite', hidden: true });
    const wainscot = h('div', { class: 's1-wainscot' });
    const rail = h('div', { class: 's1-rail' });
    this.wall = h('div', { class: 's1-wall' }, this.bunting, this.windowDecor, this.shelfDecor, wainscot, rail, this.customerBox, this.bubble);
    this.tray = h('div', { class: 's1-tray', role: 'list', 'aria-label': '这一单的甜品' });
    this.vesselSlot = h('div', { class: 's1-vessel' });
    this.tools = h('div', { class: 's1-tools' });
    this.tagSlot = h('div', { class: 's1-tag-slot' });
    this.topRow = h('div', { class: 's1-top' }, this.tray, this.vesselSlot, this.tagSlot, this.tools);
    this.steps = h('div', { class: 's1-steps-slot' });
    this.stepsRow = h('div', { class: 's1-row s1-steps-row' }, this.steps);
    this.tiles = h('div', { class: 's1-tiles', dataset: { s1Tiles: '' }, onscroll: () => this.syncTilePaging() });
    // 食材一排放不下的时候（鼠标不好横向滑）：两头各一个翻页的小按钮；竖着滚滚轮也能翻
    const page = (dir: -1 | 1): HTMLButtonElement =>
      h(
        'button',
        { type: 'button', class: 's1-tiles-page', dataset: { s1Page: dir < 0 ? 'prev' : 'next' }, 'aria-label': dir < 0 ? '看前面的食材' : '看后面的食材', hidden: true, onclick: () => this.pageTiles(dir) },
        dir < 0 ? '‹' : '›',
      ) as HTMLButtonElement;
    this.tilesPrev = page(-1);
    this.tilesNext = page(1);
    this.tilesWrap = h('div', { class: 's1-tiles-wrap' }, this.tilesPrev, this.tiles, this.tilesNext);
    this.tiles.addEventListener('wheel', this.onTilesWheel, { passive: false });
    this.note = h('div', { class: 's1-note' });
    this.primary = h('div', { class: 's1-primary-slot' });
    this.toolsHome = h('div', { class: 's1-tools-slot' });
    this.foot = h('div', { class: 's1-row s1-foot' }, this.note, this.toolsHome, this.primary);
    this.bench = h('div', { class: 's1-bench' });
    const board = h('div', { class: 's1-board' });
    this.fx = h('div', { class: 's1-fx', 'aria-hidden': 'true' });
    this.stage.append(this.wall, h('div', { class: 's1-counter' }, this.topRow, board, this.bench), this.fx);
    root.append(this.stage, this.plain);
    // 底纹都是生成的小块图（能平铺）
    const bg = (el: HTMLElement, id: string, size: string, repeat = 'repeat'): void => {
      el.style.backgroundImage = `url("${s1Url(base, id)}")`;
      el.style.backgroundRepeat = repeat;
      el.style.backgroundSize = size;
    };
    bg(this.wall, 's1.tile.wall', 'calc(var(--s1-stripe) * 2) calc(var(--s1-stripe) * 2)');
    bg(wainscot, 's1.tile.beadboard', 'calc(var(--s1-stripe) * 1.5) 100%');
    bg(rail, 's1.tile.rail', '64px 18px', 'repeat-x');
    bg(board, 's1.tile.counter', '150px 34px', 'repeat-x');
    bg(this.bench, 's1.tile.panel', '56px 56px');
    this.stage.style.setProperty('--s1-valance', `url("${s1Url(base, 's1.tile.valance')}")`);
    this.stage.style.setProperty('--s1-pit', `url("${s1Url(base, 's1.tile.pit')}")`);
    // 场景多宽、墙多高都会变：变了就重新摆
    if (typeof ResizeObserver === 'function') {
      this.observer = new ResizeObserver(() => this.scheduleRelayout());
      this.observer.observe(this.stage);
      this.observer.observe(this.wall);
    }
    window.addEventListener('resize', this.onWindowResize);
  }

  private readonly onWindowResize = (): void => this.scheduleRelayout();

  destroy(): void {
    this.timers.clear();
    this.observer?.disconnect();
    this.tiles.removeEventListener('wheel', this.onTilesWheel);
    window.removeEventListener('resize', this.onWindowResize);
    if (this.confused) window.clearTimeout(this.confused);
    if (this.frame) cancelAnimationFrame(this.frame);
    this.el.remove();
  }

  // ───────────────────── 页签 ─────────────────────

  setTab(tab: S1Tab): void {
    for (const button of this.el.querySelectorAll<HTMLElement>('[data-s1-tab]')) {
      const on = button.dataset.s1Tab === tab;
      button.classList.toggle('active', on);
      button.setAttribute('aria-selected', on ? 'true' : 'false');
    }
    const staged = tab !== 'shop';
    this.stage.hidden = !staged;
    this.plain.hidden = staged;
    // 铺到一屏的底只对舞台这么做；店铺布置那种要滚动的面板照常留出外层的下内边距
    this.el.style.marginBottom = '';
    if (staged) this.scheduleRelayout();
  }

  /** 窄屏的台面窄：只有一份甜品时不摆托盘 */
  private syncTray(): void {
    const hideSingle = this.narrow === true && this.traySingle;
    this.tray.classList.toggle('is-single-hidden', hideSingle);
    this.topRow.classList.toggle('is-no-tray', this.tray.hidden === true || hideSingle);
  }

  /** 不用舞台的页签（店铺布置）：外面把原版的 RoomEditor 挂进来 */
  plainHost(): HTMLElement {
    mount(this.plain);
    return this.plain;
  }

  /** 舞台上面、页签下面的一条（自由厨房选配方用）；不给就收掉 */
  setStrip(content: Child[] | null): void {
    this.el.querySelector('.s1-strip')?.remove();
    if (!content) return;
    this.stage.before(h('div', { class: 's1-strip' }, ...content));
  }

  // ───────────────────── 顾客和气泡 ─────────────────────

  /** 换一位客人。npc 的物种有 S1 图层就用 S1 的角色，没有就用原版头像；null = 不站人（自由厨房） */
  setCustomer(npcId: string | null): void {
    const npc = npcId ? this.deps.content.npcs.get(npcId) : undefined;
    if (!npc) {
      this.customer = null;
      this.customerWho = null;
      this.customerBox.hidden = true;
      return;
    }
    this.customerBox.hidden = false;
    const who = s1CharacterFor(npc.species);
    const key = who ?? `npc:${npc.id}`;
    if (this.customerWho === key) return;
    this.customerWho = key;
    if (who) {
      this.customer = new S1Character(who, this.deps.base, { label: npc.name });
      mount(this.customerBox, this.customer.el);
      // 另外两种表情先解码好，换表情时就不会先空一下
      void this.customer.preload(['happy', 'confused']).catch(() => undefined);
    } else {
      this.customer = null;
      mount(this.customerBox, h('span', { class: 's1-avatar-fallback' }, this.deps.avatar(npc.id, 360, false)));
    }
    this.mood = 'expectant';
    this.confused = 0;
    this.customer?.setMood('expectant');
  }

  setMood(mood: S1Mood): void {
    this.mood = mood;
    this.customer?.setMood(mood);
  }

  /** 开心一下：跳一跳，过一会儿回到期待的表情 */
  happy(ms = 1600): void {
    this.setMood('happy');
    this.customerBox.classList.remove('is-happy');
    // 先让浏览器把类名去掉的样子画出来，再加回去才会再跳一次
    void this.customerBox.offsetWidth;
    this.customerBox.classList.add('is-happy');
    this.timers.later(() => this.customerBox.classList.remove('is-happy'), 800);
    this.timers.later(() => {
      if (this.mood === 'happy') this.setMood('expectant');
    }, ms);
  }

  /** 困惑一下（点错了的时候），过一会儿自己好 */
  confuse(ms = 900): void {
    this.setMood('confused');
    if (this.confused) window.clearTimeout(this.confused);
    this.confused = window.setTimeout(() => {
      this.confused = 0;
      if (this.mood === 'confused') this.setMood('expectant');
    }, ms);
  }

  /** 订单气泡的内容；不给就收起 */
  setBubble(...children: Child[]): void {
    mount(this.bubble, ...children);
    this.bubble.hidden = children.length === 0;
    this.scheduleRelayout();
  }

  /** 顾客胸口的位置（屏幕坐标）：端过去的甜品落在这里 */
  customerHands(): { x: number; y: number } {
    const r = this.customerBox.getBoundingClientRect();
    // 胳膊的肩在角色图 56% 高的地方
    return { x: r.left + r.width / 2, y: r.top + r.height * 0.6 };
  }

  bubbleEl(): HTMLElement {
    return this.bubble;
  }

  customerEl(): HTMLElement {
    return this.customerBox;
  }

  fxHost(): HTMLElement {
    return this.fx;
  }

  // ───────────────────── 台面 ─────────────────────

  /** 托盘：这一单的甜品，做好的、正在做的、等一等的 */
  setTray(order: S1Order | null, made: Array<{ recipe: string; toppings: string[] }>, itemIndex: number, done: boolean): void {
    const slots: Child[] = (order?.items ?? []).map((it, i) => {
      const def = this.deps.content.recipes.get(it.recipe);
      if (!def) return null;
      const state = i < made.length || done ? 'is-done' : i === itemIndex ? 'is-current' : 'is-waiting';
      const toppings = i < made.length ? made[i].toppings : it.toppings;
      // 「等一等」的那几份只是把图调暗；正在做、做好了的在图的一角挂一个小牌子。名字念给读屏听，画面上靠图认（气泡里写着名字）
      const status = state === 'is-done' ? '做好了' : state === 'is-current' ? '正在做' : '';
      const name = `${def.name}${it.qty > 1 ? ` ×${it.qty}` : ''}`;
      return h(
        'div',
        { class: `s1-tray-slot ${state}`, role: 'listitem', 'aria-label': `${name}，${status || '等一等'}` },
        dishPicture(this.deps.base, def, toppings, 64),
        it.qty > 1 ? h('span', { class: 's1-tray-qty' }, `×${it.qty}`) : null,
        status ? h('span', { class: 's1-tray-status' }, state === 'is-done' ? '✓ ' : '', status) : null,
      );
    });
    mount(this.tray, ...slots);
    this.tray.hidden = slots.length === 0;
    this.traySingle = slots.length <= 1;
    this.syncTray();
    this.scheduleRelayout();
  }

  /** 柜身里放什么：制作（给厨房留位置）、上菜的选择、收银台、完成页 */
  setBench(content: Child[] | null): HTMLElement {
    // 柜身里放的是别的（上菜的选择、还没有 S1 图层的原版厨房）时，小票不在画面上：清空收起，等厨房下次再填
    if (content) {
      this.tagSlot.hidden = true;
      mount(this.tagSlot);
    } else this.tagSlot.hidden = false;
    const inner = content ?? [this.stepsRow, h('div', { class: 's1-row' }, this.tilesWrap), this.foot];
    const host = h('div', { class: 's1-bench-inner' }, ...inner);
    mount(this.bench, host);
    this.bench.dataset.s1Bench = content ? 'plain' : 'kitchen';
    this.scheduleRelayout();
    return host;
  }

  /** 换了一个和营业无关的内容（比如去了自由厨房）：柜身不用再保持营业时的高度，按现在放的东西重新量 */
  resetBench(): void {
    this.benchMin = 0;
    this.bench.style.minHeight = '';
    this.scheduleRelayout();
  }

  /** 勺子和烤箱待机时的样子（自由厨房还没选配方的时候摆在台面上，只是画面，点了没有反应） */
  idleTools(): void {
    const tool = (id: string, label: string): Child => h('span', { class: 's1-tool is-idle', 'aria-hidden': 'true' }, h('span', { class: 's1-tool-art' }, s1Img(this.deps.base, id)), h('span', { class: 's1-tool-label' }, label));
    mount(this.tools, tool('s1.kitchen.tool.spoon', '勺子'), tool('s1.kitchen.tool.oven', '烤箱'));
    this.tools.hidden = false;
  }

  /** 制作这一步：页面给厨房留好位置，外面把 KitchenS1View 接上去 */
  cookSlots(): KitchenSlots {
    this.setBench(null);
    this.tools.hidden = false;
    this.setVessel(null);
    return { vessel: this.vesselSlot, tools: this.tools, tag: this.tagSlot, steps: this.steps, tiles: this.tiles, note: this.note, primary: this.primary, relayout: () => this.scheduleRelayout() };
  }

  /** 收银台：R1-C 之前先挂原版的 Cashier，给它一张纸面的底 */
  mathHost(): HTMLElement {
    const host = h('div', { class: 's1-cashier' });
    this.setBench([host]);
    this.hideTools();
    this.setVessel(null);
    return host;
  }

  /** 台面上正在做的容器（不做的时候收起来） */
  setVessel(content: Child[] | null): void {
    mount(this.vesselSlot, ...(content ?? []));
    this.vesselSlot.hidden = !content;
  }

  hideTools(): void {
    this.tools.hidden = true;
  }

  /** 容器画布显示多大（窄屏小一点） */
  vesselSize(): number {
    return this.narrow ? 124 : 150;
  }

  isNarrow(): boolean {
    return this.narrow === true;
  }

  /** 舞台本身（量坐标用） */
  stageEl(): HTMLElement {
    return this.stage;
  }

  /** 柜身的整块高度变了（换了内容）之后叫一声，重新摆 */
  refresh(): void {
    this.scheduleRelayout();
  }

  /** 食材一排放不下：往前 / 往后翻一段 */
  private pageTiles(dir: -1 | 1): void {
    const el = this.tiles;
    el.scrollBy({ left: dir * Math.max(120, el.clientWidth - 48), behavior: 'smooth' });
  }

  /** 鼠标滚轮竖着滚，食材这一排横着走（一排放得下的时候不拦，照常滚页面） */
  private readonly onTilesWheel = (event: WheelEvent): void => {
    const el = this.tiles;
    // 触摸板自己会横向滚的手势不拦
    if (event.deltaX !== 0 || el.scrollWidth - el.clientWidth <= 1) return;
    event.preventDefault();
    el.scrollLeft += event.deltaY;
  };

  /** 翻页的小按钮：一排放得下就都收起；放不下就都摆出来，翻到头的那一个变淡、不能点 */
  private syncTilePaging(): void {
    // 还没按这一批格子量过宽度（页面刚挂上、格子刚换了一批）：先不判断，等摆放那一轮量完再说
    if (!this.stage.dataset.s1Tiles) return;
    const el = this.tiles;
    const overflow = el.scrollWidth - el.clientWidth > 1;
    const set = (button: HTMLButtonElement, on: boolean): void => {
      button.hidden = !overflow;
      button.classList.toggle('is-off', !on);
      button.setAttribute('aria-disabled', on ? 'false' : 'true');
      button.tabIndex = on ? 0 : -1;
    };
    set(this.tilesPrev, overflow && el.scrollLeft > 1);
    set(this.tilesNext, overflow && el.scrollLeft < el.scrollWidth - el.clientWidth - 1);
  }

  // ───────────────────── 布局：按场景实际的宽高现算 ─────────────────────

  private scheduleRelayout(): void {
    if (this.frame) return;
    this.frame = requestAnimationFrame(() => {
      this.frame = 0;
      this.relayout();
    });
  }

  relayout(): void {
    const width = this.stage.clientWidth;
    if (!width) return;
    const narrow = isNarrow(width);
    if (narrow !== this.narrow) {
      const first = this.narrow === null;
      this.narrow = narrow;
      this.stage.dataset.narrow = narrow ? 'true' : 'false';
      this.benchMin = 0;
      this.bench.style.minHeight = '';
      // 第一次摆的时候不叫：外面还没接上厨房
      if (!first) this.handlers.onLayout?.(narrow);
      this.syncTray();
    }
    // 台面右端站不下工具的宽度（手机、平板竖屏）：勺子和烤箱挪到柜身最下面那一行
    const onCounter = toolsOnCounter(width);
    const toolsParent = onCounter ? this.topRow : this.toolsHome;
    if (this.tools.parentElement !== toolsParent) toolsParent.appendChild(this.tools);
    this.stage.dataset.s1Tools = onCounter ? 'counter' : 'bench';
    // 「这一份是什么」的小票：窄屏立在台面右端（柜身里挤不下），其余排在步骤那一行的末尾
    const tagParent = narrow ? this.topRow : this.stepsRow;
    if (this.tagSlot.parentElement !== tagParent) tagParent.appendChild(this.tagSlot);
    // 场景至少撑到离一屏的底 12px 的地方，主要动作不用滚动就能看到。
    // 外层（.app-shell）给悬浮的向导按钮留了一段下内边距：营业的时候舞台可以铺到那里，所以用负的外边距把它吃掉
    const top = this.stage.getBoundingClientRect().top + window.scrollY;
    const shell = this.el.closest('.app-shell');
    const shellPad = shell ? parseFloat(getComputedStyle(shell).paddingBottom) || 0 : 0;
    this.el.style.marginBottom = `${Math.round(12 - shellPad)}px`;
    this.stage.style.minHeight = `${Math.round(Math.max(420, Math.min(window.innerHeight - top - 12, 900)))}px`;
    // 柜身的高度在几个阶段之间不要跳：制作那一步最矮 / 最高都记下来，之后换内容也保持这么高
    if (this.bench.dataset.s1Bench === 'kitchen' && this.bench.offsetHeight > this.benchMin) this.benchMin = this.bench.offsetHeight;
    this.bench.style.minHeight = `${this.benchMin}px`;
    const wallHeight = this.wall.clientHeight;
    const customerH = customerHeight(wallHeight, narrow, width);
    const customerX = customerLeft(width, customerH, narrow);
    const style = this.stage.style;
    style.setProperty('--s1-cust-h', `${customerH}px`);
    style.setProperty('--s1-cust-w', `${Math.round(customerH * CHAR_ASPECT)}px`);
    style.setProperty('--s1-cust-x', `${customerX}px`);
    const bubble = bubbleBox(width, customerX, customerH, narrow);
    style.setProperty('--s1-bubble-left', `${bubble.left}px`);
    style.setProperty('--s1-bubble-top', `${bubble.top}px`);
    style.setProperty('--s1-bubble-max', `${bubble.maxWidth}px`);
    const win = windowBox(width, customerX, customerH, wallHeight, narrow);
    this.windowDecor.hidden = !win;
    if (win) Object.assign(this.windowDecor.style, { left: `${win.left}px`, top: `${win.top}px`, width: `${win.width}px`, height: `${win.height}px` });
    const shelf = shelfBox(width, wallHeight, narrow);
    this.shelfDecor.hidden = !shelf;
    if (shelf) Object.assign(this.shelfDecor.style, { left: `${shelf.left}px`, top: `${shelf.top}px`, width: `${shelf.width}px`, height: `${shelf.height}px` });
    // 墙至少要放得下：吊旗 + 气泡 + 台面上高出来的那一截
    style.setProperty('--s1-wall-min', `${wallMinHeight(this.bubble.hidden ? 0 : this.bubble.offsetHeight, narrow, width)}px`);
    // 吊旗：旗子的大小和面数跟着宽度走
    const flags = buntingFlags(width);
    this.bunting.innerHTML = buntingSvg(width, flags.count, flags.flag);
    // 食材格：能一排排下就排满一排，排不下就横向滚动（两头摆出翻页的小按钮）。
    // 宽度量的是整排（外面包着的那一层）：翻页按钮摆没摆出来不改变这个数，排得下就是排得下，不会来回变
    const tileStyle = getComputedStyle(this.tiles);
    const px = (value: string): number => parseFloat(value) || 0;
    const rowWidth = this.tilesWrap.clientWidth - px(tileStyle.paddingLeft) - px(tileStyle.paddingRight) - px(tileStyle.borderLeftWidth) - px(tileStyle.borderRightWidth);
    const count = this.tiles.children.length;
    style.setProperty('--s1-tile', `${tileWidth(rowWidth, count, narrow)}px`);
    this.stage.dataset.s1Tiles = tilesFit(rowWidth, count, narrow) ? 'fit' : 'scroll';
    this.syncTilePaging();
  }
}

/** 吊旗：一根绳子，下面挂着一排三角旗。宽度变了面数也变 */
export function buntingSvg(width: number, count: number, flag: number): string {
  const c = S1.palette;
  const y = 8;
  const control = y + width * 0.03;
  const colors = [c.main.pink, c.main.mint, c.accent.butter, '#F9A9BC'];
  const at = (t: number): [number, number] => [-4 + (width + 8) * t, (1 - t) * (1 - t) * y + 2 * (1 - t) * t * control + t * t * y];
  let out = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} 44" width="${width}" height="44" focusable="false"><path d="M-4 ${y}Q${width / 2} ${control} ${width + 4} ${y}" fill="none" stroke="${c.inkSoft}" stroke-width="2" stroke-opacity="0.75"/>`;
  for (let i = 1; i < count; i++) {
    const t = i / count;
    const [x, fy] = at(t);
    const [x2, y2] = at(t + 0.01);
    const angle = (Math.atan2(y2 - fy, x2 - x) * 180) / Math.PI;
    const col = colors[i % colors.length];
    out += `<path d="M${x - flag / 2} ${fy}L${x + flag / 2} ${fy}L${x} ${fy + flag}Z" fill="${col}" stroke="${mixHex(col, c.ink, 0.4)}" stroke-width="2" stroke-linejoin="round" transform="rotate(${angle.toFixed(2)} ${x.toFixed(1)} ${fy.toFixed(1)})"/>`;
  }
  return `${out}</svg>`;
}

/** 样式里用到的几个「调出来的」颜色：都从 S1 调色板算出来，调色板改了它们跟着变 */
function derivedColors(p: S1Palette): Record<string, string> {
  return {
    '--s1-shadow': rgba(p.ink, 0.14),
    '--s1-row': mixHex(p.main.pink, '#FFFFFF', 0.55),
    '--s1-row-done': mixHex(p.main.mint, '#FFFFFF', 0.55),
    '--s1-disabled': mixHex(p.main.cream, '#FFFFFF', 0.2),
    '--s1-focus': '#2f7d5f',
  };
}

function rgba(color: string, alpha: number): string {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(color.slice(i, i + 2), 16));
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

/** 把一个颜色往另一个颜色混一段（和生成素材时用的 svgkit.mix 是同一个算法） */
export function mixHex(color: string, ink: string, t: number): string {
  const a = [1, 3, 5].map((i) => parseInt(color.slice(i, i + 2), 16));
  const b = [1, 3, 5].map((i) => parseInt(ink.slice(i, i + 2), 16));
  return `#${a.map((v, i) => Math.round(v + (b[i] - v) * t).toString(16).padStart(2, '0')).join('')}`;
}
