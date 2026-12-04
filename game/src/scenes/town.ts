/**
 * 小镇地图：绘本风的可点击建筑。未开放的建筑只显示预览和提示，不弹付费或刷题要求。
 */
import type { Game } from '../game';
import { openPuzzle } from '../activities/puzzle';
import { availableActivity } from '../activities/playPanel';
import { openSorting } from '../activities/sorting';
import type { SceneId } from '../core/types';
import { featureUnlocked } from '../core/progress';
import type { Scene } from '../ui/shell';
import { h, mount, svgNode } from '../ui/dom';
import { candyBtn, openModal, toast } from '../ui/feedback';
import { bilingual } from '../ui/bilingual';
import { renderNpcAvatarSVG } from '../renderers/npcs';
import { busyScenes } from '../ui/kit';
import { buildingThumbSVG, renderTownSVG } from '../renderers/buildings';

const PUZZLE_QUEST = 'challenge_stage_puzzle';
const RESIDENTS = {
  mimi: { en: 'Mimi', zh: '米米兔', line: 'My magic picture fell apart. Can you help me put it back together?', hint: '我的魔法图片碎了。你能帮我拼好吗？' },
  bear: { en: 'Honey Bear', zh: '蜂蜜小熊', line: 'Can you help me make and share treats at the bakery?', hint: '能来甜品屋帮我做点心、分给朋友吗？' },
  kitty: { en: 'Kitty', zh: '小猫', line: 'My toys are all mixed up. Can you help me tidy up?', hint: '我的玩具都混在一起了。能帮我整理吗？' },
  fox: { en: 'Garden Fox', zh: '桔桔狐', line: 'Can you help me make a flower pattern in the garden?', hint: '能来花园帮我按规律排花束吗？' },
  sheep: { en: 'Cloud Sheep', zh: '云朵羊', line: 'Your pet wants to play! Can you bring a ball?', hint: '小伙伴想玩啦！我们回家陪它玩球吧。' },
} as const;
type ResidentId = keyof typeof RESIDENTS;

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

  const meet = (id: ResidentId): void => {
    const npc = RESIDENTS[id];
    const language = game.s.settings.languageMode;
    const finished = !!game.s.progress.storyFlags[`done:${PUZZLE_QUEST}`];
    const active = availableActivity(game, 'puzzle');
    const en = id === 'mimi' && finished ? 'Thank you for fixing my picture! Shall we play again?' : npc.line;
    const zh = id === 'mimi' && finished ? '谢谢你拼好了我的图片！再玩一次吗？' : npc.hint;
    const label = (english: string, chinese: string) => bilingual(english, chinese, language);
    const open = async () => {
      dialogue.close();
      if (id === 'mimi') {
        if (finished || active || await game.do({ type: 'startQuest', templateId: PUZZLE_QUEST })) {
          if (root?.isConnected) openPuzzle(game, !finished);
        }
      } else if (id === 'kitty') {
        openSorting(game, 'sort', false);
      } else if (id === 'sheep') {
        game.go('home/pet');
      } else if (id === 'fox' && game.isUnlocked('garden')) {
        game.go('garden/pattern');
      } else {
        game.goScene(id === 'bear' ? 'bakery' : 'garden');
      }
    };
    const dialogue = openModal({
      kind: 'dialogue',
      title: `${npc.en} / ${npc.zh}`,
      titleContent: label(npc.en, npc.zh),
      closeContent: label('Close', '关闭'),
      content: h('div', { class: 'town-dialogue' },
        svgNode(renderNpcAvatarSVG(game.content.npcs.get(id)!.species, true, 92)),
        h('p', null, label(en, zh)),
        h('div', { class: 'row wrap' },
          candyBtn(label('Listen', '听一听'), 'cream', () => game.speakEn(en)),
          candyBtn(id === 'mimi' && !finished ? (active ? label('Continue Puzzle', '继续任务') : label('Help Mimi', '帮助米米兔')) : label('Let’s Play', '一起玩'), 'pink', () => void open()),
          id === 'mimi' ? candyBtn(label('Free Puzzle', '魔法拼图'), 'mint', () => { dialogue.close(); openPuzzle(game); }) : null,
          id === 'kitty' ? candyBtn(label('Find Objects', '场景找物'), 'mint', () => { dialogue.close(); openSorting(game, 'find', false); }) : null,
        ),
      ),
      onClose: () => {
        game.voice.stop();
        if (root?.isConnected && !document.activeElement?.closest('.modal-backdrop')) root.querySelector<SVGGElement>(`[data-npc="${id}"]`)?.focus({ preventScroll: true });
      },
    });
    game.speakPrompt(en);
    void game.emit({ type: 'talk', npc: id });
  };

  const activate = (g: SVGGElement): void => {
    const npc = g.dataset.npc as ResidentId | undefined;
    if (npc && RESIDENTS[npc]) { meet(npc); return; }
    const scene = g.dataset.scene ?? '';
    if (scene === 'english') { game.go('english'); return; }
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
    const focused = root.contains(document.activeElement) ? (document.activeElement as SVGElement).dataset : undefined;
    const content = game.content;
    const s = game.s;
    const open = content.raw.scenes.scenes.filter((sc) => content.sceneUnlocked(sc.id, s.progress.unlocks).ok).map((sc) => sc.id);
    const locks: Record<string, string> = {};
    for (const sc of content.raw.scenes.scenes) if (sc.unlock !== 'always') locks[sc.id] = sc.unlockHint ?? '还没有开放哦';
    const soon = content.raw.scenes.comingSoon.map((c) => ({ scene: c.id, hint: c.hint, unlocked: featureUnlocked(c.id, s) }));
    const busy = busyScenes(s, content);
    const svg = svgNode(renderTownSVG(content, { open: [...open, 'english'], locks, soon, busy, found: s.progress.discovered, language: s.settings.languageMode, puzzleState: s.progress.storyFlags[`done:${PUZZLE_QUEST}`] ? 'done' : availableActivity(game, 'puzzle') ? 'active' : 'new' }), {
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
      const g = (e.target as Element).closest<SVGGElement>('[data-scene], [data-npc]');
      if (g) activate(g);
    });
    svg.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' && e.key !== ' ') return;
      const g = (e.target as Element).closest<SVGGElement>('[data-scene], [data-npc]');
      if (g) {
        e.preventDefault();
        activate(g);
      }
    });
    svg.addEventListener('pointerdown', () => game.audio.unlock());
    mount(root, h('div', { class: 'town-wrap' }, svg));
    if (focused) {
      Array.from(svg.querySelectorAll<SVGGElement>('[data-scene], [data-npc]'))
        .find((node) => focused.npc ? node.dataset.npc === focused.npc : node.dataset.scene === focused.scene)?.focus({ preventScroll: true });
    }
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
