/**
 * 奖励报价、结算和等级曲线（docs/9 §8.1、§9.2）。数字全部取自规格里的表格和示例。
 */
import { describe, expect, it } from 'vitest';
import type { StepState } from '../../src/domain/tasks/challenge';
import { addCoins, rewardQuote, settleChallenge } from '../../src/domain/economy/rewards';
import { levelFromXP, xpForLevel } from '../../src/domain/progression/levels';
import { loadCatalog } from './helpers';

function step(status: StepState['status'], outcome: StepState['outcome'] = null): StepState {
  return { status, outcome, wrongAttempts: 0, hintLevel: 0, revealed: false, working: null, evidence: null };
}

const independent = () => step('solved', 'independent');
const hinted = () => step('solved', 'hinted');
const skipped = () => step('skipped');

describe('五档标准报价', () => {
  it.each([
    [1, 6, 2, 6, 5],
    [2, 9, 3, 9, 7],
    [3, 13, 4, 13, 10],
    [4, 18, 5, 18, 14],
    [5, 25, 7, 25, 19],
  ] as const)('D%i：基础 %i、加成 %i、小镇经验 %i、职业经验 %i', async (tier, base, bonus, townXP, professionXP) => {
    const catalog = await loadCatalog();
    const quote = rewardQuote(catalog, tier, 1, 'standard');
    expect(quote).toMatchObject({ baseCoins: base, independentBonus: bonus, townXP, professionXP, tier, policyVersion: catalog.economy.rewardPolicyVersion });
  });

  it('长度系数用整数比例计算，不会出现浮点误差', async () => {
    const catalog = await loadCatalog();
    // D5 × 1.6：25→40、7→11.2→11、25→40、19→30.4→30
    expect(rewardQuote(catalog, 5, 1.6, 'standard')).toMatchObject({ baseCoins: 40, independentBonus: 11, townXP: 40, professionXP: 30 });
    // D3 × 1.3：13→16.9→16、4→5.2→5、13→16、10→13
    expect(rewardQuote(catalog, 3, 1.3, 'standard')).toMatchObject({ baseCoins: 16, independentBonus: 5, townXP: 16, professionXP: 13 });
  });
});

describe('结算（只看每一步保存下来的结果）', () => {
  it('docs/9 §9.2 的例子：D3 两件服装，17 / 15 / 13', async () => {
    const { economy } = (await loadCatalog()).raw;
    const quote = rewardQuote(await loadCatalog(), 3, 1, 'standard');
    expect(settleChallenge(economy, [independent(), independent()], quote)).toEqual({ kind: 'independent', coins: 17, townXP: 13, professionXP: 10 });
    expect(settleChallenge(economy, [independent(), hinted()], quote)).toEqual({ kind: 'mixed', coins: 15, townXP: 13, professionXP: 10 });
    expect(settleChallenge(economy, [hinted(), hinted()], quote)).toEqual({ kind: 'hinted', coins: 13, townXP: 13, professionXP: 10 });
  });

  it('提示不扣基础工资：D1 独立 8、提示后 6', async () => {
    const { economy } = (await loadCatalog()).raw;
    const quote = rewardQuote(await loadCatalog(), 1, 1, 'standard');
    expect(settleChallenge(economy, [independent()], quote).coins).toBe(8);
    expect(settleChallenge(economy, [hinted()], quote).coins).toBe(6);
  });

  it('跳过全部学习目标、只完成生活交付：小额感谢，不给经验', async () => {
    const { economy } = (await loadCatalog()).raw;
    for (const tier of [1, 2, 3, 4, 5] as const) {
      const quote = rewardQuote(await loadCatalog(), tier, 1, 'standard');
      expect(settleChallenge(economy, [skipped(), skipped()], quote)).toEqual({ kind: 'lifeThanks', coins: 2, townXP: 0, professionXP: 0 });
    }
  });

  it('一部分解决、一部分跳过：按已解决的比例给', async () => {
    const { economy } = (await loadCatalog()).raw;
    const quote = rewardQuote(await loadCatalog(), 3, 1, 'standard');
    // 13 × 1/2 + 4 × 1/2 = 8；经验 6、职业经验 5
    expect(settleChallenge(economy, [independent(), skipped()], quote)).toEqual({ kind: 'partial', coins: 8, townXP: 6, professionXP: 5 });
  });

  it('故事里的委托由故事发奖励，委托自己不发钱', async () => {
    const { economy } = (await loadCatalog()).raw;
    const quote = rewardQuote(await loadCatalog(), 1, 1, 'story');
    expect(quote.owner).toBe('story');
    expect(settleChallenge(economy, [independent()], quote)).toEqual({ kind: 'independent', coins: 0, townXP: 0, professionXP: 0 });
  });
});

describe('钱包', () => {
  it('进账和扣款都是整数，余额不会变成负数', () => {
    const inventory = { coins: 25, stars: 0, ownedItems: [], ownedThemes: [], furniture: [], recipes: [] };
    expect(addCoins(inventory, 8).coins).toBe(33);
    expect(addCoins(inventory, 0).coins).toBe(25);
    expect(addCoins(inventory, 3, 1)).toMatchObject({ coins: 28, stars: 1 });
    expect(() => addCoins(inventory, -30)).toThrow('WALLET_NEGATIVE');
    expect(() => addCoins(inventory, 1.5)).toThrow('REWARD_NOT_INTEGER');
  });
});

describe('等级曲线', () => {
  const town = { max: 30, base: 40, step: 15 };

  it('升到下一级需要的经验：40 + 15 × (当前等级 − 1)', () => {
    expect(xpForLevel(town, 1)).toBe(40);
    expect(xpForLevel(town, 2)).toBe(55);
    expect(xpForLevel(town, 30)).toBe(40 + 15 * 29);
  });

  it('经验用总量推导等级', () => {
    expect(levelFromXP(0, town)).toMatchObject({ level: 1, xpToNext: 40 });
    expect(levelFromXP(39, town).level).toBe(1);
    expect(levelFromXP(40, town)).toMatchObject({ level: 2, xpToNext: 55 });
    expect(levelFromXP(95, town).level).toBe(3);
    expect(levelFromXP(1_000_000, town)).toMatchObject({ level: 30, xpToNext: null });
  });

  it('职业曲线：24 + 12 × (当前等级 − 1)，上限 10', () => {
    const profession = { max: 10, base: 24, step: 12 };
    expect(levelFromXP(0, profession)).toMatchObject({ level: 1, xpToNext: 24 });
    expect(levelFromXP(24, profession).level).toBe(2);
    expect(levelFromXP(24 + 36, profession).level).toBe(3);
    expect(levelFromXP(999_999, profession).level).toBe(10);
  });
});
