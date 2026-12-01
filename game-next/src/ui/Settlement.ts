/**
 * 委托结算弹窗（docs/9 §9.2）：交付之后告诉孩子拿到了什么，以及顺带发生的成长（开放更高难度、升级）。
 * 金额全部来自领域层结算出来的 Settlement，这里只负责显示。
 */
import type { AppServices } from '../app/services';
import type { DomainEventMap } from '../app/runtime';
import type { SceneId } from '../domain/model/base';
import { el, emojiSafe } from './dom';
import { openOffers } from './OffersDialog';

/** 结算时顺带发生的成长。这几类事件在 ChallengeSettled 之前到达，先攒起来一起显示 */
export type SettlementNote =
  | Extract<DomainEventMap['TierUnlocked'], { type: 'TierUnlocked' }>
  | Extract<DomainEventMap['TierRecommendedDown'], { type: 'TierRecommendedDown' }>
  | Extract<DomainEventMap['LevelUp'], { type: 'LevelUp' }>;

export type ChallengeSettledEvent = Extract<DomainEventMap['ChallengeSettled'], { type: 'ChallengeSettled' }>;

const KIND_LINE: Record<string, string> = {
  independent: '全部自己做出来的，太棒了！',
  hinted: '做出来啦！下次可以试着自己想一想。',
  mixed: '做出来啦！',
  partial: '客人收到你的心意啦。',
  lifeThanks: '客人谢谢你的心意。下次可以和提示一起试一试。',
};

function describe(services: AppServices, note: SettlementNote): string {
  const families = services.runtime.catalog.families;
  switch (note.type) {
    case 'TierUnlocked':
      return `「${families.get(note.skillId)?.label ?? note.skillId}」开放了 D${note.tier}，下次可以试试更难的！`;
    case 'TierRecommendedDown':
      return `「${families.get(note.skillId)?.label ?? note.skillId}」先练一练 D${note.tier}，很快就能上去。`;
    default:
      return note.kind === 'town' ? `小镇升到 Lv${note.level} 啦！` : `「${services.runtime.catalog.professions.get(note.professionId ?? '')?.label ?? '职业'}」升到 Lv${note.level} 啦！`;
  }
}

/** 打开结算弹窗 */
export function openSettlement(services: AppServices, event: ChallengeSettledEvent, notes: readonly SettlementNote[]): void {
  const { ui, runtime } = services;
  if (!runtime.store.get().view) return;
  const settlement = event.settlement;
  const closed = runtime.currentState?.challenges.closed.find((entry) => entry.id === event.instanceId) ?? null;
  const storyOwned = closed?.quote.owner === 'story';
  const scene: SceneId | null = closed?.scene ?? null;
  ui.modal.open(
    (modal) => {
      modal.body.append(el('p', { class: 'xw-settle-lead', text: KIND_LINE[settlement.kind] ?? '完成啦！' }));
      const gains = el('ul', { class: 'xw-list', attrs: { 'data-testid': 'settle-gains' } });
      if (storyOwned) gains.append(el('li', { class: 'xw-muted', text: '这份委托的奖励算在故事里。' }));
      if (settlement.coins > 0) gains.append(el('li', { class: 'xw-settle-gain', text: `+${settlement.coins} 个星星币` }));
      if (settlement.townXP > 0) gains.append(el('li', { class: 'xw-muted', text: `小镇经验 +${settlement.townXP}` }));
      if (settlement.professionXP > 0) gains.append(el('li', { class: 'xw-muted', text: `职业经验 +${settlement.professionXP}` }));
      modal.body.append(gains);
      if (notes.length > 0) modal.body.append(el('ul', { class: 'xw-list' }, notes.map((note) => el('li', { class: 'xw-settle-note', text: emojiSafe(describe(services, note)) }))));
      modal.addButton(
        '再接一份',
        () => {
          modal.close();
          openOffers(services, scene ? [scene] : ['salon', 'bakery']);
        },
        { primary: true, autofocus: true, testId: 'settle-again' },
      );
      modal.addButton(
        '回小镇',
        () => {
          modal.close();
          void services.go('town');
        },
        { testId: 'settle-town' },
      );
      modal.addButton('留在这里', () => modal.close(), { testId: 'settle-stay' });
    },
    { title: '完成啦！', className: 'xw-modal-settle' },
  );
}
