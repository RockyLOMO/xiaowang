/**
 * 甜品制作规则：拿盘子 → 加材料 → 搅拌 / 烘烤 → 装饰。
 * 基础食材免费且无限；搅拌和烘烤只是短动画，没有真实等待。
 */
import type { RecipeDef } from './types';

export interface CookSession {
  recipe: string;
  plate: boolean;
  added: Record<string, number>;
  stirred: boolean;
  baked: boolean;
  toppings: string[];
}

export interface CookOrder {
  recipe: string;
  toppings: string[];
}

export function newSession(recipe: string): CookSession {
  return { recipe, plate: false, added: {}, stirred: false, baked: false, toppings: [] };
}

/** 当前阶段：plate → ingredients → process → decorate → ready */
export function stageOf(s: CookSession, def: RecipeDef): 'plate' | 'ingredients' | 'process' | 'decorate' | 'ready' {
  if (!s.plate) return 'plate';
  if (!baseDone(s, def)) return 'ingredients';
  if ((def.process.includes('stir') && !s.stirred) || (def.process.includes('bake') && !s.baked)) return 'process';
  return 'decorate';
}

export function baseDone(s: CookSession, def: RecipeDef): boolean {
  return def.ingredients.every((ing) => (s.added[ing.id] ?? 0) >= ing.count);
}

/** 返回 true 表示这份材料确实还需要；多余的会被忽略 */
export function addIngredient(s: CookSession, def: RecipeDef, id: string): boolean {
  const need = def.ingredients.find((i) => i.id === id);
  if (!need || !s.plate) return false;
  const have = s.added[id] ?? 0;
  if (have >= need.count) return false;
  s.added[id] = have + 1;
  return true;
}

/** 撤回一份已加的材料（支持撤回） */
export function undoIngredient(s: CookSession, id: string): boolean {
  const have = s.added[id] ?? 0;
  if (have <= 0) return false;
  if (have === 1) delete s.added[id];
  else s.added[id] = have - 1;
  return true;
}

export function addTopping(s: CookSession, id: string, max = 8): boolean {
  if (s.toppings.length >= max) return false;
  s.toppings.push(id);
  return true;
}

export function removeTopping(s: CookSession, index: number): void {
  s.toppings.splice(index, 1);
}

/** 进度 0–1，用于进度条 */
export function progressOf(s: CookSession, def: RecipeDef): number {
  const total = 1 + def.ingredients.reduce((n, i) => n + i.count, 0) + def.process.length + 1;
  const done =
    (s.plate ? 1 : 0) +
    def.ingredients.reduce((n, i) => n + Math.min(s.added[i.id] ?? 0, i.count), 0) +
    (def.process.includes('stir') && s.stirred ? 1 : 0) +
    (def.process.includes('bake') && s.baked ? 1 : 0) +
    (stageOf(s, def) === 'decorate' ? 1 : 0);
  return Math.min(1, done / total);
}

/** 甜品是否已经完成，可以上菜 */
export function isFinished(s: CookSession, def: RecipeDef): boolean {
  return s.plate && baseDone(s, def) && (!def.process.includes('stir') || s.stirred) && (!def.process.includes('bake') || s.baked);
}

export interface CookCheck {
  ok: boolean;
  problems: string[];
}

/** 对照订单检查：配方是否正确、要求的顶料是否都加了 */
export function evaluate(s: CookSession, def: RecipeDef, order?: CookOrder): CookCheck {
  const problems: string[] = [];
  if (!isFinished(s, def)) problems.push('还没做完哦');
  if (order) {
    if (order.recipe !== s.recipe) problems.push('配方不对');
    for (const t of order.toppings ?? []) if (!s.toppings.includes(t)) problems.push(`还缺 ${t}`);
  }
  return { ok: problems.length === 0, problems };
}
