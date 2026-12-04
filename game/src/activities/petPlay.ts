import type { Game } from '../game';
import type { Tier } from '../core/types';
import { activityRng, pairDeck, petRoute, routeNeighbors } from '../core/playActivities';
import { Rng, makeId } from '../core/rng';
import { renderPetSVG } from '../renderers/pets';
import { artNode, svgSpan } from '../ui/art';
import { h } from '../ui/dom';
import { availableActivity, playPanel } from './playPanel';

const TOYS = [
  ['furn.teddy', 'Teddy Bear', '小熊玩偶'], ['item.petacc_bow', 'Bow', '蝴蝶结'],
  ['furn.toy_phone', 'Toy Phone', '玩具电话'], ['furn.flower', 'Flower', '花朵'],
  ['furn.toy_kitchen', 'Toy Kitchen', '玩具厨房'], ['furn.plant', 'Plant', '盆栽'],
] as const;
type Mode = 'pairs' | 'give' | 'route';

export function openPetPlay(game: Game, onClose?: () => void): void {
  const def = game.content.petDef(game.s.pet.kind);
  if (!def || !game.s.pet.unlockedActions.includes('play')) return;
  const rng = new Rng(makeId('pet-play'));
  let mode: Mode = 'pairs';
  let tier: Tier = 1;
  let order: number[];
  let deck: number[];
  let shown: number[];
  let matched: Set<number>;
  let given: number[];
  let cell: number;
  let blocked: Set<number>;
  let done: boolean;
  let bound: ReturnType<typeof availableActivity>;
  let pending = false;
  let message: 'match' | 'retry' | '';
  const reset = (quest?: typeof bound) => {
    bound = quest;
    order = rng.shuffle(TOYS.map((_, index) => index)).slice(0, [3, 4, 6][tier - 1]);
    deck = rng.shuffle([...order, ...order]);
    if (quest) deck = pairDeck(quest.step.tier, activityRng(quest.questId, quest.stepIndex));
    shown = [];
    matched = new Set();
    given = [];
    cell = 0;
    blocked = petRoute(tier, rng);
    done = false;
    message = '';
  };
  reset();
  const art = (index: number, size = 42) => artNode(game.content, TOYS[index][0], { size });
  const pet = (size: number) => svgSpan(renderPetSVG(game.s.pet.kind, def, { accessory: game.s.pet.accessory, happy: true, size }));
  playPanel(game, ['Play with Your Pet', '陪小伙伴玩'], (panel) => {
    const offered = availableActivity(game, 'pairs');
    const finish = async () => {
      done = true;
      pending = true;
      if (bound) {
        const saved = await game.do({ type: 'completeActivity', questId: bound.questId, stepIndex: bound.stepIndex, mode: 'pairs', values: [...matched] });
        if (!saved) { done = false; message = 'retry'; }
      }
      if (done) await game.do({ type: 'petAction', action: 'play' });
      pending = false;
      if (panel.body.isConnected) {
        if (done) game.speakAction('Well done!');
        panel.draw();
      }
    };
    const next = order[given.length];
    const direction = (from: number, to: number) => ({ '-4': 'Up', '4': 'Down', '-1': 'Left', '1': 'Right' })[String(to - from)];
    return [
      // 模式、星级和「心愿挑战」排在同一行（放得下就一行），给下面的内容留出高度
      h('div', { class: 'row wrap play-modes' },
        ...([['pairs', 'Match Pairs', '找配对'], ['give', 'Give Toys', '送玩具'], ['route', 'Follow the Path', '走路线']] as const).map(([id, en, zh]) =>
          panel.toggle(en, zh, () => { mode = id; reset(); panel.draw(); }, mode === id, pending)),
        ...(!bound ? ([1, 2, 3] as const).map((level) =>
          panel.toggle('★'.repeat(level), ['一星', '二星', '三星'][level - 1], () => { tier = level; reset(); panel.draw(); }, tier === level, pending)) : []),
        offered && !bound ? panel.button('Wish Round', '心愿挑战', () => { mode = 'pairs'; tier = offered.step.tier; reset(offered); panel.draw(); }, pending) : null,
      ),
      mode === 'pairs' ? [h('p', null, panel.label('Turn over two cards.', '翻开两张卡，找一样的图案。')),
        h('div', { class: 'play-tray row wrap' }, ...deck.map((toy, index) => {
          const open = matched.has(index) || shown.includes(index);
          return h('button', { type: 'button', class: 'mini-tile memory-item', disabled: done || open,
            'aria-label': open ? TOYS[toy][1] : `Card ${index + 1} / 第 ${index + 1} 张卡`, onclick: () => {
              if (shown.length === 2) shown = [];
              shown.push(index);
              message = '';
              game.speakAction(TOYS[toy][1]);
              if (shown.length === 2) {
                if (deck[shown[0]] === deck[shown[1]]) {
                  shown.forEach((card) => matched.add(card));
                  message = 'match';
                  if (matched.size === deck.length) void finish();
                } else message = 'retry';
              }
              panel.draw();
            },
          }, open ? art(toy) : '★');
        })),
        message === 'retry' ? panel.button('Turn Back', '翻回去', () => { shown = []; message = ''; panel.draw(); }) : null,
      ] : mode === 'give' ? [
        // 小伙伴和它说的话并排，不再单独占一大块留白
        h('div', { class: 'row wrap pet-ask' }, pet(72),
          done ? panel.label('All toys delivered!', '玩具都送出去啦！') : h('div', { class: 'pet-ask-text' },
            panel.label(`Can I have the ${TOYS[next][1].toLowerCase()}?`, `可以把${TOYS[next][2]}给我吗？`),
            panel.button('Listen', '听一听', () => game.speakEn(`Can I have the ${TOYS[next][1].toLowerCase()}?`)))),
        h('div', { class: 'row wrap' }, ...order.map((toy) => h('button', {
          type: 'button', class: 'mini-tile memory-item', disabled: done || given.includes(toy), onclick: () => {
            if (toy !== next) message = 'retry';
            else {
              given.push(toy);
              message = 'match';
              game.speakAction(TOYS[toy][1]);
              if (given.length === tier) void finish();
            }
            panel.draw();
          },
        }, art(toy, 36), panel.label(TOYS[toy][1], TOYS[toy][2])))),
        h('div', { class: 'play-tray row wrap pet-given', 'aria-label': 'Toys delivered / 已送玩具' }, ...given.map((toy) => art(toy, 30))),
      ] : [h('p', null, panel.label('Help your pet reach the toy.', '点相邻格，带小伙伴找到玩具。')),
        h('div', { class: 'pet-play-path', role: 'group', 'aria-label': 'Path / 路线' }, ...Array.from({ length: 16 }, (_, index) => {
          const canMove = routeNeighbors(cell).includes(index) && !blocked.has(index);
          return h('button', { type: 'button', class: 'mini-tile', disabled: done || !canMove, 'aria-label': canMove ? direction(cell, index) : `Space ${index + 1}`,
            onclick: () => { const label = direction(cell, index); cell = index; game.speakAction(label ?? 'Move'); if (cell === 15) void finish(); panel.draw(); },
          }, cell === index ? pet(40) : index === 15 ? art(next, 34) : blocked.has(index) ? artNode(game.content, 'furn.plant', { size: 30 }) : '·');
        })),
      ],
      panel.button('Play Again', '再玩一次', () => { reset(); panel.draw(); }, pending),
      !pending && (done || message) ? h('p', { role: 'status' }, done ? panel.label('Well done!', '完成啦！') : message === 'match' ? panel.label('You got it!', '找对啦！') : panel.label('Try again.', '再试一次。')) : null,
    ];
  }, { onClose });
}
