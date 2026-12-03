import type { Game } from '../game';
import { activityRng, SORT_THINGS, sortTargets, sortingComplete, type PlayLevel } from '../core/playActivities';
import { Rng, makeId } from '../core/rng';
import { artNode } from '../ui/art';
import { h } from '../ui/dom';
import { availableActivity, playPanel } from './playPanel';

export function openSorting(game: Game): void {
  const rng = new Rng(makeId('sort'));
  let level: PlayLevel = 1;
  let things = rng.shuffle(SORT_THINGS);
  let boxes: readonly (readonly [string, string])[];
  let positions: number[];
  let targets: number[];
  let selected = -1;
  let finding = false;
  let sought = 0;
  let done = false;
  let bound: ReturnType<typeof availableActivity>;
  let pending = false;
  let status = '';
  const reset = (next: PlayLevel, quest?: typeof bound) => {
    bound = quest;
    level = next;
    things = (quest ? activityRng(quest.questId, quest.stepIndex) : rng).shuffle(SORT_THINGS);
    boxes = level === 2 ? [['Tall', '高'], ['Short', '矮']] : level === 3 ? [['Tall Toys', '高的玩具'], ['Other Tall Objects', '其他高的物品'], ['Short Objects', '矮的物品']] :
      [['Toys', '玩具'], ['Reading Corner', '读书角'], ['Plants', '花草']];
    targets = sortTargets(things, level);
    positions = things.map(() => -1);
    selected = -1;
    sought = rng.int(0, things.length - 1);
    status = '';
    done = false;
  };
  reset(1);
  playPanel(game, ['Toy Sorting', '整理玩具与找物'], (panel) => {
    const offered = availableActivity(game, 'sorting');
    const target = things[sought];
    const findLine = 'Find the ' + target.en.toLowerCase() + '.';
    const select = (index: number) => {
      if (done) return;
      if (finding) {
        done = index === sought;
        status = done ? 'done' : 'try';
        if (done) game.speakAction(things[index].en);
      } else {
        if (positions[index] !== -1) positions[index] = -1;
        selected = selected === index ? -1 : index;
        game.speakAction(things[index].en);
        status = '';
      }
      panel.draw();
    };
    const tiles = (position: number) => things.flatMap((thing, index) => positions[index] !== position ? [] : [
      h('button', {
        type: 'button', class: 'mini-tile memory-item', disabled: done,
        'aria-pressed': index === selected, onclick: () => select(index),
      }, artNode(game.content, thing.art, { size: thing.tall ? 48 : 32 }), panel.label(thing.en, thing.zh),
      !finding && (level === 2 || level === 3) ? panel.label(thing.tall ? 'Tall' : 'Short', thing.tall ? '高' : '矮') : null),
    ]);
    return [
      h('div', { class: 'row wrap' },
        panel.button('Sort', '整理', () => { finding = false; reset(level); panel.draw(); }, pending || !finding),
        panel.button('Find', '找物', () => { finding = true; reset(level); game.speakAction('Find the ' + things[sought].en.toLowerCase() + '.'); panel.draw(); }, pending || finding),
        offered && !bound ? panel.button('Wish Round', '心愿挑战', () => { finding = false; reset(offered.step.tier, offered); panel.draw(); }) : null,
      ),
      finding ? h('p', null, panel.label(findLine, '找一找' + target.zh + '。'), panel.button('Listen', '听一听', () => game.speakEn(findLine))) :
        !bound ? panel.levels((next) => { reset(next); panel.draw(); }, level) : null,
      h('div', { class: 'play-tray row wrap' }, ...tiles(-1)),
      finding ? null : h('div', { class: 'play-grid' }, ...boxes.map(([en, zh], i) => h('section', { class: 'glass-card play-card' },
        panel.label(en, zh),
        panel.button('Put Here', '放这里', () => {
          if (selected < 0 || done) return;
          positions[selected] = i;
          selected = -1;
          game.speakAction('In the box.');
          panel.draw();
        }, selected < 0 || done),
        h('div', { class: 'row wrap' }, ...tiles(i)),
      ))),
      h('div', { class: 'row wrap' },
        finding ? null : panel.button('Check', '确认', async () => {
          done = level === 'free' || sortingComplete(positions, targets);
          if (done && bound) {
            pending = true;
            panel.draw();
            done = await game.do({ type: 'completeActivity', questId: bound.questId, stepIndex: bound.stepIndex, mode: 'sorting', values: positions });
            pending = false;
          }
          status = done ? 'done' : 'try';
          if (panel.body.isConnected) {
            if (done) game.speakAction('All tidy!');
            panel.draw();
          }
        }, pending || done || positions.every((position) => position < 0)),
        panel.button('Play Again', '再玩一次', () => { reset(bound ? 'free' : level); panel.draw(); }, pending),
      ),
      status ? h('p', { role: 'status' }, status === 'done' ? panel.label(finding ? 'You found it!' : 'All tidy!', finding ? '找到啦！' : '整理好啦！') : panel.label('Try again.', '再试一次。')) : null,
    ];
  });
}
