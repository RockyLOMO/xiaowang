/**
 * 关键画面的规则（src/shared/prototypeState.ts）：订单匹配、放错、撤销、结算、下一份。
 * 只测真正会出错的地方——数量算错、重复发币、状态卡死；不追求覆盖率数字。
 */
import { describe, expect, it } from 'vitest';
import { DEMO_ORDERS } from '../../src/shared/fixtures.ts';
import {
  FOODS,
  SERVE_REWARD,
  WRONG_HINT_AFTER,
  addIngredient,
  canServe,
  canUndo,
  countIn,
  createInitialState,
  createStore,
  missing,
  nextNeeded,
  nextOrder,
  serve,
  undo,
  type FoodId,
  type SceneState,
} from '../../src/shared/prototypeState.ts';

const start = (): SceneState => createInitialState(DEMO_ORDERS);
/** 依次放几样食材，返回最后的状态（只用于「都是订单要的」这种情况） */
const feed = (state: SceneState, ...foods: FoodId[]): SceneState => foods.reduce((current, food) => addIngredient(current, food).state, state);
/** 第一份订单「莓莓小蛋糕」：草莓 ×2、蓝莓 ×1、奶油 ×1 */
const FIRST_ORDER: FoodId[] = ['strawberry', 'strawberry', 'blueberry', 'cream'];

describe('一开始', () => {
  it('金币 0、碗是空的、还在做、兔兔期待着，订单是第一份', () => {
    const state = start();
    expect(state).toEqual({ order: DEMO_ORDERS[0], orderIndex: 0, bowl: [], coins: 0, phase: 'mixing', expression: 'expectant', wrongStreak: 0, muted: false });
    expect(canServe(state)).toBe(false);
    expect(canUndo(state)).toBe(false);
    expect(nextNeeded(state)).toBe('strawberry');
  });

  it('演示订单：每份都有内容，食材都是认识的那几种，一共不超过 4 样（碗里的摆位按四样设计）', () => {
    expect(DEMO_ORDERS.length).toBeGreaterThanOrEqual(3);
    for (const order of DEMO_ORDERS) {
      expect(order.name.length, '订单有名字').toBeGreaterThan(0);
      expect(order.lines.length, '订单至少一样食材').toBeGreaterThan(0);
      const total = order.lines.reduce((sum, line) => sum + line.count, 0);
      expect(total, `${order.name} 一共几样`).toBeGreaterThanOrEqual(1);
      expect(total, `${order.name} 不能超过 4 样`).toBeLessThanOrEqual(4);
      expect(new Set(order.lines.map((line) => line.food)).size, '同一种食材只写一行').toBe(order.lines.length);
      for (const line of order.lines) {
        expect(FOODS, `${order.name} 里的 ${line.food}`).toContain(line.food);
        expect(line.count).toBeGreaterThanOrEqual(1);
      }
    }
  });
});

describe('放食材', () => {
  it('订单要的才进碗，碗里的东西按先后排；提示说还差的第一样', () => {
    const one = addIngredient(start(), 'strawberry');
    expect(one.accepted).toBe(true);
    expect(one.state.bowl).toEqual(['strawberry']);
    expect(one.hint).toBe('strawberry'); // 还差一个草莓
    const two = addIngredient(one.state, 'strawberry');
    expect(two.hint).toBe('blueberry');
    const three = addIngredient(two.state, 'blueberry');
    expect(three.hint).toBe('cream');
    expect(three.state.bowl).toEqual(['strawberry', 'strawberry', 'blueberry']);
    expect(three.state.phase).toBe('mixing');
    expect(three.state.expression).toBe('expectant');
    expect(countIn(three.state.bowl, 'strawberry')).toBe(2);
    expect(missing(three.state, 'strawberry'), '草莓够了').toBe(0);
    expect(missing(three.state, 'cream')).toBe(1);
    expect(missing(three.state, 'egg'), '订单里没有的算不缺').toBe(0);
  });

  it('齐了：做好了，兔兔开心，可以送', () => {
    const ready = feed(start(), ...FIRST_ORDER);
    expect(ready.phase).toBe('ready');
    expect(ready.expression).toBe('happy');
    expect(nextNeeded(ready)).toBeNull();
    expect(canServe(ready)).toBe(true);
    // 齐了以后再放什么都不算数，也不会再做一份出来
    const extra = addIngredient(ready, 'egg');
    expect(extra.accepted).toBe(false);
    expect(extra.state).toBe(ready);
  });

  it('这一样够了还再放：不算数，碗不变', () => {
    const twoStrawberries = feed(start(), 'strawberry', 'strawberry');
    const again = addIngredient(twoStrawberries, 'strawberry');
    expect(again.accepted).toBe(false);
    expect(again.state.bowl).toEqual(['strawberry', 'strawberry']);
    expect(again.hint, '提示还是指向真正差的那样').toBe('blueberry');
  });

  it('放订单里没有的：不进碗，记一次点错，兔兔的表情不变', () => {
    const base = feed(start(), 'strawberry');
    const wrong = addIngredient(base, 'egg');
    expect(wrong.accepted).toBe(false);
    expect(wrong.state.bowl).toEqual(['strawberry']);
    expect(wrong.state.wrongStreak).toBe(1);
    expect(wrong.state.expression).toBe('expectant');
    expect(wrong.state.phase).toBe('mixing');
    expect(wrong.hint).toBe('strawberry');
    expect(base.wrongStreak, '原来的状态对象没被改动').toBe(0);
  });

  it(`连续点错 ${WRONG_HINT_AFTER} 次才够得着手势提示的门槛；放对一次就清零`, () => {
    let state = start();
    for (let i = 1; i < WRONG_HINT_AFTER; i++) state = addIngredient(state, 'dough').state;
    expect(state.wrongStreak).toBe(WRONG_HINT_AFTER - 1);
    expect(state.wrongStreak >= WRONG_HINT_AFTER, '还不到出提示的时候').toBe(false);
    state = addIngredient(state, 'dough').state;
    expect(state.wrongStreak >= WRONG_HINT_AFTER, '现在该出提示了').toBe(true);
    expect(addIngredient(state, 'dough').hint, '提示指向订单要的第一样').toBe('strawberry');
    state = addIngredient(state, 'strawberry').state;
    expect(state.wrongStreak).toBe(0);
  });

  it('做好了以后就不能再往碗里放', () => {
    const ready = feed(start(), ...FIRST_ORDER);
    const late = addIngredient(ready, 'cream');
    expect(late.accepted).toBe(false);
    expect(late.state).toBe(ready);
  });
});

describe('撤销', () => {
  it('拿走最后放的一样，回到「还在做」，兔兔不再开心', () => {
    const ready = feed(start(), ...FIRST_ORDER);
    const after = undo(ready);
    expect(after.bowl).toEqual(['strawberry', 'strawberry', 'blueberry']);
    expect(after.phase).toBe('mixing');
    expect(after.expression).toBe('expectant');
    expect(canServe(after)).toBe(false);
    expect(canUndo(after)).toBe(true);
    expect(ready.bowl, '原来的状态对象没被改动').toEqual(FIRST_ORDER);
  });

  it('一直撤到碗空；碗空了或已经送出去了就撤不了（原样返回）', () => {
    let state = feed(start(), 'blueberry');
    state = undo(state);
    expect(state.bowl).toEqual([]);
    expect(undo(state), '碗是空的').toBe(state);
    const served = serve(feed(start(), ...FIRST_ORDER));
    if (!served) throw new Error('齐了应该能送');
    expect(undo(served), '送出去了就不能撤').toBe(served);
    expect(canUndo(served)).toBe(false);
  });

  it('撤销后重新放齐，还能再做一份', () => {
    const again = feed(undo(feed(start(), ...FIRST_ORDER)), 'cream');
    expect(again.phase).toBe('ready');
    expect(again.bowl).toEqual(FIRST_ORDER);
  });
});

describe('送出去和下一份', () => {
  it('只有做好了才收得到；送一次发一次金币', () => {
    expect(serve(start()), '碗是空的').toBeNull();
    expect(serve(feed(start(), 'strawberry')), '还没齐').toBeNull();
    const served = serve(feed(start(), ...FIRST_ORDER));
    if (!served) throw new Error('做好了应该能送');
    expect(served.phase).toBe('served');
    expect(served.coins).toBe(SERVE_REWARD);
    expect(served.expression).toBe('happy');
    // 连点两下：第二下什么都不发生，金币不会多
    expect(serve(served)).toBeNull();
  });

  it('下一份：只有送出去之后才能开始；碗清空，金币留着，订单换下一份', () => {
    const mixing = start();
    expect(nextOrder(mixing, DEMO_ORDERS), '还没送').toBe(mixing);
    const served = serve(feed(mixing, ...FIRST_ORDER));
    if (!served) throw new Error('做好了应该能送');
    const next = nextOrder(served, DEMO_ORDERS);
    expect(next.order).toBe(DEMO_ORDERS[1]);
    expect(next.orderIndex).toBe(1);
    expect(next.bowl).toEqual([]);
    expect(next.phase).toBe('mixing');
    expect(next.expression).toBe('expectant');
    expect(next.wrongStreak).toBe(0);
    expect(next.coins).toBe(SERVE_REWARD);
    expect(served.orderIndex, '原来的状态对象没被改动').toBe(0);
  });

  it('三份订单连着做完：金币 3、6、9，订单转回第一份', () => {
    let state = start();
    DEMO_ORDERS.forEach((order, round) => {
      expect(state.order, `第 ${round + 1} 份`).toBe(order);
      const foods = order.lines.flatMap((line) => Array<FoodId>(line.count).fill(line.food));
      state = feed(state, ...foods);
      const served = serve(state);
      if (!served) throw new Error('做好了应该能送');
      expect(served.coins).toBe(SERVE_REWARD * (round + 1));
      state = nextOrder(served, DEMO_ORDERS);
    });
    expect(state.coins).toBe(SERVE_REWARD * DEMO_ORDERS.length);
    expect(state.orderIndex).toBe(0);
    expect(state.order).toBe(DEMO_ORDERS[0]);
  });
});

describe('内存状态盒', () => {
  it('set 会通知订阅者；退订以后不再通知；get 拿到的是最新的', () => {
    const store = createStore(1);
    const seen: number[] = [];
    const stop = store.subscribe((value) => seen.push(value));
    store.set(2);
    store.set(3);
    expect(seen).toEqual([2, 3]);
    expect(store.get()).toBe(3);
    stop();
    stop(); // 退订两次也不会出错
    store.set(4);
    expect(seen).toEqual([2, 3]);
  });
});
