import type { Game } from '../game';
import type { ItemDef, Look, Slot } from '../core/types';
import { outfitMatches, type PlayLevel } from '../core/playActivities';
import { Rng, makeId } from '../core/rng';
import { renderCharacterSVG } from '../renderers/character';
import { renderItemIconSVG } from '../renderers/items';
import { h } from '../ui/dom';
import { svgSpan } from '../ui/art';
import { playPanel } from './playPanel';

const SLOTS = ['dress', 'shoes', 'crown'] as const;

export function openOutfitMemory(game: Game): void {
  const npc = game.content.npcs.get('princess') ?? game.content.guide();
  const base = npc.look;
  let level: PlayLevel = 1;
  let slots: Slot[];
  let choices: ItemDef[];
  let target: Look;
  let actual: Look;
  let showing: boolean;
  let hinted: boolean;
  let result = '';
  let presetSaved = false;
  const reset = (value: PlayLevel) => {
    const rng = new Rng(makeId('outfit'));
    level = value;
    slots = SLOTS.slice(0, value === 'free' ? 3 : value);
    actual = { ...base, outfit: { ...base.outfit } };
    target = { ...base, outfit: { ...base.outfit } };
    choices = slots.flatMap((slot) => {
      const available = rng.shuffle(game.content.raw.items.items.filter((item) => item.slot === slot && !item.none && item.id !== base.outfit[slot]));
      const pool = value === 'free' ? available.filter((item) => game.s.inventory.ownedItems.includes(item.id)) : available;
      const pair = pool.slice(0, slots.length === 1 ? 3 : 2);
      if (value !== 'free') target.outfit[slot] = rng.pick(pair).id;
      return pair;
    });
    showing = level !== 'free';
    hinted = false;
    result = '';
    presetSaved = false;
  };
  reset(1);
  playPanel(game, ['Outfit Memory', '搭配记忆'], (panel) => {
    const done = result === 'match' || result === 'hinted';
    const shown = showing ? target : actual;
    const picked = slots.filter((slot) => actual.outfit[slot] !== base.outfit[slot]);
    const ownsChoices = picked.every((slot) => game.s.inventory.ownedItems.includes(actual.outfit[slot]!));
    return [
      panel.levels((next) => { reset(next); panel.draw(); }, level),
      h('p', null, showing ? panel.label('Remember this outfit.', '记住这套搭配。') : panel.label('Dress your friend.', '给朋友搭配。')),
      h('div', { class: 'memory-preview', 'data-phase': showing ? 'reference' : 'dress' }, svgSpan(renderCharacterSVG(shown, game.content, { still: true, species: npc.species }))),
      showing ? panel.button('I Remember', '我记好啦', () => {
        showing = false;
        game.speakAction('Dress your friend.');
        panel.draw();
      }) : h('div', { class: 'row wrap' }, ...choices.map((item) => h('button', {
        type: 'button', class: 'mini-tile memory-item', disabled: done,
        'aria-pressed': actual.outfit[item.slot as Slot] === item.id,
        onclick: () => {
          actual.outfit[item.slot as Slot] = item.id;
          result = '';
          presetSaved = false;
          game.speakAction(item.en);
          panel.draw();
        },
      }, svgSpan(renderItemIconSVG(item, 48)), panel.label(item.en, item.zh)))),
      h('div', { class: 'row wrap' },
        !showing && level !== 'free' ? panel.button('See Again', '再看一眼', () => { showing = true; hinted = true; panel.draw(); }, done) : null,
        !showing && level !== 'free' ? panel.button('Check Outfit', '确认搭配', () => {
          result = outfitMatches(actual.outfit, target.outfit, slots) ? (hinted ? 'hinted' : 'match') : 'retry';
          if (result !== 'retry') game.speakAction('The outfits match!');
          panel.draw();
        }, done) : null,
        panel.button('Play Again', '再玩一次', () => { reset(level); panel.draw(); }),
      ),
      level === 'free' && picked.length > 0 ? (ownsChoices ? panel.button('Save Outfit', '保存搭配', async () => {
        const outfit = { ...game.s.profile.outfit };
        for (const slot of picked) outfit[slot] = actual.outfit[slot];
        presetSaved = true;
        panel.draw();
        if (await game.do({ type: 'savePreset', name: 'Guest Look', outfit })) game.speakAction('Outfit saved.');
        else { presetSaved = false; panel.draw(); }
      }, presetSaved) : h('p', null, panel.label('Choose items you own to save an outfit.', '选择已拥有的衣物后就能保存搭配。'))) : null,
      result ? h('p', { role: 'status' }, result === 'retry' ? panel.label('Try another item.', '再换一件试试。') : panel.label('The outfits match!', result === 'hinted' ? '参考后搭配成功！' : '搭配成功！')) : null,
    ];
  });
}
