/**
 * 小镇地图（docs/9 §6.7、§11.3「地图」）。
 * 原创背景 + 独立的建筑 + 三个入口（自由玩 / 接委托 / 我的目标）。点建筑就能进，不做自由行走。
 * 没有交付的区域明确标着「建设中」；没解锁的（精品店）显示锁和提示，不会显示成可以进入。
 */
import Phaser from 'phaser';
import type { SceneId } from '../../domain/model/base';
import { openFreePlay, openGoals } from '../../ui/TownDialogs';
import { openOffers } from '../../ui/OffersDialog';
import { button } from '../../ui/dom';
import { addArt, fitArt } from '../art';
import { BaseScene } from '../BaseScene';
import type { Layout } from '../layout';
import { SCENE_KEY, SCENE_PACKS, WORLD_SCENES } from '../SceneRegistry';
import { labelStyle } from '../text';

type BuildingState = 'open' | 'locked' | 'construction';

interface Building {
  id: string;
  name: string;
  state: BuildingState;
  hint: string;
}

export class TownScene extends BaseScene {
  constructor() {
    super(SCENE_KEY.Town, SCENE_PACKS.town);
  }

  create(): void {
    this.begin();
    this.onceShutdown(() => this.svc.ui.closePanel());
  }

  /** 地图上的建筑：已经实现的世界场景 + 内容里登记的后续区域 */
  private buildings(): Building[] {
    const { catalog } = this.svc.runtime;
    const unlocked = new Set<string>(this.svc.runtime.store.get().view?.scenes.filter((scene) => scene.unlocked).map((scene) => scene.id) ?? []);
    const out: Building[] = [];
    for (const scene of catalog.raw.scenes.scenes) {
      if (scene.id === 'town') continue;
      const implemented = (WORLD_SCENES as readonly string[]).includes(scene.id);
      out.push({
        id: scene.id,
        name: scene.name,
        state: !implemented ? 'construction' : unlocked.has(scene.id) ? 'open' : 'locked',
        hint: scene.unlockHint ?? (scene.unlock === 'always' ? '' : '完成新手故事后开放'),
      });
    }
    for (const soon of catalog.raw.scenes.comingSoon) {
      out.push({ id: soon.id, name: soon.name, state: 'construction', hint: soon.hint });
    }
    return out;
  }

  protected render(layout: Layout): void {
    const { world } = layout;
    const { runtime, ui, assets } = this.svc;
    const view = runtime.store.get().view;
    if (!view) return;

    // 背景：有素材就铺满，没有就淡色块
    const backdrop = addArt(this, assets, 'town.bg', world.x + world.width / 2, world.y + world.height / 2, world.width, world.height);
    if (backdrop instanceof Phaser.GameObjects.Image && assets.has('town.bg')) fitArt(backdrop, world.width, world.height, 'cover');
    else backdrop.setAlpha(0.25);
    this.attach(backdrop);
    this.attach(this.add.text(world.x + 16, world.y + 8, '梦幻小镇', labelStyle(22)).setOrigin(0, 0));

    // 建筑排成网格：横屏 6 列 2 行，竖屏 2 列 6 行
    const entries = this.buildings();
    const portrait = layout.mode === 'portrait';
    const columns = portrait ? 2 : Math.min(6, Math.max(3, Math.ceil(entries.length / 2)));
    const rows = Math.ceil(entries.length / columns);
    const cellWidth = world.width / columns;
    const cellHeight = (world.height - 40) / rows;
    const minHit = this.minHitSize();
    entries.forEach((entry, index) => {
      const column = index % columns;
      const row = Math.floor(index / columns);
      const cell = { x: world.x + column * cellWidth, y: world.y + 40 + row * cellHeight };
      this.drawBuilding(entry, cell, cellWidth, cellHeight, minHit);
    });

    // 向导米米兔：站在右下角的喷泉旁边（只是轻轻地上下浮动）
    const guide = addArt(this, assets, 'npc.rabbit', world.x + world.width - 46, world.y + world.height - 40, 88, 88);
    fitArt(guide, 84, 84);
    this.attach(guide);
    const guideZone = this.attach(this.add.zone(guide.x, guide.y, Math.max(84, minHit), Math.max(84, minHit)).setInteractive({ useHandCursor: true }));
    this.scope.on(guideZone, 'pointerup', () => {
      const lines = runtime.catalog.npcs.get('mimi')?.lines ?? [];
      if (lines.length > 0) ui.toast(lines[Math.floor(Date.now() / 1000) % lines.length] ?? lines[0]!, 3600);
    });
    if (!view.settings.reducedMotion) this.scope.tween({ targets: [guide, guideZone], y: '-=5', duration: 1100, yoyo: true, repeat: -1, ease: 'Sine.InOut' });

    // 三个入口
    this.scope.own(
      ui.showDock((bar) => {
        bar.append(
          button('自由玩', () => openFreePlay(this.svc), { testId: 'town-free' }),
          button('接委托', () => openOffers(this.svc, ['salon', 'bakery']), { primary: true, testId: 'town-offers' }),
          button('我的目标', () => openGoals(this.svc), { testId: 'town-goals' }),
        );
      }, { testId: 'town-dock' }),
    );
    this.scope.own(runtime.store.subscribe(() => this.rerender()));
  }

  private drawBuilding(entry: Building, cell: { x: number; y: number }, cellWidth: number, cellHeight: number, minHit: number): void {
    const { assets, ui } = this.svc;
    const labelHeight = 30;
    const artHeight = Math.max(56, cellHeight - labelHeight - 20);
    const artWidth = Math.max(56, Math.min(cellWidth - 16, artHeight * 1.5));
    const centerX = cell.x + cellWidth / 2;
    const art = addArt(this, assets, `town.building.${entry.id}`, centerX, cell.y + artHeight / 2 + 4, artWidth, artHeight);
    fitArt(art, artWidth, artHeight);
    if (entry.state !== 'open') art.setAlpha(0.62);
    if (entry.state === 'locked' && art instanceof Phaser.GameObjects.Image) art.setTint(0xB9A6C6);
    this.attach(art);
    const name = entry.name.length > 7 ? `${entry.name.slice(0, 7)}…` : entry.name;
    const fontSize = Math.round(Math.max(13, Math.min(18, cellWidth / 9)));
    this.attach(this.add.text(centerX, cell.y + artHeight + labelHeight / 2 + 4, name, labelStyle(fontSize, entry.state === 'open' ? '#4A1D42' : '#8A6E86')).setOrigin(0.5));
    if (entry.state !== 'open') {
      const badge = this.add.text(centerX, cell.y + 12, entry.state === 'locked' ? '还没开门' : '建设中', labelStyle(fontSize - 1, entry.state === 'locked' ? '#9A3412' : '#1D4ED8')).setOrigin(0.5);
      this.attach(badge);
    }
    // 整个格子都能点：格子最小也有一百多逻辑像素，热区足够
    const zone = this.add.zone(cell.x + cellWidth / 2, cell.y + (artHeight + labelHeight) / 2, Math.max(cellWidth, minHit), Math.max(cellHeight, minHit)).setInteractive({ useHandCursor: true });
    this.attach(zone);
    this.markHit(`building:${entry.id}`, zone.x, zone.y);
    this.scope.on(zone, 'pointerup', () => {
      if (entry.state === 'open') {
        this.svc.audio.playSfx('sfx.tap');
        void this.svc.go(entry.id as SceneId);
        return;
      }
      ui.toast(entry.state === 'locked' ? entry.hint || '完成新手故事后开放' : `「${entry.name}」还在装修中，敬请期待！`);
    });
  }
}
