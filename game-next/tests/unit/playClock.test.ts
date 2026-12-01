/**
 * 游戏时钟（休息提醒、一次最多玩）：docs/9 §9.3。
 * 用一个可以随意拨动的假时钟走时间，每条用例都是确定性的。
 */
import { describe, expect, it } from 'vitest';
import { MAX_TICK_MS, MAX_TIME_SCALE, parseTimeScale, PlayClock, type ReminderKind } from '../../src/app/playClock';

interface Rig {
  clock: PlayClock;
  /** 往前走 ms 毫秒，走一格。返回这一格里到点的提醒 */
  tick(ms?: number): ReminderKind | null;
  /** 像真实的定时器那样每秒走一格，一共走 minutes 分钟。返回期间第一次到点的提醒 */
  play(minutes: number): ReminderKind | null;
}

const SECOND = 1000;
const MINUTE = 60 * SECOND;

/** 建一个已经在计时的时钟（从第 0 毫秒开始，已经对过表） */
function rig(settings: { restMinutes: number; sessionLimitMinutes?: number } | null, scale = 1): Rig {
  let time = 0;
  const clock = new PlayClock(() => time, scale);
  clock.sync(settings && { restMinutes: settings.restMinutes, sessionLimitMinutes: settings.sessionLimitMinutes ?? 0 });
  clock.tick();
  const tick = (ms = SECOND): ReminderKind | null => {
    time += ms;
    return clock.tick();
  };
  const play = (minutes: number): ReminderKind | null => {
    for (let step = 0; step < minutes * 60; step++) {
      const due = tick();
      if (due) return due;
    }
    return null;
  };
  return { clock, tick, play };
}

describe('游戏时钟：什么时候到点', () => {
  it('还没有角色（在选角色）时不计时，永远不到点', () => {
    const { clock, play } = rig(null);
    expect(play(300)).toBeNull();
    expect(clock.due).toBeNull();
    expect(clock.elapsedSittingMs).toBe(0);
  });

  it('玩满休息提醒的间隔才到点，差一秒都不行', () => {
    const { clock, play } = rig({ restMinutes: 15 });
    expect(play(14)).toBeNull();
    expect(clock.elapsedRestMs).toBe(14 * MINUTE);
    expect(play(1)).toBe('rest');
    expect(clock.elapsedRestMs).toBe(15 * MINUTE);
  });

  it('提醒关掉（0 分钟）就不到点', () => {
    const { clock, play } = rig({ restMinutes: 0, sessionLimitMinutes: 0 });
    expect(play(600)).toBeNull();
    expect(clock.due).toBeNull();
  });

  it('一次最多玩：按这次累计的时间到点', () => {
    const { clock, play } = rig({ restMinutes: 0, sessionLimitMinutes: 20 });
    expect(play(19)).toBeNull();
    expect(play(1)).toBe('limit');
    expect(clock.elapsedSittingMs).toBe(20 * MINUTE);
  });
});

describe('游戏时钟：到点之后', () => {
  it('到点之后停表，而且只报一次：提醒挂在屏幕上的时间不算玩', () => {
    const { clock, play, tick } = rig({ restMinutes: 10 });
    expect(play(10)).toBe('rest');
    const frozen = clock.elapsedSittingMs;
    for (let step = 0; step < 60 * 30; step++) expect(tick()).toBeNull();
    expect(clock.due, '一直挂着，提醒也一直在').toBe('rest');
    expect(clock.elapsedRestMs, '停表').toBe(10 * MINUTE);
    expect(clock.elapsedSittingMs, '停表').toBe(frozen);
  });

  it('回应了休息提醒：这一轮从零开始，下次还要再玩满一轮才会再提醒', () => {
    const { clock, play } = rig({ restMinutes: 10 });
    expect(play(10)).toBe('rest');
    clock.acknowledge('rest');
    expect(clock.due).toBeNull();
    expect(clock.elapsedRestMs).toBe(0);
    expect(play(9)).toBeNull();
    expect(play(1)).toBe('rest');
  });

  it('休息提醒不清掉「这次一共玩了多久」：到了时间上限还是会被拦下来', () => {
    const { clock, play } = rig({ restMinutes: 15, sessionLimitMinutes: 30 });
    expect(play(15), '第 15 分钟：提醒休息').toBe('rest');
    clock.acknowledge('rest');
    expect(clock.elapsedSittingMs, '这次的时间还在').toBe(15 * MINUTE);
    expect(play(15), '第 30 分钟：时间上限到了').toBe('limit');
  });

  it('休息提醒和时间上限同时到点：先按时间上限处理（更严格的那个）', () => {
    const { clock, play } = rig({ restMinutes: 30, sessionLimitMinutes: 30 });
    expect(play(30)).toBe('limit');
    // 回应的类型不对，不起作用
    clock.acknowledge('rest');
    expect(clock.due).toBe('limit');
  });

  it('家长同意继续：这次的时间和这一轮的时间都从零开始', () => {
    const { clock, play } = rig({ restMinutes: 15, sessionLimitMinutes: 30 });
    expect(play(15)).toBe('rest');
    clock.acknowledge('rest');
    expect(play(15)).toBe('limit');
    clock.acknowledge('limit');
    expect(clock.due).toBeNull();
    expect(clock.elapsedSittingMs).toBe(0);
    expect(clock.elapsedRestMs).toBe(0);
    // 又能玩满一整次
    expect(play(15)).toBe('rest');
    clock.acknowledge('rest');
    expect(play(15)).toBe('limit');
  });

  it('没到点的时候回应，什么也不变', () => {
    const { clock, play } = rig({ restMinutes: 10 });
    play(5);
    clock.acknowledge('rest');
    expect(clock.elapsedRestMs).toBe(5 * MINUTE);
    expect(play(5)).toBe('rest');
  });
});

describe('游戏时钟：哪些时间不算玩', () => {
  it('切到后台的时间不算：回来之后接着刚才的继续', () => {
    const { clock, play, tick } = rig({ restMinutes: 10 });
    expect(play(4)).toBeNull();
    clock.setVisible(false);
    for (let step = 0; step < 60 * 120; step++) expect(tick()).toBeNull();
    expect(clock.elapsedSittingMs, '后台的两小时不算').toBe(4 * MINUTE);
    clock.setVisible(true);
    expect(play(6), '回来再玩 6 分钟').toBe('rest');
  });

  it('页面挂着不动（电脑睡眠、标签页被冻结）：一格最多只记 MAX_TICK_MS', () => {
    const { clock, play, tick } = rig({ restMinutes: 10 });
    expect(play(8)).toBeNull();
    expect(tick(60 * MINUTE), '过了一小时才走这一格').toBeNull();
    expect(clock.elapsedRestMs).toBe(8 * MINUTE + MAX_TICK_MS);
    expect(play(1)).toBe('rest');
  });

  it('时钟被往回拨（系统校时）不记负数', () => {
    let time = 0;
    const clock = new PlayClock(() => time);
    clock.sync({ restMinutes: 10, sessionLimitMinutes: 0 });
    clock.tick();
    // 像平时一样每秒走一格，走满 5 分钟
    for (let second = 0; second < 300; second++) {
      time += SECOND;
      expect(clock.tick()).toBeNull();
    }
    expect(clock.elapsedRestMs).toBe(5 * MINUTE);
    time -= 4 * MINUTE;
    expect(clock.tick()).toBeNull();
    expect(clock.elapsedRestMs, '往回拨的时间不扣也不加').toBe(5 * MINUTE);
  });

  it('选了别的角色（停下来再开始）：是新的一次，从零开始', () => {
    const { clock, play, tick } = rig({ restMinutes: 0, sessionLimitMinutes: 30 });
    expect(play(20)).toBeNull();
    clock.sync(null);
    expect(clock.due).toBeNull();
    clock.sync({ restMinutes: 15, sessionLimitMinutes: 30 });
    expect(clock.elapsedSittingMs).toBe(0);
    tick();
    expect(play(15)).toBe('rest');
  });
});

describe('游戏时钟：家长改了设置', () => {
  it('把间隔改短，而这一轮已经玩够了：马上就到点', () => {
    const { clock, play } = rig({ restMinutes: 30 });
    expect(play(12)).toBeNull();
    clock.sync({ restMinutes: 10, sessionLimitMinutes: 0 });
    expect(clock.due).toBe('rest');
  });

  it('把间隔改长：已经玩的时间还不到新的间隔，正等着的提醒就取消', () => {
    const { clock, play } = rig({ restMinutes: 10 });
    expect(play(10)).toBe('rest');
    clock.sync({ restMinutes: 30, sessionLimitMinutes: 0 });
    expect(clock.due).toBeNull();
    expect(play(20)).toBe('rest');
  });

  it('把正等着的提醒关掉：它就取消了，之后的每一格也不会再冒出来', () => {
    const { clock, play, tick } = rig({ restMinutes: 10 });
    expect(play(10)).toBe('rest');
    clock.sync({ restMinutes: 0, sessionLimitMinutes: 0 });
    expect(clock.due).toBeNull();
    for (let step = 0; step < 60 * 60; step++) expect(tick()).toBeNull();
    // 又打开：这一轮已经玩了一个多小时，所以立刻到点
    clock.sync({ restMinutes: 10, sessionLimitMinutes: 0 });
    expect(clock.due).toBe('rest');
  });

  it('同一次状态刷新里设置没变：已经到点的保持到点', () => {
    const { clock, play } = rig({ restMinutes: 10 });
    expect(play(10)).toBe('rest');
    clock.sync({ restMinutes: 10, sessionLimitMinutes: 0 });
    expect(clock.due).toBe('rest');
  });
});

describe('时钟倍速（只给测试用）', () => {
  it('120 倍速：1 秒算 2 分钟，15 分钟的提醒在第 8 秒到点', () => {
    const { clock, tick } = rig({ restMinutes: 15 }, 120);
    for (let second = 0; second < 7; second++) expect(tick()).toBeNull();
    expect(clock.elapsedRestMs, '7 秒 = 14 分钟').toBe(14 * MINUTE);
    expect(tick()).toBe('rest');
  });

  it('parseTimeScale：没写、写错、不是正数，都按正常速度', () => {
    expect(parseTimeScale(null)).toBe(1);
    expect(parseTimeScale('')).toBe(1);
    expect(parseTimeScale('  ')).toBe(1);
    expect(parseTimeScale('abc')).toBe(1);
    expect(parseTimeScale('0')).toBe(1);
    expect(parseTimeScale('-5')).toBe(1);
    expect(parseTimeScale('Infinity')).toBe(1);
    expect(parseTimeScale('NaN')).toBe(1);
    expect(parseTimeScale('120')).toBe(120);
    expect(parseTimeScale(' 60 ')).toBe(60);
  });

  it('parseTimeScale：再大也不超过上限', () => {
    expect(parseTimeScale('1e9')).toBe(MAX_TIME_SCALE);
    expect(MAX_TIME_SCALE).toBeGreaterThanOrEqual(120);
  });
});
