/**
 * 甜品魔法屋（docs/9 §6.2 的 D1、D2）。
 *
 * 画布里：操作台、盘子（十格阵）、食材碗、蜂蜜小熊。点一下食材碗就往盘子里放一个，点一下盘子拿走最后一个。
 * 界面面板里：任务板（指令、用按钮加减、交付、提示）。
 * 没有委托时可以自由装盘：随便玩，不保存、不发奖励。
 */
import Phaser from 'phaser';
import type { CountObjectsGoal } from '../../domain/tasks/challenge';
import { COUNTABLE_ITEMS } from '../../domain/generators/bakery';
import { mountTaskBoard } from '../../ui/TaskBoard';
import { openOffers } from '../../ui/OffersDialog';
import { button } from '../../ui/dom';
import { addArt, fitArt, type Art } from '../art';
import { BaseScene } from '../BaseScene';
import type { Layout, Rect } from '../layout';
import { labelStyle } from '../text';
import { SCENE_KEY, SCENE_PACKS } from '../SceneRegistry';
import { confetti, sparkle } from '../widgets/effects';

const FREE_TRAY = 'free';

export class BakeryScene extends BaseScene {
  /** 自由装盘时每种水果放了几个：只在本场景内，不保存 */
  private freeCounts: Record<string, number> = {};

  constructor() {
    super(SCENE_KEY.Bakery, SCENE_PACKS.bakery);
  }

  create(): void {
    this.begin();
    this.onceShutdown(() => this.svc.ui.closePanel());
  }

  protected render(layout: Layout): void {
    const { world } = layout;
    const { runtime, ui, assets } = this.svc;
    const view = runtime.store.get().view;
    if (!view) return;
    this.drawRoom(world);
    const instance = runtime.currentState?.challenges.active ?? null;
    const inChallenge = instance !== null && instance.scene === 'bakery';
    const step = inChallenge ? view.challenge?.steps[view.challenge.current] : undefined;
    const goal: CountObjectsGoal | null = inChallenge && instance && instance.goals[0]?.kind === 'countObjects' ? instance.goals[0] : null;
    const working: Record<string, number> = step && step.kind === 'countObjects' ? step.working.counts : this.freeCounts;

    // ── 盘子 ──
    const trays = goal ? goal.trays.map((tray) => ({ id: tray.id, capacity: tray.capacity })) : [{ id: FREE_TRAY, capacity: 10 }];
    const kinds = goal ? [...new Set(goal.targets.map((target) => target.item))] : [...COUNTABLE_ITEMS];
    const rows = Math.max(...trays.map((tray) => tray.capacity / 5));
    const trayCount = trays.length;
    const availableHeight = world.height - 170;
    const cell = Math.max(22, Math.min(56, world.width / (trayCount * 5.6 + kinds.length * 1.2), availableHeight / Math.max(rows, kinds.length * 0.9)));
    const trayWidth = cell * 5 + 16;
    const trayHeight = cell * rows + 16;
    const gap = cell * 0.6;
    const totalWidth = trayCount * trayWidth + (trayCount - 1) * gap;
    const left = world.x + (world.width - totalWidth) / 2;
    const top = world.y + 86;
    const minHit = this.minHitSize();
    trays.forEach((tray, trayIndex) => {
      const x0 = left + trayIndex * (trayWidth + gap);
      this.attach(this.add.rectangle(x0, top, trayWidth, trayHeight, 0xffffff).setOrigin(0, 0).setStrokeStyle(3, 0xf9a8d4));
      // 这个盘子里有哪些东西：按目标里的顺序排
      const order = goal ? goal.targets.filter((target) => target.tray === tray.id).map((target) => target.item) : kinds;
      let slot = 0;
      order.forEach((item) => {
        const count = working[`${tray.id}/${item}`] ?? 0;
        for (let index = 0; index < count; index++) {
          const column = slot % 5;
          const row = Math.floor(slot / 5);
          const cx = x0 + 8 + cell * (column + 0.5);
          const cy = top + 8 + cell * (row + 0.5);
          const art = addArt(this, assets, `ing.${item}`, cx, cy, cell, cell);
          fitArt(art, cell * 0.9, cell * 0.9);
          this.attach(art);
          slot += 1;
        }
      });
      for (; slot < tray.capacity; slot++) {
        const column = slot % 5;
        const row = Math.floor(slot / 5);
        this.attach(this.add.circle(x0 + 8 + cell * (column + 0.5), top + 8 + cell * (row + 0.5), cell * 0.34, 0xfce7f3).setStrokeStyle(1.5, 0xfbcfe8));
      }
      if (trayCount > 1) this.attach(this.add.text(x0 + trayWidth / 2, top - 6, tray.id === 't1' ? '一号盘' : '二号盘', labelStyle(14)).setOrigin(0.5, 1));
      // 点盘子：拿走最后放的一个
      const zone = this.attach(this.add.zone(x0 + trayWidth / 2, top + trayHeight / 2, Math.max(trayWidth, minHit), Math.max(trayHeight, minHit)).setInteractive({ useHandCursor: true }));
      this.markHit(`tray:${tray.id}`, zone.x, zone.y);
      this.scope.on(zone, 'pointerup', () => {
        const last = order.slice().reverse().find((item) => (working[`${tray.id}/${item}`] ?? 0) > 0);
        if (!last) return;
        this.change(inChallenge && instance ? instance.id : null, tray.id, last, 'remove');
      });
    });

    // ── 食材碗 ──
    const bowlY = top + trayHeight + cell * 0.9 + 14;
    const bowlStep = Math.min(cell * 1.5, (world.width - 40) / kinds.length);
    const bowlX0 = world.x + (world.width - bowlStep * (kinds.length - 1)) / 2;
    kinds.forEach((item, index) => {
      const cx = bowlX0 + index * bowlStep;
      const def = runtime.catalog.ingredients.get(item);
      this.attach(this.add.circle(cx, bowlY, cell * 0.62, 0xffffff).setStrokeStyle(3, 0xfdba74));
      const art = addArt(this, assets, `ing.${item}`, cx, bowlY - cell * 0.08, cell, cell);
      fitArt(art, cell * 1.0, cell * 1.0);
      this.attach(art);
      this.attach(this.add.text(cx, bowlY + cell * 0.62 + 2, def?.zh ?? item, labelStyle(13)).setOrigin(0.5, 0));
      const zone = this.attach(this.add.zone(cx, bowlY, Math.max(cell * 1.3, minHit), Math.max(cell * 1.3, minHit)).setInteractive({ useHandCursor: true }));
      this.markHit(`bowl:${item}`, zone.x, zone.y);
      this.scope.on(zone, 'pointerup', () => this.change(inChallenge && instance ? instance.id : null, trays[0]!.id, item, 'add', world.x + (world.width) / 2, top));
    });

    // ── 蜂蜜小熊：站在右上角（左上角是故事提示条） ──
    const bear = addArt(this, assets, 'npc.bear', world.x + world.width - 46, world.y + 50, 76, 76);
    fitArt(bear, 76, 76);
    this.attach(bear);

    this.scope.own(
      ui.showDock((bar) => {
        bar.append(button('接委托', () => openOffers(this.svc, ['bakery']), { primary: true, testId: 'bakery-offers' }));
        if (!inChallenge) bar.append(button('倒掉盘子', () => void this.clearFree(), { testId: 'bakery-clear' }));
      }, { testId: 'bakery-dock' }),
    );
    if (inChallenge && instance) {
      const board = mountTaskBoard(this.svc, {
        onStep: (result): void => {
          // 对错的音效由应用层统一放；这里只加一点亮光
          if (result.correct) sparkle(this, this.scope, this.root!, world.x + world.width / 2, top + 20, 0xfde047, 10);
        },
        onSettled: (): void => {
          confetti(this, this.scope, this.root!, world.x + world.width / 2, world.y + 40, Math.min(world.width, 420));
        },
      });
      if (board) this.scope.own(board);
    }
    this.scope.own(runtime.store.subscribe(() => this.rerender()));
  }

  private async clearFree(): Promise<void> {
    this.freeCounts = {};
    this.svc.audio.playSfx('sfx.tap');
    this.rerender();
  }

  /** 放一个或拿走一个：有委托就走命令（由领域层判定），自由装盘只改本场景的临时状态 */
  private async change(instanceId: string | null, tray: string, item: string, action: 'add' | 'remove', x?: number, y?: number): Promise<void> {
    const { runtime } = this.svc;
    if (instanceId) {
      const goalId = runtime.currentState?.challenges.active?.goals[0]?.id;
      if (!goalId) return;
      const result = await runtime.dispatch({ type: 'SubmitStep', instanceId, goalId, input: { type: action, tray, item } });
      // 盘子已经满了、或者这不是这份订单要的东西：领域层会拒绝，提示一下，画面不变
      if (!result.ok) {
        this.svc.ui.toast(result.message);
        return;
      }
      this.svc.audio.playSfx('sfx.pop');
      if (action === 'add' && x !== undefined && y !== undefined) sparkle(this, this.scope, this.root!, x, y, 0x6ee7b7, 4);
      return;
    }
    const key = `${tray}/${item}`;
    const next = { ...this.freeCounts };
    const count = (next[key] ?? 0) + (action === 'add' ? 1 : -1);
    if (count > 10 || count < 0) return;
    next[key] = count;
    this.freeCounts = next;
    this.svc.audio.playSfx('sfx.pop');
    this.rerender();
  }

  /** 布景：奶油色的墙、条纹雨棚、木台面，加上招牌、展示架和烤箱 */
  private drawRoom(world: Rect): void {
    this.attach(this.add.rectangle(world.x, world.y, world.width, world.height, 0xfff4e6).setOrigin(0, 0));
    const g = this.add.graphics();
    const counterY = world.y + world.height * 0.8;
    g.fillStyle(0xf6d7b0, 1);
    g.fillRect(world.x, counterY, world.width, (world.y + world.height) - counterY);
    g.lineStyle(2, 0xe7bbd3, 1);
    g.lineBetween(world.x, counterY, (world.x + world.width), counterY);
    // 雨棚
    const awningH = 26;
    for (let x = world.x, index = 0; x < (world.x + world.width); x += 34, index++) {
      g.fillStyle(index % 2 === 0 ? 0xff8ac2 : 0xffffff, 1);
      g.fillRect(x, world.y, Math.min(34, (world.x + world.width) - x), awningH);
      g.fillCircle(x + Math.min(34, (world.x + world.width) - x) / 2, world.y + awningH, Math.min(34, (world.x + world.width) - x) / 2);
    }
    this.attach(g);
    const { assets } = this.svc;
    const unit = Math.min(world.width, world.height) / 12;
    /** 摆一件店里的家具：底边贴在 (x, y)，宽度约占 cells 个单位 */
    const put = (assetId: string, x: number, y: number, cells: number): void => {
      const art: Art = addArt(this, assets, assetId, x, y, unit * cells, unit * cells);
      if (art instanceof Phaser.GameObjects.Image) art.setOrigin(0.5, 1);
      if (art instanceof Phaser.GameObjects.Image && assets.has(assetId)) art.setScale((unit * cells) / art.frame.realWidth);
      else if (!(art instanceof Phaser.GameObjects.Image)) fitArt(art, unit * cells, unit * cells);
      this.attach(art);
    };
    put('furn.sign', world.x + world.width * 0.5, world.y + 30 + unit * 0.9, 2.2);
    put('furn.displayshelf', world.x + 44, counterY - 4, 1.7);
    put('furn.oven', (world.x + world.width) - 58, counterY - 4, 2);
  }
}
