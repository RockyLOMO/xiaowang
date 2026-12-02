/**
 * 厨房工作站：拿盘子 → 加材料 → 搅拌 / 烘烤 → 装饰 → 端出去。
 * 基础食材免费且无限；搅拌和烘烤只是短动画，没有真实等待；每一步都可以撤回。
 */
import type { Game } from '../game';
import type { RecipeDef } from '../core/types';
import { addIngredient, addTopping, isFinished, newSession, progressOf, removeTopping, stageOf, undoIngredient, type CookSession } from '../core/cooking';
import { h, mount } from '../ui/dom';
import { toast } from '../ui/feedback';
import { svgSpan } from '../ui/art';
import { renderFoodSVG, renderIngredientSVG } from '../renderers/food';
import { withArtFallback } from '../renderers/s1/assets';
import { s1DishProgress } from '../renderers/s1/dish';
import { ingredientPicture } from '../renderers/s1/ingredient';

export interface KitchenOptions {
  recipe: string;
  /** 订单要求的顶料；自由厨房为空数组 */
  requiredToppings: string[];
  /** 历史预览的旧版厨房保留原素材。 */
  originalArt?: boolean;
  onReady: () => void;
}

const VESSEL_NAME: Record<RecipeDef['vessel'], string> = { plate: '盘子', cup: '杯子', glass: '玻璃杯' };
const VESSEL_SVG: Record<RecipeDef['vessel'], string> = {
  plate: '<ellipse cx="48" cy="58" rx="44" ry="12" fill="#FFFFFF" stroke="#F9A8D4" stroke-width="2.4"/><ellipse cx="48" cy="55" rx="32" ry="7" fill="none" stroke="#FDE68A" stroke-width="1.6" stroke-dasharray="4 3"/>',
  cup: '<path d="M24 18 L72 18 L64 66 L32 66 Z" fill="#FDE2C8" stroke="#B45309" stroke-width="2.4"/><path d="M22 18 C22 10, 74 10, 74 18 Z" fill="#FFFFFF" stroke="#F9A8D4" stroke-width="2.2"/><line x1="58" y1="4" x2="54" y2="20" stroke="#EC4899" stroke-width="4" stroke-linecap="round"/>',
  glass: '<path d="M26 10 L70 10 L64 68 L32 68 Z" fill="rgba(224,242,254,0.85)" stroke="#38BDF8" stroke-width="2.4"/>',
};
const PILE_SPOTS: Array<[number, number]> = [
  [28, 30],
  [46, 24],
  [62, 32],
  [36, 44],
  [54, 44],
  [45, 34],
  [22, 44],
  [66, 46],
];

export class Kitchen {
  readonly el = h('div', { class: 'kitchen' });
  /** 当前这一份甜品的制作进度（只读） */
  readonly session: CookSession;
  private busy: 'stir' | 'bake' | null = null;
  private timers: number[] = [];
  private def: RecipeDef;

  constructor(
    private game: Game,
    private opts: KitchenOptions,
  ) {
    this.def = game.content.recipes.get(opts.recipe) ?? game.content.raw.recipes.recipes[0];
    this.session = newSession(this.def.id);
    // 构造时就渲染好：调用方可以直接把 el 挂到页面上
    this.render();
  }

  destroy(): void {
    this.timers.forEach((t) => window.clearTimeout(t));
  }

  mount(parent: HTMLElement): HTMLElement {
    parent.appendChild(this.el);
    return this.el;
  }

  private later(fn: () => void, ms: number): void {
    this.timers.push(window.setTimeout(fn, ms));
  }

  private add(id: string): void {
    if (!this.session.plate) {
      toast(`先拿一个${VESSEL_NAME[this.def.vessel]}吧～`, 'gentle');
      this.game.audio.gentle();
      return;
    }
    if (addIngredient(this.session, this.def, id)) {
      this.game.audio.pop();
      const ingredient = this.game.content.ingredients.get(id);
      if (ingredient) this.game.speakEn(ingredient.en);
    } else {
      // 配方里没有或多加了：温柔提示，不扣任何东西
      this.game.audio.gentle();
      const need = this.def.ingredients.find((i) => i.id === id);
      toast(need ? `${this.game.content.ingredients.get(id)?.zh ?? ''}已经够啦` : `这个配方里不用${this.game.content.ingredients.get(id)?.zh ?? '它'}哦`, 'gentle');
    }
    this.render();
  }

  private process(kind: 'stir' | 'bake'): void {
    if (this.busy) return;
    this.busy = kind;
    this.game.audio.sparkle();
    this.render();
    this.later(() => {
      if (kind === 'stir') this.session.stirred = true;
      else this.session.baked = true;
      this.busy = null;
      this.game.audio.fanfare();
      this.render();
    }, kind === 'stir' ? 1100 : 1700);
  }

  private stageArt(): HTMLElement {
    const s = this.session;
    const box = h('div', { class: `kitchen-stage${this.busy ? ` is-busy busy-${this.busy}` : ''}`, 'aria-hidden': 'true' });
    if (!s.plate) {
      box.innerHTML = `<div class="plate-hint"><svg viewBox="0 0 96 72" width="150" height="112"><ellipse cx="48" cy="40" rx="42" ry="24" fill="none" stroke="#F9A8D4" stroke-width="2.5" stroke-dasharray="6 5"/></svg><span>先拿一个${VESSEL_NAME[this.def.vessel]}吧</span></div>`;
    } else {
      const art = this.opts.originalArt ? null : s1DishProgress(this.game.base, this.def, s, 164);
      if (art && isFinished(s, this.def)) art.classList.add('s1-dish-finished');
      box.append(art ? withArtFallback(art, () => this.originalStageArt()) : this.originalStageArt());
    }
    return box;
  }

  private originalStageArt(): HTMLElement {
    const s = this.session;
    if (isFinished(s, this.def)) {
      const dish = h('div', { class: 'dish' });
      dish.innerHTML = renderFoodSVG(this.def, s.toppings, 180);
      return dish;
    }
    const pile = h('div', { class: 'pile' });
    const added = Object.entries(s.added).flatMap(([id, n]) => Array<string>(n).fill(id));
    for (const [i, id] of added.slice(0, PILE_SPOTS.length).entries()) {
      const ing = this.game.content.ingredients.get(id);
      if (!ing) continue;
      const [x, y] = PILE_SPOTS[i];
      pile.append(h('span', { class: 'pile-item', style: { left: `${x}px`, top: `${y}px` } }, this.ingredientArt(ing, 34)));
    }
    const vessel = h('div', { class: 'vessel' });
    vessel.innerHTML = `<svg viewBox="0 0 96 76" width="190" height="150">${VESSEL_SVG[this.def.vessel]}</svg>`;
    vessel.append(pile);
    return vessel;
  }

  private ingredientArt(ing: { id: string; en: string; zh: string }, size: number, topping = false): HTMLElement {
    return this.opts.originalArt
      ? svgSpan(renderIngredientSVG(ing.id, ing.en, ing.zh, size))
      : ingredientPicture(this.game.base, ing, size, topping);
  }

  private render(): void {
    const c = this.game.content;
    const def = this.def;
    const s = this.session;
    const stage = stageOf(s, def);
    const progress = progressOf(s, def);
    const stepList = [
      { label: `拿${VESSEL_NAME[def.vessel]}` },
      { label: '加材料' },
      ...def.process.map((p) => ({ label: p === 'stir' ? '搅拌均匀' : '放进烤箱' })),
      { label: '装饰' },
    ];
    const CIRCLED = ['①', '②', '③', '④', '⑤'];
    const doneProcess = (def.process.includes('stir') && s.stirred ? 1 : 0) + (def.process.includes('bake') && s.baked ? 1 : 0);
    const current = stage === 'plate' ? 0 : stage === 'ingredients' ? 1 : stage === 'process' ? 2 + doneProcess : stepList.length - 1;
    const pills = stepList.map((st, i) => h('span', { class: `step-pill${i < current ? ' done' : i === current ? ' active' : ''}` }, `${CIRCLED[i]} ${st.label}`));

    const isRequired = (id: string): boolean => this.opts.requiredToppings.includes(id);
    const placed = h(
      'div',
      { class: 'toppings-placed' },
      ...s.toppings.map((t, i) => {
        const ing = c.ingredients.get(t);
        return ing
          ? h(
              'button',
              {
                type: 'button',
                class: 'topping-chip',
                'aria-label': `拿走${ing.zh}`,
                onclick: () => {
                  removeTopping(s, i);
                  this.game.audio.click();
                  this.render();
                },
              },
              this.ingredientArt(ing, 28, true),
              ing.zh,
              ' ✕',
            )
          : null;
      }),
    );

    let actions: HTMLElement;
    if (stage === 'plate') {
      actions = h(
        'div',
        { class: 'kitchen-actions' },
        h(
          'button',
          {
            type: 'button',
            class: 'candy-btn btn-gold',
            onclick: () => {
              s.plate = true;
              this.game.audio.pop();
              this.render();
            },
          },
          `🍽️ 拿一个${VESSEL_NAME[def.vessel]}`,
        ),
      );
    } else if (stage === 'ingredients') {
      actions = h(
        'div',
        { class: 'kitchen-actions' },
        h('p', { class: 'muted' }, '按配方把材料点进盘子里。点错了不要紧，点下面的材料可以拿回来。'),
        h(
          'div',
          { class: 'added-list' },
          ...Object.entries(s.added).map(([id, n]) => {
            const ing = c.ingredients.get(id);
            return h(
              'button',
              {
                type: 'button',
                class: 'added-chip',
                'aria-label': `拿回一颗${ing?.zh ?? ''}`,
                onclick: () => {
                  undoIngredient(s, id);
                  this.game.audio.click();
                  this.render();
                },
              },
              ing && !this.opts.originalArt ? this.ingredientArt(ing, 20) : null,
              `${ing?.zh ?? id} ×${n} ✕`,
            );
          }),
        ),
      );
    } else if (stage === 'process') {
      actions = h(
        'div',
        { class: 'kitchen-actions' },
        h('p', { class: 'muted' }, '材料齐啦！接下来：'),
        h(
          'div',
          { class: 'row' },
          def.process.includes('stir') && !s.stirred
            ? h('button', { type: 'button', class: 'candy-btn btn-purple', disabled: !!this.busy, onclick: () => this.process('stir') }, '🥣 搅拌均匀')
            : null,
          def.process.includes('bake') && !s.baked
            ? h('button', { type: 'button', class: 'candy-btn btn-gold', disabled: !!this.busy, onclick: () => this.process('bake') }, '🔥 放进烤箱烤一烤')
            : null,
        ),
      );
    } else {
      const missing = this.opts.requiredToppings.filter((t) => !s.toppings.includes(t));
      actions = h(
        'div',
        { class: 'kitchen-actions' },
        missing.length ? h('p', { class: 'order-need' }, '客人还想要：', ...missing.map((t) => h('span', { class: 'target-chip' }, c.ingredients.get(t)?.zh ?? t))) : null,
        placed,
        h(
          'div',
          { class: 'toppings-grid' },
          ...c.raw.recipes.toppings.map((t) => {
            const ing = c.ingredients.get(t);
            return ing
              ? h(
                  'button',
                  {
                    type: 'button',
                    class: `ing-tile${isRequired(t) ? ' is-required' : ''}${s.toppings.includes(t) ? ' selected' : ''}`,
                    'aria-label': `加一点${ing.zh}${this.opts.requiredToppings.includes(t) ? '（客人想要）' : ''}`,
                    onclick: () => {
                      if (addTopping(s, t, 6)) this.game.audio.pop();
                      else toast('装饰太多会盖不住甜品哦～', 'gentle');
                      this.render();
                    },
                  },
                  this.ingredientArt(ing, 40, true),
                  h('span', { class: 'opt-name' }, ing.zh),
                  this.opts.requiredToppings.includes(t) ? h('span', { class: 'need-badge' }, '客人想要') : null,
                )
              : null;
          }),
        ),
        h(
          'div',
          { class: 'row' },
          h(
            'button',
            {
              type: 'button',
              class: 'candy-btn btn-mint',
              disabled: missing.length > 0,
              title: missing.length ? '先把客人想要的顶料加上吧' : '',
              onclick: () => {
                this.game.audio.fanfare();
                this.opts.onReady();
              },
            },
            missing.length ? '还差一点装饰…' : '🎉 做好啦，端出去！',
          ),
        ),
      );
    }

    mount(
      this.el,
      h(
        'div',
        { class: 'kitchen-top' },
        this.stageArt(),
        h(
          'div',
          { class: 'recipe-card' },
          h('div', { class: 'recipe-name' }, def.name, h('span', { class: 'muted' }, ` ${def.en}`)),
          h('div', { class: 'recipe-price' }, `售价 ${def.price} 星星币`),
          h(
            'ul',
            { class: 'recipe-ingredients' },
            ...def.ingredients.map((ing) => {
              const d = c.ingredients.get(ing.id);
              const have = s.added[ing.id] ?? 0;
              const remaining = Math.max(0, ing.count - have);
              return h('li', { class: remaining ? '' : 'done' }, d ? this.ingredientArt(d, 28) : null,
                h('span', null, h('span', { class: 'ingredient-name' }, d?.zh ?? ing.id), ' ', h('b', null, `${have}/${ing.count}`),
                  h('small', { class: 'recipe-count' }, remaining ? `还需 ${remaining} 份` : '已配齐')));
            }),
          ),
        ),
      ),
      h('div', { class: 'kitchen-steps' }, ...pills),
      h('div', { class: 'progress-track' }, h('div', { class: 'progress-fill', style: { width: `${Math.round(progress * 100)}%` } })),
      stage === 'plate' || stage === 'ingredients'
        ? h(
            'div',
            { class: 'ingredients-grid' },
            ...c.raw.recipes.ingredients.map((ing) =>
              h(
                'button',
                {
                  type: 'button',
                  class: 'ing-tile',
                  disabled: !s.plate,
                  'aria-label': `加入${ing.zh}（${ing.en}）`,
                  onclick: () => this.add(ing.id),
                },
                this.ingredientArt(ing, 44),
                h('span', { class: 'opt-name' }, ing.zh),
                h('span', { class: 'opt-sub' }, ing.en),
              ),
            ),
          )
        : null,
      actions,
    );
  }
}
