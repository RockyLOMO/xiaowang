/**
 * 选择角色：接着上次的玩，或者新建一个。启动时如果已经有角色就打开它。
 */
import type { AppServices } from '../app/services';
import { button, el } from './dom';

export function openCharacterSelect(services: AppServices, onPicked: () => void, onCreate: () => void): void {
  const { runtime, ui } = services;
  const snapshot = runtime.store.get();
  if (ui.modalOpen) return;
  ui.modal.open(
    (modal) => {
      modal.body.append(el('p', { text: '今天谁来玩呀？' }));
      const list = el('ul', { class: 'xw-list' });
      snapshot.characters.forEach((character, index) => {
        const date = new Date(character.createdAt);
        const pick = button('开始', async () => {
          pick.disabled = true;
          const result = await runtime.selectCharacter(character.id);
          if (!result.ok) {
            ui.toast(result.message);
            pick.disabled = false;
            return;
          }
          modal.close();
          onPicked();
        }, { primary: index === snapshot.characters.length - 1, testId: 'character-pick' });
        if (index === snapshot.characters.length - 1) pick.setAttribute('autofocus', '');
        list.append(
          el('li', { class: 'xw-row xw-row-between xw-card' }, [
            el('span', { class: 'xw-character-name', text: character.nickname }),
            el('span', { class: 'xw-muted', text: Number.isNaN(date.getTime()) ? '' : date.toLocaleDateString('zh-CN') }),
            pick,
          ]),
        );
      });
      modal.body.append(list);
      if (snapshot.characters.length < runtime.catalog.economy.maxProfiles) {
        modal.addButton('新建角色', () => {
          modal.close();
          onCreate();
        }, { testId: 'character-new' });
      }
      modal.addButton('管理角色（家长）', () => {
        modal.close();
        services.ui.onParentCenter();
      }, { testId: 'character-manage' });
    },
    { title: '谁是来玩的？', closable: false },
  );
}
