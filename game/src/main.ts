/**
 * 应用入口：启动、路由、把各模块接起来。
 */
import './styles/base.css';
import './styles/scenes.css';
import { Game } from './game';
import { profilesScene } from './scenes/profiles';
import { authScene } from './scenes/auth';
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
import { loadingScreen } from './ui/loading';
import { registerOfflineShell } from './ui/offline';
import { showUpdatePill } from './ui/update-pill';
import { ResourceLoader } from './ui/preload';
import { keepKeys, packTasks } from './ui/preload-pack';
import { LS_CURRENT_PROFILE, StorageError, writeLocal } from './storage/db';
import { readProfilePointer } from './auth/account';
import { SCENE_IDS, type SceneId } from './core/types';

const app = document.getElementById('app') as HTMLElement;
const game = new Game();
const rest = new RestTimer(game);
const loading = loadingScreen(document.getElementById('loading-root') as HTMLElement);
  let loader: ResourceLoader | null = null;
/** 离线外壳（Service Worker）是否已经接管页面：决定断网后能不能重新打开 */
let offlineReady = false;
/** 这次页面加载里已经通过「开始游戏」这道门的角色；每次打开页面、每个角色都要过一次 */
const gatePassed = new Set<string>();
let gateRun: Promise<void> | null = null;
let gateAbort: AbortController | null = null;
let current: Scene | null = null;
let routeToken = 0;
/** 当前场景顶部栏的订阅，换场景时取消 */
let hudOff: (() => void) | null = null;
/** 上次因为「另一个窗口正在玩这个角色」而没能打开的角色；关掉那个窗口后点「再试一次」直接重试它 */
let pendingProfile: string | null = null;
let townNotice: string | undefined;
/** 正在进行的角色加载（打开角色 → 下载资源 → 等点击）：换角色、回角色选择、取消时都要停掉它 */
let entering = 0;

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

/** 路由变了、不再需要这次加载：停掉下载，收起按钮和加载界面 */
function cancelGate(): void {
  gateAbort?.abort();
  gateAbort = null;
  loading.cancel();
  loading.hide();
}

/** 加载中正在做的那一轮（打开角色 → 下载资源 → 等点击）：还没点「开始游戏」时不进任何场景 */
function cancelAll(): void {
  entering += 1;
  cancelGate();
}

/**
 * 第二阶段：把当前角色要用的声音包和文件素材下载好，再等一次真实的点击（浏览器要求有用户操作才能出声）。
 * 直接输入场景地址、刷新页面、新建角色都走这一道门。下载失败时由家长选「重试」或「先用已加载的内容继续」。
 * 换角色、回角色选择或路由变了时，这一轮要停下：不能让旧的等待把新的加载界面盖过去。
 */
async function passGate(): Promise<void> {
  const id = game.s.profile.characterId;
  if (gatePassed.has(id)) return;
  if (gateRun) return gateRun;
  const token = entering;
  const abort = new AbortController();
  gateAbort = abort;
  gateRun = (async () => {
    const tasks = loader ? packTasks(game.content, game.s.settings.voiceEn) : [];
    let allCached = true;
    if (tasks.length && loader) {
      loading.setNote(null);
      loading.setStage('voices');
      loading.setProgress({ done: 0, total: tasks.length, failed: 0, bytesDone: 0, bytesTotal: tasks.reduce((sum, task) => sum + task.bytes, 0) });
      loading.show();
      for (;;) {
        const result = await loader.load(tasks, (progress) => loading.setProgress(progress), abort.signal);
        if (abort.signal.aborted || !game.hasProfile || entering !== token) return;
        allCached = result.cached === tasks.length;
        if (!result.failures.length) break;
        loading.setStage('adventure');
        const choice = await loading.waitForChoice([
          `${result.failures.length} files did not load. Retry, or continue with what is ready.`,
          `有 ${result.failures.length} 个文件没有加载成功。可以重试，或先用已经加载好的内容继续。`,
        ]);
        if (choice !== 'retry') break;
        loading.setStage('voices');
      }
      // 缓存里已经不用的旧版本顺手清掉（只清本游戏自己的缓存）
      void loader.prune(keepKeys(game.content, loader));
    }
    loading.setStage('adventure');
    // 下载过就保留最后的进度（全部成功是 100%，有失败时不到 100%）；没有可下载的东西才显示不确定进度
    if (!tasks.length) loading.setProgress(null);
    loading.setNote(offlineReady ? ['Ready to play offline.', '已经可以离线玩。'] : ['Offline restart is not available here.', '在这里不能离线重开。']);
    // 同一个标签页里刷新：资源全部命中缓存、没有联网，而且刚才已经点过一次「开始游戏」——不再重复要求点击
    let hot = false;
    try { hot = allCached && sessionStorage.getItem(`dreamtown.gate.${id}`) === '1'; } catch { /* 存储不可用 */ }
    if (!hot) {
      const started = await loading.waitForStart(game.s.profile.tutorialDone ? 'continue' : 'start');
      if (!started || abort.signal.aborted || !game.hasProfile || entering !== token) return;
      try { sessionStorage.setItem(`dreamtown.gate.${id}`, '1'); } catch { /* 存储不可用 */ }
    }
    loading.hide();
    gatePassed.add(id);
  })();
  try {
    await gateRun;
  } finally {
    gateRun = null;
    if (gateAbort === abort) gateAbort = null;
  }
}

async function handleRoute(_path: string, parts: string[]): Promise<void> {
  const token = ++routeToken;
  const name = parts[0] ?? '';
  const notice = name === 'town' ? townNotice : undefined;
  townNotice = undefined;

  // 没有登录：先登录 / 注册。断网时只有「这台设备上以前登录过、没退出过」的账号才能继续（离线状态）
  if (name === 'auth' || !game.account.ready) {
    rest.stop();
    cancelAll();
    pendingProfile = null;
    if (game.hasProfile) await game.closeProfile();
    if (token !== routeToken) return;
    show(authScene(game), null);
    return;
  }

  if (name === '') {
    rest.stop();
    cancelAll();
    pendingProfile = null;
    if (game.hasProfile) await game.closeProfile();
    if (token !== routeToken) return;
    show(profilesScene(game), null);
    return;
  }
  if (name === 'create') {
    rest.stop();
    cancelAll();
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
    const last = pendingProfile ?? readProfilePointer(game.account.user?.id ?? null);
    if (!last) {
      game.goHome();
      return;
    }
    const res = await game.openProfile(last);
    if (token !== routeToken) return;
    if (!res.ok) {
      // 打开这个角色的路被别的窗口挡着：回到角色选择页并说明原因，不要把「正在玩这个角色」当成「角色不存在」。
      // 正在下载的那个角色要停下来（它会被这次切换打断），角色选择页才能出现
      if (res.reason === 'busy') {
        pendingProfile = last;
        cancelAll();
        show(profilesScene(game), null);
        busyOverlay();
        return;
      }
      pendingProfile = null;
      writeLocal(LS_CURRENT_PROFILE, null);
      toast('上次的角色存档找不到了', 'gentle');
      game.goHome();
      return;
    }
    pendingProfile = null;
  }
  // 换角色或回角色选择时：这一轮加载要停下（不能盖着新的界面）
  const gateToken = ++entering;
  const sceneId = name as SceneId;
  if (name !== 'parent' && name !== 'english' && name !== 'town' && !game.isUnlocked(sceneId)) {
    townNotice = game.content.sceneUnlocked(sceneId, game.s.progress.unlocks).hint;
    game.go('town');
    return;
  }
    rest.ensure();
    // 进游戏之前：下载当前角色要用的声音包，再等一次真实的点击
    await passGate();
  // 下载期间换角色、回角色选择或路由又变了：这一轮作废，不能让旧的等待把新的界面盖过去
  if (token !== routeToken || !game.hasProfile || gateToken !== entering) return;
  // 按需加载的场景要等代码下载完：这段时间里如果又换了路由，就让最新的那次路由来挂载。
  // 下载失败（断网、文件被拦截）时不能把页面晾在半路：回到小镇并告诉家长原因
  let factory = eager;
  if (!factory) {
    try {
      factory = await lazy!();
    } catch {
      if (token === routeToken) {
        // 用 townNotice 而不是直接 toast：show() 会关掉所有弹窗，直接提示会被回小镇的导航立刻关掉
        townNotice = '这个场景没有加载成功，请刷新页面再试一次。';
        game.go('town');
      }
      return;
    }
  }
  if (token !== routeToken) return;
  show(factory(game, parts[1]), name as ShellScene);
  if (notice) toast(notice, 'gentle');
  if ((SCENE_IDS as readonly string[]).includes(name)) void game.do({ type: 'visit', scene: name as SceneId });
}

async function boot(): Promise<void> {
  // 第一阶段：内容、素材清单和存档初始化。进度是真实的下载份数
  loading.setStage('world');
  loading.setProgress({ done: 0, total: 8, failed: 0, bytesDone: 0, bytesTotal: 0 });
  try {
    await game.init((done, total) => loading.setProgress({ done, total, failed: 0, bytesDone: 0, bytesTotal: 0 }));
  } catch (e) {
    loading.hide();
    fatal('游戏内容没有加载成功。', e instanceof Error ? e.message : String(e));
    return;
  }
  // 离线外壳：注册并等它接管页面（之后断网也能重新打开）；有新版本时提示，刷新后才切换
  const offline = await registerOfflineShell(game.base);
  offlineReady = offline.ready;
  offline.onUpdate(() => showUpdatePill());
  loader = new ResourceLoader({ base: game.base });
  game.voice.setClipSource(loader);
  game.hooks = {
    journal: (entries) => presentJournal(game, entries),
    conflict: () => toast('另一个窗口也在玩这个角色，已经同步到最新进度', 'info'),
    prepareVoice: async (voiceId) => {
      const tasks = loader ? packTasks(game.content, voiceId) : [];
      if (!tasks.length || !loader) return true;
      loading.setNote(null);
      loading.setStage('voices');
      loading.setProgress({ done: 0, total: tasks.length, failed: 0, bytesDone: 0, bytesTotal: tasks.reduce((sum, task) => sum + task.bytes, 0) });
      loading.show();
      const result = await loader.load(tasks, (progress) => loading.setProgress(progress));
      loading.hide();
      return !result.failures.length;
    },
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
      offline.check();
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
