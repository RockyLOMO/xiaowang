import type { Game } from '../game';
import { sortingComplete, type PlayLevel } from '../core/playActivities';
import { Rng, makeId } from '../core/rng';
import { artNode } from '../ui/art';
import { h } from '../ui/dom';
import { playPanel } from './playPanel';

const THINGS = [
  { art: 'furn.teddy', en: 'Teddy Bear', zh: '小熊玩偶', kind: 0, tall: true },
  { art: 'furn.toy_phone', en: 'Toy Phone', zh: '小屋电话', kind: 0, tall: false },
  { art: 'furn.toy_kitchen', en: 'Toy Kitchen', zh: '玩具厨房', kind: 0, tall: true },
  { art: 'furn.bookshelf', en: 'Bookshelf', zh: '书架', kind: 1, tall: true },
  { art: 'furn.wallshelf', en: 'Wall Shelf', zh: '墙面小架', kind: 1, tall: false },
  { art: 'furn.rainbow_desk', en: 'Desk', zh: '彩虹书桌', kind: 1, tall: true },
  { art: 'furn.flower', en: 'Flower', zh: '花朵', kind: 2, tall: false },
  { art: 'furn.plant', en: 'Plant', zh: '盆栽', kind: 2, tall: true },
  { art: 'furn.bouquet_rack', en: 'Bouquet Rack', zh: '花束展示架', kind: 2, tall: true },
] as const;

export function openSorting(game: Game): void {
  const rng = new Rng(makeId('sort'));
  let level: PlayLevel = 1;
  let things = rng.shuffle(THINGS);
  let boxes: readonly (readonly [string, string])[];
  let positions: number[];
  let targets: number[];
  let selected = -1;
  let finding = false;
  let sought = 0;
  let done = false;
  let status = '';
  const reset = (next: PlayLevel) => {
    level = next;
    things = rng.shuffle(THINGS);
    boxes = level === 2 ? [['Tall', '高'], ['Short', '矮']] : level === 3 ? [['Tall Toys', '高的玩具'], ['Other Tall Objects', '其他高的物品'], ['Short Objects', '矮的物品']] :
      [['Toys', '玩具'], ['Reading Corner', '读书角'], ['Plants', '花草']];
    targets = things.map((thing) => level === 2 ? (thing.tall ? 0 : 1) : level === 3 ? (thing.tall ? (thing.kind === 0 ? 0 : 1) : 2) : thing.kind);
    positions = things.map(() => -1);
    selected = -1;
    sought = rng.int(0, things.length - 1);
    status = '';
    done = false;
  };
  reset(1);
  playPanel(game, ['Toy Sorting', '整理玩具与找物'], (panel) => {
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
        panel.button('Sort', '整理', () => { finding = false; reset(level); panel.draw(); }, !finding),
        panel.button('Find', '找物', () => { finding = true; reset(level); game.speakAction('Find the ' + things[sought].en.toLowerCase() + '.'); panel.draw(); }, finding),
      ),
      finding ? h('p', null, panel.label(findLine, '找一找' + target.zh + '。'), panel.button('Listen', '听一听', () => game.speakEn(findLine))) :
        panel.levels((next) => { reset(next); panel.draw(); }, level),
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
        finding ? null : panel.button('Check', '确认', () => {
          done = level === 'free' || sortingComplete(positions, targets);
          status = done ? 'done' : 'try';
          if (done) game.speakAction('All tidy!');
          panel.draw();
        }, done || positions.every((position) => position < 0)),
        panel.button('Play Again', '再玩一次', () => { reset(level); panel.draw(); }),
      ),
      status ? h('p', { role: 'status' }, status === 'done' ? panel.label(finding ? 'You found it!' : 'All tidy!', finding ? '找到啦！' : '整理好啦！') : panel.label('Try again.', '再试一次。')) : null,
    ];
  });
}
