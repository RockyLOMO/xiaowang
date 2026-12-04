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

export function openPuzzle(game: Game, resumePuzzle = false): void {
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
  let swaps: number[] = [];
  let pending = false;
  const reset = (quest?: typeof bound) => {
    bound = quest;
    rows = tier === 1 ? 2 : 3;
    cols = tier === 1 ? 2 : tier === 2 ? 3 : 4;
    pieces = shuffledPieces(rows * cols, quest?.step.mode === 'puzzle' ? activityRng(quest.questId, quest.stepIndex) : rng);
    swaps = [];
    selected = -1;
    preview = false;
    recipeId = rng.pick(['toast', 'donut', 'macaron']);
    stash = rng.shuffle(FLOWERS);
    asked = treasureTargets(tier, quest ? activityRng(quest.questId, quest.stepIndex) : rng).map((id) => flowerOf(id)!);
    found = 0;
    retry = false;
  };
  const puzzleQuest = resumePuzzle ? availableActivity(game, 'puzzle') : undefined;
  if (puzzleQuest) tier = puzzleQuest.step.tier;
  reset(puzzleQuest);
  game.speakPrompt('Tap two pieces to swap them.');
  const treasurePrompt = () => `Find the ${asked[found].colorEn} ${asked[found].en}.`;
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
      // 模式、星级和「心愿挑战」排在同一行（放得下就一行），给下面的内容留出高度
      bound?.step.mode === 'puzzle' ? null : h('div', { class: 'row wrap play-modes' },
        panel.toggle('Puzzle', '拼图', () => { treasure = false; reset(); panel.draw(); game.speakPrompt('Tap two pieces to swap them.'); }, !treasure, pending),
        panel.toggle('Treasure Hunt', '寻宝', () => { treasure = true; reset(); panel.draw(); game.speakPrompt(treasurePrompt()); }, treasure, pending),
        ...(!bound ? ([1, 2, 3] as const).map((level) => panel.toggle('★'.repeat(level), ['一星', '二星', '三星'][level - 1], () => { tier = level; reset(); panel.draw(); }, tier === level, pending)) : []),
        offered && !bound ? panel.button('Wish Round', '心愿挑战', () => { treasure = true; tier = offered.step.tier; reset(offered); panel.draw(); game.speakPrompt(treasurePrompt()); }, pending) : null),
      treasure ? [
        done ? null : h('div', { class: 'row wrap' }, panel.label(`Find the ${next.colorEn} ${next.en}.`, `找一找${next.zh}。`), panel.button('Listen', '听一听', () => game.speakEn(`Find the ${next.colorEn} ${next.en}.`))),
        h('div', { class: 'play-tray row wrap' }, ...stash.map((flower) => h('button', {
          type: 'button', class: 'mini-tile memory-item', disabled: done || asked.slice(0, found).includes(flower),
          onclick: async () => {
            retry = flower !== next;
            if (!retry) found++;
            if (bound && found === asked.length) {
              pending = true;
              panel.draw();
              const saved = await game.do({ type: 'completeActivity', questId: bound.questId, stepIndex: bound.stepIndex, mode: 'treasure', values: asked.map((item) => item.id) });
              pending = false;
              if (!saved) { found--; retry = true; }
            }
            if (panel.body.isConnected) panel.draw();
            if (panel.body.isConnected) game.speakPrompt(retry ? 'Look again.' : found === asked.length ? 'Treasure found!' : treasurePrompt());
          },
        }, svgSpan(renderFlowerSVG(flower.id, 44)), panel.label(flower.en, flower.zh)))),
        h('div', { class: 'row wrap', 'aria-label': 'Treasure collection / 寻宝收集' }, ...asked.slice(0, found).map(({ id }) => svgSpan(renderFlowerSVG(id, 44)))),
        panel.button('Play Again', '再玩一次', () => { reset(bound); panel.draw(); game.speakPrompt(treasurePrompt()); }, pending),
      ] : [
        h('div', { class: 'row wrap' }, panel.label('Tap two pieces to swap them.', '点两块拼图交换位置。'), panel.button('Listen', '听一听', () => game.speakEn('Tap two pieces to swap them.'))),
        // 参考图放在拼图旁边，不占额外的高度
        h('div', { class: 'row wrap puzzle-area' },
          h('div', { class: 'magic-puzzle-board', style: `grid-template-columns: repeat(${cols}, minmax(0, 1fr))` }, ...pieces.map((piece, index) => h('button', {
            type: 'button', class: 'mini-tile', 'data-piece': piece, disabled: done, 'aria-pressed': selected === index,
            'aria-label': `Piece at position ${index + 1} / 第 ${index + 1} 格的拼图`,
            onclick: async () => {
              if (selected === index) selected = -1;
              else if (selected === -1) {
                selected = index;
                const row = index < cols ? 'top' : index >= cols * (rows - 1) ? 'bottom' : 'middle';
                game.speakAction(`${row} row, piece ${index % cols + 1}.`);
              } else {
                swaps.push(selected, index);
                [pieces[selected], pieces[index]] = [pieces[index], pieces[selected]];
                selected = -1;
                const solved = pieces.every((piece, i) => piece === i);
                if (solved && bound?.step.mode === 'puzzle') {
                  pending = true;
                  panel.draw();
                  const saved = await game.do({ type: 'completeActivity', questId: bound.questId, stepIndex: bound.stepIndex, mode: 'puzzle', values: swaps });
                  pending = false;
                  if (saved) bound = undefined;
                  else { reset(bound); retry = true; }
                }
                if (panel.body.isConnected) game.speakPrompt(retry ? 'Try the picture again.' : solved ? `Puzzle complete! You matched ${pieces.length} pieces.` : 'Swap the pieces.');
              }
              if (!panel.body.isConnected) return;
              panel.draw();
            },
          }, pieceArt(piece)))),
          preview || done ? svgSpan(fullArt, 'puzzle-reference') : null),
        h('div', { class: 'row wrap' },
          panel.button(preview ? 'Hide Picture' : 'See Picture', preview ? '收起参考' : '查看参考', () => { preview = !preview; panel.draw(); }),
          panel.button('Play Again', '再玩一次', () => { reset(bound); panel.draw(); game.speakPrompt('Tap two pieces to swap them.'); }, pending)),
      ],
      !pending && (done || retry) ? h('p', { role: 'status' }, done ? panel.label(treasure ? 'Treasure found!' : 'Puzzle complete!', treasure ? '找齐宝物啦！' : '拼好啦！') : panel.label('Look again.', '再找一找。')) : null,
    ];
  });
}
