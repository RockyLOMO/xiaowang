/**
 * S1 的厨房画面：拿盘子 → 加材料 → 搅拌 / 烘烤 → 装饰 → 端出去，每一步都是台面上真实的东西。
 *
 * 这里只负责「画」和「把操作接上」：规则还是 core/cooking.ts 的那几个函数（加材料、拿回、工序、顶料），
 * 由外面（handlers）调用后再把新的制作进度交给 render()。这个类不改任何规则，也不发奖励、不写存档。
 *
 * 能操作的东西：
 *   - 空盘位        拿一个盘子（点台面上的盘子）
 *   - 食材格        点一下放进容器；配方要用的排在前面，带着「已有 / 需要」
 *   - 「拿回」小标签 把加进去的材料拿回来一份（原撤销入口）
 *   - 勺子、烤箱    点真实的工具搅拌、烘烤；用不上的时候点下去只有一句温柔的提示
 *   - 顶料格        点一下加一点；客人想要的有记号；加过的可以从小标签上拿走
 *   - 「做好啦」    装饰够了才能端出去
 *
 * 和原版 Kitchen 的文字、无障碍名称、先后次序一致（tests/e2e 里按这些名字找按钮）。
 * 拖拽是 R1-D 的可选增强，这一版只做点选。
 */
import type { RecipeDef } from '../../core/types';
import { baseDone, progressOf, stageOf, type CookSession } from '../../core/cooking';
import type { AudioEngine } from '../../ui/audio';
import { h, mount, withKeptFocus, type Child } from '../../ui/dom';
import { toast } from '../../ui/feedback';
import { s1Img, s1IngredientId, s1RecipeArt, s1ToppingId, s1Url, s1VesselLayers } from '../../renderers/s1/assets';
import { addedItems, dishStageOf, s1DishProgress } from '../../renderers/s1/dish';
import { flyGhost, pop, rectOf, wobble, Timers } from '../../renderers/s1/motion';
import { tileOrder } from './layout';

/** 画面要用到的外部能力：素材根地址、几个短音效、英文点读 */
export interface S1SceneDeps {
  base: string;
  audio: Pick<AudioEngine, 'pop' | 'click' | 'gentle' | 'sparkle' | 'fanfare'>;
  speakEn: (text: string) => void;
}

export interface IngredientInfo {
  id: string;
  zh: string;
  en: string;
}

/** 页面给厨房留的几个位置：容器和工具在台面上，其余在柜身上 */
export interface KitchenSlots {
  /** 台面上：正在做的容器 */
  vessel: HTMLElement;
  /** 勺子和烤箱（页面决定把它放在台面上还是柜身上） */
  tools: HTMLElement;
  /** 柜身：制作步骤和进度 */
  steps: HTMLElement;
  /** 「这一份是什么」的小票（页面决定把它放在哪） */
  tag: HTMLElement;
  /** 食材格换了一批（数量变了）：页面按新的数量重算一格多宽 */
  relayout: () => void;
  /** 柜身：食材格 / 顶料格 */
  tiles: HTMLElement;
  /** 柜身：一句提示，或者「拿回」的小标签 */
  note: HTMLElement;
  /** 柜身：主要的那个按钮 */
  primary: HTMLElement;
}

/** 操作交给外面：外面按原规则改制作进度，再调 render() */
export interface KitchenS1Handlers {
  takePlate: () => void;
  add: (id: string) => void;
  undo: (id: string) => void;
  process: (kind: 'stir' | 'bake') => void;
  addTopping: (id: string) => void;
  removeTopping: (index: number) => void;
  finish: () => void;
}

export interface KitchenS1State {
  session: CookSession;
  /** 正在进行的工序（和原版 Kitchen 的 busy 一样：进行中再点不算） */
  busy: 'stir' | 'bake' | null;
}

const VESSEL_NAME: Record<RecipeDef['vessel'], string> = { plate: '盘子', cup: '杯子', glass: '玻璃杯' };

interface Tile {
  id: string;
  button: HTMLButtonElement;
  /** 配方要几份（顶料格没有这个） */
  count: number;
  need: HTMLElement | null;
}

export class KitchenS1View {
  private readonly timers = new Timers();
  private readonly ingredients: readonly IngredientInfo[];
  private readonly toppingIds: readonly string[];
  private readonly needsStir: boolean;
  private readonly needsBake: boolean;
  private readonly dishHost = h('span', { class: 's1-vessel-dish' });
  private readonly stepItems: HTMLLIElement[];
  private readonly progressFill: HTMLElement;
  private readonly stir: HTMLButtonElement;
  private readonly bake: HTMLButtonElement;
  private readonly ovenImg: HTMLImageElement;
  private tiles: Tile[] = [];
  private tilesMode: 'base' | 'toppings' | null = null;
  /** 食材格只是给人看、不能点（工序进行的时候） */
  private readonly = false;
  private shownStage = '';
  /** 容器里现在画着什么（避免每次重画） */
  private vesselKey = '';
  /** 刚点了一样要用的材料：等副本飞到了再画进容器 */
  private flight: { id: string; from: Element } | null = null;
  private state: KitchenS1State = { session: { recipe: '', plate: false, added: {}, stirred: false, baked: false, toppings: [] }, busy: null };

  constructor(
    private readonly deps: S1SceneDeps,
    /** 容器画布显示多大（CSS 像素） */
    private vesselSize: number,
    private readonly def: RecipeDef,
    /** 订单要求的顶料；自由厨房是空数组 */
    private readonly required: readonly string[],
    ingredients: readonly IngredientInfo[],
    toppingIds: readonly string[],
    private readonly slots: KitchenSlots,
    private readonly handlers: KitchenS1Handlers,
    /** 这一单一共几份、现在是第几份（自由厨房没有订单，不给） */
    position: { index: number; total: number } | null = null,
  ) {
    if (!s1RecipeArt(def.id)) throw new Error(`这种甜品还没有 S1 的图层：${def.id}`);
    this.ingredients = ingredients;
    this.toppingIds = toppingIds;
    this.needsStir = def.process.includes('stir');
    this.needsBake = def.process.includes('bake');
    const base = deps.base;
    // 工具
    this.stir = h(
      'button',
      { type: 'button', class: 's1-tool', dataset: { s1Tool: 'stir' }, 'aria-label': '搅拌均匀', onclick: () => this.tapTool('stir') },
      h('span', { class: 's1-tool-art' }, s1Img(base, 's1.kitchen.tool.spoon')),
      h('span', { class: 's1-tool-label' }, '搅拌均匀'),
    ) as HTMLButtonElement;
    this.ovenImg = s1Img(base, 's1.kitchen.tool.oven');
    this.bake = h(
      'button',
      { type: 'button', class: 's1-tool', dataset: { s1Tool: 'bake' }, 'aria-label': '放进烤箱', onclick: () => this.tapTool('bake') },
      h('span', { class: 's1-tool-art' }, this.ovenImg),
      h('span', { class: 's1-tool-label' }, '放进烤箱'),
    ) as HTMLButtonElement;
    mount(slots.tools, this.stir, this.bake);
    // 「这一份是什么」：第几份、名字（中文 + 英文）、售价——原版厨房的食谱卡上有的这里都有
    mount(
      slots.tag,
      h(
        'div',
        { class: 's1-recipe-tag', 'aria-label': `正在做：${def.name}，${def.en}，售价 ${def.price} 星星币${position ? `，第 ${position.index + 1} / ${position.total} 份` : ''}` },
        position ? h('span', { class: 's1-recipe-tag-pos' }, `第 ${position.index + 1} / ${position.total} 份`) : null,
        h('b', { class: 's1-recipe-tag-name' }, def.name),
        h('span', { class: 's1-recipe-tag-en' }, def.en),
        h('span', { class: 's1-recipe-tag-price' }, `售价 ${def.price} 星星币`),
      ),
    );
    // 步骤（和原版 kitchen.ts 的 stepList 一致）
    this.stepItems = this.stepLabels().map((label) => h('li', { class: 's1-step' }, h('i', { class: 's1-step-dot', 'aria-hidden': 'true' }), h('span', null, label)) as HTMLLIElement);
    this.progressFill = h('i');
    mount(
      slots.steps,
      h('ol', { class: 's1-steps', 'aria-label': '制作步骤' }, ...this.stepItems),
      h('div', { class: 's1-progress', role: 'progressbar', 'aria-label': '这份甜品的进度', 'aria-valuemin': 0, 'aria-valuemax': 100 }, this.progressFill),
    );
  }

  /** 容器显示多大变了（窄屏 / 宽屏切换） */
  setVesselSize(size: number): void {
    if (size === this.vesselSize) return;
    this.vesselSize = size;
    this.vesselKey = '';
    this.syncVessel();
  }

  render(state: KitchenS1State): void {
    this.state = state;
    const s = state.session;
    // 阶段只认 core/cooking.ts 的 stageOf：材料、工序都完成以后就是「装饰」（在那里加顶料、端出去）
    const stage = stageOf(s, this.def);
    if (stage !== this.shownStage) {
      this.shownStage = stage;
      this.buildTiles(stage);
    }
    this.updateTiles(s);
    this.syncVessel();
    this.syncTools(state.busy);
    this.syncSteps(stage, s);
    this.buildNote(stage);
  }

  destroy(): void {
    this.timers.clear();
  }

  // ───────────────────── 容器 ─────────────────────

  private paintVessel(): void {
    const s = this.state.session;
    this.slots.vessel.hidden = false;
    if (!s.plate) {
      mount(
        this.slots.vessel,
        h(
          'button',
          { type: 'button', class: 's1-vessel-take', dataset: { s1Vessel: 'empty' }, 'aria-label': `拿一个${VESSEL_NAME[this.def.vessel]}`, onclick: () => this.handlers.takePlate() },
          // 半透明的空容器（这种甜品的容器图层）+ 一圈虚线 + 一句话
          ...s1VesselLayers(this.def.vessel).map((id) => s1Img(this.deps.base, id, { className: 's1-vessel-ghost' })),
          h('span', { class: 's1-vessel-dashed', 'aria-hidden': 'true' }),
          h('span', { class: 's1-vessel-label' }, `拿一个${VESSEL_NAME[this.def.vessel]}`),
        ) as HTMLButtonElement,
      );
      return;
    }
    mount(this.dishHost, s1DishProgress(this.deps.base, this.def, s, this.vesselSize));
    this.dishHost.dataset.s1Vessel = 'full';
    mount(this.slots.vessel, this.dishHost);
  }

  /** 容器里的东西跟着制作进度变。刚加的材料等副本飞到了再出现（数据已经是新的了） */
  private syncVessel(): void {
    const s = this.state.session;
    if (!s.plate) {
      if (this.vesselKey !== 'empty') {
        this.vesselKey = 'empty';
        this.flight = null;
        this.paintVessel();
      }
      return;
    }
    const stage = dishStageOf(this.def, s);
    const key = `${stage}|${addedItems(s.added).join(',')}|${s.toppings.join(',')}`;
    if (key === this.vesselKey) {
      this.flight = null;
      return;
    }
    const flight = this.flight;
    this.flight = null;
    const flies = !!flight && stage === 'pile' && this.vesselKey.startsWith('pile');
    this.vesselKey = key;
    const apply = (): void => {
      this.paintVessel();
      pop(this.dishHost, 300);
    };
    if (flies) {
      void flyGhost(flight.from as HTMLElement, rectOf(flight.from), rectOf(this.slots.vessel), 240);
      this.timers.later(apply, 200);
    } else apply();
  }

  // ───────────────────── 食材格、顶料格 ─────────────────────

  private buildTiles(stage: string): void {
    const base = this.deps.base;
    const info = new Map(this.ingredients.map((ing) => [ing.id, ing]));
    const tiles: Tile[] = [];
    if (stage === 'plate' || stage === 'ingredients' || stage === 'process') {
      this.tilesMode = 'base';
      // 工序进行的时候食材格留着不收起（全部变灰）：不然柜身会突然变矮，墙、顾客和气泡都跟着跳
      this.readonly = stage === 'process';
      const order = tileOrder(
        this.ingredients.map((ing) => ing.id),
        this.def.ingredients.map((ing) => ing.id),
      );
      for (const id of order) {
        const ing = info.get(id);
        const count = this.def.ingredients.find((x) => x.id === id)?.count ?? 0;
        if (!ing) continue;
        const button = h(
          'button',
          { type: 'button', class: `s1-tile${count ? ' is-needed' : ''}`, dataset: { s1Tile: id, s1Mode: 'base' }, onclick: () => this.tapBase(id, button) },
          h('span', { class: 's1-tile-art' }, s1Img(base, s1IngredientId(id))),
          h('span', { class: 's1-tile-name' }, ing.zh),
          h('span', { class: 's1-tile-en' }, ing.en),
        ) as HTMLButtonElement;
        const need = count ? h('span', { class: 's1-tile-need' }, `0/${count}`) : null;
        if (need) button.appendChild(need);
        button.setAttribute('aria-label', `加入${ing.zh}（${ing.en}）${count ? `，配方要 ${count} 份` : ''}`);
        button.title = ing.en;
        tiles.push({ id, button, count, need });
      }
    } else if (stage === 'decorate') {
      this.tilesMode = 'toppings';
      for (const id of tileOrder(this.toppingIds, this.required)) {
        const ing = info.get(id);
        if (!ing) continue;
        const required = this.required.includes(id);
        const button = h(
          'button',
          { type: 'button', class: `s1-tile${required ? ' is-required' : ''}`, dataset: { s1Tile: id, s1Mode: 'toppings' }, 'aria-pressed': 'false', onclick: () => this.tapTopping(id, button) },
          h('span', { class: 's1-tile-art' }, s1Img(base, s1ToppingId(id))),
          h('span', { class: 's1-tile-name' }, ing.zh),
          h('span', { class: 's1-tile-en' }, ing.en),
          required ? h('span', { class: 's1-tile-need' }, '客人想要') : null,
        ) as HTMLButtonElement;
        button.setAttribute('aria-label', `加一点${ing.zh}${required ? '（客人想要）' : ''}`);
        button.title = ing.en;
        tiles.push({ id, button, count: 0, need: null });
      }
    } else this.tilesMode = null;
    this.tiles = tiles;
    mount(this.slots.tiles, ...tiles.map((t) => t.button));
    this.slots.tiles.hidden = tiles.length === 0;
    // 换了一批格子就从最前面看起：配方要用的、客人想要的都排在最前面，不能停在上一批滚到的位置
    this.slots.tiles.scrollLeft = 0;
    this.slots.relayout();
  }

  private updateTiles(s: CookSession): void {
    for (const tile of this.tiles) {
      if (this.tilesMode === 'base') {
        const have = s.added[tile.id] ?? 0;
        tile.button.disabled = !s.plate || this.readonly;
        tile.button.classList.toggle('is-done', tile.count > 0 && have >= tile.count);
        if (tile.need && tile.count) tile.need.textContent = `${Math.min(have, tile.count)}/${tile.count}`;
      } else if (this.tilesMode === 'toppings') {
        const on = s.toppings.includes(tile.id);
        tile.button.classList.toggle('is-selected', on);
        tile.button.setAttribute('aria-pressed', on ? 'true' : 'false');
      }
    }
  }

  private tapBase(id: string, button: HTMLButtonElement): void {
    const s = this.state.session;
    const need = this.def.ingredients.find((x) => x.id === id)?.count ?? 0;
    // 这一下会不会被接受，这里先按规则算一遍：会接受就让副本飞过去，不会就只晃一下
    if (s.plate && need > 0 && (s.added[id] ?? 0) < need) this.flight = { id, from: button.querySelector('.s1-tile-art') ?? button };
    else wobble(button);
    this.handlers.add(id);
    this.flight = null;
  }

  private tapTopping(id: string, button: HTMLButtonElement): void {
    // 和原版一样最多 6 样；满了由外面提示
    if (this.state.session.toppings.length >= 6) wobble(button);
    this.handlers.addTopping(id);
  }

  // ───────────────────── 勺子、烤箱 ─────────────────────

  private tapTool(kind: 'stir' | 'bake'): void {
    const s = this.state.session;
    if (this.state.busy) return;
    if (kind === 'stir') {
      if (s.stirred) return;
      if (!s.plate) toast(`先拿一个${VESSEL_NAME[this.def.vessel]}吧～`, 'gentle');
      else if (!baseDone(s, this.def)) toast('材料还没放齐哦～', 'gentle');
      else this.handlers.process('stir');
      return;
    }
    if (s.baked) return;
    if (this.needsStir && !s.stirred) toast('先搅拌均匀吧～', 'gentle');
    else this.handlers.process('bake');
  }

  private syncTools(busy: KitchenS1State['busy']): void {
    const s = this.state.session;
    const set = (button: HTMLButtonElement, present: boolean, ready: boolean, done: boolean, working: boolean): void => {
      button.hidden = !present;
      button.classList.toggle('is-ready', ready);
      button.classList.toggle('is-done', done);
      button.classList.toggle('is-busy', working);
      button.setAttribute('aria-disabled', ready ? 'false' : 'true');
    };
    set(this.stir, this.needsStir, this.needsStir && !!s.plate && baseDone(s, this.def) && !s.stirred && !busy, this.needsStir && s.stirred, busy === 'stir');
    set(this.bake, this.needsBake, this.needsBake && (!this.needsStir || s.stirred) && !s.baked && !busy, this.needsBake && s.baked, busy === 'bake');
    // 烤箱的三张图：待机 / 工作中（炉窗发亮）/ 烤好了（里面是蛋糕胚）
    const oven = busy === 'bake' ? 's1.kitchen.tool.oven-hot' : s.baked ? 's1.kitchen.tool.oven-done' : 's1.kitchen.tool.oven';
    if (this.ovenImg.dataset.state !== oven) {
      this.ovenImg.dataset.state = oven;
      this.ovenImg.src = s1Url(this.deps.base, oven);
    }
  }

  // ───────────────────── 步骤、进度 ─────────────────────

  private stepLabels(): string[] {
    return [`拿${VESSEL_NAME[this.def.vessel]}`, '加材料', ...(this.needsStir ? ['搅拌均匀'] : []), ...(this.needsBake ? ['放进烤箱'] : []), '装饰'];
  }

  private syncSteps(stage: string, s: CookSession): void {
    const doneProcess = (this.needsStir && s.stirred ? 1 : 0) + (this.needsBake && s.baked ? 1 : 0);
    const current = stage === 'plate' ? 0 : stage === 'ingredients' ? 1 : stage === 'process' ? 2 + doneProcess : this.stepItems.length - 1;
    this.stepItems.forEach((li, i) => {
      li.classList.toggle('is-done', i < current);
      li.classList.toggle('is-active', i === current);
      if (i === current) li.setAttribute('aria-current', 'step');
      else li.removeAttribute('aria-current');
    });
    const progress = Math.round(progressOf(s, this.def) * 100);
    this.progressFill.style.width = `${progress}%`;
    this.progressFill.parentElement?.setAttribute('aria-valuenow', String(progress));
  }

  // ───────────────────── 提示、拿回、主要的按钮 ─────────────────────

  private buildNote(stage: string): void {
    const s = this.state.session;
    const info = new Map(this.ingredients.map((ing) => [ing.id, ing]));
    const base = this.deps.base;
    const note: Child[] = [];
    const primary: Child[] = [];
    const chip = (ing: IngredientInfo, label: string, count: number | null, onClick: () => void, topping: boolean): HTMLElement =>
      h(
        'button',
        { type: 'button', class: `s1-chip${topping ? ' s1-chip-topping' : ''}`, 'aria-label': label, onclick: onClick },
        s1Img(base, topping ? s1ToppingId(ing.id) : s1IngredientId(ing.id), { width: 24 }),
        h('span', null, `${ing.zh}${count === null ? '' : ` ×${count}`}`),
        h('i', { 'aria-hidden': 'true' }, '✕'),
      );
    if (!s.plate) note.push(h('p', { class: 's1-note-text' }, `先拿一个${VESSEL_NAME[this.def.vessel]}吧`));
    else if (stage === 'ingredients') {
      const added = Object.entries(s.added).filter(([, n]) => n > 0);
      if (!added.length) note.push(h('p', { class: 's1-note-text' }, '按配方把材料点进盘子里。点错了不要紧，点下面的材料可以拿回来。'));
      for (const [id, n] of added) {
        const ing = info.get(id);
        if (ing) note.push(chip(ing, `拿回一颗${ing.zh}`, n, () => this.handlers.undo(id), false));
      }
    } else if (stage === 'process') {
      note.push(h('p', { class: 's1-note-text' }, this.needsStir && !s.stirred ? '材料齐啦！接下来：点勺子搅一搅。' : '搅好啦！接下来：放进烤箱烤一烤。'));
    } else if (stage === 'decorate') {
      const missing = this.required.filter((t) => !s.toppings.includes(t));
      if (missing.length) note.push(h('p', { class: 's1-note-text s1-note-need' }, '客人还想要：', ...missing.map((t) => h('span', { class: 's1-want' }, info.get(t)?.zh ?? t))));
      s.toppings.forEach((t, i) => {
        const ing = info.get(t);
        if (ing) note.push(chip(ing, `拿走${ing.zh}`, null, () => this.handlers.removeTopping(i), true));
      });
      if (!missing.length && !s.toppings.length) note.push(h('p', { class: 's1-note-text' }, '加点装饰吧，不加也可以端出去。'));
    }
    if (stage === 'decorate') {
      const missing = this.required.filter((t) => !s.toppings.includes(t));
      primary.push(
        h(
          'button',
          {
            type: 'button',
            class: `s1-btn s1-btn-butter s1-primary${missing.length ? ' is-blocked' : ''}`,
            'aria-disabled': missing.length ? 'true' : 'false',
            title: missing.length ? '先把客人想要的顶料加上吧' : '',
            onclick: () => {
              if (missing.length) {
                toast('先把客人想要的顶料加上吧', 'gentle');
                return;
              }
              this.handlers.finish();
            },
          },
          missing.length ? '还差一点装饰…' : '做好啦，端出去！',
        ),
      );
    }
    // 整块重画会让键盘焦点掉回页面顶部：焦点原来在这个位置的控件上时，画完放回同名控件
    withKeptFocus(() => {
      mount(this.slots.note, ...note);
      mount(this.slots.primary, ...primary);
    });
  }
}
