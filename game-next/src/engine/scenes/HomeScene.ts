/**
 * 私人小屋（docs/9 §6.3、§11.3「房间」）。
 *
 * 画布里：房间（墙 + 地板 + 窗户）、按脚点深度排好序的家具、角色、伙伴。
 * 界面面板里：家具箱、衣柜、伙伴、选中家具的操作（点选替代拖拽，键盘也能用）。
 *
 * 摆放规则全在 domain/room/rules.ts；这里只收集「拖到哪、点了哪」，松手时提交一次 PlaceFurniture。
 * 拖动过程中不写库；放不下的位置显示红色，松手后弹回原处。
 */
import Phaser from 'phaser';
import type { FurnitureDef } from '../../domain/content/types';
import { PET_ACTION_LABELS } from '../../domain/pet/rules';
import { canPlace, sortForRender } from '../../domain/room/rules';
import type { PlacedFurniture, Rotation } from '../../domain/model/state';
import type { CharacterView } from '../../domain/view';
import type { Slot } from '../../domain/model/look';
import { button, clear, el, emojiSafe, icon, iconButton } from '../../ui/dom';
import { itemThumb } from '../../ui/thumbs';
import { PaperDoll } from '../actors/PaperDoll';
import { addArt, fitArt, type Art } from '../art';
import { BaseScene } from '../BaseScene';
import type { Layout } from '../layout';
import { SCENE_KEY, SCENE_PACKS } from '../SceneRegistry';
import { labelStyle } from '../text';
import { ART_CELL, dragTargetCell, furnitureAnchor, footprintRect, pointToCell, roomGeometry, type Cell, type RoomGeometry } from '../world/roomGeometry';

type Tool = 'none' | 'furniture' | 'storage' | 'wardrobe' | 'pet';

const SLOT_LABELS: Record<Slot, string> = {
  hairStyle: '发型',
  hairColor: '发色',
  dress: '裙子',
  shoes: '鞋子',
  crown: '头饰',
  bag: '包包',
  wings: '翅膀',
  wand: '魔法棒',
  lips: '口红',
  blush: '腮红',
  eyeshadow: '眼影',
};
const WARDROBE_ORDER: readonly Slot[] = ['hairStyle', 'hairColor', 'dress', 'shoes', 'crown', 'bag', 'wings', 'wand', 'lips', 'blush', 'eyeshadow'];

/** 角色默认站的位置（格子坐标，脚底） */
const DOLL_CELL: Cell = { x: 3, y: 7 };

export class HomeScene extends BaseScene {
  private tool: Tool = 'none';
  /** 选中的家具实例 */
  private selected: string | null = null;
  /** 正在从家具箱里摆出来的家具：点一下空位放下 */
  private placing: string | null = null;
  /** 刚拖完一次：紧接着的同一次松手不算点击 */
  private suppressTap = false;

  constructor() {
    super(SCENE_KEY.Home, SCENE_PACKS.home);
  }

  create(): void {
    this.begin();
    this.input.dragDistanceThreshold = 10;
    this.onceShutdown(() => this.svc.ui.closePanel());
  }

  protected render(layout: Layout): void {
    const { runtime, ui } = this.svc;
    const view = runtime.store.get().view;
    if (!view) return;
    const geo = roomGeometry(layout.world);
    this.drawRoom(geo, view.room.themeId);
    this.drawFurniture(geo, view);
    this.drawActors(geo, view);
    // 点空白处：放下正在摆的家具、把选中的家具挪过去，或者取消选择
    this.onPointerDown((pointer, over) => {
      if (over.length > 0) return;
      this.tapEmpty(geo, pointer.x, pointer.y);
    });
    this.scope.own(
      ui.showDock((bar) => {
        bar.append(
          button('家具箱', () => this.toggleTool('storage'), { testId: 'home-storage' }),
          button('衣柜', () => this.toggleTool('wardrobe'), { testId: 'home-wardrobe' }),
          button('伙伴', () => this.toggleTool('pet'), { testId: 'home-pet' }),
        );
      }, { testId: 'home-dock' }),
    );
    if (this.placing && this.tool !== 'none') this.tool = 'none';
    this.scope.own(runtime.store.subscribe(() => this.rerender()));
  }

  // ───────────────────────── 画面 ─────────────────────────

  private drawRoom(geo: RoomGeometry, themeId: string): void {
    const theme = this.svc.runtime.catalog.themes.get(themeId);
    const wall = Phaser.Display.Color.HexStringToColor(theme?.wall ?? '#FFE1EE').color;
    const wallPattern = Phaser.Display.Color.HexStringToColor(theme?.wallPattern ?? '#FFC2DF').color;
    const floor = Phaser.Display.Color.HexStringToColor(theme?.floor ?? '#FAD9B8').color;
    const floorLine = Phaser.Display.Color.HexStringToColor(theme?.floorLine ?? '#EFC09A').color;
    const width = geo.cols * geo.tile;
    const wallHeight = geo.wallRows * geo.tile;
    const g = this.add.graphics();
    g.fillStyle(wall, 1);
    g.fillRect(geo.originX, geo.originY, width, wallHeight);
    g.fillStyle(floor, 1);
    g.fillRect(geo.originX, geo.originY + wallHeight, width, geo.rows * geo.tile - wallHeight);
    // 墙上的小花点，避开窗户
    const win = { x: geo.originX + 5 * geo.tile, y: geo.originY, w: 2 * geo.tile, h: 2 * geo.tile };
    g.fillStyle(wallPattern, 0.5);
    for (let x = geo.tile / 2; x < width; x += geo.tile) {
      for (let y = geo.tile / 2; y < wallHeight; y += geo.tile) {
        const px = geo.originX + x;
        const py = geo.originY + y;
        if (px > win.x - 10 && px < win.x + win.w + 10) continue;
        g.fillCircle(px, py, Math.max(3, geo.tile * 0.06));
      }
    }
    // 地板的木纹和格线
    g.lineStyle(1, floorLine, 0.9);
    for (let x = 0; x <= geo.cols; x++) g.lineBetween(geo.originX + x * geo.tile, geo.originY + wallHeight, geo.originX + x * geo.tile, geo.originY + geo.rows * geo.tile);
    for (let y = geo.wallRows; y <= geo.rows; y++) g.lineBetween(geo.originX, geo.originY + y * geo.tile, geo.originX + width, geo.originY + y * geo.tile);
    g.lineStyle(2, floorLine, 0.45);
    for (let y = geo.wallRows; y < geo.rows; y++) g.lineBetween(geo.originX, geo.originY + y * geo.tile + geo.tile / 2, geo.originX + width, geo.originY + y * geo.tile + geo.tile / 2);
    // 踢脚线
    g.fillStyle(0xffffff, 0.85);
    g.fillRect(geo.originX, geo.originY + wallHeight - Math.max(3, geo.tile * 0.07), width, Math.max(3, geo.tile * 0.07));
    // 窗户：窗框、天空、十字格
    const frame = Math.max(3, geo.tile * 0.08);
    g.fillStyle(0xffffff, 1);
    g.fillRect(win.x - frame, win.y + frame, win.w + frame * 2, win.h - frame * 2);
    g.fillStyle(0xd8eeff, 1);
    g.fillRect(win.x, win.y + frame * 2, win.w, win.h - frame * 3);
    g.fillStyle(0xfef08a, 0.6);
    g.fillCircle(win.x + win.w * 0.26, win.y + win.h * 0.42, geo.tile * 0.2);
    g.lineStyle(frame, 0xffffff, 1);
    g.lineBetween(win.x + win.w / 2, win.y + frame * 2, win.x + win.w / 2, win.y + win.h - frame);
    g.lineBetween(win.x, win.y + win.h / 2, win.x + win.w, win.y + win.h / 2);
    // 门口那一格（永远空着，伙伴从这里进出）
    const doorX = geo.originX + 11 * geo.tile;
    const doorY = geo.originY + 7 * geo.tile;
    g.fillStyle(0xfff7ed, 1);
    g.fillRect(doorX + 2, doorY + 2, geo.tile - 4, geo.tile - 4);
    g.lineStyle(2, 0xe7bbd3, 1);
    g.strokeRect(doorX + 2, doorY + 2, geo.tile - 4, geo.tile - 4);
    this.attach(g);
  }

  private drawFurniture(geo: RoomGeometry, view: CharacterView): void {
    const { catalog } = this.svc.runtime;
    const minHit = this.minHitSize();
    for (const item of sortForRender(catalog.furniture, view.room.furniture)) {
      const def = catalog.furniture.get(item.furnitureId);
      if (!def) continue;
      const size = { w: def.w, h: def.h };
      const rotated = item.rotation % 2 === 1;
      const w = rotated ? size.h : size.w;
      const h = rotated ? size.w : size.h;
      const anchor = furnitureAnchor(geo, def, item.x, item.y, item.rotation);
      const art = addArt(this, this.svc.assets, `furn.${def.id}`, anchor.x, anchor.y, w * geo.tile, h * geo.tile);
      if (art instanceof Phaser.GameObjects.Image && this.svc.assets.has(`furn.${def.id}`)) {
        art.setOrigin(0.5, 1);
        // 家具图按 artW × artH 设计、40 个图素一格；导入时放大了若干倍栅格化，所以按帧的实际画布宽度折算
        art.setScale(((def.artW / ART_CELL) * geo.tile) / art.frame.realWidth);
        if (rotated) {
          // 地毯转 90°：绕着占地的中心转
          const rect = footprintRect(geo, def, item.x, item.y, item.rotation);
          art.setOrigin(0.5, 0.5);
          art.setAngle(90);
          art.setPosition(rect.x + rect.width / 2, rect.y + rect.height / 2);
        }
        if (item.rotation >= 2) art.setFlipX(true);
      } else {
        const rect = footprintRect(geo, def, item.x, item.y, item.rotation);
        art.setPosition(rect.x + rect.width / 2, rect.y + rect.height / 2);
        art.setScale(rect.width / art.width, rect.height / art.height);
      }
      this.attach(art);
      if (item.instanceId === this.selected) {
        const rect = footprintRect(geo, def, item.x, item.y, item.rotation);
        this.attach(this.add.rectangle(rect.x, rect.y, rect.width, rect.height).setOrigin(0, 0).setStrokeStyle(Math.max(3, geo.tile * 0.06), 0xdb2777, 0.95));
      }
      // 热区：占地大小，但至少够 48 个 CSS 像素
      const hitW = Math.max(w * geo.tile, minHit);
      const hitH = Math.max(h * geo.tile, minHit);
      const zone = this.add.zone(anchor.x, anchor.y - (h * geo.tile) / 2, hitW, hitH);
      this.attach(zone);
      this.markHit(`furniture:${item.instanceId}`, zone.x, zone.y);
      zone.setInteractive({ useHandCursor: true });
      this.input.setDraggable(zone);
      this.wireFurniture(zone, art, item, def, geo);
    }
    if (this.placing) {
      const label = this.add.text(geo.originX + (geo.cols * geo.tile) / 2, geo.originY + geo.wallRows * geo.tile + 14, '点一下想放的位置', labelStyle(16, '#BE185D')).setOrigin(0.5, 0);
      this.attach(label);
    }
  }

  /** 家具的拖拽和点选。拖动中只动画面，松手才提交 */
  private wireFurniture(zone: Phaser.GameObjects.Zone, art: Art, item: PlacedFurniture, def: FurnitureDef, geo: RoomGeometry): void {
    const { runtime } = this.svc;
    const hitH = zone.height;
    let target: Cell | null = null;
    zone.on(Phaser.Input.Events.DRAG_START, () => {
      target = null;
      this.root?.bringToTop(art);
      art.setAlpha(0.85);
    });
    zone.on(Phaser.Input.Events.DRAG, (_zone: unknown, dragX: number, dragY: number) => {
      // dragX / dragY 是热区中心跟着指针走的位置：换算成家具占地的底边中点
      const cell = dragTargetCell(geo, def, dragX, dragY + hitH / 2, item.rotation);
      target = cell;
      const anchor = furnitureAnchor(geo, def, cell.x, cell.y, item.rotation);
      const rotated = item.rotation % 2 === 1;
      if (rotated) {
        const rect = footprintRect(geo, def, cell.x, cell.y, item.rotation);
        art.setPosition(rect.x + rect.width / 2, rect.y + rect.height / 2);
      } else art.setPosition(anchor.x, anchor.y);
      zone.setPosition(dragX, dragY);
      const ok = canPlace(runtime.catalog.furniture, runtime.store.get().view?.room.furniture ?? [], def, cell.x, cell.y, item.rotation, item.instanceId);
      if (art instanceof Phaser.GameObjects.Image) art.setTint(ok ? 0x9ff0c4 : 0xff9fb0);
    });
    zone.on(Phaser.Input.Events.DRAG_END, async () => {
      this.suppressTap = true;
      window.setTimeout(() => {
        this.suppressTap = false;
      }, 60);
      if (art instanceof Phaser.GameObjects.Image) art.clearTint();
      art.setAlpha(1);
      if (target && (target.x !== item.x || target.y !== item.y)) {
        await this.place(item.instanceId, target.x, target.y, item.rotation);
      }
      this.rerender();
    });
    zone.on(Phaser.Input.Events.POINTER_UP, () => {
      if (this.suppressTap) return;
      // 点一下：选中并念出它的英文（自由点读，不发任何奖励）
      this.selected = item.instanceId;
      this.placing = null;
      void this.svc.audio.speak(def.en);
      this.toggleTool('furniture');
    });
  }

  private drawActors(geo: RoomGeometry, view: CharacterView): void {
    const { assets } = this.svc;
    const reduced = view.settings.reducedMotion;
    const minHit = this.minHitSize();
    // 角色：站在门口旁边
    const height = Math.min(geo.tile * 3.6, geo.rows * geo.tile * 0.5);
    const doll = new PaperDoll(this, view.look, this.svc.runtime.catalog, assets, { height });
    const feet = { x: geo.originX + (DOLL_CELL.x + 0.5) * geo.tile, y: geo.originY + (DOLL_CELL.y + 1) * geo.tile };
    doll.placeFeetAt(feet.x, feet.y);
    this.attach(doll);
    const dollZone = this.add.zone(feet.x, feet.y - height / 2, Math.max(geo.tile * 1.4, minHit), Math.max(height, minHit)).setInteractive({ useHandCursor: true });
    this.attach(dollZone);
    this.markHit('doll', dollZone.x, dollZone.y);
    this.scope.on(dollZone, 'pointerup', () => this.toggleTool('wardrobe'));
    if (!reduced) {
      doll.startBlinking(this.scope);
      doll.startBreathing(this.scope);
    }
    // 伙伴：待在门口
    const pet = addArt(this, assets, `pet.${view.pet.kind}`, 0, 0, geo.tile, geo.tile);
    fitArt(pet, geo.tile * 1.25, geo.tile * 1.25);
    const petHome = { x: geo.originX + 10.5 * geo.tile, y: geo.originY + 7.95 * geo.tile - pet.displayHeight / 2 };
    pet.setPosition(petHome.x, petHome.y);
    this.attach(pet);
    const petZone = this.add.zone(petHome.x, petHome.y, Math.max(geo.tile * 1.25, minHit), Math.max(geo.tile * 1.25, minHit)).setInteractive({ useHandCursor: true });
    this.attach(petZone);
    this.markHit('pet', petZone.x, petZone.y);
    this.scope.on(petZone, 'pointerup', () => {
      void this.interactPet('pet', petHome);
    });
    if (!reduced && !view.pet.sleeping) this.scope.tween({ targets: [pet, petZone], y: '-=4', duration: 820, yoyo: true, repeat: -1, ease: 'Sine.InOut' });
  }

  // ───────────────────────── 交互 ─────────────────────────

  private tapEmpty(geo: RoomGeometry, x: number, y: number): void {
    const view = this.svc.runtime.store.get().view;
    const cell = pointToCell(geo, x, y);
    if (!view || !cell) return;
    if (this.placing) {
      const instanceId = this.placing;
      const def = view.storage.find((entry) => entry.instanceId === instanceId);
      const place = def ? this.svc.runtime.catalog.furniture.get(def.furnitureId) : undefined;
      this.placing = null;
      if (place) void this.place(instanceId, cell.x, cell.y, 0);
      this.rerender();
      return;
    }
    const item = this.selected ? view.room.furniture.find((entry) => entry.instanceId === this.selected) : undefined;
    if (item) {
      const def = this.svc.runtime.catalog.furniture.get(item.furnitureId);
      if (def) {
        const size = { w: (item.rotation % 2 === 1 ? def.h : def.w), h: (item.rotation % 2 === 1 ? def.w : def.h) };
        const cx = Math.max(0, Math.min(geo.cols - size.w, cell.x));
        const cy = Math.max(def.wall ? 0 : geo.wallRows, Math.min(geo.rows - size.h, cell.y));
        void this.place(item.instanceId, cx, cy, item.rotation);
      }
      return;
    }
  }

  /** 提交一次摆放。位置不合法时提示并弹回原处（状态不变） */
  private async place(instanceId: string, x: number, y: number, rotation: number): Promise<void> {
    const result = await this.svc.runtime.dispatch({ type: 'PlaceFurniture', instanceId, x, y, rotation });
    if (!result.ok) {
      this.svc.ui.toast(result.message);
      this.svc.audio.playSfx('sfx.wrong');
      this.rerender();
      return;
    }
    this.svc.audio.playSfx('sfx.tap');
  }

  private async interactPet(action: string, at?: { x: number; y: number }): Promise<void> {
    const result = await this.svc.runtime.dispatch({ type: 'InteractPet', action });
    if (!result.ok) {
      this.svc.ui.toast(result.message);
      return;
    }
    const reply = result.value;
    if (reply.type === 'Pet') {
      const view = this.svc.runtime.store.get().view;
      const sound = view ? this.svc.runtime.catalog.pets.get(view.pet.kind)?.sound ?? '' : '';
      const label = action === 'wake' ? '醒啦' : (PET_ACTION_LABELS[action] ?? action);
      this.svc.ui.toast(emojiSafe(`${sound} ${reply.coins > 0 ? `第一次${label}，得到 ${reply.coins} 个星星币！` : label}`));
      this.svc.audio.playSfx(reply.coins > 0 ? 'sfx.coin' : 'sfx.tap');
    }
    if (at) this.sparkle(at.x, at.y - 20, 0xfb7185);
  }

  /** 几个小圆点飘起来：只是表现 */
  private sparkle(x: number, y: number, color: number): void {
    if (this.svc.runtime.store.get().view?.settings.reducedMotion) return;
    for (let index = 0; index < 6; index++) {
      const dot = this.add.circle(x + (index - 2.5) * 9, y, 5 + (index % 3) * 2, color, 0.9);
      this.attach(dot);
      this.scope.tween({ targets: dot, y: y - 46 - (index % 2) * 16, alpha: 0, duration: 620, delay: index * 45, ease: 'Sine.Out', onComplete: () => dot.destroy() });
    }
  }

  private toggleTool(tool: Tool): void {
    if (tool === 'furniture') {
      // 选中家具：打开它的操作面板（同一个家具再点一次不关，免得拖完就没了）
      this.openFurniturePanel();
      return;
    }
    if (this.tool === tool) {
      this.tool = 'none';
      this.svc.ui.closePanel();
      return;
    }
    if (tool === 'storage') this.openStoragePanel();
    else if (tool === 'wardrobe') this.openWardrobePanel();
    else this.openPetPanel();
  }

  /** 面板随状态变化自动重画 */
  private livePanel(tool: Tool, draw: (container: HTMLElement) => void, testId: string): void {
    const { runtime, ui } = this.svc;
    this.tool = tool;
    this.selected = tool === 'furniture' ? this.selected : null;
    ui.showPanel(
      (container) => {
        const paint = (): void => {
          clear(container);
          const view = runtime.store.get().view;
          if (view) draw(container);
        };
        paint();
        return runtime.store.subscribe(paint);
      },
      { testId },
    );
  }

  private header(container: HTMLElement, title: string, subtitle?: string): void {
    const close = iconButton('close', '收起', () => {
      this.tool = 'none';
      this.selected = null;
      this.svc.ui.closePanel();
      this.rerender();
    });
    container.append(el('div', { class: 'xw-row xw-row-between' }, [el('h2', { class: 'xw-title', text: title }), close]));
    if (subtitle) container.append(el('p', { class: 'xw-muted', text: emojiSafe(subtitle) }));
  }

  // ───────────────────────── 面板：选中的家具 ─────────────────────────

  private openFurniturePanel(): void {
    const runtime = this.svc.runtime;
    const catalog = runtime.catalog;
    this.livePanel(
      'furniture',
      (container) => {
        const view = runtime.store.get().view;
        const item = view?.room.furniture.find((entry) => entry.instanceId === this.selected);
        const def = item ? catalog.furniture.get(item.furnitureId) : undefined;
        if (!view || !item || !def) {
          this.tool = 'none';
          this.selected = null;
          this.svc.ui.closePanel();
          return;
        }
        this.header(container, def.name, `${def.en} · ${def.zh}`);
        const speak = button('', () => void this.svc.audio.speak(def.en), { class: 'xw-btn-icon', ariaLabel: '再听一遍英文', testId: 'furniture-speak' });
        speak.append(icon('speaker', 24));
        const geo = this.roomGeometryNow();
        const move = (dx: number, dy: number): void => void this.place(item.instanceId, item.x + dx, item.y + dy, item.rotation);
        container.append(
          el('div', { class: 'xw-row' }, [speak, el('span', { class: 'xw-offer-title', text: def.en })]),
          el('div', { class: 'xw-pad-grid' }, [
            null,
            button('上', () => move(0, -1), { testId: 'furniture-up' }),
            null,
            button('左', () => move(-1, 0), { testId: 'furniture-left' }),
            button('下', () => move(0, 1), { testId: 'furniture-down' }),
            button('右', () => move(1, 0), { testId: 'furniture-right' }),
          ]),
          el('p', { class: 'xw-muted', text: geo.tile < 90 ? '也可以直接把家具拖到想放的位置。' : '也可以直接把家具拖到想放的位置；点一下别处的空地也能挪过去。' }),
          el('div', { class: 'xw-row' }, [
            button(def.rotatable ? '转一转' : '换个方向', () => void this.rotate(item, def), { testId: 'furniture-rotate' }),
            button('收进箱子', () => {
              this.selected = null;
              this.tool = 'none';
              this.svc.ui.closePanel();
              void runtime.dispatch({ type: 'StoreFurniture', instanceId: item.instanceId });
            }, { testId: 'furniture-store' }),
          ]),
        );
      },
      'panel-furniture',
    );
  }

  private roomGeometryNow(): RoomGeometry {
    return roomGeometry(this.layout.world);
  }

  private async rotate(item: PlacedFurniture, def: FurnitureDef): Promise<void> {
    const next = def.rotatable ? ((item.rotation + 1) % 4) : item.rotation === 0 ? 2 : 0;
    const geo = this.roomGeometryNow();
    const size = { w: next % 2 === 1 ? def.h : def.w, h: next % 2 === 1 ? def.w : def.h };
    // 旋转后占地变了：夹回房间允许的范围
    const x = Math.max(0, Math.min(geo.cols - size.w, item.x));
    const y = Math.max(def.wall ? 0 : geo.wallRows, Math.min(geo.rows - size.h, item.y));
    await this.place(item.instanceId, x, y, next as Rotation);
  }

  // ───────────────────────── 面板：家具箱 ─────────────────────────

  private openStoragePanel(): void {
    const runtime = this.svc.runtime;
    const catalog = runtime.catalog;
    const ui = this.svc.ui;
    this.livePanel(
      'storage',
      (container) => {
        const view = runtime.store.get().view;
        if (!view) return;
        this.header(container, '家具箱', '点「摆出来」，再点一下小屋里的空位。');
        if (view.storage.length === 0) {
          container.append(el('p', { class: 'xw-muted', text: '箱子里空空的。去精品店可以买到新家具。' }));
          return;
        }
        const counts = new Map<string, { def: FurnitureDef; ids: string[] }>();
        for (const entry of view.storage) {
          const def = catalog.furniture.get(entry.furnitureId);
          if (!def) continue;
          const group = counts.get(def.id) ?? { def, ids: [] };
          group.ids.push(entry.instanceId);
          counts.set(def.id, group);
        }
        const list = el('ul', { class: 'xw-list' });
        for (const { def, ids } of counts.values()) {
          list.append(
            el('li', { class: 'xw-row xw-row-between xw-card' }, [
              itemThumb(this.svc, `furn.${def.id}`, { swatch: '#FAD9B8', label: def.name }),
              el('div', { class: 'xw-grow' }, [el('div', { text: def.name }), el('div', { class: 'xw-muted', text: `${def.w}×${def.h} 格${ids.length > 1 ? ` · 有 ${ids.length} 件` : ''}` })]),
              button('摆出来', () => {
                this.placing = ids[0] ?? null;
                this.selected = null;
                this.tool = 'none';
                ui.closePanel();
                this.rerender();
              }, { primary: true, testId: 'storage-place' }),
            ]),
          );
        }
        container.append(list);
      },
      'panel-storage',
    );
  }

  // ───────────────────────── 面板：衣柜 ─────────────────────────

  private openWardrobePanel(): void {
    const runtime = this.svc.runtime;
    const catalog = runtime.catalog;
    this.livePanel(
      'wardrobe',
      (container) => {
        const view = runtime.store.get().view;
        if (!view) return;
        this.header(container, '衣柜', '点一下就换上。这里只有你已经有的东西。');
        for (const slot of WARDROBE_ORDER) {
          const owned = view.ownedItems.map((id) => catalog.items.get(id)).filter((item): item is NonNullable<typeof item> => item !== undefined && item.slot === slot);
          if (owned.length === 0) continue;
          const seg = el('div', { class: 'xw-seg' }, []);
          for (const item of owned) {
            const wearing = view.look.outfit[slot] === item.id;
            const node = button('', () => void runtime.dispatch({ type: 'SetOutfit', slot, itemId: item.id }), { class: 'xw-choice', testId: 'wardrobe-pick' });
            node.setAttribute('aria-pressed', String(wearing));
            node.setAttribute('aria-label', `${item.zh}（${item.en}）`);
            node.dataset.value = item.id;
            if (item.none) node.append(el('span', { class: 'xw-none-mark', text: '不戴' }));
            else node.append(itemThumb(this.svc, item.assetId, { swatch: item.color, label: item.zh }));
            node.append(el('span', { text: item.zh }));
            seg.append(node);
          }
          container.append(el('div', { class: 'xw-stack' }, [el('span', { class: 'xw-muted', text: SLOT_LABELS[slot] }), seg]));
        }
      },
      'panel-wardrobe',
    );
  }

  // ───────────────────────── 面板：伙伴 ─────────────────────────

  private openPetPanel(): void {
    const runtime = this.svc.runtime;
    const catalog = runtime.catalog;
    this.livePanel(
      'pet',
      (container) => {
        const view = runtime.store.get().view;
        if (!view) return;
        const def = catalog.pets.get(view.pet.kind);
        this.header(container, view.pet.name, `${view.pet.kind === 'cat' ? '小猫咪' : view.pet.kind === 'rabbit' ? '小兔子' : '小狗'}（${def?.en ?? ''}）· 亲密 ${view.pet.affinity}`);
        const row = el('div', { class: 'xw-row' });
        for (const action of view.pet.actions) {
          row.append(
            button(
              `${PET_ACTION_LABELS[action.id] ?? action.id}`,
              () => void this.interactPet(action.id),
              { primary: action.id === 'pet', disabled: !action.unlocked, testId: `pet-${action.id}` },
            ),
          );
        }
        container.append(row);
        const locked = view.pet.actions.filter((action) => !action.unlocked).map((action) => PET_ACTION_LABELS[action.id] ?? action.id);
        if (locked.length > 0) container.append(el('p', { class: 'xw-muted', text: emojiSafe(`多陪陪它，「${locked.join('」「')}」就会解锁。`) }));
        if (def) container.append(el('p', { class: 'xw-muted', text: emojiSafe(`它最喜欢「${PET_ACTION_LABELS[def.favorite] ?? def.favorite}」。它不会因为你不在线而挨饿或者不开心。`) }));
      },
      'panel-pet',
    );
  }
}
