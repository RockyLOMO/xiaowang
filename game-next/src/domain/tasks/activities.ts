/**
 * 通用活动的规则（docs/9 §11.4）。每个活动只有一份规则，Phaser 适配层和 DOM 可访问面板都走它。
 * 这里只做「一个动作合不合法、做完了没有」的判定；正确答案来自冻结的目标快照，
 * 界面上报的只有孩子实际做的事。
 */
import type { CountObjectsGoal, ListenSelectGoal } from './challenge';

// ───────────────────────── 数物 ─────────────────────────

/** 数物的临时操作状态：每个盘子每种东西各放了几个 */
export interface CountWorking {
  counts: Record<string, number>;
}

export function countKey(tray: string, item: string): string {
  return `${tray}/${item}`;
}

/** 从目标生成初始现场：预置的数量先摆好 */
export function initialCountWorking(goal: CountObjectsGoal): CountWorking {
  const counts: Record<string, number> = {};
  for (const pre of goal.prePlaced) counts[countKey(pre.tray, pre.item)] = pre.count;
  return { counts };
}

/** 把存档里读回来的临时状态整理成合法形状；形状不对就当初始现场 */
export function normalizeCountWorking(goal: CountObjectsGoal, raw: unknown): CountWorking {
  const initial = initialCountWorking(goal);
  if (typeof raw !== 'object' || raw === null) return initial;
  const source = (raw as { counts?: unknown }).counts;
  if (typeof source !== 'object' || source === null) return initial;
  const counts: Record<string, number> = {};
  for (const target of goal.targets) {
    const key = countKey(target.tray, target.item);
    const value = (source as Record<string, unknown>)[key];
    // 已经放了的不能超过盘子容量
    if (typeof value === 'number' && Number.isInteger(value) && value >= 0) counts[key] = Math.min(value, trayCapacity(goal, target.tray));
  }
  return { counts };
}

function trayCapacity(goal: CountObjectsGoal, tray: string): number {
  return goal.trays.find((entry) => entry.id === tray)?.capacity ?? 0;
}

/** 盘子里现在一共有几个 */
export function trayTotal(working: CountWorking, tray: string): number {
  let total = 0;
  for (const [key, value] of Object.entries(working.counts)) {
    if (key.startsWith(`${tray}/`)) total += value;
  }
  return total;
}

/** 一种动作合不合法的原因 */
export type CountReject = 'NO_TRAY' | 'NOT_AN_INGREDIENT' | 'FULL' | 'EMPTY';

/**
 * 往盘子里放一个，或从盘子里拿走一个。返回新的状态；动作不合法时返回原因，状态不变。
 * 只能放这份订单里用到的东西，而且不能超过盘子容量。
 */
export function applyCountInput(
  goal: CountObjectsGoal,
  working: CountWorking,
  input: { type: 'add' | 'remove'; tray: string; item: string },
): { working: CountWorking; changed: boolean; reject?: CountReject } {
  const key = countKey(input.tray, input.item);
  if (!goal.trays.some((tray) => tray.id === input.tray)) return { working, changed: false, reject: 'NO_TRAY' };
  const known = goal.targets.some((target) => target.tray === input.tray && target.item === input.item);
  if (!known) return { working, changed: false, reject: 'NOT_AN_INGREDIENT' };
  const current = working.counts[key] ?? 0;
  if (input.type === 'add') {
    if (trayTotal(working, input.tray) >= trayCapacity(goal, input.tray)) return { working, changed: false, reject: 'FULL' };
    return { working: { counts: { ...working.counts, [key]: current + 1 } }, changed: true };
  }
  if (current <= 0) return { working, changed: false, reject: 'EMPTY' };
  const counts = { ...working.counts };
  if (current === 1) delete counts[key];
  else counts[key] = current - 1;
  return { working: { counts }, changed: true };
}

/** 盘子里的东西和目标完全一致（每个目标数量都对，也没有多放别的东西） */
export function countMatches(goal: CountObjectsGoal, working: CountWorking): boolean {
  let expected = 0;
  for (const target of goal.targets) {
    if ((working.counts[countKey(target.tray, target.item)] ?? 0) !== target.count) return false;
    expected += target.count;
  }
  let actual = 0;
  for (const value of Object.values(working.counts)) actual += value;
  return actual === expected;
}

// ───────────────────────── 听选 ─────────────────────────

/** 选了候选里的一件：对不对由冻结的目标说了算 */
export function listenChoice(goal: ListenSelectGoal, candidateId: string): { considered: boolean; correct: boolean } {
  if (!goal.candidates.includes(candidateId)) return { considered: false, correct: false };
  return { considered: true, correct: goal.correct.includes(candidateId) };
}

/** 提示等级 3 及以上是实质提示（看到中文意思、示范、一起做），之后做对只能算 hinted；1、2 级不算 */
export const SUBSTANTIVE_HINT_LEVEL = 3;
export const MAX_HINT_LEVEL = 5;
