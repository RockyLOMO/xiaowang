/**
 * 奖励报价和结算（docs/9 §9.2）。金额全部是整数。
 */
import type { ContentCatalog } from '../content/catalog';
import type { EconomyFile } from '../content/types';
import type { Tier } from '../model/base';
import type { Inventory } from '../model/state';
import type { RewardQuote, Settlement, StepState } from '../tasks/challenge';

/**
 * 接单时的报价：按档位取标准值，再乘长度系数后向下取整。
 * 长度系数用整数比例计算（1.3 按 13/10），避免 25 × 1.6 这类浮点误差把 40 算成 39。
 */
export function rewardQuote(catalog: ContentCatalog, tier: Tier, lengthFactor: number, owner: RewardQuote['owner']): RewardQuote {
  const row = catalog.economy.tiers[tier - 1];
  const numerator = Math.round(lengthFactor * 100);
  const scale = (amount: number): number => Math.floor((amount * numerator) / 100);
  return {
    policyVersion: catalog.economy.rewardPolicyVersion,
    tier,
    lengthFactor,
    baseCoins: scale(row.baseCoins),
    independentBonus: scale(row.independentBonus),
    townXP: scale(row.townXP),
    professionXP: scale(row.professionXP),
    owner,
  };
}

/** 界面上显示的币数区间：基础工资到基础加工钱 */
export function quoteRange(quote: RewardQuote): { min: number; max: number } {
  if (quote.owner === 'story') return { min: 0, max: 0 };
  return { min: quote.baseCoins, max: quote.baseCoins + quote.independentBonus };
}

/**
 * 结算一份完成的委托。只看每一步保存下来的结果，不看界面传来的任何结论。
 * - 全部独立完成：基础工资 + 全部加成；
 * - 完成但有一部分用了提示：基础工资 + 按独立步骤比例的加成；
 * - 全部跳过、只完成了生活交付：小额生活感谢，不给经验；
 * - 一部分解决、一部分跳过：按已解决步骤的比例给基础工资和加成（规格的伪代码没有写到这种情况，
 *   这里按「学了多少给多少」处理，比「只要跳过一步就只给感谢」更贴近「提示不扣基础工资」的本意）。
 */
export function settleChallenge(economy: EconomyFile, steps: readonly StepState[], quote: RewardQuote): Settlement {
  if (quote.owner === 'story') {
    // 奖励由所属故事发，委托自己不发钱；结果类型照常记录，给界面做庆祝动画用
    const kind = settlementKind(steps);
    return { kind, coins: 0, townXP: 0, professionXP: 0 };
  }
  const total = steps.length;
  if (total === 0) return { kind: 'lifeThanks', coins: 0, townXP: 0, professionXP: 0 };
  const solved = steps.filter((step) => step.status === 'solved').length;
  const independent = steps.filter((step) => step.status === 'solved' && step.outcome === 'independent').length;
  if (solved === total) {
    const bonus = Math.floor((quote.independentBonus * independent) / total);
    return { kind: settlementKind(steps), coins: quote.baseCoins + bonus, townXP: quote.townXP, professionXP: quote.professionXP };
  }
  if (solved === 0) {
    return { kind: 'lifeThanks', coins: Math.min(economy.lifeThanksCoins, quote.baseCoins), townXP: 0, professionXP: 0 };
  }
  return {
    kind: 'partial',
    coins: Math.floor((quote.baseCoins * solved) / total) + Math.floor((quote.independentBonus * independent) / total),
    townXP: Math.floor((quote.townXP * solved) / total),
    professionXP: Math.floor((quote.professionXP * solved) / total),
  };
}

function settlementKind(steps: readonly StepState[]): Settlement['kind'] {
  const solved = steps.filter((step) => step.status === 'solved');
  if (solved.length !== steps.length) return solved.length === 0 ? 'lifeThanks' : 'partial';
  const independent = solved.filter((step) => step.outcome === 'independent').length;
  if (independent === steps.length) return 'independent';
  return independent === 0 ? 'hinted' : 'mixed';
}

/** 钱包进账。余额永远不可能是负数：任何会让它变负的入账都视为程序错误。 */
export function addCoins(inventory: Inventory, coins: number, stars = 0): Inventory {
  if (!Number.isInteger(coins) || !Number.isInteger(stars)) throw new Error(`REWARD_NOT_INTEGER:${coins}/${stars}`);
  const next = inventory.coins + coins;
  const nextStars = inventory.stars + stars;
  if (next < 0 || nextStars < 0) throw new Error('WALLET_NEGATIVE');
  if (next === inventory.coins && nextStars === inventory.stars) return inventory;
  return { ...inventory, coins: next, stars: nextStars };
}
