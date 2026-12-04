/**
 * 应用入口：启动、路由、把各模块接起来。
 */
import './styles/base.css';
import './styles/scenes.css';
import { Game } from './game';
import { profilesScene } from './scenes/profiles';
import { createScene } from './scenes/create';
import { townScene } from './scenes/town';
import { homeScene } from './scenes/home';
import { salonScene } from './scenes/salon';
import { bakeryScene } from './scenes/bakery';
import { mountScene, RestTimer, type Scene, type ShellScene } from './ui/shell';
import { presentJournal } from './ui/kit';
import { parseHash, startRouter } from './ui/router';
import { h, mount } from './ui/dom';
import { candyBtn, closeAllModals, openModal, toast } from './ui/feedback';
import { LS_CURRENT_PROFILE, StorageError, readLocal, writeLocal } from './storage/db';
import { SCENE_IDS, type SceneId } from './core/types';

const app = document.getElementById('app') as HTMLElement;
const game = new Game();
const rest = new RestTimer(game);
let current: Scene | null = null;
let routeToken = 0;
/** 当前场景顶部栏的订阅，换场景时取消 */
let hudOff: (() => void) | null = null;
/** 上次因为「另一个窗口正在玩这个角色」而没能打开的角色；关掉那个窗口后点「再试一次」直接重试它 */
let pendingProfile: string | null = null;
let townNotice: string | undefined;

/** 首屏和最常去的场景直接打包；其余的进站时再按需加载（见 LAZY_SCENES） */
const SCENES: Record<string, (g: Game, entry?: string) => Scene> = {
  town: townScene,
  home: homeScene,
  salon: salonScene,
  bakery: bakeryScene,
};

/** 不在首屏的场景：第一次进入时才下载各自的代码，路由和玩法不变 */
const LAZY_SCENES: Record<string, () => Promise<(g: Game, entry?: string) => Scene>> = {
  shop: async () => (await import('./scenes/shop')).shopScene,
  album: async () => (await import('./scenes/album')).albumScene,
  garden: async () => (await import('./scenes/garden')).gardenScene,
  parent: async () => (await import('./scenes/parent')).parentScene,
  english: async () => (await import('./scenes/english')).englishScene,
};

function fatal(message: string, detail: string): void {
  mount(
    app,
    h('main', { class: 'scene bare' }, h('div', { class: 'glass-card fatal' }, h('h1', { class: 'game-title' }, '暂时进不了小镇'), h('p', null, message), h('p', { class: 'muted small' }, detail), candyBtn('🔄 重新加载', 'pink', () => window.location.reload()))),
  );
}

function show(scene: Scene, sceneId: ShellScene | null): void {
  hudOff?.();
  hudOff = null;
  current?.unmount();
  game.voice.stop();
  closeAllModals();
  current = scene;
  delete app.dataset.gameScene;
  window.scrollTo({ top: 0 });
  if (sceneId) hudOff = mountScene(app, game, sceneId, scene);
  else {
    const view = h('div', { class: 'view' });
    mount(app, h('main', { class: 'scene bare' }, view));
    scene.mount(view);
  }
}

function busyOverlay(): void {
  openModal({
    title: '这个角色正在另一个窗口里玩',
    className: 'modal-warn',
    closable: false,
    content: h('p', null, '为了不互相覆盖进度，同一个角色同一时间只能在一个窗口里游玩。请先关掉另一个窗口。'),
    actions: [
      { label: '🔄 我关好了，再试一次', variant: 'pink', onClick: () => game.reroute() },
      { label: '← 回角色选择', variant: 'cream', onClick: () => void game.go('/') },
    ],
  });
}

async function handleRoute(_path: string, parts: string[]): Promise<void> {
  const token = ++routeToken;
  const name = parts[0] ?? '';
  const notice = name === 'town' ? townNotice : undefined;
  townNotice = undefined;

  if (name === '') {
    rest.stop();
    pendingProfile = null;
    if (game.hasProfile) await game.closeProfile();
    if (token !== routeToken) return;
    show(profilesScene(game), null);
    return;
  }
  if (name === 'create') {
    rest.stop();
    pendingProfile = null;
    if (game.hasProfile) await game.closeProfile();
    if (token !== routeToken) return;
    show(createScene(game), null);
    return;
  }
  const eager = SCENES[name];
  const lazy = LAZY_SCENES[name];
  if (!eager && !lazy) {
    game.go('/');
    return;
  }
  if (!game.hasProfile) {
    // 刷新页面或直接输入地址：用上次的角色继续；没有的话回角色选择
    const last = pendingProfile ?? readLocal(LS_CURRENT_PROFILE);
    if (!last) {
      game.go('/');
      return;
    }
    const res = await game.openProfile(last);
    if (token !== routeToken) return;
    if (!res.ok) {
      show(profilesScene(game), null);
      if (res.reason === 'busy') {
        // 另一个窗口占着：记住这个角色，「再试一次」和刷新页面都还是接着打开它
        pendingProfile = last;
        busyOverlay();
      } else {
        pendingProfile = null;
        writeLocal(LS_CURRENT_PROFILE, null);
        toast('上次的角色存档找不到了', 'gentle');
      }
      return;
    }
    pendingProfile = null;
  }
  const sceneId = name as SceneId;
  if (name !== 'parent' && name !== 'english' && name !== 'town' && !game.isUnlocked(sceneId)) {
    townNotice = game.content.sceneUnlocked(sceneId, game.s.progress.unlocks).hint;
    game.go('town');
    return;
  }
  rest.ensure();
  // 按需加载的场景要等代码下载完：这段时间里如果又换了路由，就让最新的那次路由来挂载
  const factory = eager ?? (await lazy!());
  if (token !== routeToken) return;
  show(factory(game, parts[1]), name as ShellScene);
  if (notice) toast(notice, 'gentle');
  if ((SCENE_IDS as readonly string[]).includes(name)) void game.do({ type: 'visit', scene: name as SceneId });
}

async function boot(): Promise<void> {
  try {
    await game.init();
  } catch (e) {
    fatal('游戏内容没有加载成功。', e instanceof Error ? e.message : String(e));
    return;
  }
  game.hooks = {
    journal: (entries) => presentJournal(game, entries),
    conflict: () => toast('另一个窗口也在玩这个角色，已经同步到最新进度', 'info'),
    storageError: (e) =>
      openModal({
        title: '哎呀，没有保存上',
        className: 'modal-warn',
        content: h('div', null, h('p', null, e instanceof StorageError ? e.message : '本地存储出错了，刚才那一步可能没有保存。'), h('p', { class: 'muted small' }, '可以刷新页面再试一次。如果一直出现，请家长在家长中心导出备份。')),
        actions: [
          { label: '刷新页面', variant: 'pink', onClick: () => window.location.reload() },
          { label: '继续玩', variant: 'cream' },
        ],
      }),
  };
  // 浏览器要求先有用户操作才能出声
  document.addEventListener('pointerdown', () => game.audio.unlock(), { passive: true });
  document.addEventListener('keydown', () => game.audio.unlock());
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') {
      game.audio.pause();
      game.voice.stop();
    }
    else {
      game.audio.resume();
      if (game.hasProfile) void game.refresh();
    }
  });
  startRouter(() => {
    const { path, parts } = parseHash();
    void handleRoute(path, parts);
  });
  const { path, parts } = parseHash();
  await handleRoute(path, parts);
}

void boot();
