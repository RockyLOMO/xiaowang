/**
 * 美妆衣帽间（docs/9 §6.1）。
 *
 * 画布里：衣帽间的布景、客人的纸娃娃（每做对一步，客人就真的换上那一件）。
 * 界面面板里：任务板（听指令选衣服）或者自由装扮（随便给客人搭，不保存、不发奖励）。
 * 接单走小镇的心愿板；做完的结算弹窗由应用层打开。
 */
import type { ChallengeInstance, GoalSnapshot } from '../../domain/tasks/challenge';
import { normalizeLook, type Look, type Outfit, type Slot } from '../../domain/model/look';
import { mountTaskBoard } from '../../ui/TaskBoard';
import { openOffers } from '../../ui/OffersDialog';
import { button, clear, el } from '../../ui/dom';
import { itemThumb } from '../../ui/thumbs';
import { PaperDoll } from '../actors/PaperDoll';
import { BaseScene } from '../BaseScene';
import type { Layout, Rect } from '../layout';
import { SCENE_KEY, SCENE_PACKS } from '../SceneRegistry';
import { confetti, sparkle } from '../widgets/effects';

/** 客人在这个场景里的位置（世界区域的比例） */
const DOLL_X = 0.42;

export class SalonScene extends BaseScene {
  /** 自由装扮时客人的造型：只在本场景内，不保存 */
  private freeOutfit: Outfit | null = null;
  private freeMode = false;

  constructor() {
    super(SCENE_KEY.Salon, SCENE_PACKS.salon);
  }

  create(): void {
    this.begin();
    this.onceShutdown(() => this.svc.ui.closePanel());
  }

  /** 客人现在的造型：有委托时，做对的步骤对应的槽位换成答对的那一件；自由装扮时用孩子自己搭的 */
  private customerOutfit(instance: ChallengeInstance | null): Outfit {
    if (instance && instance.scene === 'salon') {
      const base = { ...this.npcLook(instance.npc).outfit };
      instance.goals.forEach((goal: GoalSnapshot, index) => {
        const step = instance.steps[index];
        if (goal.kind === 'listenSelect' && step.status === 'solved') base[goal.slot] = goal.correct[0] ?? base[goal.slot];
      });
      return base;
    }
    return this.freeOutfit ?? this.npcLook('princess').outfit;
  }

  /** 居民在内容里的造型，整理成合法的 Look */
  private npcLook(npcId: string): Look {
    const { catalog } = this.svc.runtime;
    const def = catalog.npcs.get(npcId) ?? catalog.npcs.get('princess');
    return normalizeLook(def?.look ?? null, catalog).look;
  }

  protected render(layout: Layout): void {
    const { world } = layout;
    const { runtime, ui, assets } = this.svc;
    const view = runtime.store.get().view;
    if (!view) return;
    this.drawRoom(world, layout.mode === 'portrait');

    const instance = runtime.currentState?.challenges.active ?? null;
    const inChallenge = instance !== null && instance.scene === 'salon';
    // 客人
    const height = Math.max(220, Math.min(world.height - 70, 540));
    const customer = this.svc.runtime.catalog.npcs.get(instance?.npc ?? 'princess') ?? null;
    const look: Look = { appearance: this.npcLook(instance?.npc ?? 'princess').appearance, outfit: this.customerOutfit(instance) };
    const doll = new PaperDoll(this, look, runtime.catalog, assets, { height });
    doll.placeFeetAt(world.x + world.width * DOLL_X, world.y + world.height - 26);
    this.attach(doll);
    if (!view.settings.reducedMotion) {
      doll.startBlinking(this.scope);
      doll.startBreathing(this.scope);
    }
    const minHit = this.minHitSize();
    const zone = this.attach(this.add.zone(doll.x + doll.displayWidth / 2, doll.y + doll.displayHeight / 2, Math.max(doll.displayWidth, minHit), Math.max(doll.displayHeight, minHit)).setInteractive({ useHandCursor: true }));
    this.scope.on(zone, 'pointerup', () => {
      if (!inChallenge) this.toggleFree();
    });
    this.attach(this.add.text(world.x + 16, world.y + 10, customer?.name ?? '客人', { fontFamily: '"Microsoft YaHei", "PingFang SC", "Noto Sans SC", sans-serif', fontSize: '20px', color: '#4A1D42', stroke: '#FFFFFF', strokeThickness: 5 }).setOrigin(0, 0));

    // 底部：接委托；没有委托时还可以随便搭一搭
    this.scope.own(
      ui.showDock((bar) => {
        bar.append(button('接委托', () => openOffers(this.svc, ['salon']), { primary: true, testId: 'salon-offers' }));
        if (!inChallenge) bar.append(button(this.freeMode ? '不搭了' : '随便搭一搭', () => this.toggleFree(), { testId: 'salon-free' }));
      }, { testId: 'salon-dock' }),
    );

    // 面板：有委托就是任务板
    if (inChallenge && instance) {
      this.freeMode = false;
      const board = mountTaskBoard(this.svc, {
        onStep: (result): void => {
          if (result.correct) {
            const head = doll.anchor('headTop');
            sparkle(this, this.scope, this.root!, doll.x + head.x * doll.scaleX, doll.y + head.y * doll.scaleY, 0xfde047, 10);
          }
        },
        onSettled: (): void => {
          confetti(this, this.scope, this.root!, world.x + world.width * DOLL_X, world.y + 60, Math.min(world.width, 420));
        },
      });
      if (board) this.scope.own(board);
    } else if (this.freeMode) {
      this.openFreePanel();
    }
    this.scope.own(runtime.store.subscribe(() => this.rerender()));
  }

  private toggleFree(): void {
    this.freeMode = !this.freeMode;
    if (!this.freeMode) {
      this.svc.ui.closePanel();
      this.freeOutfit = null;
    }
    this.rerender();
  }

  /** 小小的布景：淡紫色的墙、一面大镜子、地毯。素材没做之前先用图形画 */
  private drawRoom(world: Rect, portrait: boolean): void {
    this.attach(this.add.rectangle(world.x, world.y, world.width, world.height, 0xf3edff).setOrigin(0, 0));
    const g = this.add.graphics();
    const floorY = world.y + world.height * 0.74;
    g.fillStyle(0xfad9b8, 1);
    g.fillRect(world.x, floorY, world.width, world.height - (floorY - world.y));
    g.lineStyle(2, 0xefc09a, 0.8);
    for (let x = world.x; x <= (world.x + world.width); x += 48) g.lineBetween(x, floorY, x, (world.y + world.height));
    g.lineBetween(world.x, floorY, (world.x + world.width), floorY);
    // 镜子
    const mirrorX = world.x + world.width * DOLL_X;
    const mirrorY = floorY - Math.min(world.height * 0.46, 230);
    const mirrorR = Math.min(world.width, world.height) * (portrait ? 0.3 : 0.24);
    g.fillStyle(0xffffff, 1);
    g.fillCircle(mirrorX, mirrorY, mirrorR + 8);
    g.fillStyle(0xdff1ff, 1);
    g.fillCircle(mirrorX, mirrorY, mirrorR);
    g.lineStyle(6, 0xfbbf24, 1);
    g.strokeCircle(mirrorX, mirrorY, mirrorR + 8);
    g.lineStyle(5, 0xffffff, 0.7);
    g.beginPath();
    g.arc(mirrorX, mirrorY, mirrorR * 0.78, Math.PI * 1.08, Math.PI * 1.36);
    g.strokePath();
    // 地毯
    g.fillStyle(0xffd1e8, 1);
    g.fillEllipse(mirrorX, floorY + ((world.y + world.height) - floorY) * 0.55, Math.min(world.width * 0.6, 380), Math.min(((world.y + world.height) - floorY) * 0.9, 80));
    g.lineStyle(3, 0xf9a8d4, 1);
    g.strokeEllipse(mirrorX, floorY + ((world.y + world.height) - floorY) * 0.55, Math.min(world.width * 0.5, 320), Math.min(((world.y + world.height) - floorY) * 0.7, 60));
    // 衣架
    const railY = world.y + 56;
    g.lineStyle(6, 0xc084fc, 1);
    g.lineBetween(world.x + 20, railY, world.x + world.width - 20, railY);
    for (let index = 0; index < 5; index++) {
      const x = world.x + 40 + ((world.width - 80) / 4) * index;
      g.fillStyle([0xff8ac2, 0x60a5fa, 0xfde047, 0x6ee7b7, 0xc4b5fd][index] ?? 0xffffff, 1);
      g.fillRoundedRect(x - 16, railY + 4, 32, 46, 8);
      g.lineStyle(2, 0xffffff, 0.9);
      g.strokeRoundedRect(x - 16, railY + 4, 32, 46, 8);
    }
    this.attach(g);
  }

  /** 自由装扮：随便给客人换装。用的都是店里的试穿件，不保存、不发奖励 */
  private openFreePanel(): void {
    const { runtime, ui } = this.svc;
    const catalog = runtime.catalog;
    const base = this.npcLook('princess').outfit;
    this.freeOutfit = this.freeOutfit ?? { ...base };
    const outfit = this.freeOutfit;
    // 和老 game 一样的分类：发型（样式+颜色）、裙子、美妆（口红/腮红/眼影）、配饰（头饰/包/翅膀/魔杖）、鞋子。
    // 宠物饰品只在客人的宠物身上用，不列在这里
    const CATS: { label: string; slots: Slot[] }[] = [
      { label: '💇 发型', slots: ['hairStyle', 'hairColor'] },
      { label: '👗 裙子', slots: ['dress'] },
      { label: '💄 美妆', slots: ['lips', 'blush', 'eyeshadow'] },
      { label: '👑 配饰', slots: ['crown', 'bag', 'wings', 'wand'] },
      { label: '👞 鞋子', slots: ['shoes'] },
    ];
    let activeCat = CATS[0]!;
    const paint = (container: HTMLElement): void => {
      clear(container);
      const view = runtime.store.get().view;
      if (!view) return;
      container.append(el('h2', { class: 'xw-title', text: '随便搭一搭' }), el('p', { class: 'xw-muted', text: '想怎么配都可以。这里只是玩一玩，不会保存，也没有奖励。' }));
      // 分类页签
      const tabs = el('div', { class: 'xw-cat-tabs', attrs: { role: 'tablist', 'aria-label': '衣橱分类' } });
      for (const cat of CATS) {
        const node = button(cat.label, () => {
          activeCat = cat;
          paint(container);
        }, { testId: 'salon-cat' });
        node.setAttribute('role', 'tab');
        node.setAttribute('aria-selected', String(cat === activeCat));
        tabs.append(node);
      }
      container.append(tabs);
      // 当前分类的缩略图网格
      const grid = el('div', { class: 'xw-items-grid', attrs: { 'data-testid': 'salon-items' } });
      for (const slot of activeCat.slots) {
        for (const item of catalog.itemsBySlot.get(slot) ?? []) {
          if (item.none) continue;
          const wearing = outfit[slot] === item.id;
          const node = button('', () => {
            outfit[slot] = item.id;
            this.rerender();
          }, { class: 'xw-item-tile', testId: 'salon-item' });
          node.setAttribute('aria-pressed', String(wearing));
          node.dataset.value = item.id;
          node.dataset.slot = slot;
          const thumb = itemThumb(this.svc, item.assetId, { swatch: item.color, label: item.zh });
          thumb.className = 'xw-item-thumb';
          node.append(thumb, el('span', { class: 'xw-item-en', text: item.en }), el('span', { class: 'xw-item-zh', text: item.zh }));
          grid.append(node);
        }
      }
      container.append(grid);
      // 底部操作：随机、卸妆（脱下当前这套）
      const actions = el('div', { class: 'xw-row' });
      actions.append(
        button('🎲 随机一下', () => {
          for (const cat of CATS) {
            for (const slot of cat.slots) {
              const pool = (catalog.itemsBySlot.get(slot) ?? []).filter((entry) => !entry.none);
              if (pool.length > 0) outfit[slot] = pool[Math.floor(Math.random() * pool.length)]!.id;
            }
          }
          this.rerender();
        }, { testId: 'salon-random' }),
        button('脱下来', () => {
          for (const cat of CATS) {
            for (const slot of cat.slots) {
              const none = (catalog.itemsBySlot.get(slot) ?? []).find((entry) => entry.none);
              if (none) outfit[slot] = none.id;
            }
          }
          this.rerender();
        }, { testId: 'salon-off' }),
      );
      container.append(actions);
    };
    this.scope.own(
      ui.showPanel(
        (container) => {
          paint(container);
        },
        { testId: 'salon-free', className: 'xw-panel-wardrobe' },
      ),
    );
  }
}
