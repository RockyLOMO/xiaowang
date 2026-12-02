/**
 * 页面外壳：顶上一条标题 + 导航 + 关卡标记；还有全部路由地址。
 */
import { link, make } from '../shared/dom.ts';

export const ROUTES = {
  entry: '#/',
  scene: (style: string, view: string): string => `#/scene/${style}/${view}`,
  embed: (style: string, view: string): string => `#/embed/${style}/${view}`,
  characters: '#/characters',
  icons: '#/icons',
  compare: (view = 'desktop'): string => `#/compare/${view}`,
} as const;

export type PageKey = 'entry' | 'scene' | 'characters' | 'icons' | 'compare';

export const VIEW_LABEL: Record<string, string> = { desktop: '桌面 1280×800', phone: '手机 390×844', small: '小屏 360×740' };

/** 画一条顶栏，返回放页面内容的 <main> */
export function mountShell(root: HTMLElement, current: PageKey): HTMLElement {
  const header = make('header', 'shell-header', root);
  make('h1', '', header, '苏小莓的梦幻小镇 · 原型实验');
  const nav = make('nav', 'shell-nav', header);
  nav.setAttribute('aria-label', '页面');
  const items: ReadonlyArray<readonly [PageKey, string, string]> = [
    ['entry', '首页', ROUTES.entry],
    ['scene', '关键画面', ROUTES.scene('s1', 'desktop')],
    ['characters', '角色与表情', ROUTES.characters],
    ['icons', '图标与状态', ROUTES.icons],
    ['compare', '历史版本对照', ROUTES.compare()],
  ];
  for (const [key, text, href] of items) {
    const node = link('', text, href, nav);
    if (key === current) node.setAttribute('aria-current', 'page');
  }
  make('span', 'gate-badge', header, '停在 G1：等你确认方向');
  return make('main', 'page', root);
}
