/**
 * 任务板（docs/9 §11.4 通用活动的 DOM 可访问面板）：美妆听选、甜品数物共用。
 *
 * - 显示指令、步骤进度、提示和跳过、交付；候选和数量都用至少 48 像素的按钮，键盘和读屏软件都能用。
 * - 画布里的点选、拖放和这里的按钮提交的是同一种命令，判定只有领域层一份。
 * - 只读快照：这里拿不到正确答案，也上报不了「我独立完成了」。
 */
import type { AppServices } from '../app/services';
import type { StepInput } from '../domain/tasks/challenge';
import type { CountObjectsView } from '../domain/view';
import { button, clear, el, iconButton, tierStars } from './dom';
import { itemThumb } from './thumbs';

export interface TaskBoardHandlers {
  /** 一步有了对错结果：场景据此做表情、闪光、音效 */
  onStep(result: { goalId: string; correct: boolean; solved: boolean; skipped: boolean }): void;
  /** 这份委托结算了：场景收尾 */
  onSettled(instanceId: string): void;
}

const TRAY_LABEL: Record<string, string> = { t1: '一号盘', t2: '二号盘' };

/** 挂上任务板；当前没有进行中的委托时返回 null。返回的函数用来收起它 */
export function mountTaskBoard(services: AppServices, handlers: TaskBoardHandlers): (() => void) | null {
  const { runtime, ui, session } = services;
  if (!runtime.store.get().view?.challenge) return null;
  const catalog = runtime.catalog;

  /**
   * 发一条和这份委托有关的命令，成功后把结果交给场景。
   * 运行时会把同一个角色的命令排队、逐条执行，所以孩子点得再快也不会丢掉或乱序，这里不用再加「忙」的开关。
   */
  const run = async (command: Parameters<typeof runtime.dispatch>[0], challengeId: string, goalId: string | null): Promise<void> => {
    const result = await runtime.dispatch(command);
    if (!result.ok) {
      ui.toast(result.message);
      return;
    }
    const reply = result.value;
    if (reply.type === 'Step') handlers.onStep({ goalId: reply.goalId, correct: reply.correct, solved: reply.solved, skipped: reply.skipped });
    else if (reply.type === 'Settlement') handlers.onSettled(challengeId);
    else if (reply.type === 'Hint' && goalId) {
      // 提示之后重新念一遍指令（第 1 级提示就是「再听一遍」）
      const view = runtime.store.get().view;
      const step = view?.challenge?.steps.find((entry) => entry.id === goalId);
      if (step && view?.settings.englishMode !== 'reading') void session.replay();
    }
  };

  const paint = (container: HTMLElement): void => {
    clear(container);
    const view = runtime.store.get().view;
    const challenge = view?.challenge;
    if (!view || !challenge) return;
    const current = challenge.steps[challenge.current];
    const submit = (goalId: string, input: StepInput): Promise<void> => run({ type: 'SubmitStep', instanceId: challenge.id, goalId, input }, challenge.id, goalId);

    // ── 头部：这是什么委托、多难、能拿多少 ──
    const coins = challenge.quote.owner === 'story' ? '奖励算在故事里' : `能拿 ${challenge.quote.baseCoins}–${challenge.quote.baseCoins + challenge.quote.independentBonus} 个星星币`;
    container.append(
      el('div', { class: 'xw-row xw-row-between' }, [el('h2', { class: 'xw-title', text: challenge.title }), tierStars(challenge.tier)]),
      el('p', { class: 'xw-muted', text: `${coins} · 请提示不扣基础工资` }),
    );

    // ── 步骤进度 ──
    const dots = el('ol', { class: 'xw-steps', attrs: { 'aria-label': '步骤进度' } });
    challenge.steps.forEach((step, index) => {
      const state = step.status === 'solved' ? 'done' : step.status === 'skipped' ? 'skipped' : index === challenge.current ? 'now' : 'todo';
      dots.append(
        el('li', { class: `xw-step xw-step-${state}`, attrs: { 'aria-current': state === 'now' ? 'step' : undefined } }, [
          el('span', { class: 'xw-step-mark', attrs: { 'aria-hidden': 'true' }, text: state === 'done' ? '✓' : state === 'skipped' ? '–' : String(index + 1) }),
          el('span', { class: 'xw-step-text', text: state === 'done' ? `第 ${index + 1} 步完成` : state === 'skipped' ? `第 ${index + 1} 步跳过` : `第 ${index + 1} 步` }),
        ]),
      );
    });
    container.append(dots);
    if (!current) return;

    // ── 指令 ──
    const mode = view.settings.englishMode;
    const isListen = current.kind === 'listenSelect';
    const bubble = el('div', { class: 'xw-bubble' });
    if (mode !== 'reading') {
      bubble.append(iconButton('speaker', '再听一遍', () => void session.replay(), { class: 'xw-btn-primary xw-replay', testId: 'task-replay' }));
    }
    if (isListen) {
      // 只听模式：真的听到声音之前不显示英文；请了第 1 级提示（读题）或者根本没声音时才显示文字。
      const showEnglish = mode !== 'listening' || current.hintLevel >= 1 || session.state === 'unavailable';
      if (showEnglish) {
        bubble.append(el('p', { class: 'xw-prompt', attrs: { lang: 'en' }, text: current.text }));
        if (session.state === 'unavailable' && mode === 'listening') bubble.append(el('p', { class: 'xw-muted', text: '现在没有声音，看着文字做吧。' }));
      } else {
        bubble.append(el('p', { class: 'xw-prompt', text: session.state === 'speaking' ? '听一听，客人说了什么？' : '点一下小喇叭，听听客人说了什么' }));
      }
      if (current.revealed) bubble.append(el('p', { class: 'xw-muted', text: `客人想要：${current.zh}` }));
    } else {
      bubble.append(el('p', { class: 'xw-prompt', text: current.zh }));
    }
    container.append(el('div', { class: 'xw-speech' }, [bubble]));

    // ── 这一步的操作 ──
    if (current.status === 'solved') {
      container.append(el('p', { class: 'xw-cheer', text: current.outcome === 'independent' ? '自己做出来啦，真棒！' : '做出来啦！' }));
    } else if (current.status === 'skipped') {
      container.append(el('p', { class: 'xw-muted', text: '这一步跳过了，没关系，我们继续。' }));
    } else if (current.kind === 'listenSelect') {
      const grid = el('div', { class: 'xw-candidates', attrs: { role: 'group', 'aria-label': '选一件' } });
      for (const id of current.candidates) {
        const item = catalog.items.get(id);
        if (!item) continue;
        const hidden = current.hidden.includes(id);
        const pick = button('', () => void submit(current.id, { type: 'choose', candidateId: id }), { class: 'xw-choice', testId: 'task-candidate', disabled: hidden });
        pick.dataset.value = id;
        pick.setAttribute('aria-label', `${item.zh}（${item.en}）`);
        pick.append(itemThumb(services, item.assetId, { swatch: item.color, label: item.zh }), el('span', { text: hidden ? '排除了' : item.zh }));
        grid.append(pick);
      }
      container.append(grid);
    } else {
      const count = current as CountObjectsView;
      const manyTrays = count.trays.length > 1;
      const rows = el('div', { class: 'xw-stack' });
      // 每个盘子里每种东西一行：名字 + 少放一个、数量、多放一个
      for (const target of count.targets) {
        const item = catalog.ingredients.get(target.item);
        const name = item?.zh ?? target.item;
        const minus = button('', () => void submit(current.id, { type: 'remove', tray: target.tray, item: target.item }), { class: 'xw-count-btn', ariaLabel: `${name}少放一个`, testId: 'task-minus' });
        minus.textContent = '−';
        const plus = button('', () => void submit(current.id, { type: 'add', tray: target.tray, item: target.item }), { class: 'xw-count-btn', ariaLabel: `${name}多放一个`, testId: 'task-plus' });
        plus.textContent = '+';
        rows.append(
          el('div', { class: 'xw-row xw-count-row', attrs: { 'data-item': target.item, 'data-tray': target.tray } }, [
            itemThumb(services, item ? `ing.${item.id}` : undefined, { label: name }),
            el('span', { class: 'xw-grow', text: manyTrays ? `${TRAY_LABEL[target.tray] ?? target.tray} · ${name}` : name }),
            minus,
            el('span', { class: 'xw-count-value', attrs: { 'aria-live': 'polite', 'aria-label': `${name}现在有` }, text: String(count.working.counts[`${target.tray}/${target.item}`] ?? 0) }),
            plus,
          ]),
        );
      }
      container.append(rows);
    }

    // ── 底部操作 ──
    const actions = el('div', { class: 'xw-row xw-task-actions' });
    if (challenge.ready) {
      container.append(el('p', { class: 'xw-cheer', text: '都准备好了，交给客人吧！' }));
      actions.append(
        button('交给客人', () => void run({ type: 'CompleteChallenge', instanceId: challenge.id }, challenge.id, null), { primary: true, testId: 'task-deliver' }),
      );
    } else if (current.status === 'active') {
      if (current.kind === 'countObjects') {
        // 数物题：放好了要自己说「做好了」，领域层再对照目标判定
        actions.prepend(button('做好了', () => void submit(current.id, { type: 'submit' }), { primary: true, testId: 'task-submit' }));
      }
      actions.append(
        button(current.hintLevel > 0 ? `再给点提示（${current.hintLevel}/5）` : '请提示', () => void run({ type: 'RequestHint', instanceId: challenge.id, goalId: current.id }, challenge.id, current.id), { testId: 'task-hint' }),
        button('跳过这一步', () => void run({ type: 'SkipStep', instanceId: challenge.id, goalId: current.id }, challenge.id, current.id), { testId: 'task-skip' }),
      );
    } else {
      // 这一步做完了但还没到交付：只可能是多步委托里中间的过渡，领域层会马上推进
      actions.append(button('继续', () => undefined, { primary: true, disabled: true }));
    }
    // 委托随时可以取消：不扣任何东西
    actions.append(
      button('这次先不做了', () => {
        ui.modal.open(
          (modal) => {
            modal.body.append(el('p', { text: '告诉客人这次先不做了吗？不会扣星星币，以后还可以再来接。' }));
            modal.addButton('继续做', () => modal.close(), { primary: true, autofocus: true });
            modal.addButton('先不做了', async () => {
              const result = await runtime.dispatch({ type: 'CancelChallenge', instanceId: challenge.id });
              modal.close();
              if (!result.ok) ui.toast(result.message);
            }, { testId: 'task-cancel-confirm' });
          },
          { title: '要取消这份委托吗' },
        );
      }, { class: 'xw-btn-ghost', testId: 'task-cancel' }),
    );
    container.append(actions);
  };

  const offState = session.onStateChange(() => {
    if (ui.panelLayer.childElementCount > 0) paint(ui.panelLayer);
  });
  const closePanel = ui.showPanel(
    (container) => {
      paint(container);
      return runtime.store.subscribe(() => paint(container));
    },
    { testId: 'task-board', className: 'xw-panel-task' },
  );
  return (): void => {
    offState();
    closePanel();
  };
}
