/**
 * 游戏时钟（docs/9 §9.3）：给「休息提醒」和「一次最多玩」计时。
 *
 * 只做计算，不碰定时器、DOM、存档——这些都由 GameApp 接上，所以可以在 Node 里直接单测：
 * - 两段计时互不影响：「这一轮玩了多久」决定什么时候提醒休息，「这次一共玩了多久」决定有没有到时间上限；
 * - 只记页面可见的时间：切到后台、电脑睡眠都不算（由调用方 setVisible / tick 的间隔体现）；
 * - 到点之后停表，等孩子（或家长）回应了才重新计时：提醒挂在屏幕上的时间不算玩；
 * - 时间上限优先于休息提醒：两个同时到点时，先按更严格的那一个处理。
 */
export type ReminderKind = 'rest' | 'limit';

/** 一次 tick 最多记多长时间：页面挂着不动（电脑睡眠、标签页被系统冻结）的时间不算玩 */
export const MAX_TICK_MS = 60_000;

const MINUTE_MS = 60_000;

/** 时钟倍速的上限。只给测试用：再大也没有意义 */
export const MAX_TIME_SCALE = 600;

/** 读地址栏里的时钟倍速（只有测试构建会读）。没写、写错或者是 0，都按正常速度算 */
export function parseTimeScale(raw: string | null): number {
  if (raw === null || raw.trim() === '') return 1;
  const value = Number(raw);
  if (!Number.isFinite(value) || value <= 0) return 1;
  return Math.min(value, MAX_TIME_SCALE);
}

export class PlayClock {
  private restMinutes = 0;
  private sessionLimitMinutes = 0;
  /** 现在有没有角色在玩。没有角色（还在选角色）时不计时 */
  private running = false;
  private visible = true;
  /** 上一次读表的时刻；null 表示下一次 tick 只对表、不计时 */
  private last: number | null = null;
  /** 这一轮玩了多久（上次回应提醒之后） */
  private restMs = 0;
  /** 这次一共玩了多久（开始玩之后） */
  private sittingMs = 0;
  /** 到点的那一种提醒；null 表示还没到点 */
  private dueValue: ReminderKind | null = null;

  /**
   * @param now 读当前时刻（毫秒）。应该是只增不减的时钟，例如 performance.now()
   * @param scale 时钟倍速：1 是正常速度。只给测试用，让端到端测试不用真的等十分钟
   */
  constructor(
    private readonly now: () => number,
    private readonly scale = 1,
  ) {}

  /** 到点的那一种提醒；还没到点时是 null */
  get due(): ReminderKind | null {
    return this.dueValue;
  }

  /** 这一轮已经玩了多久（毫秒，按时钟倍速换算之后） */
  get elapsedRestMs(): number {
    return this.restMs;
  }

  /** 这次一共玩了多久（毫秒，按时钟倍速换算之后） */
  get elapsedSittingMs(): number {
    return this.sittingMs;
  }

  /**
   * 角色或设置变了。settings 传 null 表示现在没有角色在玩（计时清零）；
   * 从「没在玩」变成「在玩」是新的一次，两段计时都从零开始。
   */
  sync(settings: { restMinutes: number; sessionLimitMinutes: number } | null): void {
    const wasRunning = this.running;
    this.running = settings !== null;
    this.restMinutes = settings?.restMinutes ?? 0;
    this.sessionLimitMinutes = settings?.sessionLimitMinutes ?? 0;
    if (this.running !== wasRunning) {
      this.restMs = 0;
      this.sittingMs = 0;
      this.last = null;
    }
    // 家长刚改了设置：按新设置重新判断现在到没到点
    // （把提醒关掉，正在等着的提醒就取消；把间隔改短，可能马上就到点）
    this.dueValue = this.running ? this.evaluate() : null;
  }

  /** 页面变成可见或不可见。不可见的时间不算玩，回来时从当下重新读表 */
  setVisible(visible: boolean): void {
    this.visible = visible;
    this.last = this.now();
  }

  /**
   * 走一格。返回「刚刚到点」的那一种提醒；没到点、或者之前就已经到点了，都返回 null。
   * 调用方只需要在返回值不是 null 的时候处理一次。
   */
  tick(): ReminderKind | null {
    const now = this.now();
    if (this.last === null) this.last = now;
    if (this.running && this.visible && this.dueValue === null) {
      // 时钟被往回拨（系统校时）时不记负数；太久没走格子（电脑睡眠）最多只记 MAX_TICK_MS
      const elapsed = Math.min(Math.max(0, now - this.last), MAX_TICK_MS) * this.scale;
      this.restMs += elapsed;
      this.sittingMs += elapsed;
    }
    this.last = now;
    if (this.dueValue !== null) return null;
    this.dueValue = this.evaluate();
    return this.dueValue;
  }

  /** 回应了提醒：重新开始计时。「时间上限」要家长同意才能继续，所以连这一轮的休息计时也重新开始 */
  acknowledge(kind: ReminderKind): void {
    if (this.dueValue !== kind) return;
    if (kind === 'limit') this.sittingMs = 0;
    this.restMs = 0;
    this.dueValue = null;
    this.last = this.now();
  }

  private evaluate(): ReminderKind | null {
    if (this.sessionLimitMinutes > 0 && this.sittingMs >= this.sessionLimitMinutes * MINUTE_MS) return 'limit';
    if (this.restMinutes > 0 && this.restMs >= this.restMinutes * MINUTE_MS) return 'rest';
    return null;
  }
}
