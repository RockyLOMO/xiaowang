/**
 * 休息提醒和「一次最多玩」（docs/9 §9.3）。
 *
 * - 什么时候到点由 PlayClock 算（src/app/playClock.ts），这里只管「怎么提醒」；
 * - 到点后先把玩过的时间记进存档，再弹提醒。其它进度在每一步操作时就已经落盘，所以随时可以停下来；
 * - 别的弹窗开着（结算、故事对话、家长中心）时先不打扰，等它关了再弹；
 * - 提醒不能随手关掉：没有关闭按钮，Esc 也不行，只能选「我去休息啦」或者继续；
 * - 休息提醒：孩子自己点「休息好了，继续玩」就能接着玩；
 *   「一次最多玩」的时间到了：要家长同意（设了 PIN 的话要输对）才能继续；
 * - 已经拿到的奖励不会因为休息而取消；做到一半的委托原样留着，回来接着做。
 */
import type { PlayClock, ReminderKind } from '../app/playClock';
import type { AppServices } from '../app/services';
import { button, el } from './dom';
import { askParentPin } from './ParentCenter';

export interface RestReminderDeps {
  /** 弹提醒之前做一次：把玩过的时间记进存档（尽力而为） */
  save(): Promise<unknown>;
  /** 提醒关掉之后做一次：看看有没有一直等着弹出来的故事对话 */
  afterClose(): void;
}

/** 提醒里说话的居民 */
const GUIDE_NPC = 'mimi';

export class RestReminders {
  /** 到点了、还没弹出来的那一种提醒 */
  private waiting: ReminderKind | null = null;
  private saving = false;

  constructor(
    private readonly services: AppServices,
    private readonly clock: PlayClock,
    private readonly deps: RestReminderDeps,
  ) {}

  /** 开始工作：别的弹窗关掉之后，轮到等着的提醒。返回的函数用来停止监听 */
  start(): () => void {
    return this.services.ui.onModalToggle((open): void => {
      if (!open) void this.settle();
    });
  }

  /** 时钟到点了（每一种到点时只该调用一次） */
  request(kind: ReminderKind): void {
    this.waiting = kind;
    void this.settle();
  }

  /** 现在有没有提醒正等着弹出来 */
  get isWaiting(): boolean {
    return this.waiting !== null;
  }

  private async settle(): Promise<void> {
    const { ui } = this.services;
    const kind = this.waiting;
    // 有别的弹窗开着就先等：它关掉时 start() 里的监听会再来到这里
    if (kind === null || this.saving || ui.modalOpen) return;
    this.saving = true;
    try {
      await this.deps.save();
    } catch {
      // 没保存成功也不拦着提醒；失败的原因已经由 StorageError 告诉过家长了
    }
    this.saving = false;
    if (this.clock.due !== kind) {
      // 等的这段时间里家长把这项提醒关了
      this.waiting = null;
      return;
    }
    if (ui.modalOpen) return;
    this.waiting = null;
    this.show(kind);
  }

  private show(kind: ReminderKind): void {
    const { ui, runtime, audio, assets } = this.services;
    const view = runtime.store.get().view;
    if (!view) return;
    // 正在念的英语先停下来；提醒关掉之后任务板上还能点「重听」
    audio.stopVoice();
    const guide = runtime.catalog.npcs.get(GUIDE_NPC);
    const guideName = guide?.name ?? '米米兔';
    ui.modal.open(
      (modal) => {
        const resume = (): void => {
          modal.close();
          this.clock.acknowledge(kind);
          this.deps.afterClose();
        };
        const portrait = el('div', { class: 'xw-dialog-portrait' });
        portrait.append(assets.svgImage(`npc.${guide?.species ?? 'rabbit'}`, guideName) ?? el('span', { class: 'xw-dialog-initial', text: guideName.slice(0, 1) }));
        const line =
          kind === 'rest'
            ? `「${view.nickname}」玩了好一会儿啦。站起来走一走，看看窗外远处的地方吧。`
            : `家长说好了，一次最多玩 ${view.settings.sessionLimitMinutes} 分钟，时间到啦。先去玩点别的吧。`;
        modal.body.append(
          el('div', { attrs: { 'data-testid': 'rest-reminder', 'data-kind': kind } }, [
            el('div', { class: 'xw-dialog' }, [portrait, el('div', { class: 'xw-grow' }, [el('p', { class: 'xw-dialog-speaker', text: guideName }), el('p', { class: 'xw-dialog-line', text: line })])]),
            el('p', { class: 'xw-muted', text: '进度都保存好了，已经拿到的星星币和东西都不会少。' }),
            // 重新打开页面：回到「今天谁来玩」，想接着玩的时候再进来
            button('我去休息啦', () => window.location.reload(), { primary: true, autofocus: true, testId: 'rest-leave' }),
            kind === 'rest'
              ? button('休息好了，继续玩', resume, { testId: 'rest-continue' })
              : button(
                  '家长带我继续',
                  () => {
                    const pin = view.settings.parentPin;
                    if (pin) askParentPin(this.services, pin, resume);
                    else resume();
                  },
                  { testId: 'limit-continue' },
                ),
          ]),
        );
      },
      { title: kind === 'rest' ? '休息一下眼睛吧' : '今天玩够啦', closable: false, className: 'xw-modal-dialog xw-modal-rest' },
    );
  }
}
