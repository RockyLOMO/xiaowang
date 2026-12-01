/**
 * 「接委托」：心愿板（docs/9 §3.2、§4.5）。
 * 列出这些场景现在能接的委托：难度、学科、能拿到的星星币区间、要几步，都来自同一份报价和推荐规则。
 * 故事里等着孩子去做的那份委托排在最前面。接单成功后直接去对应的场景。
 * 同一时间只能有一份进行中的委托。
 */
import type { AppServices } from '../app/services';
import type { SceneId } from '../domain/model/base';
import type { Offer } from '../domain/learning/scope';
import { button, el, emojiSafe, tierStars } from './dom';

const SUBJECT_LABEL: Record<string, string> = { en: '英语', math: '数学' };

async function accept(services: AppServices, offer: { templateId: string; tier: number }, scene: SceneId, storyId?: string): Promise<void> {
  const { runtime, ui } = services;
  const result = await runtime.dispatch({ type: 'AcceptChallenge', templateId: offer.templateId, tier: offer.tier, storyId });
  if (!result.ok) {
    ui.toast(result.message);
    return;
  }
  ui.modal.closeAll();
  await services.go(scene);
}

function card(offer: Offer, scene: SceneId, services: AppServices, storyId?: string): HTMLElement {
  const item = el('li', { class: 'xw-offer', attrs: { 'data-testid': storyId ? 'offer-story' : `offer-${offer.templateId}` } });
  item.append(
    el('div', { class: 'xw-row xw-row-between' }, [el('span', { class: 'xw-badge', text: storyId ? '故事' : (SUBJECT_LABEL[offer.subject] ?? offer.subject) }), tierStars(offer.tier)]),
    el('p', { class: 'xw-offer-title', text: offer.title }),
    el('p', { class: 'xw-muted', text: offer.label }),
  );
  const coins = offer.coins.max > offer.coins.min ? `${offer.coins.min}–${offer.coins.max} 个星星币` : `${offer.coins.min} 个星星币`;
  item.append(
    el('div', { class: 'xw-row xw-row-between' }, [
      el('span', { class: 'xw-offer-coins', text: storyId ? '奖励算在故事里' : coins }),
      button('接单', () => void accept(services, offer, scene, storyId), { primary: true, testId: 'offer-accept' }),
    ]),
  );
  return item;
}

/** 打开心愿板。scenes 是要列出哪些场景的委托 */
export function openOffers(services: AppServices, scenes: readonly SceneId[]): void {
  const { runtime, ui } = services;
  if (ui.modalOpen) return;
  const snapshot = runtime.store.get();
  const view = snapshot.view;
  if (!view) return;
  const offers = scenes.flatMap((scene) => (snapshot.offers?.[scene] ?? []).map((offer) => ({ offer, scene })));
  // 故事进行到「帮某人做一份委托」时，这份委托排在最前面
  const story = view.stories.find((entry) => entry.step.type === 'challenge' && scenes.includes(entry.step.scene));
  const storyTemplate = story && story.step.type === 'challenge' ? runtime.catalog.challenges.get(story.step.template) : undefined;

  ui.modal.open(
    (modal) => {
      const active = view.challenge;
      if (active) {
        modal.body.append(el('p', { text: '你手头还有一份委托没做完。先把它做完，或者告诉客人这次先不做了。' }));
        modal.addButton(
          '继续做',
          () => {
            modal.close();
            void services.go(active.scene);
          },
          { primary: true, autofocus: true },
        );
        modal.addButton('这次先不做了', async () => {
          const cancelled = await runtime.dispatch({ type: 'CancelChallenge', instanceId: active.id });
          modal.close();
          if (!cancelled.ok) ui.toast(cancelled.message);
          else openOffers(services, scenes);
        }, { testId: 'offer-cancel' });
        return;
      }
      modal.body.append(el('p', { class: 'xw-muted', text: '难度越高，星星币越多。做不出来可以请提示，提示不扣基础工资。' }));
      const list = el('ul', { class: 'xw-list' });
      if (story && storyTemplate) {
        list.append(
          card(
            { templateId: storyTemplate.id, tier: storyTemplate.tier, reason: 'current', subject: 'en', title: story.title, label: story.text, coins: { min: 0, max: 0 }, steps: storyTemplate.steps.length, npc: story.npc, weight: 0 },
            storyTemplate.scene,
            services,
            story.id,
          ),
        );
      }
      for (const { offer, scene } of offers) list.append(card(offer, scene, services));
      if (list.childElementCount === 0) {
        modal.body.append(el('p', { text: emojiSafe('现在没有新的委托。先去和小镇的居民们聊聊天、自由玩一玩吧！') }));
      } else {
        modal.body.append(list);
      }
      modal.addButton('先不接', () => modal.close(), { autofocus: true });
    },
    { title: '接委托', className: 'xw-modal-offers' },
  );
}
