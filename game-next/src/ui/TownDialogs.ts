/**
 * 小镇的三个入口里的两个：「自由玩」和「我的目标」（docs/9 §3.2）。
 * 「接委托」在 OffersDialog.ts。三个入口都不消耗任何东西。
 */
import type { AppServices } from '../app/services';
import type { SceneId } from '../domain/model/base';
import { storyStepScene } from '../domain/story/engine';
import { button, el, emojiSafe } from './dom';
import { openOffers } from './OffersDialog';

const FREE_PLAY: ReadonlyArray<{ scene: SceneId; title: string; note: string }> = [
  { scene: 'home', title: '我的秘密小屋', note: '布置房间、换装、陪伙伴玩' },
  { scene: 'salon', title: '闪耀美妆衣帽间', note: '随便给客人换装，怎么搭配都可以' },
  { scene: 'bakery', title: '甜甜圈魔法屋', note: '自由装盘，做一份自己的甜品' },
];

/** 自由玩：不需要答题、不消耗体力、不扣币（docs/9 §1） */
export function openFreePlay(services: AppServices): void {
  const { ui } = services;
  if (ui.modalOpen) return;
  const unlocked = services.runtime.store.get().view?.scenes ?? [];
  ui.modal.open(
    (modal) => {
      modal.body.append(el('p', { class: 'xw-muted', text: '想怎么玩就怎么玩：不用答题，也不花星星币。' }));
      const list = el('ul', { class: 'xw-list' });
      for (const place of FREE_PLAY) {
        const open = unlocked.find((scene) => scene.id === place.scene)?.unlocked ?? false;
        list.append(
          el('li', { class: 'xw-row xw-row-between xw-card' }, [
            el('div', { class: 'xw-grow' }, [el('div', { text: place.title }), el('div', { class: 'xw-muted', text: open ? place.note : '完成新手故事后开放' })]),
            button('去玩', () => {
              modal.close();
              void services.go(place.scene);
            }, { primary: true, testId: `free-${place.scene}`, disabled: !open }),
          ]),
        );
      }
      modal.body.append(list);
      modal.addButton('先不去', () => modal.close(), { autofocus: true });
    },
    { title: '自由玩' },
  );
}

/** 我的目标：进行中的故事、完成的冒险、愿望单 */
export function openGoals(services: AppServices): void {
  const { ui, runtime } = services;
  const view = runtime.store.get().view;
  if (ui.modalOpen || !view) return;
  const current = services.currentScene();
  const catalog = runtime.catalog;
  const priceOf = (itemId: string): number => catalog.items.get(itemId)?.price ?? catalog.furniture.get(itemId)?.price ?? catalog.themes.get(itemId)?.price ?? 0;
  const nameOf = (itemId: string): string => catalog.items.get(itemId)?.zh ?? catalog.furniture.get(itemId)?.zh ?? catalog.themes.get(itemId)?.name ?? itemId;

  ui.modal.open(
    (modal) => {
      modal.body.append(el('h3', { class: 'xw-subtitle', text: '正在进行' }));
      if (view.stories.length === 0) {
        modal.body.append(el('p', { class: 'xw-muted', text: '现在没有进行中的故事。去和米米兔聊聊，或者接一份委托吧。' }));
      }
      for (const story of view.stories) {
        const scene = storyStepScene(story.step);
        const progress = story.need > 1 ? `（${story.count}/${story.need}）` : '';
        modal.body.append(
          el('div', { class: 'xw-card xw-row xw-row-between' }, [
            el('div', { class: 'xw-grow' }, [el('div', { text: story.title }), el('div', { class: 'xw-muted', text: emojiSafe(`${story.text}${progress}`) })]),
            scene === current ? null : button('带我去', () => {
              modal.close();
              void services.go(scene);
            }, { primary: true, testId: 'goals-go' }),
          ]),
        );
      }
      const done = [...catalog.stories.values()].filter((story) => runtime.currentState?.quests.stories[story.id]?.status === 'done');
      if (done.length > 0) {
        modal.body.append(el('h3', { class: 'xw-subtitle', text: '完成的故事' }), el('ul', { class: 'xw-list' }, done.map((story) => el('li', { text: emojiSafe(`${story.title}`) }))));
      }
      modal.body.append(el('h3', { class: 'xw-subtitle', text: '愿望单' }));
      if (view.wishes.length === 0) {
        modal.body.append(el('p', { class: 'xw-muted', text: '在精品店看到喜欢的东西，点「许个愿」就能放到这里。' }));
      }
      for (const itemId of view.wishes) {
        const price = priceOf(itemId);
        const gap = Math.max(0, price - view.coins);
        modal.body.append(
          el('div', { class: 'xw-card xw-row xw-row-between' }, [
            el('div', { class: 'xw-grow' }, [
              el('div', { text: nameOf(itemId) }),
              el('div', { class: 'xw-muted', text: gap > 0 ? `还差 ${gap} 个星星币（现在有 ${view.coins}）` : '星星币够啦，可以去精品店买' }),
            ]),
            button(gap > 0 ? '去接委托' : '去精品店', () => {
              modal.close();
              if (gap > 0) openOffers(services, ['salon', 'bakery']);
              else void services.go('shop');
            }, { primary: true, testId: 'goals-wish' }),
          ]),
        );
      }
      modal.addButton('知道了', () => modal.close(), { autofocus: true });
    },
    { title: '我的目标' },
  );
}
