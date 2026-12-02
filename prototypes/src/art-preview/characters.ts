/**
 * 角色与表情：两个角色 × 三种表情 × 两套风格。
 * 左边的大图可以点按钮换表情——换的只是耳朵、表情、胳膊三张图，身体那张不动。
 */
import { ART_STYLES, CHARACTERS, CHARACTER_LABEL, EXPRESSIONS, EXPRESSION_LABEL, STYLE_IDS, type CharacterId, type Expression, type StyleId } from '../shared/palette.ts';
import { CHARACTER } from '../shared/layout.ts';
import { AssetRegistry, characterAsset } from '../shared/assetRegistry.ts';
import { applyStyle } from '../shared/styleTokens.ts';
import { make, picture, px } from '../shared/dom.ts';
import { mountShell } from './shell.ts';
import { sheetAssetIds } from './assetIds.ts';

interface Figure {
  set(expression: Expression): void;
}

/** 一个叠好的角色：同一张画布上四层图，按 k 倍显示 */
function figure(registry: AssetRegistry, style: StyleId, who: CharacterId, k: number, parent: HTMLElement): Figure {
  const root = make('div', 'figure', parent);
  root.style.width = px(CHARACTER.width * k);
  root.style.height = px(CHARACTER.height * k);
  const url = (layer: string): string => registry.url(style, characterAsset(who, layer));
  const ears = picture('', '', root);
  picture('', url('body'), root, CHARACTER_LABEL[who]);
  const face = picture('', '', root);
  const arms = picture('', '', root);
  return {
    set(expression) {
      ears.src = url(`ears.${expression}`);
      face.src = url(`face.${expression}`);
      arms.src = url(`arms.${expression}`);
    },
  };
}

/** 大图按桌面关键画面里的头身比；三张连排的小图比手机竖屏里的还小，用来检查小尺寸下表情分不分得清 */
const BIG = 0.6;
const SMALL = 0.38;

export function mountCharacters(root: HTMLElement, registry: AssetRegistry): () => void {
  const main = mountShell(root, 'characters');
  make('h2', '', main, '兔兔和小熊：开心、期待、困惑');
  make('p', '', main, '两个角色用同一套比例和同一个脚点。表情是单独的图层：身体一张图共用，耳朵、表情、胳膊各三张，换表情只换上面三张。');
  make('p', '', main, '大图约等于桌面关键画面里的头身，可以用按钮换表情；下面三张并排的三种表情比手机竖屏里的还小（手机上约是这里的 1.6 倍）。');

  const grid = make('div', 'two-styles', main);
  for (const style of STYLE_IDS) {
    const panel = make('section', 'style-panel', grid);
    applyStyle(panel, style);
    make('h3', '', panel, ART_STYLES[style].name);
    for (const who of CHARACTERS) {
      const block = make('div', 'character-block', panel);
      make('h4', '', block, CHARACTER_LABEL[who]);
      const big = figure(registry, style, who, BIG, block);
      big.set('happy');
      const switches = make('div', 'expr-switch', block);
      const buttons = EXPRESSIONS.map((expr) => {
        const button = make('button', '', switches, EXPRESSION_LABEL[expr]);
        button.type = 'button';
        button.addEventListener('click', () => {
          big.set(expr);
          for (const [other, node] of buttons) node.setAttribute('aria-pressed', other === expr ? 'true' : 'false');
        });
        return [expr, button] as const;
      });
      for (const [expr, button] of buttons) button.setAttribute('aria-pressed', expr === 'happy' ? 'true' : 'false');
      const row = make('div', 'figure-row', block);
      for (const expr of EXPRESSIONS) {
        const cell = make('div', 'state-item', row);
        figure(registry, style, who, SMALL, cell).set(expr);
        make('p', 'figure-label', cell, EXPRESSION_LABEL[expr]);
      }
    }
  }
  // 素材读不出来就在页面上说出来
  for (const style of STYLE_IDS) {
    registry.preload(style, sheetAssetIds()).catch((error: unknown) => {
      make('p', 'notice notice-error', main, `素材没加载全（${style}）：${error instanceof Error ? error.message : String(error)}`);
    });
  }
  return () => undefined;
}
