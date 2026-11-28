/**
 * 数学任务模板：生成、校验、提示数据。
 * 生成器保证：数值在范围内、减法非负、平均分能整除、找零可用 1/5/10/20/50 元组合出来、
 * 图形演示里的数量与题目一致。全部为整数运算，不出现浮点误差。
 */
import type { MathTemplateId, MathTask, MathTopic } from './types';
import type { Rng } from './rng';

export const DENOMINATIONS = [1, 5, 10, 20, 50] as const;
const MAX_ANSWER = 99;

export interface MathContext {
  /** 订单里的商品名（用于把题目和真实订单对上） */
  names?: string[];
  /** 订单里的单价 */
  prices?: number[];
  /** 订单数量（乘法题） */
  qty?: number;
}

export function clampLevel(level: number): number {
  return Math.max(0, Math.min(2, Math.trunc(level) || 0));
}

/** 给定面额能否恰好凑出 amount（完全背包可行性） */
export function canMakeAmount(amount: number): boolean {
  if (!Number.isInteger(amount) || amount < 0) return false;
  const reach = new Array<boolean>(amount + 1).fill(false);
  reach[0] = true;
  for (let s = 1; s <= amount; s++) {
    for (const d of DENOMINATIONS) {
      if (d <= s && reach[s - d]) {
        reach[s] = true;
        break;
      }
    }
  }
  return reach[amount];
}

const TOPIC_OF: Record<MathTemplateId, MathTopic> = {
  add20: 'add',
  change: 'sub',
  mul: 'mul',
  share: 'div',
  count: 'count',
  add100: 'add',
};
const LABEL_OF: Record<MathTemplateId, string> = {
  add20: '20 以内进位加法（凑十法）',
  change: '人民币找零',
  mul: '表内乘法',
  share: '平均分',
  count: '20 以内数一数',
  add100: '百以内加法',
};

/** 模板的中文知识点名称（报告里用） */
export function mathLabel(templateId: string): string {
  return LABEL_OF[templateId as MathTemplateId] ?? templateId;
}

function totalLabel(a: string, b: string, p1: number, p2: number): string {
  return `${a} ${p1} 元，${b} ${p2} 元，一共需要多少元？`;
}

function pickPair(
  rng: Rng,
  prices: number[] | undefined,
  range: [number, number, number, number],
  ok: (a: number, b: number) => boolean,
): [number, number] {
  const [aMin, aMax, bMin, bMax] = range;
  if (prices && prices.length >= 2 && ok(prices[0], prices[1])) return [prices[0], prices[1]];
  for (let i = 0; i < 200; i++) {
    const a = rng.int(aMin, aMax);
    const b = rng.int(bMin, bMax);
    if (ok(a, b)) return [a, b];
  }
  throw new Error('MATH_GEN_NO_PAIR');
}

function genAdd20(rng: Rng, level: number, ctx: MathContext): MathTask {
  const hi = [15, 18, 20][level];
  const [p1, p2] = pickPair(rng, ctx.prices, [5, 9, 5, 9], (a, b) => a + b > 10 && a + b <= hi);
  const a = Math.max(p1, p2);
  const b = Math.min(p1, p2);
  const need = 10 - a;
  const rem = b - need;
  const names = ctx.names ?? [];
  const n1 = names[0] ?? '草莓蛋糕';
  const n2 = names[1] ?? '珍珠奶茶';
  const question = `${n1} ${p1} 元 + ${n2} ${p2} 元，一共需要多少元？`;
  return {
    templateId: 'add20',
    level,
    topic: 'add',
    label: LABEL_OF.add20,
    question,
    speech: `${n1}${p1}元，${n2}${p2}元，一共多少钱呢？`,
    answer: p1 + p2,
    answerLabel: '一共需要',
    input: ['money', 'keypad'],
    hint: { kind: 'make10', a, b, need, rem },
  };
}

function genChange(rng: Rng, level: number, ctx: MathContext): MathTask {
  const [lo, hi] = [
    [4, 9],
    [11, 18],
    [21, 45],
  ][level];
  const paidFor = (t: number): number => (t <= 9 ? 10 : t <= 19 ? 20 : t <= 49 ? 50 : 0);
  const ctxTotal = ctx.prices?.reduce((s, p) => s + p, 0) ?? 0;
  const useCtx = !!ctx.prices?.length && ctxTotal >= lo && ctxTotal <= hi && paidFor(ctxTotal) > 0;
  const total = useCtx ? ctxTotal : rng.int(lo, hi);
  const paid = paidFor(total);
  const change = paid - total;
  const names = ctx.names ?? [];
  const prices = ctx.prices ?? [];
  const multi = useCtx && names.length === prices.length && prices.length > 1;
  const what = multi
    ? names.map((n, i) => `${n} ${prices[i]} 元`).join(' + ')
    : `${useCtx ? names[0] ?? '甜品' : '甜品'} ${total} 元`;
  const question = `${what}，客人付了 ${paid} 元，应该找零多少元？`;
  return {
    templateId: 'change',
    level,
    topic: 'sub',
    label: LABEL_OF.change,
    question,
    speech: `一共${total}元，客人付了${paid}元，应该找零多少呢？`,
    answer: change,
    answerLabel: '应该找零',
    input: ['money', 'keypad'],
    hint: { kind: 'change', paid, total, change },
  };
}

function genMul(rng: Rng, level: number, ctx: MathContext): MathTask {
  const [qmin, qmax, umax] = [
    [2, 3, 4],
    [2, 5, 6],
    [2, 9, 9],
  ][level];
  const fromOrder = ctx.prices?.[0] ?? 0;
  const unit = fromOrder >= 2 && fromOrder <= umax ? fromOrder : rng.int(2, umax);
  const qty = ctx.qty && ctx.qty >= qmin && ctx.qty <= qmax ? ctx.qty : rng.int(qmin, qmax);
  const name = ctx.names?.[0] ?? '马卡龙';
  return {
    templateId: 'mul',
    level,
    topic: 'mul',
    label: LABEL_OF.mul,
    question: `${qty} 份${name}，每份 ${unit} 元，一共需要多少元？`,
    speech: `${qty}份${name}，每份${unit}元，一共多少钱呢？`,
    answer: qty * unit,
    answerLabel: '一共需要',
    input: ['money', 'keypad'],
    hint: { kind: 'mul', qty, unit },
  };
}

function genShare(rng: Rng, level: number): MathTask {
  const [kmin, kmax, qmin, qmax] = [
    [2, 3, 1, 3],
    [2, 4, 2, 5],
    [3, 6, 3, 9],
  ][level];
  const groups = rng.int(kmin, kmax);
  const each = rng.int(qmin, qmax);
  const total = groups * each;
  return {
    templateId: 'share',
    level,
    topic: 'div',
    label: LABEL_OF.share,
    question: `把 ${total} 颗糖果平均分给 ${groups} 只小猫，每只小猫分到几颗？`,
    speech: `${total}颗糖果，平均分给${groups}只小猫，每只分到几颗呢？`,
    answer: each,
    answerLabel: '每只分到',
    input: ['keypad'],
    hint: { kind: 'share', total, groups, each },
  };
}

function genCount(rng: Rng, level: number): MathTask {
  const hi = [12, 15, 18][level];
  const have = rng.int(5, 9);
  const need = rng.int(Math.max(have + 3, 11), hi);
  const add = need - have;
  const question = `盘子里已经有 ${have} 颗草莓，做蛋糕需要 ${need} 颗，还要再放几颗？`;
  return {
    templateId: 'count',
    level,
    topic: 'count',
    label: LABEL_OF.count,
    question,
    speech: `盘子里有${have}颗草莓，一共需要${need}颗，还要再放几颗呢？`,
    answer: add,
    answerLabel: '还要再放',
    input: ['objects', 'keypad'],
    hint: { kind: 'count', have, need, add },
  };
}

function genAdd100(rng: Rng, level: number, ctx: MathContext): MathTask {
  const noCarry = level === 0;
  const ok = (a: number, b: number) =>
    a >= 10 && b >= 10 && a <= 49 && b <= 49 && a + b <= 98 && (!noCarry || (a % 10) + (b % 10) < 10);
  const [p1, p2] = pickPair(rng, ctx.prices, [10, 49, 10, 49], ok);
  const names = ctx.names ?? [];
  const n1 = names[0] ?? '发卡';
  const n2 = names[1] ?? '手链';
  const question = totalLabel(n1, n2, p1, p2);
  return {
    templateId: 'add100',
    level,
    topic: 'add',
    label: LABEL_OF.add100,
    question,
    speech: `${n1}${p1}元，${n2}${p2}元，一共多少钱呢？`,
    answer: p1 + p2,
    answerLabel: '一共需要',
    input: ['money', 'keypad'],
    hint: { kind: 'add100', a: p1, b: p2 },
  };
}

/** 生成一道题；level 会被限制在 0–2 */
export function generateMathTask(templateId: MathTemplateId, rng: Rng, level: number, ctx: MathContext = {}): MathTask {
  const lv = clampLevel(level);
  switch (templateId) {
    case 'add20':
      return genAdd20(rng, lv, ctx);
    case 'change':
      return genChange(rng, lv, ctx);
    case 'mul':
      return genMul(rng, lv, ctx);
    case 'share':
      return genShare(rng, lv);
    case 'count':
      return genCount(rng, lv);
    case 'add100':
      return genAdd100(rng, lv, ctx);
  }
}

/** 校验一道题是否合法；返回问题列表（空数组表示合法） */
export function validateMathTask(task: MathTask): string[] {
  const errors: string[] = [];
  const bad = (m: string) => errors.push(m);
  const { answer, hint } = task;
  if (!Number.isInteger(answer) || answer < 0) bad('答案必须是非负整数');
  if (answer > MAX_ANSWER) bad('答案超出范围');
  if (!Number.isInteger(task.level) || task.level < 0 || task.level > 2) bad('难度档无效');
  if (TOPIC_OF[task.templateId] !== task.topic) bad('知识点与模板不符');
  if (task.input.includes('money') && !canMakeAmount(answer)) bad('面额无法凑出答案');

  switch (hint.kind) {
    case 'make10': {
      const { a, b, need, rem } = hint;
      if (a + b !== answer || need !== 10 - a || rem !== b - need) bad('凑十法数据不一致');
      if (!(a < 10 && b < 10 && a + b > 10 && a + b <= 20 && rem >= 1)) bad('凑十法数据超出范围');
      if (task.level === 0 && a + b > 15) bad('难度 0 的和过大');
      if (task.level === 1 && a + b > 18) bad('难度 1 的和过大');
      break;
    }
    case 'change': {
      const { paid, total, change } = hint;
      if (paid - total !== change || change !== answer) bad('找零数据不一致');
      if (change <= 0) bad('找零必须大于 0');
      if (!(DENOMINATIONS as readonly number[]).includes(paid)) bad('付的钱不是可用面额');
      if (!canMakeAmount(total)) bad('商品总价无法用面额凑出');
      const [lo, hi] = [
        [4, 9],
        [11, 18],
        [21, 45],
      ][task.level];
      if (total < lo || total > hi) bad('找零总价超出难度范围');
      break;
    }
    case 'mul': {
      const { qty, unit } = hint;
      if (qty * unit !== answer) bad('乘法数据不一致');
      if (qty < 2 || unit < 2 || unit > 9 || answer > 81) bad('乘法数据超出范围');
      if (task.level === 0 && (qty > 3 || unit > 4)) bad('难度 0 的乘法过大');
      if (task.level === 1 && (qty > 5 || unit > 6)) bad('难度 1 的乘法过大');
      break;
    }
    case 'share': {
      const { total, groups, each } = hint;
      if (total % groups !== 0 || total / groups !== each || each !== answer) bad('平均分数据不一致');
      if (groups < 2 || each < 1 || each > 9 || total > 54) bad('平均分数据超出范围');
      break;
    }
    case 'count': {
      const { have, need, add } = hint;
      if (have + add !== need || add !== answer) bad('数一数数据不一致');
      if (have < 1 || need > 20 || add < 1) bad('数一数数据超出范围');
      if (task.level === 0 && need > 12) bad('难度 0 的数量过大');
      if (task.level === 1 && need > 15) bad('难度 1 的数量过大');
      break;
    }
    case 'add100': {
      const { a, b } = hint;
      if (a + b !== answer || a < 10 || b < 10 || answer > 100) bad('百以内加法数据不一致');
      if (task.level === 0 && (a % 10) + (b % 10) >= 10) bad('难度 0 不应出现进位');
      break;
    }
  }
  return errors;
}
