/**
 * 入口页：说明这是什么、两套风格各一张卡片（里面是真实画面的缩略）、其它页面入口、G1 确认表。
 */
import { ART_STYLES, STYLE_IDS } from '../shared/palette.ts';
import { applyStyle } from '../shared/styleTokens.ts';
import { embedPreview, link, make, releaseEmbeds } from '../shared/dom.ts';
import { mountShell, ROUTES, VIEW_LABEL } from './shell.ts';

const VIEW_ORDER = ['desktop', 'phone', 'small'] as const;

/** G1 用户确认表（docs/13 §6）。只列出来，不打勾：由用户确认。 */
export const G1_ITEMS: string[] = [
  '喜欢的方向：S1 / S2 / 混合 / 都不喜欢。',
  '角色样式满意，能明确识别不同表情。',
  '食物看起来有吸引力，实际小尺寸能分辨。',
  '主场景与游戏 UI 放在一起像游戏，不像题库/普通网页。',
  '手机布局清晰，人物和操作台不被面板挤小。',
  '允许进入三个原型实现。',
];

export function mountEntry(root: HTMLElement): () => void {
  const main = mountShell(root, 'entry');
  make('h2', '', main, 'E1：先看两套美术方向');
  make('p', 'notice', main, '这是实验，不保存正式金币/装备。现在停在 G1（人工确认）：要等你选了方向，才会开始做三个玩法原型。');

  const cards = make('div', 'style-cards', main);
  for (const style of STYLE_IDS) {
    const card = make('article', 'style-card', cards);
    applyStyle(card, style);
    make('h3', '', card, ART_STYLES[style].name);
    make('p', 'tagline', card, ART_STYLES[style].tagline);
    embedPreview(ROUTES.embed(style, 'desktop'), 1280, 800, card, { maxWidth: 460 });
    const row = make('div', 'link-row', card);
    for (const view of VIEW_ORDER) link(view === 'desktop' ? 'btn-link primary' : 'btn-link', `打开：${VIEW_LABEL[view]}`, ROUTES.scene(style, view), row);
    // 只有画面：窗口不小于画面尺寸时就是 1:1（真实的 CSS 像素），适合按目标显示尺寸看
    const pure = make('p', 'text-links', card, '只有画面、按真实尺寸看：');
    VIEW_ORDER.forEach((view, i) => {
      if (i) pure.append(' · ');
      link('', VIEW_LABEL[view].split(' ')[0], ROUTES.embed(style, view), pure);
    });
  }

  const more = make('section', 'section-box', main);
  make('h2', '', more, '还可以看');
  make('p', '', more, '同样的角色姿态、厨房构图和食材，两套风格并排：');
  const list = make('ul', 'plain-links', more);
  link('btn-link', '角色与表情', ROUTES.characters, make('li', '', list));
  link('btn-link', '图标与按钮状态', ROUTES.icons, make('li', '', list));
  link('btn-link', '历史版本对照', ROUTES.compare(), make('li', '', list));

  const about = make('section', 'section-box', main);
  make('h2', '', about, '这些小样是怎么来的');
  make('p', '', about, '这台机器上没有可用的图像生成能力，所以画面里的东西都是程序绘制的原创矢量图（不是 AI 生成图，也不是第三方素材），再转成无损 PNG 和 WebP。几何、配色、图层和生成过程都在 art-src/ 里，可以改参数重新生成。');
  make('p', '', about, '如果你更想要手绘或 AI 生成的质感，选定方向后可以按素材 id 整套替换，版式和交互不用动。');

  const gate = make('section', 'section-box', main);
  make('h2', '', gate, 'G1 确认表（由你来勾）');
  make('p', '', gate, '下面每一项都要你确认才算过。在你明确同意之前，不会开始 A/B/C 三个原型。');
  const items = make('ul', 'gate-list', gate);
  for (const text of G1_ITEMS) make('li', '', items, text);

  return () => releaseEmbeds(root);
}
