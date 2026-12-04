/**
 * 我的秘密小屋：房间 + 宠物 + 向导的新手故事起点。
 */
import type { Game } from '../game';
import type { Scene } from '../ui/shell';
import { h, mount } from '../ui/dom';
import { openGuide } from '../ui/kit';
import { openSorting } from '../activities/sorting';
import { bilingual } from '../ui/bilingual';
import { candyBtn } from '../ui/feedback';
import { RoomEditor } from '../activities/roomEditor';

/** 每次打开页面只自动弹出一次向导（切换页签、从别的场景回来都不重复弹） */
let greetedProfile: string | null = null;

export function homeScene(game: Game, entry?: string): Scene {
  let root: HTMLElement | null = null;
  let editor: RoomEditor | null = null;

  const draw = (): void => {
    if (!root) return;
    const s = game.s;
    const petDef = game.content.petDef(s.pet.kind);
    // 新手故事讲完（拥有第一件心爱小物）后，向导不再自动弹出
    if (!s.profile.tutorialDone && s.progress.storyFlags['done:story_first_decor']) void game.do({ type: 'finishTutorial' });
    const host = h('div', { class: 'home-body' });
    mount(
      root,
      h(
        'div',
        { class: 'home-head' },
        h('span', { class: 'chip' }, `🏠 ${s.profile.nickname}的${game.content.roomThemes.get(s.rooms.find((r) => r.roomId.endsWith(':home'))?.themeId ?? '')?.name ?? '小屋'}`),
        petDef ? h('span', { class: 'chip' }, `🐾 ${s.pet.name}（${petDef.name}）· 亲密度 ${s.pet.affinity}`) : null,
      ),
      host,
    );
    editor?.unmount();
    editor = new RoomEditor(game, 'home', () => [
      candyBtn(bilingual('Toy Sorting', '整理玩具与找物', game.s.settings.languageMode), 'mint', () => openSorting(game)),
      candyBtn(bilingual('Find Objects', '场景找物', game.s.settings.languageMode), 'cream', () => openSorting(game, 'find')),
    ]);
    editor.mount(host);
    // 第一次搬进新家：向导自动出来打招呼（每个角色每次打开页面只一次）
    const story = s.quests.find((q) => q.templateId === 'story_new_home');
    if (entry !== 'pet' && story?.stepIndex === 0 && !s.profile.tutorialDone && greetedProfile !== s.profile.characterId) {
      greetedProfile = s.profile.characterId;
      window.setTimeout(() => {
        if (root && game.hasProfile) openGuide(game);
      }, 700);
    }
  };

  return {
    mount(view) {
      root = view;
      draw();
      if (entry === 'pet') editor?.openPetMenu();
    },
    unmount() {
      editor?.unmount();
      editor = null;
      root = null;
    },
  };
}
