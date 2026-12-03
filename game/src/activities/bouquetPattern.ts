import type { Game } from '../game';
import { FLOWERS, flowerEn, flowerOf } from '../core/garden';
import { Rng, makeId } from '../core/rng';
import type { FlowerId } from '../core/types';
import { matchesSequence, type PlayLevel } from '../core/playActivities';
import { generateMathTask } from '../core/mathgen';
import { renderFlowerSVG } from '../renderers/flowers';
import { svgSpan } from '../ui/art';
import { h } from '../ui/dom';
import { playPanel } from './playPanel';

export function openBouquetPattern(game: Game): void {
  const rng = new Rng(makeId('bouquet'));
  let level: PlayLevel = 'free';
  let target: FlowerId[] = [];
  let cue = 0;
  let slots: (FlowerId | null)[] = Array(5).fill(null);
  let selected: FlowerId | null = null;
  let status = '';
  let retried = false;
  const reset = (next: PlayLevel) => {
    level = next;
    const hint = level === 'free' ? null : generateMathTask('pattern', rng, level - 1).hint;
    target = hint?.kind === 'pattern' ? hint.flowers : [];
    cue = hint?.kind === 'pattern' ? hint.cue : 0;
    slots = Array(target.length || 5).fill(null);
    selected = null;
    status = '';
    retried = false;
  };

  playPanel(game, ['Rainbow Bouquet', '彩虹规律花束'], (panel) => {
    const done = status === 'done';
    const useSlot = (index: number) => {
      if (slots[index]) {
        slots[index] = null;
        game.speakAction('Take out the flower.');
      } else if (selected) {
        slots[index] = selected;
        game.speakAction('Add ' + flowerEn(flowerOf(selected)!, 1) + '.');
      }
      status = '';
      panel.draw();
    };
    return [
      game.s.settings.curriculum === 'both' ? panel.levels((next) => { reset(next); panel.draw(); }, level) : null,
      h('p', null, level === 'free' ? panel.label('Make any bouquet you like.', '插一束你喜欢的花。') : panel.label('Look at the first flowers. Continue the pattern.', '观察开头几朵花，接着摆出同样的规律。')),
      level === 'free' ? null : h('div', { class: 'play-tray row wrap', role: 'group', 'aria-label': 'Pattern / 规律示范' }, ...target.slice(0, cue).map((id) => svgSpan(renderFlowerSVG(id, 44)))),
      h('div', { class: 'row wrap', role: 'group', 'aria-label': 'Flowers / 选花' }, ...FLOWERS.map((f) => h('button', {
        type: 'button', class: 'mini-tile memory-item', 'aria-pressed': f.id === selected, disabled: done,
        onclick: () => { selected = f.id; game.speakAction(f.en); panel.draw(); },
      }, svgSpan(renderFlowerSVG(f.id, 40)), panel.label(f.en, f.zh)))),
      h('div', { class: 'play-tray row wrap', role: 'group', 'aria-label': 'Bouquet / 花束' }, ...slots.map((id, index) => {
        const f = flowerOf(id);
        return h('button', {
          type: 'button', class: 'mini-tile memory-item', disabled: done || (!id && !selected),
          'aria-label': `Slot ${index + 1} ${f?.en ?? 'empty'} / 第 ${index + 1} 位${f?.zh ?? '空位'}`, onclick: () => useSlot(index),
        }, f ? svgSpan(renderFlowerSVG(f.id, 48)) : h('span', { 'aria-hidden': 'true' }, '＋'), h('span', null, String(index + 1)));
      })),
      h('div', { class: 'row wrap' },
        panel.button('Wrap Bouquet', '包好花束', () => {
          status = level === 'free' || matchesSequence(slots, target) ? 'done' : 'retry';
          if (status === 'done') {
            if (level !== 'free') void game.do({ type: 'learning', skillIds: ['math.pattern'], outcome: retried ? 'hinted' : 'independent', label: '花束规律' });
            game.speakAction('Your bouquet is ready!');
          } else retried = true;
          panel.draw();
        }, done || (level === 'free' ? slots.every((id) => id === null) : slots.some((id) => id === null))),
        panel.button('Play Again', '再玩一次', () => { reset(level); panel.draw(); })),
      status ? h('p', { role: 'status' }, status === 'done' ? panel.label('Your bouquet is ready!', '花束做好啦！') : panel.label('Look at the pattern again.', '再看一看开头的规律。')) : null,
    ];
  });
}
