/**
 * R1-A 画面预览的入口（只在开发服务器里用，不进正式构建：vite build 只打 index.html）。
 *
 * 打开：http://127.0.0.1:4192/preview/   （npm run s1:preview；4190 在浏览器的「不安全端口」名单上，所以不用它）
 *
 * 这里看到的是：S1 的甜甜圈魔法屋画面 + 原版的外壳（顶部栏、悬浮的向导按钮、页签、收银台、店铺布置）。
 * 订单是固定的一组示例数据（fixtures.ts），制作规则是 core/cooking.ts 的原函数。
 * 不发奖励、不写任何存档：存档用游戏自己的「临时试玩」内存仓库（MemoryRepository），关掉页面就没了；
 * 所以顶部栏会有「临时试玩」的标记。右上角的星星币不会变。
 *
 * 地址栏参数：
 *   ?order=story | tier1 | tier2 | tier3 | birthday   一进来先看哪一份订单（左下角的预览条也能换）
 *   ?bare=1                                              不显示左下角的预览条（截图用）
 */
import '../styles/base.css';
import '../styles/scenes.css';
import '../styles/s1-art.css';
import '../styles/s1-bakery.css';
import { Game } from '../game';
import { createNewSave } from '../core/rules';
import { loadContentFromNetwork } from '../core/content';
import { MemoryRepository } from '../storage/repository';
import { mountScene, type Scene } from '../ui/shell';
import { PreviewBakery } from './previewBakery';
import { loadFixtures } from './fixtures';

declare global {
  interface Window {
    /** 预览的驱动：截图脚本和检查用（只在开发服务器的预览页里有） */
    __S1_PREVIEW__?: { start: (key: string) => void; state: () => string };
  }
}

async function boot(): Promise<void> {
  const params = new URLSearchParams(window.location.search);
  // 预览页在 /preview/ 下，站点根是上一级
  const base = new URL('../', window.location.href).href;
  const game = new Game();
  game.base = base;
  game.content = await loadContentFromNetwork(base);
  game.voice.setBase(base);
  // 不打开 IndexedDB：用内存仓库
  game.repo = new MemoryRepository(game.content);
  game.storageProblem = '画面预览：进度只在内存里，刷新就没啦';
  const save = createNewSave(
    { characterId: 'preview_s1', nickname: '测试莓', appearance: { skin: 'peach', eyes: 'violet' }, outfit: { dress: 'dress_pink' }, themeId: 'strawberry', petKind: 'rabbit', petName: '棉花糖' },
    game.content,
  );
  await game.repo.create(save);
  game.save = await game.repo.load(save.profile.characterId);
  game.applySettings();

  const app = document.getElementById('app') as HTMLElement;
  let bakery: PreviewBakery | null = null;
  const scene: Scene = {
    mount(view) {
      bakery = new PreviewBakery(game, view, loadFixtures(), { bare: params.get('bare') === '1', order: params.get('order') ?? 'story' });
      window.__S1_PREVIEW__ = {
        start: (key) => bakery?.start(key),
        state: () => bakery?.state() ?? '',
      };
    },
    unmount() {
      bakery?.destroy();
      bakery = null;
    },
  };
  mountScene(app, game, 'bakery', scene);
  document.documentElement.dataset.s1Preview = 'ready';
}

void boot();
