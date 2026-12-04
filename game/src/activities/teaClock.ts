import type { Game } from '../game';
import { generateMathTask } from '../core/mathgen';
import { Rng, makeId } from '../core/rng';
import type { Tier } from '../core/types';
import { h, svgNode } from '../ui/dom';
import { playPanel } from './playPanel';

function clockFace(minutes: number): Element {
  const numbers = Array.from({ length: 12 }, (_, i) => {
    const angle = i * Math.PI / 6;
    return `<text x="${50 + 34 * Math.sin(angle)}" y="${53 - 34 * Math.cos(angle)}" text-anchor="middle" fill="#4B286C" font-size="10">${i || 12}</text>`;
  }).join('');
  return svgNode(`<svg class="clock-face" width="100" height="100" viewBox="0 0 100 100" aria-hidden="true">
    <circle cx="50" cy="50" r="46" fill="#FFF8DC" stroke="#C084FC" stroke-width="4"/>
    ${numbers}
    <path d="M50 50V30" stroke="#BE185D" stroke-width="4" stroke-linecap="round" transform="rotate(${minutes / 2} 50 50)"/>
    <path d="M50 50V20" stroke="#2563EB" stroke-width="3" stroke-linecap="round" transform="rotate(${minutes % 60 * 6} 50 50)"/>
    <circle cx="50" cy="50" r="3" fill="#4B286C"/>
  </svg>`);
}

export function openTeaClock(game: Game): void {
  if (game.s.settings.curriculum !== 'both') return;
  const rng = new Rng(makeId('tea-clock'));
  let tier: Tier = 1;
  let target: number;
  let options: number[];
  let done: boolean;
  let retried: boolean;
  const reset = () => {
    target = generateMathTask('time', rng, tier - 1).answer;
    options = rng.shuffle([target, (target + 60) % 720, (target + (tier === 1 ? 120 : tier === 2 ? 30 : 15)) % 720]);
    done = false;
    retried = false;
  };
  reset();
  const clockText = (minutes: number) => `${Math.floor(minutes / 60) || 12}:${String(minutes % 60).padStart(2, '0')}`;
  playPanel(game, ['Tea Time', '茶会时间'], (panel) => {
    const time = clockText(target);
    const question = `Which clock shows ${time}?`;
    return [
      h('div', { class: 'row wrap' }, ...([1, 2, 3] as const).map((level) => panel.toggle('★'.repeat(level), ['一星', '二星', '三星'][level - 1], () => { tier = level; reset(); panel.draw(); }, tier === level))),
      h('div', { class: 'row wrap' }, panel.label(question, `哪张钟面显示 ${time}？`), panel.button('Listen', '听一听', () => game.speakEn(question))),
      h('div', { class: 'row wrap' }, ...options.map((minutes, index) => h('button', {
        type: 'button', class: 'mini-tile memory-item', 'data-time': clockText(minutes),
        'aria-label': `Clock ${index + 1}, ${clockText(minutes)} / 钟面 ${index + 1}`, disabled: done,
        onclick: () => {
          done = minutes === target;
          if (done) {
            game.speakAction(`It is ${time}.`);
            void game.do({ type: 'learning', skillIds: ['math.time'], outcome: retried ? 'hinted' : 'independent', label: '认识钟面' });
          } else retried = true;
          panel.draw();
        },
      }, clockFace(minutes)))),
      panel.button('Play Again', '再玩一次', () => { reset(); panel.draw(); }),
      done || retried ? h('p', { role: 'status' }, done ? panel.label('It is tea time!', '到茶会时间啦！') : panel.label('Try again.', '再看一看钟面。')) : null,
    ];
  });
}
