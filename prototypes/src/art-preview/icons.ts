/**
 * 图标与状态：核心图标在真实显示大小下能不能认出来；一个真实的按钮；物品被按下、被拖起时什么样。
 * 这里用的类名和关键画面完全一样（scene.css），所以看到的就是游戏里的样子。
 */
import { ART_STYLES, STYLE_IDS, type StyleId } from '../shared/palette.ts';
import { AssetRegistry, foodAsset, uiAsset } from '../shared/assetRegistry.ts';
import { applyStyle } from '../shared/styleTokens.ts';
import { make, picture, px } from '../shared/dom.ts';
import { mountShell } from './shell.ts';
import { sheetAssetIds } from './assetIds.ts';

/** 核心图标：和 docs/13 §6.2 第 3 条一致 */
const ICONS: ReadonlyArray<{ label: string; parts: readonly string[] }> = [
  { label: '草莓', parts: ['strawberry'] },
  { label: '蓝莓', parts: ['blueberry'] },
  { label: '奶油', parts: ['cream'] },
  { label: '面团', parts: ['dough'] },
  { label: '鸡蛋', parts: ['egg'] },
  { label: '碗', parts: ['bowl-back', 'bowl-front'] },
  { label: '勺', parts: ['spoon'] },
  { label: '蛋糕', parts: ['cake'] },
  { label: '盘子', parts: ['plate'] },
];
const SIZES = [48, 64, 80] as const;

/** 按某个边长叠出一个图标（可能有好几层，比如碗） */
function icon(registry: AssetRegistry, style: StyleId, parts: readonly string[], size: number, parent: HTMLElement): HTMLElement {
  const box = make('div', 'icon-stack', parent);
  Object.assign(box.style, { position: 'relative', width: px(size), height: px(size), flex: 'none' });
  for (const part of parts) {
    const img = picture('', registry.url(style, foodAsset(part)), box, '');
    Object.assign(img.style, { position: 'absolute', left: '0', top: '0', width: '100%', height: '100%' });
  }
  return box;
}

function stateItem(label: string, parent: HTMLElement): HTMLElement {
  const item = make('div', 'state-item', parent);
  const stage = make('div', 'stage-inline', item);
  stage.dataset.style = parent.closest<HTMLElement>('[data-style]')?.dataset.style ?? 's1';
  make('span', '', item, label);
  return stage;
}

/** 托盘里的一格食材（和关键画面里同一个类名） */
function slot(registry: AssetRegistry, style: StyleId, food: string, parent: HTMLElement, extraClass = ''): HTMLButtonElement {
  const wrap = make('div', 'demo-slot', parent);
  const button = make('button', `ingredient ${extraClass}`.trim(), wrap);
  button.type = 'button';
  button.tabIndex = -1;
  picture('art', registry.url(style, foodAsset(food)), button);
  return button;
}

export function mountIcons(root: HTMLElement, registry: AssetRegistry): () => void {
  const main = mountShell(root, 'icons');

  for (const style of STYLE_IDS) {
    const panel = make('section', 'style-panel', main);
    applyStyle(panel, style);
    make('h3', '', panel, `${ART_STYLES[style].name} · 核心图标`);
    make('p', 'size-note', panel, '每格从左到右是真实的 48、64、80 CSS 像素（手机上食材是 60–64 像素）。');
    const grid = make('div', 'icon-grid', panel);
    for (const { label, parts } of ICONS) {
      const cell = make('figure', 'icon-cell', grid);
      const row = make('div', 'icon-row', cell);
      for (const size of SIZES) icon(registry, style, parts, size, row);
      make('figcaption', '', cell, label);
    }

    // 一个真实的按钮：第一个能真的用鼠标按住看效果，后面几个是同一套样式摆出来的样子
    make('h3', '', panel, '一个真实的按钮');
    const buttonCard = make('div', 'state-card', panel);
    make('p', '', buttonCard, '和关键画面里是同一套样式。S1 的按钮没有底边，按下去变深、缩小一点；S2 是深色底边被压扁。');
    const buttonRow = make('div', 'state-row', buttonCard);
    const normal = make('button', 'action primary', stateItem('正常（可以按住试试）', buttonRow), '送给兔兔');
    const pressed = make('button', 'action primary is-pressed', stateItem('按下时', buttonRow), '送给兔兔');
    const focused = make('button', 'action primary show-focus', stateItem('键盘焦点', buttonRow), '送给兔兔');
    const secondary = make('button', 'action secondary', stateItem('次要按钮（撤销）', buttonRow), '');
    picture('', registry.url(style, uiAsset('undo')), secondary);
    for (const button of [normal, pressed, focused, secondary]) {
      button.type = 'button';
      button.tabIndex = -1;
    }

    make('h3', '', panel, '物品被按下、被拖起的时候');
    const itemCard = make('div', 'state-card', panel);
    make('p', '', itemCard, '托盘里同一格草莓的四个时刻。这里只是摆出样子，要亲手试请到「关键画面」页。圆圈是手指的位置：副本抬在手指上方，不会被挡住。');
    const row = make('div', 'state-row', itemCard);

    slot(registry, style, 'strawberry', stateItem('正常（指上去会放大一点）', row));
    slot(registry, style, 'strawberry', stateItem('按下：缩小、下沉', row), 'is-pressed');
    const drag = stateItem('拖起：副本变大、带影子，抬在手指上方', row);
    const area = make('div', 'demo-drag', drag);
    const ghost = picture('drag-ghost', registry.url(style, foodAsset('strawberry')), area, '');
    ghost.style.position = 'absolute';
    slot(registry, style, 'strawberry', area, 'is-lifted');
    make('div', 'finger', area);
    const target = stateItem('拖到碗上：碗亮起来', row);
    const bowl = make('div', 'bowl is-target', target);
    Object.assign(bowl.style, { position: 'relative', width: '104px', height: '104px' });
    picture('', registry.url(style, foodAsset('bowl-back')), bowl);
    picture('', registry.url(style, foodAsset('bowl-front')), bowl);
  }

  for (const style of STYLE_IDS) {
    registry.preload(style, sheetAssetIds()).catch((error: unknown) => {
      make('p', 'notice notice-error', main, `素材没加载全（${style}）：${error instanceof Error ? error.message : String(error)}`);
    });
  }
  return () => undefined;
}
