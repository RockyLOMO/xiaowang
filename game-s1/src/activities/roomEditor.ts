/**
 * 房间编辑器：小屋和甜品店共用的「房间」组件。
 * - 互动模式：点家具开关 / 坐 / 睡，点宠物照顾它；
 * - 摆家具模式：拖拽或「拿起 → 点一下放下」两种等价操作，吸附网格，放下时才提交；
 * - 房间模式：主题、白天夜晚、晴雨、房间方案。
 * 拖动和预览只存在于界面内存，不会写入存档。
 */
import type { Game } from '../game';
import type { Child } from '../ui/dom';
import type { FurnitureDef, PetSpot, PlacedFurniture, RoomId, RoomRecord } from '../core/types';
import { CELL, COLS, FLOOR_ROWS, ROOM_H, WALL_ROWS, canPlace, findFreeSpot, normalizeRotation, sizeOf } from '../core/room';
import { roomOf } from '../core/rules';
import { h, mount, on, svgNode, svgPoint } from '../ui/dom';
import { burst, candyBtn, hasOpenModal, onModalChange, openModal, toast } from '../ui/feedback';
import { artNode } from '../ui/art';
import { sceneHint, tabBar } from '../ui/kit';
import { furnitureTransform, renderRoomSVG } from '../renderers/roomScene';
import { renderPetSVG } from '../renderers/pets';
import { renderFurnitureSVG } from '../renderers/furniture';

type Mode = 'play' | 'arrange' | 'decorate';

interface Placement {
  instanceId: string;
  x: number;
  y: number;
  rotation: number;
  z: number;
}

interface DragState extends Placement {
  def: FurnitureDef;
  grabX: number;
  grabY: number;
  moved: boolean;
  startX: number;
  startY: number;
  originX: number;
  originY: number;
}

/** 下一个朝向：地毯四向旋转，其它家具在「正面 / 镜像」之间来回切换（不能只加一，否则镜像后就翻不回来） */
const nextRotation = (def: FurnitureDef, rotation: number): number => (def.layer === 'rug' ? (rotation + 1) % 4 : rotation === 2 ? 0 : 2);

const LOCK_HINT: Record<string, string> = {
  brush: '和小伙伴互动 5 次后解锁',
  wash: '发现它最喜欢的动作后解锁',
  sleep: '和小伙伴互动 2 次后解锁',
};

export class RoomEditor {
  mode: Mode = 'play';
  private selectedId: string | null = null;
  private carry: { instanceId: string; def: FurnitureDef } | null = null;
  private carryRotation = 0;
  private drag: DragState | null = null;
  private ghost: { x: number; y: number; rotation: number; valid: boolean } | null = null;
  private overlay: { svg: SVGSVGElement; rect: SVGRectElement; art: SVGGElement } | null = null;
  private undoStack: Placement[] = [];
  private root = h('div', { class: 'room-editor' });
  private canvas: SVGSVGElement | null = null;
  private offs: Array<() => void> = [];
  private drawOffs: Array<() => void> = [];
  private petReset?: number;
  private happyUntil = 0;
  private suppressClick = false;
  /** 键盘操作时的焦点位置（某件家具的 id，或画布本身），重绘后据此恢复 */
  private kbFocus: string | 'canvas' | null = null;

  constructor(
    private game: Game,
    private roomId: RoomId,
    /** 场景额外挂进工具栏的内容 */
    private tools: () => Child[] = () => [],
  ) {}

  get room(): RoomRecord {
    return roomOf(this.game.s, this.roomId);
  }

  get defs() {
    return this.game.content.furniture;
  }

  mount(parent: HTMLElement): void {
    parent.appendChild(this.root);
    this.offs.push(this.game.subscribe(() => this.draw()));
    // 键盘操作到一半弹出庆祝弹窗（获得贴纸等）：弹窗关掉后焦点回到刚才那件家具上，不用从头 Tab
    this.offs.push(
      onModalChange(() => {
        if (!hasOpenModal()) window.setTimeout(() => this.restoreFocus(), 0);
      }),
    );
    this.draw();
  }

  unmount(): void {
    this.offs.forEach((off) => off());
    this.drawOffs.forEach((off) => off());
    window.clearTimeout(this.petReset);
    this.root.remove();
  }


  // ───────────────────── 绘制 ─────────────────────
  private draw(): void {
    if (this.drag) return; // 拖动过程中不重绘，放下后由存档变化触发
    const game = this.game;
    const content = game.content;
    const save = game.s;
    const room = this.room;
    const placedIds = new Set(room.furniture.map((p) => p.instanceId));
    if (this.selectedId && !placedIds.has(this.selectedId)) this.selectedId = null;
    if (this.mode !== 'arrange') {
      this.carry = null;
      this.selectedId = null;
    }
    // 拿着的必须是「还没摆出来」且属于这个房间的家具；放下之后它已经在房间里了，就不算拿着了
    if (this.carry && (placedIds.has(this.carry.instanceId) || !this.carry.def.rooms.includes(this.roomId))) this.carry = null;
    this.overlay = null;

    const petDef = content.petDef(save.pet.kind);
    const svg = svgNode(
      renderRoomSVG(content, room, {
        mode: this.mode === 'arrange' ? 'arrange' : 'play',
        selectedId: this.selectedId,
        discoveries:
          this.roomId === 'home'
            ? content.raw.scenes.discoveries.filter((d) => d.scene === 'home' && !save.progress.discovered.includes(d.id))
            : [],
        pet: petDef
          ? { kind: save.pet.kind, accessory: save.pet.accessory, sleeping: save.pet.sleeping, happy: Date.now() < this.happyUntil }
          : undefined,
        character: { appearance: save.profile.appearance, outfit: save.profile.outfit },
      }),
      { class: `room-canvas mode-${this.mode}`, tabindex: this.mode === 'arrange' ? '0' : '-1', 'aria-label': this.roomId === 'home' ? '我的小屋' : '店铺' },
    );
    this.attachSvg(svg);
    this.canvas = svg;
    mount(
      this.root,
      h('div', { class: 'room-bar' }, this.renderBar()),
      h('div', { class: 'room-canvas-wrap' }, svg),
      h('div', { class: 'room-tray' }, this.renderTray()),
    );
    if (this.carry) {
      const spot = findFreeSpot(this.defs, room.furniture, this.carry.def, this.carryRotation);
      this.showGhost(this.carry.def, spot?.x ?? 0, spot?.y ?? 0, this.carryRotation);
    }
    this.restoreFocus();
  }

  private attachSvg(svg: SVGSVGElement): void {
    this.drawOffs.forEach((off) => off());
    this.drawOffs = [
      on(svg, 'click', (e) => this.onClick(e)),
      on(svg, 'pointerdown', (e) => this.onDown(e, svg)),
      on(svg, 'pointermove', (e) => this.onMove(e, svg)),
      on(svg, 'pointerup', (e) => this.onUp(e)),
      on(svg, 'pointercancel', () => this.cancelDrag()),
      // 手指快速甩动家具（抬起时还在移动）时，浏览器会把这次触摸当成一次「甩动滚动」：页面并没有滚动，
      // 但紧接着的那次轻点会被当成「按停甩动」而不产生点击——孩子快速拖一下，下一下点击就没了。
      // 拖动期间对 touchmove 调用 preventDefault，告诉浏览器这次触摸不归它管。
      on(svg, 'touchmove', (e) => {
        if (this.drag || this.carry) e.preventDefault();
      }, { passive: false }),
      on(svg, 'keydown', (e) => this.onKey(e)),
    ];
  }

  private renderBar(): Child[] {
    const game = this.game;
    const modes: Array<{ id: Mode; label: string }> = [
      { id: 'play', label: '🤲 互动' },
      { id: 'arrange', label: '🛋️ 摆家具' },
      { id: 'decorate', label: '🎨 房间' },
    ];
    const hint = this.roomId === 'home' ? sceneHint(game, 'home') : '';
    return [
      tabBar(modes, this.mode, (id) => {
        this.mode = id;
        this.carry = null;
        this.hideGhost();
        this.kbFocus = null;
        this.draw();
      }, game),
      ...this.tools(),
      hint && this.mode === 'play' ? h('div', { class: 'scene-hint', role: 'status' }, '🐰 ', hint) : null,
    ];
  }

  private renderTray(): Child[] {
    const game = this.game;
    const content = game.content;
    const room = this.room;
    const placedIds = new Set(room.furniture.map((p) => p.instanceId));

    if (this.mode === 'decorate') {
      const owned = new Set(game.s.inventory.ownedThemes);
      const amb = room.ambience;
      return [
        h(
          'div',
          { class: 'tray-row wrap' },
          ...content.raw.items.roomThemes.map((t) =>
            h(
              'button',
              {
                type: 'button',
                class: `theme-option${room.themeId === t.id ? ' selected' : ''}`,
                disabled: room.themeId === t.id,
                'aria-label': `${t.name}${owned.has(t.id) ? '' : `（精品店有售，${t.price} 星星币）`}`,
                onclick: () => {
                  if (!owned.has(t.id)) {
                    toast(`「${t.name}」在精品店有售（${t.price} 星星币）`, 'gentle');
                    return;
                  }
                  void game.do({ type: 'setRoomTheme', room: this.roomId, themeId: t.id });
                },
              },
              h('span', { class: 'theme-swatch', style: { background: `linear-gradient(180deg, ${t.wall} 0%, ${t.wall} 55%, ${t.floor} 55%)` } }),
              h('span', null, t.name, owned.has(t.id) ? '' : ` 🔒${t.price}`),
            ),
          ),
          candyBtn(amb.time === 'day' ? '🌙 变成夜晚' : '☀️ 变成白天', 'cream', () => void game.do({ type: 'setAmbience', room: this.roomId, time: amb.time === 'day' ? 'night' : 'day' })),
          candyBtn(amb.weather === 'sunny' ? '☔️ 下雨啦' : '🌈 雨停了', 'cream', () => void game.do({ type: 'setAmbience', room: this.roomId, weather: amb.weather === 'sunny' ? 'rainy' : 'sunny' })),
        ),
        h(
          'div',
          { class: 'tray-row wrap' },
          h('span', { class: 'tray-label' }, '房间方案：'),
          candyBtn('💾 保存现在的摆法', 'purple', () => void this.saveLayout()),
          ...room.layouts.map((l) =>
            h(
              'span',
              { class: 'layout-chip' },
              h('button', { type: 'button', class: 'chip-btn', onclick: () => void game.do({ type: 'applyLayout', room: this.roomId, layoutId: l.id }) }, `▸ ${l.name}`),
              h('button', { type: 'button', class: 'chip-x', 'aria-label': `删除方案${l.name}`, onclick: () => void game.do({ type: 'deleteLayout', room: this.roomId, layoutId: l.id }) }, '✕'),
            ),
          ),
        ),
      ];
    }

    if (this.mode === 'arrange') {
      const undo = this.undoStack.length
        ? candyBtn('↩ 撤销', 'cream', () => this.undo())
        : null;
      if (this.carry) {
        return [
          h('p', { class: 'tray-label' }, `拿着「${this.carry.def.name}」：点一下房间放下，或者用按钮 / 方向键移动。`),
          h(
            'div',
            { class: 'tray-row wrap' },
            candyBtn('⬅️', 'cream', () => this.nudgeCarry(-1, 0), { 'aria-label': '左移一格' }),
            candyBtn('➡️', 'cream', () => this.nudgeCarry(1, 0), { 'aria-label': '右移一格' }),
            candyBtn('⬆️', 'cream', () => this.nudgeCarry(0, -1), { 'aria-label': '上移一格' }),
            candyBtn('⬇️', 'cream', () => this.nudgeCarry(0, 1), { 'aria-label': '下移一格' }),
            candyBtn(this.carry.def.layer === 'rug' ? '🔄 旋转' : '↔ 翻转', 'cream', () => this.rotateCarry()),
            candyBtn('✅ 放下', 'mint', () => this.placeCarry()),
            candyBtn('取消', 'cream', () => {
              this.carry = null;
              this.hideGhost();
              this.draw();
            }),
          ),
        ];
      }
      if (this.selectedId) {
        const p = room.furniture.find((x) => x.instanceId === this.selectedId);
        const def = p ? this.defs.get(p.furnitureId) : undefined;
        if (p && def) {
          return [
            h('p', { class: 'tray-label' }, `选中了「${def.name}」：可以直接拖动，或者用下面的按钮。`),
            h(
              'div',
              { class: 'tray-row wrap' },
              candyBtn(def.layer === 'rug' ? '🔄 旋转' : '↔ 翻转', 'cream', () => this.commitPlace({ instanceId: p.instanceId, x: p.x, y: p.y, rotation: nextRotation(def, p.rotation), z: p.z })),
              candyBtn('⬆️ 放到前面', 'cream', () => this.commitPlace({ ...p, z: Math.min(5, p.z + 1) })),
              candyBtn('⬇️ 放到后面', 'cream', () => this.commitPlace({ ...p, z: Math.max(-5, p.z - 1) })),
              candyBtn('📦 收纳起来', 'gold', () => void game.do({ type: 'storeFurniture', room: this.roomId, instanceId: p.instanceId })),
              candyBtn('✕ 取消选择', 'cream', () => {
                this.selectedId = null;
                this.draw();
              }),
              undo,
            ),
          ];
        }
      }
      const stored = game.s.inventory.furniture.filter((f) => !placedIds.has(f.instanceId) && this.defs.get(f.furnitureId)?.rooms.includes(this.roomId));
      return [
        h('p', { class: 'tray-label' }, stored.length ? '收纳箱里还有这些家具，点一件「拿起」，再点房间放下：' : '所有家具都摆出来啦。点房间里的家具可以移动、翻转或收纳。'),
        h(
          'div',
          { class: 'tray-row wrap tray-scroll' },
          ...stored.map((f) => {
            const def = this.defs.get(f.furnitureId)!;
            return h(
              'button',
              {
                type: 'button',
                class: 'furn-tile',
                onclick: (e: MouseEvent) => {
                  game.audio.click();
                  // 用键盘回车「拿起」时焦点跟着进入画布，方向键可以直接移动
                  this.kbFocus = e.detail === 0 ? 'canvas' : null;
                  this.selectedId = null;
                  this.carry = { instanceId: f.instanceId, def };
                  this.carryRotation = 0;
                  this.draw();
                },
                'aria-label': `拿起${def.name}`,
              },
              h('span', { class: 'furn-tile-art' }, artNode(content, def.assetId, { accent: content.roomThemes.get(room.themeId)?.accent })),
              h('span', { class: 'furn-tile-name' }, def.name),
            );
          }),
        ),
        h('div', { class: 'tray-row' }, undo),
      ];
    }

    // 互动模式
    const bed = room.furniture.find((p) => p.furnitureId === 'bed');
    const def = content.petDef(game.s.pet.kind);
    return [
      h('p', { class: 'tray-label' }, '点点家具试试看：灯可以开关，衣柜可以打开，沙发可以坐。'),
      h(
        'div',
        { class: 'tray-row wrap' },
        def
          ? candyBtn(`🐾 照顾${game.s.pet.name}`, 'purple', () => this.openPetMenu(), { 'aria-label': `照顾小伙伴${game.s.pet.name}` })
          : null,
        bed
          ? candyBtn(bed.state.sleeping ? '☀️ 起床啦' : '💤 睡觉觉', 'purple', () => this.interact(bed, this.defs.get('bed')!))
          : null,
        candyBtn(room.ambience.time === 'day' ? '🌙 天黑了' : '☀️ 天亮了', 'cream', () => void game.do({ type: 'setAmbience', room: this.roomId, time: room.ambience.time === 'day' ? 'night' : 'day' })),
        candyBtn(room.ambience.weather === 'sunny' ? '☔️ 下雨了' : '🌤️ 雨停了', 'cream', () => void game.do({ type: 'setAmbience', room: this.roomId, weather: room.ambience.weather === 'sunny' ? 'rainy' : 'sunny' })),
      ),
    ];
  }

  // ───────────────────── 幽灵预览（只在界面内存里） ─────────────────────
  private ensureOverlay(): void {
    if (this.overlay) return;
    const svg = svgNode(`<svg viewBox="0 0 400 ${ROOM_H}" class="room-overlay" aria-hidden="true"></svg>`);
    const rect = document.createElementNS('http://www.w3.org/2000/svg', 'rect') as unknown as SVGRectElement;
    rect.setAttribute('rx', '8');
    rect.setAttribute('stroke-width', '3');
    rect.setAttribute('stroke-dasharray', '7 4');
    const art = document.createElementNS('http://www.w3.org/2000/svg', 'g') as unknown as SVGGElement;
    svg.append(rect, art);
    this.canvas?.parentElement?.appendChild(svg);
    this.overlay = { svg, rect, art };
  }

  private showGhost(def: FurnitureDef, x: number, y: number, rotation: number): void {
    this.ensureOverlay();
    const rot = normalizeRotation(def, rotation);
    const valid = canPlace(this.defs, this.room.furniture, def, x, y, rot);
    const { w, h } = sizeOf(def, rot);
    const o = this.overlay!;
    o.rect.setAttribute('x', String(x * CELL));
    o.rect.setAttribute('y', String((y + WALL_ROWS) * CELL));
    o.rect.setAttribute('width', String(w * CELL));
    o.rect.setAttribute('height', String(h * CELL));
    o.rect.setAttribute('fill', valid ? 'rgba(52,211,153,0.5)' : 'rgba(251,113,133,0.55)');
    o.rect.setAttribute('stroke', valid ? '#059669' : '#BE123C');
    o.art.setAttribute('transform', furnitureTransform(def, { x, y, rotation: rot }));
    o.art.setAttribute('opacity', '0.78');
    o.art.innerHTML = renderFurnitureSVG(def, { accent: this.game.content.roomThemes.get(this.room.themeId)?.accent }).replace(/^<svg[^>]*>/, '').replace(/<\/svg>\s*$/, '');
    this.ghost = { x, y, rotation: rot, valid };
  }

  private hideGhost(): void {
    this.overlay?.svg.remove();
    this.overlay = null;
    this.ghost = null;
  }

  private clampCell(def: FurnitureDef, rotation: number, x: number, y: number): { x: number; y: number } {
    const { w, h } = sizeOf(def, rotation);
    const minY = def.wall ? -WALL_ROWS : 0;
    const maxY = def.wall ? 0 : FLOOR_ROWS;
    return { x: Math.max(0, Math.min(COLS - w, x)), y: Math.max(minY, Math.min(maxY - h, y)) };
  }

  // ───────────────────── 指针交互 ─────────────────────
  private onDown(e: PointerEvent, svg: SVGSVGElement): void {
    this.kbFocus = null;
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    // 新的一次按下开始了：上一次拖动留下的「吞掉点击」不再需要
    this.suppressClick = false;
    if (this.carry) {
      // 拿着家具时点一下房间：预览先挪到手指 / 鼠标按下的位置，松手就放在这里（手指点下去不会先触发移动事件）
      this.showCarryGhostAt(e, svg);
      return;
    }
    if (this.mode !== 'arrange') return;
    const g = (e.target as Element).closest<SVGGElement>('.furn');
    if (!g?.dataset.id) return;
    const p = this.room.furniture.find((x) => x.instanceId === g.dataset.id);
    const def = p ? this.defs.get(p.furnitureId) : undefined;
    if (!p || !def) return;
    const pt = svgPoint(svg, e.clientX, e.clientY);
    this.drag = {
      instanceId: p.instanceId,
      def,
      x: p.x,
      y: p.y,
      rotation: p.rotation,
      z: p.z,
      grabX: pt.x - p.x * CELL,
      grabY: pt.y - (p.y + WALL_ROWS) * CELL,
      moved: false,
      startX: e.clientX,
      startY: e.clientY,
      originX: p.x,
      originY: p.y,
    };
    try {
      svg.setPointerCapture(e.pointerId);
    } catch {
      /* 某些浏览器在 svg 上不支持指针捕获，退化成普通事件 */
    }
  }

  /** 拿着家具时，把落点预览挪到指针所在的那一格（以指针为中心） */
  private showCarryGhostAt(e: PointerEvent, svg: SVGSVGElement): void {
    if (!this.carry) return;
    const { w, h } = sizeOf(this.carry.def, this.carryRotation);
    const pt = svgPoint(svg, e.clientX, e.clientY);
    const x = Math.round((pt.x - (w * CELL) / 2) / CELL);
    const y = Math.round((pt.y - WALL_ROWS * CELL - (h * CELL) / 2) / CELL);
    const cell = this.clampCell(this.carry.def, this.carryRotation, x, y);
    this.showGhost(this.carry.def, cell.x, cell.y, this.carryRotation);
  }

  private onMove(e: PointerEvent, svg: SVGSVGElement): void {
    if (this.carry) {
      // 拿着家具时，预览跟着指针走
      this.showCarryGhostAt(e, svg);
      return;
    }
    const d = this.drag;
    if (!d) return;
    if (!d.moved && Math.hypot(e.clientX - d.startX, e.clientY - d.startY) < 8) return;
    if (!d.moved) {
      d.moved = true;
      this.ensureOverlay();
    }
    const pt = svgPoint(svg, e.clientX, e.clientY);
    const cell = this.clampCell(d.def, d.rotation, Math.round((pt.x - d.grabX) / CELL), Math.round((pt.y - d.grabY) / CELL) - WALL_ROWS);
    d.x = cell.x;
    d.y = cell.y;
    this.showGhost(d.def, cell.x, cell.y, d.rotation);
  }

  private onUp(_e: PointerEvent): void {
    if (this.carry) {
      this.placeCarry();
      return;
    }
    const d = this.drag;
    this.drag = null;
    if (!d) return;
    if (!d.moved) {
      this.selectedId = d.instanceId;
      this.draw();
      this.game.audio.click();
      return;
    }
    // 鼠标拖完会紧跟着补一个 click，要吞掉；手指拖完浏览器并不会补 click，
    // 所以这个标记不能一直留着，否则下一次点家具选不中
    this.suppressClick = true;
    window.setTimeout(() => {
      this.suppressClick = false;
    }, 400);
    this.hideGhost();
    const changed = d.x !== d.originX || d.y !== d.originY;
    if (canPlace(this.defs, this.room.furniture, d.def, d.x, d.y, d.rotation, d.instanceId) && changed) {
      this.undoStack.push({ instanceId: d.instanceId, x: d.originX, y: d.originY, rotation: d.rotation, z: d.z });
      void this.game.do({ type: 'place', room: this.roomId, instanceId: d.instanceId, x: d.x, y: d.y, rotation: d.rotation, z: d.z });
    } else {
      if (changed) {
        toast('这里放不下哦，再找个空位吧', 'gentle');
        this.game.audio.gentle();
      }
      this.draw();
    }
  }

  private cancelDrag(): void {
    this.drag = null;
    this.hideGhost();
    this.draw();
  }

  private onClick(e: MouseEvent): void {
    if (this.suppressClick) {
      this.suppressClick = false;
      return;
    }
    const t = e.target as Element;
    const find = t.closest<SVGGElement>('[data-find]');
    if (find?.dataset.find) {
      this.game.audio.sparkle();
      burst(find);
      void this.game.emit({ type: 'find', discovery: find.dataset.find });
      return;
    }
    if (this.mode === 'arrange') return;
    if (t.closest('[data-pet]')) {
      this.openPetMenu();
      return;
    }
    const g = t.closest<SVGGElement>('.furn');
    const p = g?.dataset.id ? this.room.furniture.find((x) => x.instanceId === g.dataset.id) : undefined;
    const def = p ? this.defs.get(p.furnitureId) : undefined;
    if (p && def) this.activate(p, def, g!);
  }

  /** 点一下（或按回车）家具：能开关的就开关，其它的读一读它的英文单词 */
  private activate(p: PlacedFurniture, def: FurnitureDef, node: SVGGElement): void {
    if (def.interactive.length) this.interact(p, def);
    else {
      burst(node);
      const word = def.words[0];
      if (word) this.game.speakEn(this.game.content.word(word)?.en ?? def.en);
    }
  }

  /** 家具开关：睡觉、开灯、开门、坐下、喝茶……状态写入存档，并通知任务系统 */
  private interact(p: PlacedFurniture, def: FurnitureDef): void {
    const game = this.game;
    const key = def.interactive[0];
    if (key === 'mirror') {
      game.goScene('salon');
      return;
    }
    if (key === 'music' || key === 'bake') {
      game.audio.sparkle();
      this.draw();
      return;
    }
    const state = p.state;
    const next: Record<string, boolean> = {};
    let eventKey = '';
    switch (key) {
      case 'sleep':
        next.sleeping = !state.sleeping;
        eventKey = next.sleeping ? 'sleep' : 'wake';
        break;
      case 'light':
        next.on = !state.on;
        eventKey = next.on ? 'light:on' : 'light:off';
        break;
      case 'open':
        next.open = !state.open;
        break;
      case 'sit':
        next.sitting = !state.sitting;
        break;
      case 'tea':
        next.tea = !state.tea;
        break;
      // P1 新家具：鲜花架的花开 / 合上，宠物浴盆的泡泡
      case 'bloom':
        next.bloom = !state.bloom;
        break;
      case 'bubbles':
        next.bubbles = !state.bubbles;
        break;
    }
    game.audio.pop();
    void game
      .do({ type: 'setFurnitureState', room: this.roomId, instanceId: p.instanceId, state: next })
      .then((ok) => (ok && eventKey ? game.emit({ type: 'interact', key: eventKey }) : Promise.resolve(false)));
  }

  private commitPlace(p: Placement): void {
    void this.game.do({ type: 'place', room: this.roomId, ...p });
  }

  /** 重绘会换掉整块 SVG：键盘操作时把焦点放回原来那件家具上，方向键才能连按 */
  private restoreFocus(): void {
    if (!this.kbFocus || !this.canvas) return;
    // 焦点已经去了别处（比如弹窗里的按钮）就不要抢回来
    const active = document.activeElement;
    if (active !== document.body && active !== this.canvas && !this.canvas.contains(active)) return;
    const target =
      this.kbFocus === 'canvas'
        ? this.canvas
        : [...this.canvas.querySelectorAll<SVGGElement>('.furn')].find((g) => g.dataset.id === this.kbFocus) ?? this.canvas;
    target.focus({ preventScroll: true });
  }

  private undo(): void {
    const prev = this.undoStack.pop();
    if (prev) this.commitPlace(prev);
  }

  private nudgeCarry(dx: number, dy: number): void {
    if (!this.carry || !this.ghost) return;
    const cell = this.clampCell(this.carry.def, this.carryRotation, this.ghost.x + dx, this.ghost.y + dy);
    this.showGhost(this.carry.def, cell.x, cell.y, this.carryRotation);
  }

  private rotateCarry(): void {
    if (!this.carry || !this.ghost) return;
    this.carryRotation = nextRotation(this.carry.def, this.carryRotation);
    const cell = this.clampCell(this.carry.def, this.carryRotation, this.ghost.x, this.ghost.y);
    this.showGhost(this.carry.def, cell.x, cell.y, this.carryRotation);
  }

  private placeCarry(): void {
    if (!this.carry || !this.ghost) return;
    if (!this.ghost.valid) {
      toast(this.room.furniture.length >= 60 ? '房间摆满啦' : '这里放不下哦，换个地方吧', 'gentle');
      this.game.audio.gentle();
      return;
    }
    const { instanceId } = this.carry;
    const { x, y, rotation } = this.ghost;
    this.carry = null;
    this.hideGhost();
    void this.game.do({ type: 'place', room: this.roomId, instanceId, x, y, rotation, z: 0 });
  }

  /** 键盘操作：方向键移动选中的家具，回车翻转，退格收纳；焦点在家具上时回车 = 鼠标点一下 */
  private onKey(e: KeyboardEvent): void {
    const group = (e.target as Element).closest<SVGGElement>('.furn');
    this.kbFocus = group?.dataset.id ?? 'canvas';
    const moves: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
    if (this.carry) {
      if (moves[e.key]) {
        e.preventDefault();
        this.nudgeCarry(...moves[e.key]);
      } else if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        this.placeCarry();
      } else if (e.key === 'Escape') {
        this.carry = null;
        this.hideGhost();
        this.draw();
      }
      return;
    }
    if (group?.dataset.id && (e.key === 'Enter' || e.key === ' ')) {
      const p = this.room.furniture.find((x) => x.instanceId === group.dataset.id);
      const def = p ? this.defs.get(p.furnitureId) : undefined;
      if (!p || !def) return;
      if (this.mode !== 'arrange') {
        e.preventDefault();
        this.activate(p, def, group);
        return;
      }
      if (this.selectedId !== p.instanceId) {
        // 还没选中：回车选中它（已经选中的回车交给下面，和翻转一样）
        e.preventDefault();
        this.selectedId = p.instanceId;
        this.draw();
        this.game.audio.click();
        return;
      }
    }
    if (this.mode !== 'arrange' || !this.selectedId) return;
    const selected = this.room.furniture.find((x) => x.instanceId === this.selectedId);
    const selectedDef = selected ? this.defs.get(selected.furnitureId) : undefined;
    if (!selected || !selectedDef) return;
    if (moves[e.key]) {
      e.preventDefault();
      this.commitPlace({ instanceId: selected.instanceId, x: selected.x + moves[e.key][0], y: selected.y + moves[e.key][1], rotation: selected.rotation, z: selected.z });
    } else if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      this.commitPlace({ instanceId: selected.instanceId, x: selected.x, y: selected.y, rotation: nextRotation(selectedDef, selected.rotation), z: selected.z });
    } else if (e.key === 'Backspace') {
      e.preventDefault();
      void this.game.do({ type: 'storeFurniture', room: this.roomId, instanceId: selected.instanceId });
    }
  }

  private saveLayout(): void {
    const room = this.room;
    const input = h('input', { class: 'text-input', type: 'text', maxlength: 8, value: `方案${room.layouts.length + 1}`, 'aria-label': '方案名称' }) as HTMLInputElement;
    openModal({
      title: '保存房间方案',
      content: h('div', null, h('label', { class: 'field-label' }, '给这套摆法起个名字：'), input),
      actions: [
        {
          label: '💾 保存',
          variant: 'purple',
          onClick: () => void this.game.do({ type: 'saveLayout', room: this.roomId, name: input.value }),
        },
        { label: '取消', variant: 'cream' },
      ],
    });
    window.setTimeout(() => input.focus(), 40);
  }

  // ───────────────────── 宠物 ─────────────────────
  private openPetMenu(): void {
    const game = this.game;
    const content = game.content;
    let action: string | undefined;
    const lines: Record<string, string> = {
      feed: 'Feed me, please!', pet: 'Pat me, please!', play: 'Play ball with me!',
      brush: 'Brush my fur, please!', wash: 'Give me a bath!', sleep: 'Time for bed!',
    };
    const available = content.raw.scenes.petActions.filter(a => game.s.pet.unlockedActions.includes(a.id));
    let wish = -1;
    let pending = false;
    let retried = false;
    let message = '';
    const body = h('div', { class: 'pet-menu' });
    const paint = () => {
      const cur = game.s;
      const def = content.petDef(cur.pet.kind);
      if (!def) return;
      const stage = h('div', { class: 'pet-stage' });
      // pet-alive：待机时轻轻弹跳（关闭动效时停）
      stage.innerHTML = renderPetSVG(cur.pet.kind, def, { action, accessory: cur.pet.accessory, sleeping: cur.pet.sleeping, happy: true, size: 150 }).replace('<svg ', '<svg class="pet-alive" ');
      const spot = this.room.petSpot;
      const spotBtn = (label: string, target: PetSpot, title: string) =>
        h(
          'button',
          {
            type: 'button',
            class: `mini-chip${JSON.stringify(spot) === JSON.stringify(target) ? ' selected' : ''}`,
            title,
            onclick: () => {
              // 听一听英文说法：on the bed / under the table
              if (target.kind === 'furniture') {
                const f = this.defs.get(this.room.furniture.find((p) => p.instanceId === target.instanceId)?.furnitureId ?? '');
                if (f) game.speakEn(`${target.relation} the ${f.en}`);
              }
              void game.do({ type: 'setPetSpot', spot: target }).then((ok) => {
                if (ok) game.audio.click();
              });
            },
          },
          label,
        );
      mount(
        body,
        stage,
        h(
          'div',
          { class: 'pet-name' },
          `${cur.pet.name} `,
          h('span', { class: 'muted' }, `· ${def.name} · 亲密度 ${cur.pet.affinity}`),
        ),
        h('section', { class: 'pet-lesson' },
          h('strong', null, '宠物心愿'),
          wish < 0 ? candyBtn('听英语照顾它', 'purple', () => {
            wish = 0;
            retried = false;
            message = '';
            game.speakEn(lines[available[wish].id]);
            paint();
          }) : h('div', null,
            h('p', { lang: 'en' }, lines[available[wish].id]),
            candyBtn('再听一次', 'cream', () => game.speakEn(lines[available[wish].id])),
            candyBtn('自由照顾', 'cream', () => { wish = -1; message = ''; paint(); })),
          h('p', { role: 'status' }, message)),
        h('p', { class: 'pet-line' }, action ? `${def.sound} 它看起来很开心！` : '点一个动作照顾它吧。每个人物的第一次互动有星星币奖励。'),
        h(
          'div',
          { class: 'pet-actions' },
          content.raw.scenes.petActions.map((a) => {
            const unlocked = cur.pet.unlockedActions.includes(a.id);
            return h(
              'button',
              {
                type: 'button',
                class: `pet-action${unlocked ? '' : ' locked'}`,
                disabled: !unlocked,
                title: unlocked ? a.label : LOCK_HINT[a.id] ?? '',
                onclick: () => {
                  if (pending) return;
                  if (wish >= 0 && available[wish].id !== a.id) {
                    retried = true;
                    message = '再听听它的心愿，选一个照顾动作。';
                    game.speakEn(lines[available[wish].id]);
                    paint();
                    return;
                  }
                  pending = true;
                  void game.do({ type: 'petAction', action: a.id,
                    ...(wish >= 0 ? { practice: retried ? 'hinted' as const : 'independent' as const } : {}),
                  }).then((ok) => {
                    pending = false;
                    if (!ok || !body.isConnected) return;
                    this.happyUntil = Date.now() + 1600;
                    action = a.id === 'sleep' ? undefined : a.id;
                    if (wish >= 0) {
                      retried = false;
                      message = '做对啦！再听听它的新心愿。';
                      wish = (wish + 1) % available.length;
                      game.speakEn(lines[available[wish].id]);
                    }
                    game.audio.pop();
                    paint();
                    window.clearTimeout(this.petReset);
                    if (action) this.petReset = window.setTimeout(() => {
                      action = undefined;
                      paint();
                    }, 1500);
                  });
                },
              },
              unlocked ? a.label : `🔒 ${a.label}`,
            );
          }),
        ),
        h(
          'div',
          { class: 'pet-extra' },
          h('div', { class: 'tray-label' }, '戴饰品：'),
          h(
            'div',
            { class: 'tray-row wrap' },
            ...content.itemsInCategory('pet').map((item) => {
              const owned = item.none || cur.inventory.ownedItems.includes(item.id);
              return h(
                'button',
                {
                  type: 'button',
                  class: `mini-tile${cur.pet.accessory === item.id ? ' selected' : ''}`,
                  disabled: !owned,
                  title: owned ? item.zh : `${item.zh}（精品店有售）`,
                  onclick: () => void game.do({ type: 'petAccessory', itemId: item.id }).then(paint),
                },
                artNode(content, item.assetId, { size: 34 }),
              );
            }),
          ),
          h('div', { class: 'tray-label' }, '待在哪里（听一听英文怎么说）：'),
          h(
            'div',
            { class: 'tray-row wrap' },
            spotBtn('🏠 地板上', { kind: 'floor', x: 0.5, y: 0.84 }, '回到地板上'),
            ...this.room.furniture
              .filter((p) => this.defs.get(p.furnitureId)?.canHoldPet)
              .flatMap((p) => {
                const fdef = this.defs.get(p.furnitureId)!;
                return [
                  spotBtn(`on the ${fdef.en}`, { kind: 'furniture', instanceId: p.instanceId, relation: 'on' }, `到${fdef.name}上`),
                  spotBtn(`under the ${fdef.en}`, { kind: 'furniture', instanceId: p.instanceId, relation: 'under' }, `到${fdef.name}下面`),
                ];
              }),
          ),
        ),
      );
    };
    openModal({
      title: '我的小伙伴',
      className: 'modal-pet',
      onClose: () => window.clearTimeout(this.petReset),
      content: body,
      actions: [{ label: '抱抱～', variant: 'pink' }],
    });
    paint();
  }
}
