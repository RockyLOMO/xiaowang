import type { Game } from '../game';
import { activityRng, givePortion, sharingComplete, sharingTargets, type PlayLevel } from '../core/playActivities';
import { renderFoodSVG } from '../renderers/food';
import { renderNpcAvatarSVG } from '../renderers/npcs';
import { h } from '../ui/dom';
import { svgSpan } from '../ui/art';
import { availableActivity, playPanel } from './playPanel';
import { openPlateMath } from './plateMath';

export function openSharing(game: Game, recipeId = 'cookie', toppings: string[] = []): void {
  const recipe = game.content.recipes.get(recipeId);
  if (!recipe) return;
  let level: PlayLevel = 'free';
  let alternate = false;
  let targets = sharingTargets(level, alternate);
  let plates = targets.map(() => 0);
  let status = '';
  let finished = false;
  let bound: ReturnType<typeof availableActivity>;
  let pending = false;
  const friends = ['mimi', 'bear', 'kitty'].map((id) => game.content.npcs.get(id)!);
  const names = ['Mimi', 'Bear', 'Kitty'];
  const reset = (next: PlayLevel, quest?: typeof bound) => {
    bound = quest;
    level = next;
    alternate = quest ? activityRng(quest.questId, quest.stepIndex).chance(0.5) : !alternate;
    targets = sharingTargets(level, alternate);
    plates = targets.map(() => 0);
    status = '';
    finished = false;
  };
  const art = () => svgSpan(renderFoodSVG(recipe, toppings, 42));
  playPanel(game, ['Share with Friends', '朋友分餐'], (panel) => {
    const total = targets.reduce((sum, count) => sum + count, 0);
    const left = total - plates.reduce((sum, count) => sum + count, 0);
    const change = (plate: number, delta: 1 | -1) => {
      if (finished || pending) return;
      const next = givePortion(plates, total, plate, delta);
      if (next[plate] === plates[plate]) return;
      plates = next;
      status = '';
      game.speakAction(delta > 0 ? 'One for ' + names[plate] + '.' : 'Take one back.');
      panel.draw();
    };
    const offered = availableActivity(game, 'sharing');
    return [
      !bound ? panel.levels((next) => { reset(next); panel.draw(); }, level) : null,
      offered && !bound ? panel.button('Wish Round', '心愿挑战', () => { reset(offered.step.tier, offered); panel.draw(); }) : null,
      h('p', null, panel.label(level === 'free' ? 'Share any way you like.' : level === 3 ? 'Give each friend what they ask for.' : 'Give everyone the same amount.', level === 'free' ? '按自己喜欢的方式分。' : level === 3 ? '按每位朋友的心愿分点心。' : '给每位朋友一样多。')),
      h('div', { class: 'play-tray', 'data-left': left }, panel.label(left + ' left', '还剩 ' + left + ' 份'), h('div', { class: 'row wrap' }, ...Array.from({ length: left }, art))),
      h('div', { class: 'play-grid' }, ...plates.map((count, index) => h('section', { class: 'glass-card play-card', 'data-count': count },
        svgSpan(renderNpcAvatarSVG(friends[index].species, true, 48)), panel.label(names[index], friends[index].name),
        level === 3 ? panel.label('I want ' + targets[index], '我想要 ' + targets[index] + ' 份') : null,
        panel.button('Give One', '分一份', () => change(index, 1), finished || left === 0),
        h('div', { class: 'row wrap' }, ...Array.from({ length: count }, () => h('button', {
          type: 'button', class: 'mini-tile', disabled: finished, 'aria-label': 'Take back / 取回一份', onclick: () => change(index, -1),
        }, art()))),
      ))),
      h('div', { class: 'row wrap' },
        panel.button('Check', '确认', async () => {
          finished = level === 'free' || sharingComplete(plates, targets);
          if (finished && bound) {
            pending = true;
            panel.draw();
            finished = await game.do({ type: 'completeActivity', questId: bound.questId, stepIndex: bound.stepIndex, mode: 'sharing', values: plates });
            pending = false;
          }
          status = finished ? 'done' : 'retry';
          if (panel.body.isConnected) {
            if (finished) game.speakAction('Thank you for sharing!');
            panel.draw();
          }
        }, pending || finished || left === total),
        panel.button(bound ? 'Free Play' : 'Play Again', bound ? '返回自由玩' : '再玩一次', () => { reset(bound ? 'free' : level); panel.draw(); }, pending),
        !bound && game.s.settings.curriculum === 'both' ? panel.button('Count the Plates', '数一数盘子', () => openPlateMath(game, recipe, toppings)) : null,
      ),
      status ? h('p', { role: 'status' }, status === 'done' ? panel.label('Thank you for sharing!', '谢谢你分享！') : panel.label('Count the plates again.', '再数数每个盘子。')) : null,
    ];
  });
}
