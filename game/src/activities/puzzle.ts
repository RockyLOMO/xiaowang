import type { Game } from '../game';
import { FLOWERS, flowerOf, type FlowerSpec } from '../core/garden';
import { activityRng, shuffledPieces, treasureTargets } from '../core/playActivities';
import { Rng, makeId } from '../core/rng';
import type { Tier } from '../core/types';
import { renderFoodSVG } from '../renderers/food';
import { renderFlowerSVG } from '../renderers/flowers';
import { svgSpan } from '../ui/art';
import { h } from '../ui/dom';
import { availableActivity, playPanel } from './playPanel';

export function openPuzzle(game: Game): void {
  const rng = new Rng(makeId('puzzle'));
  let tier: Tier = 1;
  let treasure = false;
  let rows: number;
  let cols: number;
  let pieces: number[];
  let selected: number;
  let preview: boolean;
  let recipeId: string;
  let stash: FlowerSpec[];
  let asked: FlowerSpec[];
  let found: number;
  let retry: boolean;
  let bound: ReturnType<typeof availableActivity>;
  let pending = false;
  const reset = (quest?: typeof bound) => {
    bound = quest;
    rows = tier === 1 ? 2 : 3;
    cols = tier === 1 ? 2 : tier === 2 ? 3 : 4;
    pieces = shuffledPieces(rows * cols, rng);
    selected = -1;
    preview = false;
    recipeId = rng.pick(['toast', 'donut', 'macaron']);
    stash = rng.shuffle(FLOWERS);
    asked = treasureTargets(tier, quest ? activityRng(quest.questId, quest.stepIndex) : rng).map((id) => flowerOf(id)!);
    found = 0;
    retry = false;
  };
  reset();
  playPanel(game, ['Magic Puzzle', '魔法拼图'], (panel) => {
    const offered = availableActivity(game, 'treasure');
    const recipe = game.content.recipes.get(recipeId) ?? game.content.recipes.get('toast')!;
    const fullArt = renderFoodSVG(recipe, [], 152);
    const done = treasure ? found === asked.length : pieces.every((piece, index) => piece === index);
    const next = asked[found];
    const pieceArt = (piece: number) => {
      const w = 64 / cols;
      const height = 64 / rows;
      const viewBox = [(piece % cols) * w, Math.floor(piece / cols) * height, w, height].join(' ');
      return svgSpan(fullArt.replace('viewBox="0 0 64 64"', `viewBox="${viewBox}"`).replace('width="152" height="152"', 'width="100%" height="100%"'));
    };
    return [
      h('div', { class: 'row wrap' }, panel.button('Puzzle', '拼图', () => { treasure = false; reset(); panel.draw(); }, pending || !treasure), panel.button('Treasure Hunt', '寻宝', () => { treasure = true; reset(); panel.draw(); }, pending || treasure)),
      !bound ? h('div', { class: 'row wrap' }, ...([1, 2, 3] as const).map((level) => panel.button('★'.repeat(level), ['一星', '二星', '三星'][level - 1], () => { tier = level; reset(); panel.draw(); }, pending || tier === level))) : null,
      offered && !bound ? panel.button('Wish Round', '心愿挑战', () => { treasure = true; tier = offered.step.tier; reset(offered); panel.draw(); }, pending) : null,
      treasure ? [
        done ? null : h('div', { class: 'row wrap' }, panel.label(`Find the ${next.colorEn} ${next.en}.`, `找一找${next.zh}。`), panel.button('Listen', '听一听', () => game.speakEn(`Find the ${next.colorEn} ${next.en}.`))),
        h('div', { class: 'play-tray row wrap' }, ...stash.map((flower) => h('button', {
          type: 'button', class: 'mini-tile memory-item', disabled: done || asked.slice(0, found).includes(flower),
          onclick: async () => {
            retry = flower !== next;
            game.speakAction(flower.en);
            if (!retry) found++;
            if (bound && found === asked.length) {
              pending = true;
              panel.draw();
              const saved = await game.do({ type: 'completeActivity', questId: bound.questId, stepIndex: bound.stepIndex, mode: 'treasure', values: asked.map((item) => item.id) });
              pending = false;
              if (!saved) { found--; retry = true; }
            }
            if (panel.body.isConnected) panel.draw();
          },
        }, svgSpan(renderFlowerSVG(flower.id, 44)), panel.label(flower.en, flower.zh)))),
        h('div', { class: 'row wrap', 'aria-label': 'Treasure collection / 寻宝收集' }, ...asked.slice(0, found).map(({ id }) => svgSpan(renderFlowerSVG(id, 44)))),
      ] : [
        h('p', null, panel.label('Tap two pieces to swap them.', '点两块拼图交换位置。')),
        h('div', { class: 'magic-puzzle-board', style: `grid-template-columns: repeat(${cols}, minmax(0, 1fr))` }, ...pieces.map((piece, index) => h('button', {
          type: 'button', class: 'mini-tile', 'data-piece': piece, disabled: done, 'aria-pressed': selected === index,
          'aria-label': `Piece at position ${index + 1} / 第 ${index + 1} 格的拼图`,
          onclick: () => {
            if (selected === index) selected = -1;
            else if (selected === -1) { selected = index; game.speakAction('Pick a piece.'); }
            else { [pieces[selected], pieces[index]] = [pieces[index], pieces[selected]]; selected = -1; game.speakAction('Swap the pieces.'); }
            panel.draw();
          },
        }, pieceArt(piece)))),
        panel.button(preview ? 'Hide Picture' : 'See Picture', preview ? '收起参考' : '查看参考', () => { preview = !preview; panel.draw(); }),
        preview || done ? svgSpan(fullArt) : null,
      ],
      panel.button('Play Again', '再玩一次', () => { reset(); panel.draw(); }, pending),
      !pending && (done || retry) ? h('p', { role: 'status' }, done ? panel.label(treasure ? 'Treasure found!' : 'Puzzle complete!', treasure ? '找齐宝物啦！' : '拼好啦！') : panel.label('Look again.', '再找一找。')) : null,
    ];
  });
}
