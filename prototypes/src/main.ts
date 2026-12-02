/**
 * 入口：按地址栏里 #/ 后面的部分切换页面。没有框架，没有状态库。
 *
 *   #/                          入口（选风格、看说明、G1 确认表）
 *   #/scene/<s1|s2>/<view>       带边框的关键画面，可以切换风格 / 视口 / 显示比例
 *   #/embed/<s1|s2>/<view>       只有画面，铺满整个窗口（截图、测试、嵌入预览用）
 *   #/characters                 角色与表情
 *   #/icons                      图标与状态
 *   #/compare/<view>             历史版本对照
 */
import './styles/tokens.css';
import './styles/common.css';
import './art-preview/pages.css';
import { AssetRegistry } from './shared/assetRegistry.ts';
import { STYLE_IDS, isStyleId, type StyleId } from './shared/palette.ts';
import { VIEW_NAMES, type ViewName } from './shared/layout.ts';
import { make } from './shared/dom.ts';
import { mountEntry } from './art-preview/entry.ts';
import { mountFrame } from './art-preview/frame.ts';
import { mountCharacters } from './art-preview/characters.ts';
import { mountIcons } from './art-preview/icons.ts';
import { mountCompare } from './art-preview/compare.ts';
import { mountFitted } from './art-preview/fit.ts';
import { mountScene } from './art-preview/scene.ts';

type Route = { page: 'entry' | 'characters' | 'icons' } | { page: 'scene' | 'embed'; style: StyleId; view: ViewName } | { page: 'compare'; view: ViewName };

const TITLES: Record<Route['page'], string> = {
  entry: '美术方向小样（E1）',
  scene: '关键画面',
  embed: '关键画面（只有画面）',
  characters: '角色与表情',
  icons: '图标与状态',
  compare: '历史版本对照',
};

function parseHash(hash: string): Route {
  const [head, a, b] = hash.replace(/^#\/?/, '').split('/').map((part) => part.trim());
  const style = isStyleId(a) ? a : STYLE_IDS[0];
  const view = (VIEW_NAMES as readonly string[]).includes(b ?? '') ? (b as ViewName) : 'desktop';
  if (head === 'scene' || head === 'embed') return { page: head, style, view };
  if (head === 'characters') return { page: 'characters' };
  if (head === 'icons') return { page: 'icons' };
  if (head === 'compare') return { page: 'compare', view: (VIEW_NAMES as readonly string[]).includes(a ?? '') ? (a as ViewName) : 'desktop' };
  return { page: 'entry' };
}

async function main(): Promise<void> {
  const app = document.getElementById('app');
  if (!app) return;
  let registry: AssetRegistry | null = null;
  let teardown: (() => void) | null = null;
  let generation = 0;

  const render = async (): Promise<void> => {
    const mine = ++generation;
    teardown?.();
    teardown = null;
    // 飞行中的副本挂在 body 上，换页面时一起收掉
    for (const node of document.querySelectorAll('.fly-layer')) node.remove();
    app.replaceChildren();
    document.body.classList.toggle('embed', false);
    const route = parseHash(window.location.hash);
    document.title = `${TITLES[route.page]} · 苏小莓的梦幻小镇原型实验`;
    try {
      if (!registry) {
        const loaded = await AssetRegistry.load();
        if (mine !== generation) return;
        registry = loaded;
      }
      // 走到这里素材表一定读到了；存成常量，下面传进回调时类型才是确定的
      const assets = registry;
      if (route.page === 'embed') {
        document.body.classList.add('embed');
        // 画面本身是固定尺寸（评审视口）；窗口不一样大时整体等比缩小、居中
        const fitted = mountFitted(app, route.view, (host) => mountScene(host, assets, { style: route.style, view: route.view }));
        teardown = () => fitted.dispose();
      } else if (route.page === 'scene') teardown = mountFrame(app, registry, route.style, route.view);
      else if (route.page === 'characters') teardown = mountCharacters(app, registry);
      else if (route.page === 'icons') teardown = mountIcons(app, registry);
      else if (route.page === 'compare') teardown = mountCompare(app, route.view);
      else teardown = mountEntry(app);
    } catch (error) {
      if (mine !== generation) return;
      const box = make('div', 'error-box', app);
      make('h2', '', box, '页面没能显示出来');
      make('p', '', box, error instanceof Error ? error.message : String(error));
      make('p', '', box, '如果提示的是读不到素材：在 prototypes/ 里先运行 npm run assets:build，再刷新。');
    }
  };

  window.addEventListener('hashchange', () => void render());
  await render();
}

void main();
