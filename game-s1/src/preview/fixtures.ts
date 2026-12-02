/**
 * 预览用的示例订单。
 *
 * captured 的每一份（fixtures.json）都是原版 game/（main @ 406c019 的基线构建）在固定随机种子下实际跑出来的：
 * `npm run s1:capture -- original` 用 tests/e2e/helpers.ts 里孩子实际会走的操作走一遍，把看到的订单记下来，
 * 直接写进 fixtures.json（不要手改它；重新采集就重新生成）。字段和原版 bakery.ts 的 Order 一致。
 * 这样原版和 S1 预览比的是同一份订单：同一个客人、同一种甜品、同样的数量和星级、同样的收银题。
 *
 * story 种子 18 = 新手故事里米米兔的第一份草莓蛋糕；散客种子 5 = 蜂蜜小熊的一份草莓蛋糕
 * （散客特意挑了小熊：R1-A 只给兔兔和小熊画了 S1 的角色，别的居民先用原版头像）。
 *
 * 另外拼了一份 birthday：不是跑出来的，是按 quests.json 里 story_bunny_birthday（兔兔的生日派对）的 cook 步骤拼的，
 * 用来展示「客人指定的顶料」的样子；原版那边没有它的对照截图。
 */
import capturedJson from './fixtures.json';
import type { S1Order } from '../scenes/bakeryS1/stageS1';

export interface PreviewOrder extends S1Order {
  /** 给人看的名字 */
  title: string;
  /** captured = 从原版实际跑出来的；constructed = 按任务模板拼的 */
  origin: 'captured' | 'constructed';
  /** captured 时的随机种子和场景 */
  seed?: number;
  scenario?: 'story' | 'walkin';
}

export interface PreviewFixtures {
  source: string;
  orders: Record<string, PreviewOrder>;
}

/** 按 story_bunny_birthday 的 cook 步骤拼的：一份草莓蛋糕，客人要加草莓和蜡烛 */
const BIRTHDAY: PreviewOrder = {
  title: '兔兔的生日派对（拼的示例）',
  origin: 'constructed',
  id: 'birthday_example',
  source: 'quest',
  questId: 'story_bunny_birthday',
  npc: 'mimi',
  items: [{ recipe: 'cake', toppings: ['strawberry', 'candle'], qty: 1 }],
  payOptional: true,
  line: '一份草莓蛋糕（加草莓、蜡烛），可以帮我做吗？',
  tier: 2,
};

// JSON 自己不带类型：这里按 PreviewOrder 认（采集脚本写出来的字段就是这些）
const captured = capturedJson as { source: string; orders: Record<string, PreviewOrder> };

export const DEFAULT_FIXTURES: PreviewFixtures = {
  source: captured.source,
  orders: { ...captured.orders, birthday: BIRTHDAY },
};

/** 外面（截图脚本）可以用 window.__S1_FIXTURES__ 给一批订单（采集到的那些）；同名的覆盖自带的，其余（拼出来的生日订单）留着 */
export function loadFixtures(): PreviewFixtures {
  const injected = (window as unknown as { __S1_FIXTURES__?: PreviewFixtures }).__S1_FIXTURES__;
  if (!injected || !injected.orders || !Object.keys(injected.orders).length) return DEFAULT_FIXTURES;
  return { source: injected.source ?? DEFAULT_FIXTURES.source, orders: { ...DEFAULT_FIXTURES.orders, ...injected.orders } };
}
