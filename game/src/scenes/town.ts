/**
 * 小镇地图：绘本风的可点击建筑。未开放的建筑只显示预览和提示，不弹付费或刷题要求。
 */
import type { Game } from '../game';
import { openPuzzle } from '../activities/puzzle';
import type { SceneId } from '../core/types';
import { featureUnlocked } from '../core/progress';
import type { Scene } from '../ui/shell';
import { h, mount, svgNode } from '../ui/dom';
import { candyBtn, openModal, toast } from '../ui/feedback';
import { bilingual } from '../ui/bilingual';
import { busyScenes } from '../ui/kit';
import { buildingThumbSVG, renderTownSVG } from '../renderers/buildings';

const QUICK_EN: Partial<Record<SceneId, string>> = { home: 'Home', salon: 'Salon', bakery: 'Bakery', garden: 'Garden', shop: 'Shop', album: 'Album' };
const QUICK: Array<{ scene: SceneId; icon: string; label: string }> = [
  { scene: 'home', icon: '🏠', label: '回家' },
  { scene: 'salon', icon: '👑', label: '美妆间' },
  { scene: 'bakery', icon: '🍩', label: '魔法屋' },
  { scene: 'garden', icon: '🌻', label: '花园' },
  { scene: 'shop', icon: '🛍️', label: '精品店' },
  { scene: 'album', icon: '📖', label: '图鉴' },
];

export function townScene(game: Game): Scene {
  let root: HTMLElement | null = null;
  const off = game.subscribe(() => draw());

  /** 「即将开放」的建筑：只显示预览和提示，不弹付费或刷题要求 */
  const showComingSoon = (scene: string): void => {
    const soon = game.content.raw.scenes.comingSoon.find((c) => c.id === scene);
    const unlocked = featureUnlocked(scene, game.s);
    openModal({
      title: soon?.name ?? '还没有开放',
      className: 'modal-guide',
      content: h(
        'div',
        { class: 'soon-body' },
        h('div', { class: 'soon-thumb', html: buildingThumbSVG(scene, 150) }),
        h(
          'p',
          { class: 'guide-text' },
          unlocked ? '米米兔：这里已经可以开工啦，不过还在装修中，敬请期待！' : `米米兔：${soon?.hint ?? '这里还没有开放'}。现在先去别的地方玩吧～`,
        ),
      ),
      actions: [{ label: '知道啦', variant: 'pink' }],
    });
  };

  const activate = (g: SVGGElement): void => {
    const scene = g.dataset.scene ?? '';
    const content = game.content;
    // 场景表里没有的（即将开放的建筑）：只显示预览，不能当成已开放去导航
    if (!content.scene(scene)) {
      showComingSoon(scene);
      return;
    }
    const open = content.sceneUnlocked(scene, game.s.progress.unlocks);
    if (open.ok) {
      game.goScene(scene as SceneId);
      return;
    }
    // 已规划、条件未达成（例如精品店）：只提示一句
    toast(open.hint, 'gentle');
    game.audio.gentle();
  };

  const draw = (): void => {
    if (!root) return;
    const focused = root.contains(document.activeElement) ? document.activeElement?.getAttribute('data-scene') : null;
    const content = game.content;
    const s = game.s;
    const open = content.raw.scenes.scenes.filter((sc) => content.sceneUnlocked(sc.id, s.progress.unlocks).ok).map((sc) => sc.id);
    const locks: Record<string, string> = {};
    for (const sc of content.raw.scenes.scenes) if (sc.unlock !== 'always') locks[sc.id] = sc.unlockHint ?? '还没有开放哦';
    const soon = content.raw.scenes.comingSoon.map((c) => ({ scene: c.id, hint: c.hint, unlocked: featureUnlocked(c.id, s) }));
    const busy = busyScenes(s, content);
    const svg = svgNode(renderTownSVG(content, { open, locks, soon, busy, found: s.progress.discovered }), {
      class: 'town-canvas',
      role: 'group',
      'aria-label': '小镇地图：点建筑进入',
    });
    svg.addEventListener('click', (e) => {
      const find = (e.target as Element).closest<SVGGElement>('[data-find]');
      if (find?.dataset.find) {
        void game.emit({ type: 'find', discovery: find.dataset.find });
        return;
      }
      const g = (e.target as Element).closest<SVGGElement>('[data-scene]');
      if (g) activate(g);
    });
    svg.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' && e.key !== ' ') return;
      const g = (e.target as Element).closest<SVGGElement>('[data-scene]');
      if (g) {
        e.preventDefault();
        activate(g);
      }
    });
    svg.addEventListener('pointerdown', () => game.audio.unlock());
    mount(
      root,
      h(
        'div',
        { class: 'town-wrap' },
        h(
          'button',
          { class: 'town-english-link', type: 'button', onclick: () => game.go('english') },
          h('span', { class: 'town-english-icon', 'aria-hidden': 'true' }, '📖'),
          h('span', null, h('strong', null, bilingual('English Room', '星光英语屋', s.settings.languageMode)), h('span', null, '听英语点甜品、找动物、和朋友打招呼')),
          h('span', { class: 'town-english-action' }, '开始练习'),
        ),
        svg,
        h(
          'nav',
          { class: 'quick-bar', 'aria-label': '快捷入口' },
          QUICK.map((q) =>
            h(
              'button',
              {
                type: 'button',
                // 有故事正等着去这个场景做下一步时，入口轻轻呼吸，提醒孩子该去哪儿
                class: `quick-btn${content.sceneUnlocked(q.scene, s.progress.unlocks).ok ? '' : ' locked'}${busy.includes(q.scene) ? ' pulse-guide' : ''}`,
                onclick: () => game.goScene(q.scene),
              },
              h('span', { class: 'quick-icon', 'aria-hidden': 'true' }, q.icon),
              bilingual(QUICK_EN[q.scene] ?? q.label, q.label, s.settings.languageMode),
            ),
          ),
        ),
        candyBtn(bilingual('Magic Puzzle', '魔法拼图', s.settings.languageMode), 'mint', () => openPuzzle(game)),
      ),
    );
    if (focused) Array.from(svg.querySelectorAll<SVGGElement>('[data-scene]')).find((node) => node.dataset.scene === focused)?.focus({ preventScroll: true });
  };

  return {
    mount(view) {
      root = view;
      draw();
    },
    unmount() {
      off();
      root = null;
    },
  };
}
