import Phaser from 'phaser';
import type { ContentCatalog } from '../domain/content/catalog';
import { DEBUG_BRIDGE_ENABLED, noopDebug, type DebugPublisher } from './debugSnapshot';
import { DebugBridge } from './DebugBridge';
import { AppRuntime } from './runtime';
import { parseTimeScale, PlayClock } from './playClock';
import { SERVICES_KEY, type AppServices } from './services';
import { Router, SCENE_CHANGE_EVENT } from './Router';
import { SessionController } from './session';
import { createFetchReader, loadContentBundle } from './contentLoader';
import { UiRoot } from '../ui/UiRoot';
import { StoryDialogs } from '../ui/StoryDialogs';
import { openSettlement, type SettlementNote } from '../ui/Settlement';
import { openParentCenter } from '../ui/ParentCenter';
import { RestReminders } from '../ui/RestReminder';
import { AssetRegistry } from '../engine/AssetRegistry';
import { AudioService } from '../engine/AudioService';
import { LAYOUT_EVENT, LayoutEngine, type Layout } from '../engine/layout';
import { SCENE_KEY } from '../engine/SceneRegistry';
import { createGameConfig, resolveRenderer } from '../engine/config';
import { BootScene } from '../engine/scenes/BootScene';
import { LoaderScene } from '../engine/scenes/LoaderScene';
import { TownScene } from '../engine/scenes/TownScene';
import { HomeScene } from '../engine/scenes/HomeScene';
import { SalonScene } from '../engine/scenes/SalonScene';
import { BakeryScene } from '../engine/scenes/BakeryScene';
import { ShopScene } from '../engine/scenes/ShopScene';
import { IdbRepository } from '../storage/idb';

/** 每隔多久把前台游戏时长记进存档（毫秒）。只记页面可见的时间 */
const PLAY_TIME_TICK_MS = 30_000;
/** 休息提醒的时钟多久走一格（毫秒）。只做几次比较，不写盘 */
const CLOCK_TICK_MS = 1000;

/**
 * 整个页面唯一的游戏实例：一个 Phaser.Game 加一个应用运行时，外加把它们接起来的服务。
 * 场景通过 game.registry 里的 services 取到这些对象。
 */
export class GameApp {
  private constructor(
    readonly game: Phaser.Game,
    readonly services: AppServices,
    private readonly disposers: readonly (() => void)[],
  ) {}

  static mount(parent: HTMLElement): GameApp {
    const params = new URLSearchParams(window.location.search);
    const renderer = resolveRenderer(params.get('renderer'));
    const base = import.meta.env.BASE_URL;

    const runtime = new AppRuntime();
    // 固定种子只给调试和测试用：让委托的内容可以复现。正式构建里没有这个入口
    if (DEBUG_BRIDGE_ENABLED) {
      const seed = params.get('seed');
      if (seed) runtime.seedSalt = seed;
    }
    const ui = new UiRoot(parent);
    const game = new Phaser.Game(
      createGameConfig(parent, [BootScene, LoaderScene, TownScene, HomeScene, SalonScene, BakeryScene, ShopScene], renderer),
    );
    const assets = new AssetRegistry(game, `${base}assets/`);
    const layout = new LayoutEngine(game, () => ui.obstacles());
    const audio = new AudioService(assets, runtime);
    const session = new SessionController(runtime, audio);
    // 休息提醒的时钟。测试构建里可以用 ?xwTimeScale=120 让它走得快一些；正式构建里恒为正常速度
    const clock = new PlayClock(() => performance.now(), DEBUG_BRIDGE_ENABLED ? parseTimeScale(params.get('xwTimeScale')) : 1);
    clock.setVisible(!document.hidden);

    const debug: DebugPublisher = DEBUG_BRIDGE_ENABLED
      ? new DebugBridge(game, runtime, layout, {
          textures: (): { count: number; bytes: number } => ({ count: assets.textureCount(), bytes: assets.textureBytes() }),
          listeners: (): number => runtime.events.listenerCount + layout.subscriberCount + runtime.store.subscriberCount,
          uiRoot: (): HTMLElement => ui.root,
        })
      : noopDebug;

    const ready = runtime.init({
      openRepository: (): Promise<IdbRepository> => IdbRepository.open(),
      loadContent: async (): Promise<ContentCatalog> => {
        await assets.load();
        return loadContentBundle(createFetchReader(base));
      },
    });
    void ready.then((result) => {
      if (result.ok) audio.prefetchSfx();
    });

    let services!: AppServices;
    const router = new Router(game, () => services);
    services = {
      runtime,
      ui,
      layout,
      assets,
      audio,
      debug,
      session,
      ready,
      go: (scene) => router.go(scene),
      preload: (packs) => router.preload(packs),
      currentScene: (): string => router.scene,
    };
    game.registry.set(SERVICES_KEY, services);
    const dialogs = new StoryDialogs(services);

    // ── 游戏时长与休息提醒 ──
    // 只记页面可见的时间：每 30 秒记一次进存档，切到后台、弹休息提醒之前也各记一次（都是尽力而为）
    let lastTick = Date.now();
    const flushPlayTime = (): ReturnType<typeof runtime.dispatch> => {
      const now = Date.now();
      const pending = now - lastTick;
      lastTick = now;
      return runtime.dispatch({ type: 'TrackTime', ms: pending });
    };
    const reminders = new RestReminders(services, clock, { save: flushPlayTime, afterClose: (): void => dialogs.update() });

    // ── 界面事件 ──
    ui.setHandlers({
      onHud: (action): void => {
        if (action === 'town') {
          if (router.scene !== SCENE_KEY.Boot) void router.go('town');
        } else if (action === 'mute') {
          const view = runtime.store.get().view;
          if (view) void runtime.dispatch({ type: 'UpdateSettings', patch: { sound: !view.settings.sound } });
        } else {
          openParentCenter(services);
        }
      },
      onStoryGo: (scene): void => {
        void router.go(scene);
      },
      onStoryTalk: (storyId): void => {
        dialogs.open(storyId);
      },
      npcName: (npcId): string => runtime.catalog.npcs.get(npcId)?.name ?? '米米兔',
    });
    ui.requestLayoutUpdate = (): void => layout.refresh();
    ui.onParentCenter = (): void => openParentCenter(services);
    // 弹窗打开时世界不接受输入，关闭后恢复（Loader 场景本来就没有输入）
    ui.onModalToggle((open): void => {
      for (const scene of game.scene.getScenes(true)) scene.input.enabled = !open;
    });

    // ── 布局 ──
    layout.start();
    game.events.on(LAYOUT_EVENT, (next: Layout): void => ui.place(next));
    ui.place(layout.current);

    // ── 状态变化 → 界面、对话、调试快照 ──
    const unsubscribe = runtime.store.subscribe((snapshot): void => {
      ui.render(snapshot, router.scene);
      document.documentElement.dataset.xwReducedMotion = snapshot.view?.settings.reducedMotion ? 'true' : 'false';
      if (snapshot.view?.settings.sound === false) audio.stopVoice();
      // 换了角色，或者家长改了休息提醒的设置
      clock.sync(snapshot.view?.settings ?? null);
      dialogs.update();
      debug.requestPublish();
    });
    ui.render(runtime.store.get(), SCENE_KEY.Boot);
    clock.sync(runtime.store.get().view?.settings ?? null);
    game.events.on(SCENE_CHANGE_EVENT, (): void => {
      ui.render(runtime.store.get(), router.scene);
      dialogs.update();
    });
    // ── 领域事件 → 音效、结算弹窗、提示（都只在命令提交成功之后才会到这里） ──
    const pendingNotes: SettlementNote[] = [];
    const disposers: (() => void)[] = [
      unsubscribe,
      runtime.events.on('StorageError', (): void => {
        ui.toast('刚才的操作没有保存成功。请检查浏览器有没有允许这个站点保存数据。', 5000);
      }),
      runtime.events.on('StepAnswer', (event): void => {
        audio.playSfx(event.skipped ? 'sfx.tap' : event.correct ? 'sfx.correct' : 'sfx.wrong');
      }),
      runtime.events.on('TierUnlocked', (event): void => {
        pendingNotes.push(event);
        audio.playSfx('sfx.star');
      }),
      runtime.events.on('TierRecommendedDown', (event): void => {
        pendingNotes.push(event);
      }),
      runtime.events.on('LevelUp', (event): void => {
        pendingNotes.push(event);
      }),
      runtime.events.on('ChallengeSettled', (event): void => {
        if (event.settlement.coins > 0) audio.playSfx('sfx.coin');
        openSettlement(services, event, pendingNotes.splice(0));
      }),
      runtime.events.on('Purchase', (): void => audio.playSfx('sfx.coin')),
      runtime.events.on('StoryDone', (event): void => {
        audio.playSfx('sfx.star');
        ui.toast(`《${event.title}》完成啦！星星币 +${event.coins}${event.stars > 0 ? `，星章 +${event.stars}` : ''}`, 4200);
      }),
    ];

    session.start();
    const removeUnlock = audio.installUnlock();
    const stopReminders = reminders.start();

    // ── 页面可见性：切到后台时暂停画面、声音和计时，回来再继续 ──
    let hiddenAt = 0;
    const onVisibility = (): void => {
      // 后台的时间不算玩：休息提醒的时钟也跟着停，回来后从当下接着走
      clock.setVisible(!document.hidden);
      if (document.hidden) {
        hiddenAt = Date.now();
        audio.stopVoice();
        game.loop.sleep();
        // 走之前把已经玩过的时间尽量记下来（尽力而为，不保证一定成功）
        void flushPlayTime();
      } else {
        if (hiddenAt) lastTick = Date.now();
        game.loop.wake();
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    const ticker = window.setInterval((): void => {
      if (document.hidden) return;
      void flushPlayTime();
    }, PLAY_TIME_TICK_MS);
    // 休息提醒的时钟：到点了交给提醒器（它会先保存，等别的弹窗关了再弹）
    const clockTicker = window.setInterval((): void => {
      const due = clock.tick();
      if (due) reminders.request(due);
    }, CLOCK_TICK_MS);

    return new GameApp(game, services, [
      ...disposers,
      removeUnlock,
      stopReminders,
      (): void => {
        document.removeEventListener('visibilitychange', onVisibility);
        window.clearInterval(ticker);
        window.clearInterval(clockTicker);
      },
    ]);
  }

  destroy(): void {
    for (const dispose of this.disposers) dispose();
    this.services.session.stop();
    this.services.runtime.destroy();
    this.game.destroy(true);
  }
}
