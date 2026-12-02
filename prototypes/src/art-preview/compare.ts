/**
 * 历史版本对照：同一个视口下，三个已有版本的基线截图和新的两套风格排成一行。
 * 老版本的截图来自 review/baseline/（`npm run baseline` 生成）；S1 / S2 是 review/e1 里的真实浏览器截图
 * （`npm run capture` 生成，不是生成图）。缩略图只有两百像素宽，看细节要点开原图或进「关键画面」页。
 */
import { STYLE_IDS } from '../shared/palette.ts';
import { VIEW_NAMES, type ViewName } from '../shared/layout.ts';
import { link, make, picture, segment } from '../shared/dom.ts';
import { mountShell, ROUTES, VIEW_LABEL } from './shell.ts';

/** 只把对照要用的那几张基线图打进包里 */
const baseline = import.meta.glob<string>('../../review/baseline/{orig,game,next}-{desktop,phone,small}-{03-bakery,05-bakery,05-taskboard,06-reward-b,08-reward-b,07-reward}.png', {
  eager: true,
  query: '?url',
  import: 'default',
});
/** 新画面的截图：刚进店的那一张，和金币落进金币栏的那一张（`npm run capture` 之后才有） */
const fresh = import.meta.glob<string>('../../review/e1/scene-{s1,s2}-{desktop,phone,small}{,-coins}.png', { eager: true, query: '?url', import: 'default' });

const OLD: ReadonlyArray<readonly [string, string]> = [
  ['orig', '原始单文件 HTML'],
  ['game', 'game/（P1）'],
  ['next', 'game-next/'],
];
/** 每一行对照：老版本用哪张基线图，新画面用哪一张截图的后缀 */
const ROWS: ReadonlyArray<{ title: string; freshSuffix: string; shots: Readonly<Record<string, string>> }> = [
  { title: '甜品店：做订单的时候', freshSuffix: '', shots: { orig: '03-bakery', game: '05-bakery', next: '05-taskboard' } },
  { title: '奖励反馈', freshSuffix: '-coins', shots: { orig: '06-reward-b', game: '08-reward-b', next: '07-reward' } },
];

const find = (table: Record<string, string>, suffix: string): string | null => Object.entries(table).find(([key]) => key.endsWith(suffix))?.[1] ?? null;

export function mountCompare(root: HTMLElement, view: ViewName): () => void {
  const main = mountShell(root, 'compare');
  make('h2', '', main, '历史版本对照');
  make('p', '', main, '左边三个是已有版本的基线截图（只有测试角色和默认数据），右边两个是这次的小样，都是同一个视口下的真实浏览器画面。基线的数字和截图索引在 prototypes/review/baseline.md。');
  make('p', '', main, '缩略图只有两百像素宽，只适合比整体观感；细节请点开原图（prototypes/review/baseline/、prototypes/review/e1/），或用小样下面的链接看真实大小。');
  const toolbar = make('div', 'compare-toolbar', main);
  segment(toolbar, '视口', VIEW_NAMES.map((v) => [v, VIEW_LABEL[v]] as const), view, (v) => {
    window.location.hash = ROUTES.compare(v);
  });

  for (const row of ROWS) {
    const section = make('section', 'compare-row', main);
    make('h3', '', section, row.title);
    const grid = make('div', 'compare-grid', section);
    for (const [key, label] of OLD) {
      const card = make('article', 'compare-card', grid);
      make('h4', '', card, label);
      const src = find(baseline, `/${key}-${view}-${row.shots[key]}.png`);
      if (src) picture('', src, card, `${label}：${row.title}`);
      else make('p', 'missing', card, '没有这张基线截图。在 prototypes/ 里运行 npm run baseline。');
    }
    for (const style of STYLE_IDS) {
      const tag = style.toUpperCase();
      const card = make('article', 'compare-card is-new', grid);
      make('h4', '', card, `${tag}（这次的小样）`);
      const src = find(fresh, `/scene-${style}-${view}${row.freshSuffix}.png`);
      if (src) picture('', src, card, `${tag}：${row.title}`);
      else make('p', 'missing', card, '还没有这一张截图。在 prototypes/ 里运行 npm run capture。');
      link('card-link', '打开真实大小 →', ROUTES.scene(style, view), card);
    }
  }
  return () => undefined;
}
