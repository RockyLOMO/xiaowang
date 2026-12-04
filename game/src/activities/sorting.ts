import type { Game } from '../game';
import { activityRng, findSpots, SORT_THINGS, sortTargets, sortingComplete, type FindSpot, type PlayLevel } from '../core/playActivities';
import { Rng, makeId } from '../core/rng';
import { artNode } from '../ui/art';
import { h } from '../ui/dom';
import { celebrate, openModal } from '../ui/feedback';
import { availableActivity, playPanel } from './playPanel';

let sortingDemonstrated = false;

export function openSorting(game: Game, mode: 'sort' | 'find' = 'sort', allowQuest = true): void {
  const rng = new Rng(makeId('sort'));
  let level: PlayLevel = 1;
  let things: (typeof SORT_THINGS)[number][];
  let boxes: readonly (readonly [string, string])[];
  let positions: number[];
  let targets: number[];
  let spots: FindSpot[] = [];
  let selected = -1;
  const finding = mode === 'find';
  let sought = 0;
  let found: number[] = [];
  let showWords = false;
  let done = false;
  let bound: ReturnType<typeof availableActivity>;
  let pending = false;
  const reset = (next: PlayLevel, quest?: typeof bound) => {
    bound = quest;
    level = next;
    things = (quest ? activityRng(quest.questId, quest.stepIndex) : rng).shuffle(SORT_THINGS);
    if (!finding && !quest && level === 1) {
      const essentials = SORT_THINGS.filter((thing) => ['furn.teddy', 'furn.bookshelf', 'furn.plant'].includes(thing.art));
      things = rng.shuffle([...essentials, ...things.filter((thing) => !essentials.includes(thing)).slice(0, 2)]);
    }
    boxes = level === 2 ? [['Tall', '高'], ['Short', '矮']] : level === 3 ? [['Tall Toys', '高的玩具'], ['Other Tall Objects', '其他高的物品'], ['Short Objects', '矮的物品']] :
      [['Toys', '玩具'], ['Reading Corner', '读书角'], ['Plants', '花草']];
    targets = sortTargets(things, level);
    spots = finding ? findSpots(things.map((thing) => thing.art)) : [];
    positions = things.map(() => -1);
    selected = -1;
    sought = rng.int(0, things.length - 1);
    found = [];
    showWords = false;
    done = false;
  };
  const where = (index: number) => ['on the left', 'in the middle', 'on the right'][spots[index].side];
  const findLine = () => level === 3 ? 'Find two plants.' : `Find the ${things[sought].en.toLowerCase()}${level === 2 ? ` ${where(sought)}` : ''}.`;
  const narrate = () => game.speakPrompt(finding ? findLine() : 'Pick a toy, then put it in a box.');
  reset(1);
  narrate();
  playPanel(game, finding ? ['Find Objects', '场景找物'] : ['Toy Sorting', '整理玩具'], (panel) => {
    const offered = allowQuest && !finding ? availableActivity(game, 'sorting') : undefined;
    const result = (en: string, zh: string, success = false) => {
      const label = success ? panel.label('Well Done!', '太棒啦！') : panel.label('Try Again', '再试一次');
      openModal({ title: success ? 'Well Done! / 太棒啦！' : 'Try Again / 再试一次', titleContent: label, kind: success ? 'reward' : 'notice', className: 'modal-notice',
        content: h('p', { class: 'activity-result' }, panel.label(en, zh)),
        actions: [{ label: panel.label('OK', '知道啦'), variant: success ? 'pink' : 'cream' }] });
      if (success) celebrate();
    };
    const target = things[sought];
    const canHear = game.s.settings.voice && game.s.settings.actionVoice && game.voice.canSpeakEnglish(game.content, game.content.clipKey(findLine()));
    const hint = level === 3 ? '找出两件花草物品。' : `找一找${level === 2 ? ['左边', '中间', '右边'][spots[sought].side] + '的' : ''}${target.zh}。`;
    const select = (index: number) => {
      if (done) return;
      if (finding) {
        const correct = level === 3 ? ['furn.plant', 'furn.flower'].includes(things[index].art) : index === sought;
        if (correct) found.push(index);
        done = found.length === (level === 3 ? 2 : 1);
        game.speakPrompt(done ? `You found ${level === 3 ? 'two plants' : `the ${things[index].en.toLowerCase()}`}!` : correct ? 'One more plant.' : 'Look again.');
        panel.draw();
        if (done) result('You found it!', '找到啦！', true);
        else if (!correct) result('Look again.', '再仔细找一找。');
        return;
      } else {
        if (positions[index] !== -1) positions[index] = -1;
        selected = selected === index ? -1 : index;
        game.speakAction(things[index].en);
      }
      panel.draw();
    };
    const place = (index: number, box: number) => {
      if (!things[index] || done || pending) return;
      const correct = level === 'free' || targets[index] === box;
      if (correct) positions[index] = box;
      selected = -1;
      sortingDemonstrated = true;
      game.speakPrompt(correct ? `Put the ${things[index].en.toLowerCase()} here. Well done!` : 'Try a different place.');
      panel.draw();
      if (!correct) result('Try a different place.', '试试放到别的地方。');
    };
    const tiles = (position: number) => things.flatMap((thing, index) => positions[index] !== position ? [] : [
      (() => {
        // 找物：按「墙上 / 桌上 / 地上」三层错落摆放；左右由 findSpots 分侧，和英文提示（on the left / in the middle / on the right）一致。
        // 具体像素由样式按 data-* 决定（宽屏三层、窄屏四层），这里只给出「哪一侧、哪一层、偏左还是偏右」
        const spot = finding ? spots[index] : undefined;
        return h('button', {
          type: 'button', class: finding ? `find-prop${found.includes(index) ? ' found' : ''}` : `mini-tile memory-item${position >= 0 && (level === 'free' || targets[index] === position) ? ' sorted' : ''}`,
          dataset: spot ? { side: String(spot.side), offset: String(spot.offset), layer: spot.layer, front: String(spot.front) } : undefined,
          disabled: done || found.includes(index), 'aria-label': finding ? `${thing.en} / ${thing.zh}` : undefined,
          draggable: !finding && !done ? 'true' : 'false',
          ondragstart: (event: DragEvent) => event.dataTransfer?.setData('application/x-town-sort', String(index)),
          'aria-pressed': index === selected, onclick: () => select(index),
        }, artNode(game.content, thing.art, { size: finding ? 66 : thing.tall ? 48 : 32 }), finding ? null : panel.label(thing.en, thing.zh),
          !finding && (level === 2 || level === 3) ? panel.label(thing.tall ? 'Tall' : 'Short', thing.tall ? '高' : '矮') : null);
      })(),
    ]);
    return [
      offered && !bound ? panel.button('Wish Round', '心愿挑战', () => { reset(offered.step.tier, offered); panel.draw(); narrate(); }) : null,
      !bound ? panel.levels((next) => { reset(next); panel.draw(); narrate(); }, level) : null,
      finding ? h('div', { class: 'row wrap' },
        h('p', null, found.length === 1 && !done ? panel.label('One more plant.', '再找一件花草物品。') : showWords || !canHear || done ? panel.label(findLine(), hint) : panel.label('Listen, then tap the object.', '听一听，再点物品。')),
        panel.button('Listen', '听一听', () => game.speakEn(findLine())),
        canHear && !showWords && !done ? panel.button('Show Words', '看文字', () => { showWords = true; panel.draw(); }) : null,
      ) : !sortingDemonstrated ? h('p', { class: 'sort-demo' }, artNode(game.content, 'furn.teddy', { size: 32 }), h('span', { 'aria-hidden': 'true' }, '→'), artNode(game.content, 'furn.toybox', { size: 38 }), panel.label('Pick a toy, then tap its box, or drag it.', '点玩具再点箱子，也可以拖进去。')) : null,
      h('div', { class: finding ? 'find-room' : 'play-tray row wrap' }, finding ? h('div', { class: 'find-table', 'aria-hidden': 'true' }) : null, ...tiles(-1)),
      finding ? null : h('div', { class: 'play-grid sort-boxes' }, ...boxes.map(([en, zh], i) => h('section', {
        class: 'glass-card play-card',
        ondragover: (event: DragEvent) => { if (event.dataTransfer?.types.includes('application/x-town-sort')) event.preventDefault(); },
        ondrop: (event: DragEvent) => {
          const item = event.dataTransfer?.getData('application/x-town-sort');
          if (item) { event.preventDefault(); place(Number(item), i); }
        },
      },
        // 盒子标题和「放这里」排在同一行：三个盒子不用各占三层高度
        h('div', { class: 'row between wrap sort-box-head' }, artNode(game.content, ['furn.toybox', 'furn.bookshelf', 'furn.plant'][i], { size: 40 }), panel.label(en, zh), panel.button('Put Here', '放这里', () => place(selected, i), selected < 0 || done)),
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
          if (panel.body.isConnected) {
            game.speakPrompt(done ? 'All tidy!' : 'Some toys need a different place.');
            panel.draw();
            if (done && !bound) result('All tidy!', '整理好啦！', true);
            if (!done) result('Some toys still need a place.', '还有物品需要整理。');
          }
        }, pending || done || positions.every((position) => position < 0)),
        panel.button(finding ? 'Next Round' : 'Play Again', finding ? '下一轮' : '再玩一次', () => { reset(bound ? 'free' : level); panel.draw(); narrate(); }, pending),
      ),
    ];
  });
}
