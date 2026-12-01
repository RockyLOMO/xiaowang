/**
 * 故事对话和选择（docs/9 §11.7）：居民说话，孩子点「继续」；走到分支时让孩子自己选。
 * 内容是内容文件里的固定文本（用 textContent 显示），不执行任何脚本；
 * 说完最后一句才提交 StoryTalkDone，选了分支才提交 StoryChoice，故事前进一步。
 */
import type { AppServices } from '../app/services';
import type { StoryView } from '../domain/view';
import type { SceneId } from '../domain/model/base';
import { keyForScene } from '../engine/SceneRegistry';
import { button, el, emojiSafe } from './dom';

type TalkStory = StoryView & { step: { type: 'talk'; lines: string[] } };
type ChoiceStory = StoryView & { step: { type: 'choice'; prompt: string; options: { label: string; scene: SceneId; story: string }[] } };

export class StoryDialogs {
  /** 已经自动弹出过的对话和选择：每一段只自动弹一次，之后靠提示条上的按钮 */
  private readonly shown = new Set<string>();

  constructor(private services: AppServices) {}

  /** 状态或场景变了：轮到一段对话（人在对应的场景里）或选择时，自动打开 */
  update(): void {
    const { runtime, ui } = this.services;
    const view = runtime.store.get().view;
    if (ui.modalOpen || !view) return;
    const current = this.services.currentScene();
    for (const story of view.stories) {
      if (story.step.type !== 'talk' && story.step.type !== 'choice') continue;
      // 对话要走到对应的场景才开口；选择在哪儿都可以做
      if (story.step.type === 'talk' && keyForScene(story.scene) !== current) continue;
      if (this.shown.has(this.key(story))) continue;
      this.open(story.id);
      return;
    }
  }

  /** 打开这段故事的当前对话或选择 */
  open(storyId: string): void {
    const { runtime, ui } = this.services;
    const story: StoryView | undefined = runtime.store.get().view?.stories.find((entry) => entry.id === storyId);
    if (ui.modalOpen || !story) return;
    if (story.step.type === 'talk') this.talk(story as TalkStory);
    else if (story.step.type === 'choice') this.choice(story as ChoiceStory);
  }

  private key(story: StoryView): string {
    return `${story.id}:${story.stepIndex}:${story.step.type}`;
  }

  private npcName(npcId: string): string {
    return this.services.runtime.catalog.npcs.get(npcId)?.name ?? '小镇居民';
  }

  private portrait(npcId: string): HTMLElement {
    const name = this.npcName(npcId);
    const portrait = el('div', { class: 'xw-dialog-portrait' });
    const species = this.services.runtime.catalog.npcs.get(npcId)?.species ?? 'princess';
    portrait.append(this.services.assets.svgImage(`npc.${species}`, name) ?? el('span', { class: 'xw-dialog-initial', text: name.slice(0, 1) }));
    return portrait;
  }

  /** 对话：一句一句地显示，最后一句之后故事前进一步 */
  private talk(story: TalkStory): void {
    const { runtime, ui } = this.services;
    this.shown.add(this.key(story));
    const lines = story.step.lines;
    const name = this.npcName(story.npc);
    let index = 0;
    ui.modal.open(
      (modal) => {
        const line = el('p', { class: 'xw-dialog-line', attrs: { 'aria-live': 'polite' } });
        const counter = el('span', { class: 'xw-muted' });
        const next = button('', () => advance(), { primary: true, testId: 'story-next' });
        modal.body.append(
          el('div', { class: 'xw-dialog' }, [this.portrait(story.npc), el('div', { class: 'xw-grow' }, [el('p', { class: 'xw-dialog-speaker', text: name }), line]), el('div', { class: 'xw-row xw-row-between' }, [counter, next])]),
        );
        const show = (): void => {
          line.textContent = emojiSafe(lines[index] ?? '');
          counter.textContent = lines.length > 1 ? `${index + 1} / ${lines.length}` : '';
          next.textContent = index >= lines.length - 1 ? '好呀' : '继续';
          next.setAttribute('autofocus', '');
          next.focus({ preventScroll: true });
        };
        const advance = (): void => {
          index += 1;
          if (index < lines.length) {
            show();
            return;
          }
          modal.close();
          void runtime.dispatch({ type: 'StoryTalkDone', storyId: story.id });
        };
        show();
      },
      { closable: false, className: 'xw-modal-dialog' },
    );
  }

  /** 选择：故事走到分支，让孩子自己挑一条 */
  private choice(story: ChoiceStory): void {
    const { runtime, ui } = this.services;
    this.shown.add(this.key(story));
    ui.modal.open(
      (modal) => {
        modal.body.append(el('div', { class: 'xw-dialog' }, [this.portrait(story.npc), el('p', { class: 'xw-dialog-line', text: emojiSafe(story.step.prompt) })]));
        for (const [optionIndex, option] of story.step.options.entries()) {
          const node = button(
            option.label,
            () => {
              modal.close();
              void runtime.dispatch({ type: 'StoryChoice', storyId: story.id, option: optionIndex });
            },
            { primary: true, autofocus: optionIndex === 0, testId: 'story-option' },
          );
          node.dataset.value = String(optionIndex);
          modal.body.append(node);
        }
      },
      { closable: false, className: 'xw-modal-dialog' },
    );
  }
}
