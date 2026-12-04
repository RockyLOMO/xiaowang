import type { Game } from '../game';
import type { PlayLevel } from '../core/playActivities';
import type { PlayQuestMode } from '../core/types';
import { draftOf } from '../core/quests';
import { bilingual } from '../ui/bilingual';
import { h, mount, type Child } from '../ui/dom';
import { candyBtn, openModal } from '../ui/feedback';

export function availableActivity(game: Game, mode: PlayQuestMode) {
  for (const quest of game.s.quests) {
    if (quest.status !== 'active') continue;
    const step = draftOf(quest, game.s, game.content)?.steps[quest.stepIndex];
    if (step?.type === 'activity' && step.mode === mode) return { questId: quest.questId, stepIndex: quest.stepIndex, step };
  }
  return undefined;
}

export interface PlayPanelOptions {
  /** 这个活动弹窗关掉之后要做的事（比如把暂时收起来的上一层弹窗恢复出来） */
  onClose?: () => void;
}

export function playPanel(game: Game, title: [string, string], render: (panel: ReturnType<typeof makePanel>) => Child[], opts: PlayPanelOptions = {}): void {
  const panel = makePanel(game);
  openModal({
    kind: 'activity',
    title: title.join(' / '),
    titleContent: panel.label(...title),
    closeContent: panel.label('Close', '关闭'),
    className: 'modal-wide',
    onClose: () => {
      game.voice.stop();
      opts.onClose?.();
    },
    content: panel.body,
  });
  panel.setDraw(() => mount(panel.body, ...render(panel)));
  panel.draw();
}

function makePanel(game: Game) {
  const body = h('div', { class: 'play-activity' });
  let draw = () => {};
  const label = (en: string, zh: string) => bilingual(en, zh, game.s.settings.languageMode);
  const button = (en: string, zh: string, onClick: () => void, disabled = false) => candyBtn(label(en, zh), 'cream', onClick, { disabled });
  /**
   * 分段按钮（模式 / 星级 / 分类）：选中的那一项用 pink 高亮并标记 aria-pressed。
   * disabled 只用于真正不能点的时候（正在提交），不能拿它来表示「已选中」——灰显看起来像「坏了」。
   */
  const toggle = (en: string, zh: string, onClick: () => void, active: boolean, disabled = false) =>
    candyBtn(label(en, zh), active ? 'pink' : 'cream', onClick, { disabled, 'aria-pressed': active ? 'true' : 'false' });
  const levels = (choose: (level: PlayLevel) => void, level: PlayLevel) => h('div', { class: 'row wrap' },
    ...(['free', 1, 2, 3] as const).map((value) => toggle(
      value === 'free' ? 'Free Play' : '★'.repeat(value), value === 'free' ? '自由玩' : ['一星', '二星', '三星'][value - 1],
      () => choose(value), value === level,
    )),
  );
  return { body, label, button, toggle, levels, draw: () => draw(), setDraw: (next: () => void) => { draw = next; } };
}
