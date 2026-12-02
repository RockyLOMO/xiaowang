/**
 * 预览用的厨房驱动：把 S1 的厨房画面（KitchenS1View）接到 core/cooking.ts 的原函数上。
 *
 * 这是 R1-A 画面预览专用的临时文件。它做的事和原版 activities/kitchen.ts 的 add / process / 拿回 / 顶料一模一样
 * （同样的规则函数、同样的时长、同样的提示文字），只是多了一层「把新的制作进度画出来」。
 * R1-B 会把 S1 的画面并回 Kitchen 自己身上，到时候这个文件删掉。
 *
 * 没有 S1 图层的食谱：原样的原版厨房（Kitchen）挂在柜身里，一份都不少——素材补齐一种换一种。
 */
import type { Game } from '../game';
import type { RecipeDef } from '../core/types';
import { addIngredient, addTopping, newSession, removeTopping, undoIngredient, type CookSession } from '../core/cooking';
import { h } from '../ui/dom';
import { toast } from '../ui/feedback';
import { Kitchen } from '../activities/kitchen';
import { s1RecipeArt } from '../renderers/s1/assets';
import { Timers } from '../renderers/s1/motion';
import { KitchenS1View, type IngredientInfo, type KitchenS1Handlers, type S1SceneDeps } from '../scenes/bakeryS1/kitchenS1';
import type { BakeryStageS1 } from '../scenes/bakeryS1/stageS1';

/** 和原版 Kitchen 一样的工序时长：搅拌 1.1 秒、烘烤 1.7 秒 */
const PROCESS_MS = { stir: 1100, bake: 1700 } as const;

export class PreviewKitchen {
  readonly session: CookSession;
  private busy: 'stir' | 'bake' | null = null;
  private readonly timers = new Timers();
  private readonly view: KitchenS1View | null = null;
  private readonly legacy: Kitchen | null = null;

  constructor(
    private readonly game: Game,
    deps: S1SceneDeps,
    stage: BakeryStageS1,
    private readonly def: RecipeDef,
    required: readonly string[],
    ingredients: readonly IngredientInfo[],
    toppingIds: readonly string[],
    onReady: () => void,
    position: { index: number; total: number } | null = null,
  ) {
    this.session = newSession(def.id);
    if (s1RecipeArt(def.id)) {
      this.view = new KitchenS1View(deps, stage.vesselSize(), def, required, ingredients, toppingIds, stage.cookSlots(), this.handlers(onReady), position);
      this.render();
      return;
    }
    const host = stage.setBench([h('p', { class: 's1-fallback-note' }, `「${def.name}」还没有 S1 的图层：这一份暂时用原版的厨房画面，规则一样不少。`), h('div', { class: 's1-legacy-kitchen' })]);
    stage.setVessel(null);
    stage.hideTools();
    this.legacy = new Kitchen(game, { recipe: def.id, requiredToppings: [...required], originalArt: true, onReady });
    (host.querySelector('.s1-legacy-kitchen') as HTMLElement).appendChild(this.legacy.el);
  }

  /** 台面上东西的大小变了（窄屏 / 宽屏切换） */
  resize(stage: BakeryStageS1): void {
    this.view?.setVesselSize(stage.vesselSize());
  }

  /** 从别的页签回来：柜身被重画过，把这一份（连同已经加的材料）重新接上去 */
  remount(stage: BakeryStageS1): void {
    if (this.view) {
      stage.cookSlots();
      this.resize(stage);
      this.render();
      return;
    }
    const host = stage.setBench([h('p', { class: 's1-fallback-note' }, `「${this.def.name}」还没有 S1 的图层：这一份暂时用原版的厨房画面，规则一样不少。`), h('div', { class: 's1-legacy-kitchen' })]);
    stage.setVessel(null);
    stage.hideTools();
    (host.querySelector('.s1-legacy-kitchen') as HTMLElement).appendChild(this.legacy!.el);
  }

  render(): void {
    this.view?.render({ session: this.session, busy: this.busy });
  }

  destroy(): void {
    this.timers.clear();
    this.view?.destroy();
    this.legacy?.destroy();
  }

  /** 和 kitchen.ts 的 add / process / 拿回 / 顶料逐句对应 */
  private handlers(onReady: () => void): KitchenS1Handlers {
    const game = this.game;
    const def = this.def;
    const s = this.session;
    return {
      takePlate: () => {
        s.plate = true;
        game.audio.pop();
        this.render();
      },
      add: (id) => {
        if (!s.plate) {
          toast(`先拿一个${VESSEL[def.vessel]}吧～`, 'gentle');
          game.audio.gentle();
          return;
        }
        if (addIngredient(s, def, id)) {
          game.audio.pop();
          const ingredient = game.content.ingredients.get(id);
          if (ingredient) game.speakEn(ingredient.en);
        } else {
          // 配方里没有或多加了：温柔提示，不扣任何东西
          game.audio.gentle();
          const need = def.ingredients.find((i) => i.id === id);
          const ing = game.content.ingredients.get(id);
          toast(need ? `${ing?.zh ?? ''}已经够啦` : `这个配方里不用${ing?.zh ?? '它'}哦`, 'gentle');
        }
        this.render();
      },
      undo: (id) => {
        undoIngredient(s, id);
        game.audio.click();
        this.render();
      },
      process: (kind) => {
        if (this.busy) return;
        this.busy = kind;
        game.audio.sparkle();
        this.render();
        this.timers.later(
          () => {
            if (kind === 'stir') s.stirred = true;
            else s.baked = true;
            this.busy = null;
            game.audio.fanfare();
            this.render();
          },
          PROCESS_MS[kind],
        );
      },
      addTopping: (id) => {
        if (addTopping(s, id, 6)) game.audio.pop();
        else toast('装饰太多会盖不住甜品哦～', 'gentle');
        this.render();
      },
      removeTopping: (index) => {
        removeTopping(s, index);
        game.audio.click();
        this.render();
      },
      finish: () => {
        game.audio.fanfare();
        onReady();
      },
    };
  }
}

const VESSEL: Record<RecipeDef['vessel'], string> = { plate: '盘子', cup: '杯子', glass: '玻璃杯' };
