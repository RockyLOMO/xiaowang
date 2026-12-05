/**
 * 房间编辑器：小屋和甜品店共用的「房间」组件。
 * - 互动模式：点家具开关 / 坐 / 睡，点宠物照顾它；
 * - 摆家具模式：拖拽或「拿起 → 点一下放下」两种等价操作，吸附网格，放下时才提交；
 * - 房间模式：主题、白天夜晚、晴雨、房间方案。
 * 拖动和预览只存在于界面内存，不会写入存档。
 */
import type { Game } from '../game';
import type { Child } from '../ui/dom';
import type { FurnitureDef, PetSpot, PlacedFurniture, RoomId, RoomRecord, RoomTime, RoomWeather } from '../core/types';
import { CELL, COLS, FLOOR_ROWS, ROOM_H, WALL_ROWS, canPlace, findFreeSpot, normalizeRotation, sizeOf } from '../core/room';
import { roomOf } from '../core/rules';
import { WELCOME_FURNITURE_FLAG, autoRoomTime, randomRoomWeather } from '../core/default';
import { bilingual } from '../ui/bilingual';
import { h, mount, on, svgNode, svgPoint } from '../ui/dom';
import { burst, candyBtn, hasOpenModal, onModalChange, openModal, toast, type ModalHandle } from '../ui/feedback';
import { artNode } from '../ui/art';
import { coinIcon, hintBubble, sceneHint, tabBar } from '../ui/kit';
import { furnitureTransform, renderRoomSVG, type RoomCharacterAction } from '../renderers/roomScene';
import { renderPetSVG } from '../renderers/pets';
import { renderIconSVG } from '../renderers/icons';
import { openPetPlay } from './petPlay';
import { renderFurnitureSVG } from '../renderers/furniture';

const FURNITURE_GROUPS = [
  { en: 'Living', zh: '生活', ids: 'table lamp sofa bookshelf wardrobe vanity mirror dresser rainbow_desk cloud_chair bunny_rack vanity_stool pink_fridge toy_phone moon_sofa' },
  { en: 'Bedroom', zh: '卧室', ids: 'bed nightlight cushion star_curtain' },
  { en: 'Pets', zh: '宠物', ids: 'petbed pet_tub paw_bowl pet_fountain yarn_basket cat_tree bunny_slide dog_cushion pet_mirror toy_tunnel' },
  { en: 'Toys', zh: '玩具', ids: 'teddy toybox musicbox toy_kitchen star_tent' },
  { en: 'Bakery', zh: '甜品店', ids: 'counter btable menu displayshelf oven dessert_case rainbow_register cup_rack cookie_jar menu_board berry_table dessert_cart bouquet_rack teaset' },
] as const;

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

const PET_LABELS = {
  feed: ['Feed', 'Feed the pet.'], pet: ['Pat', 'Pat the pet.'], play: ['Play', "Let's play ball!"],
  brush: ['Brush', 'Brush its fur.'], wash: ['Bath', 'Give it a bath.'], sleep: ['Sleep', 'Time for bed.'],
} as const;

const LOCK_HINT: Record<string, string> = {
  brush: '和小伙伴互动 5 次后解锁',
  wash: '发现它最喜欢的动作后解锁',
  sleep: '和小伙伴互动 2 次后解锁',
};

export class RoomEditor {
  mode: Mode = 'play';
  private selectedId: string | null = null;
  private carry: { instanceId?: string; def: FurnitureDef } | null = null;
  private carryRotation = 0;
  private shelf: 'mine' | 'all' | 'shop' = 'mine';
  private shelfGroup = '';
  private shelfPage = 0;
  private shelfPreview?: string;
  private lastStored?: string;
  private catalogue?: ModalHandle;
  private desktop = window.matchMedia('(min-width: 1100px)');
  private purchasing = false;
  private drag: DragState | null = null;
  private ghost: { x: number; y: number; rotation: number; valid: boolean } | null = null;
  private overlay: { svg: SVGSVGElement; rect: SVGRectElement; art: SVGGElement } | null = null;
  private undoStack: Placement[] = [];
  private root = h('div', { class: 'room-editor' });
  private canvas: SVGSVGElement | null = null;
  private offs: Array<() => void> = [];
  private drawOffs: Array<() => void> = [];
  private petReset?: number;
  private clockTimer?: number;
  private happyUntil = 0;
  private suppressClick = false;
  /** 时间是否跟随真实世界自动切换（早晨/白天/傍晚/夜晚） */
  private timeAutoMode = true;
  /** 房间里主角的当前动作 */
  private charAction: RoomCharacterAction = 'stand';
  /** 房间主题与方案分页（游戏模式翻页，不出现滚动条） */
  private themePage = 0;
  private layoutPage = 0;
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
    if (this.roomId === 'home') {
      // 确保老存档的房间墙上也有挂钟
      if (!this.room.furniture.some((p) => p.furnitureId === 'clock')) {
        const ownedClock = this.game.s.inventory.furniture.find((f) => f.furnitureId === 'clock');
        const clockDef = this.defs.get('clock');
        if (ownedClock && clockDef) {
          const spot = canPlace(this.defs, this.room.furniture, clockDef, 2, -2, 0)
            ? { x: 2, y: -2 }
            : findFreeSpot(this.defs, this.room.furniture, clockDef, 0);
          if (spot) void this.game.do({ type: 'place', room: 'home', instanceId: ownedClock.instanceId, x: spot.x, y: spot.y, rotation: 0, z: 0 });
        }
      }
      // 默认按真实时间自动切换 早晨/白天/傍晚/夜晚
      const autoTime = autoRoomTime();
      if (this.timeAutoMode && this.room.ambience.time !== autoTime) {
        void this.game.do({ type: 'setAmbience', room: 'home', time: autoTime });
      }

      let timer = 0;
      const schedule = () => {
        timer = window.setTimeout(() => {
          if (document.visibilityState === 'visible' && this.game.hasProfile && this.mode === 'play' && !hasOpenModal()) {
            const pet = this.game.s.pet;
            if (!pet.sleeping) this.game.audio.petCall(pet.kind);
          }
          schedule();
        }, 25_000 + Math.random() * 30_000);
      };
      schedule();
      this.offs.push(() => window.clearTimeout(timer));
    }
    this.clockTimer = window.setInterval(() => {
      this.updateClockHands();
      if (this.roomId === 'home' && this.timeAutoMode) {
        const autoTime = autoRoomTime();
        if (this.room.ambience.time !== autoTime) {
          void this.game.do({ type: 'setAmbience', room: 'home', time: autoTime });
        }
      }
    }, 1000);
    const resize = () => { this.catalogue?.close(); this.draw(); };
    this.desktop.addEventListener('change', resize);
    this.offs.push(() => this.desktop.removeEventListener('change', resize));
    // 键盘操作到一半弹出庆祝弹窗（获得贴纸等）：弹窗关掉后焦点回到刚才那件家具上，不用从头 Tab
    this.offs.push(
      onModalChange(() => {
        if (!hasOpenModal()) window.setTimeout(() => this.restoreFocus(), 0);
      }),
    );
    this.draw();
  }

  unmount(): void {
    this.catalogue?.close();
    this.offs.forEach((off) => off());
    this.drawOffs.forEach((off) => off());
    window.clearTimeout(this.petReset);
    window.clearInterval(this.clockTimer);
    this.game.voice.stop();
    this.root.remove();
  }

  private updateClockHands(): void {
    if (!this.canvas) return;
    const now = new Date();
    const hDeg = (((now.getHours() % 12) + now.getMinutes() / 60) * 30).toFixed(1);
    const mDeg = ((now.getMinutes() + now.getSeconds() / 60) * 6).toFixed(1);
    const sDeg = (now.getSeconds() * 6).toFixed(1);
    this.canvas.querySelectorAll<SVGElement>('[data-clock-hour]').forEach((el) => el.setAttribute('transform', `rotate(${hDeg} 22 27)`));
    this.canvas.querySelectorAll<SVGElement>('[data-clock-min]').forEach((el) => el.setAttribute('transform', `rotate(${mDeg} 22 27)`));
    this.canvas.querySelectorAll<SVGElement>('[data-clock-sec]').forEach((el) => el.setAttribute('transform', `rotate(${sDeg} 22 27)`));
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
    if (this.carry && ((this.carry.instanceId !== undefined && placedIds.has(this.carry.instanceId)) || !this.carry.def.rooms.includes(this.roomId))) this.carry = null;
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
        charAction: this.charAction,
      }),
      { class: `room-canvas mode-${this.mode}`, tabindex: this.mode === 'arrange' ? '0' : '-1', 'aria-label': this.roomId === 'home' ? '我的小屋' : '店铺' },
    );
    this.attachSvg(svg);
    this.canvas = svg;
    mount(
      this.root,
      h('div', { class: 'room-bar' }, this.renderBar()),
      h('div', { class: 'room-stage' }, h('div', { class: 'room-canvas-wrap' }, svg)),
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
    const modes: Array<{ id: Mode; label: Child }> = [
      { id: 'play', label: this.label('Play', '互动') },
      { id: 'arrange', label: this.label('Arrange', '摆家具') },
      { id: 'decorate', label: this.label('Room', '房间') },
    ];
    const hint = this.roomId === 'home' && this.mode === 'play' && !this.desktop.matches ? sceneHint(game, 'home') : '';
    const tools = this.tools();
    return [
      this.roomId === 'home'
        ? h('div', { class: 'room-title' }, svgNode(renderIconSVG('house', 18), { class: 'room-title-ico', 'aria-hidden': 'true' }), h('span', null, `${game.s.profile.nickname}的${game.content.roomThemes.get(this.room.themeId)?.name ?? '小屋'}`))
        : null,
      tabBar(modes, this.mode, (id) => {
        this.mode = id;
        this.carry = null;
        this.hideGhost();
        this.kbFocus = null;
        this.draw();
      }, game),
      tools.length ? h('div', { class: 'room-activities', role: 'group', 'aria-label': '小屋玩法' }, h('p', { class: 'room-group-title' }, this.label('Activities', '小屋玩法')), ...tools) : null,
      // 宽屏上这条故事提示放在右侧面板底部（见 renderTray），窄屏还是放在工具栏里
      hint ? hintBubble(game, hint) : null,
    ];
  }

  private label(en: string, zh: string): HTMLElement {
    return bilingual(en, zh, this.game.s.settings.languageMode);
  }

  /** 右侧面板顶部的小伙伴卡片：头像、名字、亲密度和唯一的「照顾小伙伴」按钮 */
  private petCard(): Child {
    const game = this.game;
    const pet = game.s.pet;
    const def = game.content.petDef(pet.kind);
    if (!def) return null;
    const art = h('span', { class: 'pet-card-art', 'aria-hidden': 'true' });
    art.innerHTML = renderPetSVG(pet.kind, def, { accessory: pet.accessory, sleeping: pet.sleeping, size: 56 });
    return h('section', { class: 'pet-card', 'aria-label': '小伙伴' },
      art,
      h('div', { class: 'pet-card-info' },
        h('strong', null, pet.name),
        h('span', { class: 'muted' }, this.label(`Affinity ${pet.affinity}`, `亲密度 ${pet.affinity}`))),
      candyBtn(this.label('Care', '照顾小伙伴'), 'purple', () => this.openPetMenu(), { 'aria-label': `照顾小伙伴${pet.name}` }),
    );
  }

  /** 右侧面板的 3 类互动：时间 / 天气 / 人物，每次切换都播放英语 */
  private roomControls(): Child {
    const game = this.game;
    const room = this.room;
    const bed = room.furniture.find((p) => p.furnitureId === 'bed');

    const TIME_INFO: Record<RoomTime, { icon: string; zh: string; en: string }> = {
      morning: { icon: '🌅', zh: '早晨', en: 'Good morning! The sun is rising.' },
      day: { icon: '☀️', zh: '白天', en: 'It is daytime! Sunny and bright.' },
      evening: { icon: '🌇', zh: '傍晚', en: 'Good evening! Sunset time.' },
      night: { icon: '🌙', zh: '夜晚', en: 'Good night! Time to rest.' },
    };
    const WEATHER_INFO: Record<RoomWeather, { icon: string; zh: string; en: string }> = {
      sunny: { icon: '☀️', zh: '晴天', en: 'It is sunny today!' },
      rainy: { icon: '🌧️', zh: '雨天', en: 'It is rainy! Listen to the rain.' },
      snowy: { icon: '❄️', zh: '下雪', en: 'It is snowy! Look at the snow.' },
    };
    const CHAR_INFO: Array<{ id: RoomCharacterAction; icon: string; zh: string; en: string }> = [
      { id: 'stand', icon: '😊', zh: '站立', en: 'I am ready to play!' },
      { id: 'sleep', icon: '💤', zh: '睡觉', en: 'Time for bed. Good night!' },
      { id: 'sing', icon: '🎤', zh: '唱歌', en: "La la la! Let's sing a song!" },
      { id: 'dance', icon: '💃', zh: '跳舞', en: "Let's dance together!" },
      { id: 'wave', icon: '👋', zh: '招手', en: 'Hello! Nice to see you!' },
      { id: 'jump', icon: '⭐', zh: '跳跃', en: 'Jump, jump, hooray!' },
    ];

    const setTime = (t: RoomTime, auto = false) => {
      this.timeAutoMode = auto;
      game.audio.click();
      game.speakAction(TIME_INFO[t].en);
      if (room.ambience.time !== t) void game.do({ type: 'setAmbience', room: this.roomId, time: t });
      else this.draw();
    };

    const setWeather = (w: RoomWeather) => {
      game.audio.click();
      game.speakAction(WEATHER_INFO[w].en);
      if (room.ambience.weather !== w) void game.do({ type: 'setAmbience', room: this.roomId, weather: w });
      else this.draw();
    };

    const setCharAction = (act: RoomCharacterAction, en: string) => {
      this.charAction = act;
      if (act === 'sing' || act === 'dance') game.audio.sparkle();
      else game.audio.click();
      game.speakAction(en);
      if (bed) {
        const wantSleep = act === 'sleep';
        if (!!bed.state.sleeping !== wantSleep) {
          void game.do({ type: 'setFurnitureState', room: this.roomId, instanceId: bed.instanceId, state: { ...bed.state, sleeping: wantSleep } });
          return;
        }
      }
      this.draw();
    };

    const chip = (text: string, active: boolean, onClick: () => void, aria?: string) =>
      h('button', {
        type: 'button',
        class: `ctrl-chip${active ? ' is-active' : ''}`,
        'aria-pressed': active ? 'true' : 'false',
        'aria-label': aria ?? text,
        onclick: onClick,
      }, text);

    return h('div', { class: 'room-controls-3', role: 'group', 'aria-label': '房间互动控制' },
      h('section', { class: 'ctrl-group' },
        h('div', { class: 'ctrl-head' },
          h('span', { class: 'ctrl-title' }, '🕒 时间'),
          chip('自动', this.timeAutoMode, () => setTime(autoRoomTime(), true), '跟随真实时间自动切换'),
        ),
        h('div', { class: 'ctrl-grid cols-2' },
          (['morning', 'day', 'evening', 'night'] as const).map((t) =>
            chip(`${TIME_INFO[t].icon} ${TIME_INFO[t].zh}`, room.ambience.time === t, () => setTime(t, false)),
          ),
        ),
      ),
      h('section', { class: 'ctrl-group' },
        h('div', { class: 'ctrl-head' },
          h('span', { class: 'ctrl-title' }, '🌤️ 天气'),
          chip('🎲 随机', false, () => setWeather(randomRoomWeather()), '随机切换天气'),
        ),
        h('div', { class: 'ctrl-grid cols-3' },
          (['sunny', 'rainy', 'snowy'] as const).map((w) =>
            chip(`${WEATHER_INFO[w].icon} ${WEATHER_INFO[w].zh}`, room.ambience.weather === w, () => setWeather(w)),
          ),
        ),
      ),
      h('section', { class: 'ctrl-group' },
        h('div', { class: 'ctrl-head' },
          h('span', { class: 'ctrl-title' }, '👧 人物'),
        ),
        h('div', { class: 'ctrl-grid cols-3' },
          CHAR_INFO.map((c) =>
            chip(`${c.icon} ${c.zh}`, this.charAction === c.id, () => setCharAction(c.id, c.en)),
          ),
        ),
      ),
    );
  }

  private renderTray(): Child[] {
    const game = this.game;
    const content = game.content;
    const room = this.room;
    // 宽屏的小屋：右侧面板顶部是小伙伴卡片；互动模式再接「房间控制」（睡觉 / 夜晚 / 下雨），其它模式把位置让给当前模式的工具
    const fixed = this.roomId === 'home' && this.desktop.matches ? [this.petCard(), ...(this.mode === 'play' ? [this.roomControls()] : [])] : [];
    this.root.classList.toggle('has-room-panel', fixed.length > 0);

    if (this.mode === 'decorate') {
      const owned = new Set(game.s.inventory.ownedThemes);
      const themes = content.raw.items.roomThemes;
      const THEMES_PER_PAGE = 4;
      const themePages = Math.max(1, Math.ceil(themes.length / THEMES_PER_PAGE));
      this.themePage = Math.min(this.themePage, themePages - 1);
      const visibleThemes = themes.slice(this.themePage * THEMES_PER_PAGE, (this.themePage + 1) * THEMES_PER_PAGE);

      const LAYOUTS_PER_PAGE = 2;
      const layoutPages = Math.max(1, Math.ceil(room.layouts.length / LAYOUTS_PER_PAGE));
      this.layoutPage = Math.min(this.layoutPage, layoutPages - 1);
      const visibleLayouts = room.layouts.slice(this.layoutPage * LAYOUTS_PER_PAGE, (this.layoutPage + 1) * LAYOUTS_PER_PAGE);

      return [
        ...fixed,
        h('div', { class: 'ctrl-group' },
          h('div', { class: 'ctrl-head' },
            h('span', { class: 'ctrl-title' }, '🎨 房间主题'),
            themePages > 1 ? h('div', { class: 'pager-mini' },
              h('button', { type: 'button', class: 'pager-btn', disabled: this.themePage <= 0, 'aria-label': '上一页主题', onclick: () => { this.themePage--; this.draw(); } }, '‹'),
              h('span', { class: 'pager-info' }, `${this.themePage + 1}/${themePages}`),
              h('button', { type: 'button', class: 'pager-btn', disabled: this.themePage >= themePages - 1, 'aria-label': '下一页主题', onclick: () => { this.themePage++; this.draw(); } }, '›'),
            ) : null,
          ),
          h(
            'div',
            { class: 'room-themes-grid' },
            ...visibleThemes.map((t) =>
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
                    game.audio.click();
                    game.speakAction(`Welcome to ${t.id.replace('_', ' ')} room!`);
                    void game.do({ type: 'setRoomTheme', room: this.roomId, themeId: t.id });
                  },
                },
                h('span', { class: 'theme-swatch', style: { background: `linear-gradient(180deg, ${t.wall} 0%, ${t.wall} 55%, ${t.floor} 55%)` } }),
                h('span', { class: 'theme-name' }, t.name, owned.has(t.id) ? '' : ` 🔒${t.price}`),
              ),
            ),
          ),
        ),
        h(
          'div',
          { class: 'ctrl-group' },
          h('div', { class: 'ctrl-head' },
            h('span', { class: 'ctrl-title' }, '📐 房间方案'),
            room.layouts.length > LAYOUTS_PER_PAGE ? h('div', { class: 'pager-mini' },
              h('button', { type: 'button', class: 'pager-btn', disabled: this.layoutPage <= 0, 'aria-label': '上一页方案', onclick: () => { this.layoutPage--; this.draw(); } }, '‹'),
              h('span', { class: 'pager-info' }, `${this.layoutPage + 1}/${layoutPages}`),
              h('button', { type: 'button', class: 'pager-btn', disabled: this.layoutPage >= layoutPages - 1, 'aria-label': '下一页方案', onclick: () => { this.layoutPage++; this.draw(); } }, '›'),
            ) : null,
          ),
          candyBtn('💾 保存现在的摆法', 'purple', () => void this.saveLayout()),
          visibleLayouts.length ? h('div', { class: 'tray-row wrap' },
            ...visibleLayouts.map((l) =>
              h(
                'span',
                { class: 'layout-chip' },
                h('button', { type: 'button', class: 'chip-btn', onclick: () => void game.do({ type: 'applyLayout', room: this.roomId, layoutId: l.id }) }, `▸ ${l.name}`),
                h('button', { type: 'button', class: 'chip-x', 'aria-label': `删除方案${l.name}`, onclick: () => void game.do({ type: 'deleteLayout', room: this.roomId, layoutId: l.id }) }, '✕'),
              ),
            ),
          ) : null,
        ),
      ];
    }

    if (this.mode === 'arrange') {
      const undo = this.undoStack.length
        ? candyBtn('↩ 撤销', 'cream', () => this.undo())
        : null;
      if (this.carry) {
        return [
          ...fixed,
          !this.carry.instanceId ? h('p', { class: 'tray-label' }, this.label(`Try: ${this.carry.def.en} · ${this.carry.def.price} coins`, `试摆：${this.carry.def.name} · 余额 ${game.s.inventory.coins} 星星币`)) : null,
          h('p', { class: 'tray-label' }, `拿着「${this.carry.def.name}」：点一下房间放下，或者用按钮 / 方向键移动。`),
          h(
            'div',
            { class: 'tray-row wrap' },
            candyBtn('⬅️', 'cream', () => this.nudgeCarry(-1, 0), { 'aria-label': '左移一格' }),
            candyBtn('➡️', 'cream', () => this.nudgeCarry(1, 0), { 'aria-label': '右移一格' }),
            candyBtn('⬆️', 'cream', () => this.nudgeCarry(0, -1), { 'aria-label': '上移一格' }),
            candyBtn('⬇️', 'cream', () => this.nudgeCarry(0, 1), { 'aria-label': '下移一格' }),
            candyBtn(this.carry.def.layer === 'rug' ? '🔄 旋转' : '↔ 翻转', 'cream', () => this.rotateCarry()),
            this.carry.instanceId ? candyBtn(this.label('Place', '放下'), 'mint', () => this.placeCarry()) :
              candyBtn(this.label('Buy', '购买') , 'gold', () => void this.buyTrial(), { disabled: this.purchasing || game.s.inventory.coins < this.carry.def.price }),
            candyBtn(this.label('Cancel', '取消'), 'cream', () => {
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
            ...fixed,
            h('p', { class: 'tray-label' }, `选中了「${def.name}」：可以直接拖动，或者用下面的按钮。`),
            h(
              'div',
              { class: 'tray-row wrap' },
              candyBtn(def.layer === 'rug' ? '🔄 旋转' : '↔ 翻转', 'cream', () => this.commitPlace({ instanceId: p.instanceId, x: p.x, y: p.y, rotation: nextRotation(def, p.rotation), z: p.z })),
              candyBtn('⬆️ 放到前面', 'cream', () => this.commitPlace({ ...p, z: Math.min(5, p.z + 1) })),
              candyBtn('⬇️ 放到后面', 'cream', () => this.commitPlace({ ...p, z: Math.max(-5, p.z - 1) })),
              candyBtn('📦 收纳起来', 'gold', () => this.storeFurniture(p.instanceId)),
              candyBtn('✕ 取消选择', 'cream', () => {
                this.selectedId = null;
                this.draw();
              }),
              undo,
            ),
          ];
        }
      }
      return [
        ...fixed,
        this.desktop.matches ? this.welcomeFurniture() : null,
        this.desktop.matches ? candyBtn(this.label('Furniture', '打开家具目录'), 'pink', () => this.openCatalogue()) :
          h('div', { class: 'inline-furniture' }, this.furnitureCatalogue()),
        h('div', { class: 'tray-row' }, undo),
      ];
    }

    // 互动模式
    if (fixed.length) {
      return fixed;
    }
    const bed = room.furniture.find((p) => p.furnitureId === 'bed');
    const def = content.petDef(game.s.pet.kind);
    return [
      h('p', { class: 'tray-label' }, '点点家具试试看：灯可以开关，衣柜可以打开，沙发可以坐。'),
      h(
        'div',
        { class: 'tray-row wrap' },
        def
          ? candyBtn(this.label('Care', '照顾' + game.s.pet.name), 'purple', () => this.openPetMenu(), { 'aria-label': `照顾小伙伴${game.s.pet.name}` })
          : null,
        bed
          ? candyBtn(bed.state.sleeping ? '☀️ 起床啦' : '💤 睡觉觉', 'purple', () => this.interact(bed, this.defs.get('bed')!))
          : null,
        candyBtn(room.ambience.time === 'day' ? '🌙 天黑了' : '☀️ 天亮了', 'cream', () => void game.do({ type: 'setAmbience', room: this.roomId, time: room.ambience.time === 'day' ? 'night' : 'day' })),
        candyBtn(room.ambience.weather === 'sunny' ? '☔️ 下雨了' : '🌤️ 雨停了', 'cream', () => void game.do({ type: 'setAmbience', room: this.roomId, weather: room.ambience.weather === 'sunny' ? 'rainy' : 'sunny' })),
      ),
    ];
  }

  private openCatalogue(): void {
    if (this.catalogue) return;
    this.shelfPage = 0;
    this.shelfPreview = undefined;
    const content = h('div', { class: 'furniture-catalogue' });
    const refresh = () => mount(content, ...this.furnitureCatalogue(refresh));
    this.catalogue = openModal({
      title: '家具目录', titleContent: this.label('Furniture', '家具目录'),
      closeContent: this.label('Close', '关闭'), kind: 'catalog', className: 'modal-wide modal-furniture',
      content, onClose: () => { off(); this.catalogue = undefined; },
    });
    const off = this.game.subscribe(refresh);
    refresh();
  }

  private welcomeFurniture(): Child {
    return this.roomId === 'home' && !this.game.s.progress.storyFlags[WELCOME_FURNITURE_FLAG]
      ? candyBtn(this.label('Claim Welcome Pack', '领取新家家具礼包'), 'gold', () => void this.game.do({ type: 'claimWelcomeFurniture' }))
      : null;
  }

  private furnitureCatalogue(refresh?: () => void): Child[] {
    const game = this.game;
    const offered = [...this.defs.values()].filter((def) => def.rooms.includes(this.roomId));
    const owned = new Map(game.s.inventory.furniture.map((item) => [item.furnitureId, item]));
    const used = new Map(game.s.rooms.flatMap((room) => room.furniture.map((item) => [item.instanceId, room.roomId] as const)));
    const categoryOf = (id: string) => FURNITURE_GROUPS.find((group) => group.ids.split(' ').includes(id))?.en ?? 'Decor';
    const filters = [
      { id: 'mine', en: 'My Furniture', zh: '我的家具' },
      { id: 'all', en: 'All', zh: '全部家具' },
      { id: 'shop', en: 'Shop', zh: '待购买' },
    ] as const;
    const filtered = offered.filter((def) => (
      (this.shelf === 'all' || (this.shelf === 'mine') === owned.has(def.id)) &&
      (!this.shelfGroup || categoryOf(def.id) === this.shelfGroup)
    ));
    if (refresh && this.shelf !== 'shop') {
      const acquisition = new Map(game.s.inventory.furniture.map((item, index) => [item.furnitureId, index + 1]));
      const stored = (id: string) => {
        const instance = owned.get(id);
        if (!instance || used.has(instance.instanceId)) return 0;
        return instance.instanceId === this.lastStored ? acquisition.size + 1 : acquisition.get(id) ?? 0;
      };
      filtered.sort((a, b) => stored(b.id) - stored(a.id));
    }
    const pageCount = Math.max(1, Math.ceil(filtered.length / 8));
    this.shelfPage = Math.min(this.shelfPage, pageCount - 1);
    const visible = refresh ? filtered.slice(this.shelfPage * 8, (this.shelfPage + 1) * 8) : filtered;
    const changeFilter = () => {
      this.shelfPage = 0;
      this.shelfPreview = undefined;
      if (refresh) refresh();
      else this.draw();
    };
    const groups = [{ en: 'All Types', zh: '全部分类' }, ...FURNITURE_GROUPS, { en: 'Decor', zh: '装饰' }]
      .filter((group, i) => i === 0 || offered.some((def) => categoryOf(def.id) === group.en));
    const preview = visible.find((def) => def.id === this.shelfPreview && !owned.has(def.id));
    const takeTrial = (def: FurnitureDef, buy: boolean) => {
      this.catalogue?.close();
      this.selectedId = null;
      this.carry = { def };
      this.carryRotation = 0;
      this.kbFocus = 'canvas';
      this.draw();
      if (buy) void this.buyTrial();
    };
    const scope = h('div', { class: 'tray-row wrap', role: 'group', 'aria-label': '家具范围' },
        ...filters.map(({ id, en, zh }) => candyBtn(this.label(en, zh), this.shelf === id ? 'pink' : 'cream', () => {
          this.shelf = id;
          this.shelfGroup = '';
          changeFilter();
        }, { 'aria-pressed': this.shelf === id })));
    const categories = h('div', { class: refresh ? 'catalogue-categories' : 'tray-row wrap', role: 'group', 'aria-label': '家具分类' },
        ...groups
          .map(({ en, zh }, i) => candyBtn(this.label(en, zh), 'cream', () => {
            this.shelfGroup = i ? en : '';
            changeFilter();
          }, { 'aria-pressed': this.shelfGroup === (i ? en : '') })));
    const tiles = visible.length ? h('div', { class: refresh ? 'catalogue-grid' : 'tray-row wrap tray-scroll' }, ...visible.map((def) => {
        const item = owned.get(def.id);
        const roomId = item ? used.get(item.instanceId) : undefined;
        const here = roomId === this.room.roomId;
        const status = roomId ? (here ? this.label('Placed', '已摆放') : this.label('In another room', '在另一间房，先收纳')) :
          item ? this.label('Ready', '收纳中') : refresh ? h('span', { class: 'catalogue-price', 'aria-label': `${def.price} 星星币` }, coinIcon(15), def.price) : this.label(def.price + ' coins', def.price + ' 星星币');
        return h('button', {
          type: 'button', class: 'furn-tile',
          'aria-pressed': refresh && !item ? String(preview === def) : null,
          'aria-label': item && !roomId ? '拿起' + def.name : def.name + (here ? '，已摆放' : roomId ? '，在另一间房' : '，试摆'),
          disabled: Boolean(roomId && !here),
          onclick: (e: MouseEvent) => {
            game.speakAction(def.en);
            if (refresh && !item) {
              this.shelfPreview = def.id;
              refresh();
              const selected = this.catalogue?.body.querySelector<HTMLButtonElement>('.furn-tile[aria-pressed="true"]');
              selected?.focus({ preventScroll: true });
              return;
            }
            this.catalogue?.close();
            if (item && here) {
              this.selectedId = item.instanceId;
              this.kbFocus = item.instanceId;
            } else {
              this.selectedId = null;
              this.kbFocus = e.detail === 0 ? 'canvas' : null;
              this.carry = { instanceId: item?.instanceId, def };
              this.carryRotation = 0;
            }
            this.draw();
          },
        }, h('span', { class: 'furn-tile-art' }, artNode(game.content, def.assetId)), this.label(def.en, def.name), status);
      })) : h('p', { class: 'tray-label' }, this.label('Choose All to see more furniture.', '切换到「全部家具」查看更多。'));
    const pages = refresh && pageCount > 1 ? h('div', { class: 'row wrap', 'aria-label': '家具分页' },
        candyBtn(this.label('Previous', '上一页'), 'cream', () => { this.shelfPage--; refresh(); }, { disabled: this.shelfPage === 0 }),
        h('span', { role: 'status' }, `${this.shelfPage + 1} / ${pageCount}`),
        candyBtn(this.label('Next', '下一页'), 'cream', () => { this.shelfPage++; refresh(); }, { disabled: this.shelfPage + 1 === pageCount })) : null;
    if (!refresh) return [this.welcomeFurniture(), scope, categories, tiles];
    const previewPanel = h('aside', { class: 'catalogue-preview', 'aria-label': '家具预览' },
      this.label('Preview', '预览'),
      preview ? [h('div', { class: 'catalogue-preview-art' }, artNode(game.content, preview.assetId)), this.label(preview.en, preview.name),
        candyBtn(this.label('Try', '试摆'), 'cream', () => takeTrial(preview, false)),
        candyBtn(this.label('Buy', '购买'), 'pink', () => takeTrial(preview, true), { disabled: game.s.inventory.coins < preview.price })] : null);
    return [scope, categories, h('div', { class: 'catalogue-layout' }, h('div', { class: 'catalogue-list' }, tiles, pages), previewPanel)];
  }

  private async buyTrial(): Promise<void> {
    const trial = this.carry;
    if (!trial || trial.instanceId || this.purchasing) return;
    const position = this.ghost;
    this.purchasing = true;
    try {
      const bought = await this.game.do({ type: 'buy', kind: 'furniture', id: trial.def.id });
      if (!bought || this.carry !== trial || !this.root.isConnected) return;
      const item = this.game.s.inventory.furniture.find((f) => f.furnitureId === trial.def.id);
      if (!item) return;
      this.carry = { ...trial, instanceId: item.instanceId };
      this.game.speakAction(trial.def.en);
      this.draw();
      if (position) this.showGhost(trial.def, position.x, position.y, position.rotation);
    } finally {
      this.purchasing = false;
    }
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
      this.commitPlace({ instanceId: d.instanceId, x: d.x, y: d.y, rotation: d.rotation, z: d.z });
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
      if (!this.game.s.pet.sleeping) this.game.audio.petCall(this.game.s.pet.kind);
      this.openPetMenu();
      return;
    }
    const g = t.closest<SVGGElement>('.furn');
    const p = g?.dataset.id ? this.room.furniture.find((x) => x.instanceId === g.dataset.id) : undefined;
    const def = p ? this.defs.get(p.furnitureId) : undefined;
    if (p && def) this.activate(p, def, g!);
  }

  /** 点一下（或按回车）家具：能开关的就开关，挂钟报时，其它的读一读它的英文单词 */
  private activate(p: PlacedFurniture, def: FurnitureDef, node: SVGGElement): void {
    if (def.id === 'clock') {
      const now = new Date();
      const hh = now.getHours();
      const mm = now.getMinutes();
      const h12 = hh % 12 || 12;
      const pad = String(mm).padStart(2, '0');
      const enTime = mm === 0 ? `It is ${h12} o'clock!` : `It is ${h12} ${mm < 10 ? `oh ${mm}` : mm}.`;
      burst(node);
      this.game.audio.click();
      this.game.speakAction(enTime);
      toast(`🕒 ${String(hh).padStart(2, '0')}:${pad}`, 'gentle');
      return;
    }
    if (def.interactive.length) this.interact(p, def);
    else {
      burst(node);
      this.game.speakAction(def.en);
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
    let spoken = def.en;
    switch (key) {
      case 'sleep':
        next.sleeping = !state.sleeping;
        eventKey = next.sleeping ? 'sleep' : 'wake';
        spoken = next.sleeping ? 'Time for bed.' : 'Wake up!';
        break;
      case 'light':
        next.on = !state.on;
        eventKey = next.on ? 'light:on' : 'light:off';
        spoken = next.on ? 'Turn on the light.' : 'Turn off the light.';
        break;
      case 'open':
        next.open = !state.open;
        spoken = (next.open ? 'Open the ' : 'Close the ') + def.en;
        break;
      case 'sit':
        next.sitting = !state.sitting;
        spoken = (next.sitting ? 'Sit on the ' : 'Stand up from the ') + def.en;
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
      .then((ok) => {
        if (!ok) return;
        if (this.root.isConnected) game.speakAction(spoken);
        if (eventKey) void game.emit({ type: 'interact', key: eventKey });
      });
  }

  private storeFurniture(instanceId: string): void {
    void this.game.do({ type: 'storeFurniture', room: this.roomId, instanceId }).then((ok) => {
      if (!ok || !this.root.isConnected) return;
      this.lastStored = instanceId;
      this.game.speakAction('Put it away.');
    });
  }

  private commitPlace(p: Placement): void {
    const existing = this.room.furniture.some((item) => item.instanceId === p.instanceId);
    const id = this.game.s.inventory.furniture.find((item) => item.instanceId === p.instanceId)?.furnitureId;
    const furniture = id ? this.defs.get(id) : undefined;
    void this.game.do({ type: 'place', room: this.roomId, ...p }).then((ok) => {
      if (ok && furniture && this.root.isConnected) this.game.speakAction((existing ? 'Move the ' : 'Place the ') + furniture.en);
    });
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
    if (!this.carry?.instanceId || !this.ghost) return;
    if (!this.ghost.valid) {
      toast(this.room.furniture.length >= 60 ? '房间摆满啦' : '这里放不下哦，换个地方吧', 'gentle');
      this.game.audio.gentle();
      return;
    }
    const { instanceId } = this.carry;
    const { x, y, rotation } = this.ghost;
    this.carry = null;
    this.hideGhost();
    this.commitPlace({ instanceId, x, y, rotation, z: 0 });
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
      this.storeFurniture(selected.instanceId);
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
  openPetMenu(): void {
    const game = this.game;
    const content = game.content;
    let action: string | undefined;
    const lines: Record<string, string> = {
      feed: 'Feed me, please!', pet: 'Pat me, please!', play: 'Play ball with me!',
      brush: 'Brush my fur, please!', wash: 'Give me a bath!', sleep: 'Time for bed.',
    };
    const available = content.raw.scenes.petActions.filter(a => game.s.pet.unlockedActions.includes(a.id));
    let wish = -1;
    let pending = false;
    let retried = false;
    let showWords = false;
    let message = '';
    let careFeedback = false;
    let panel: 'care' | 'accessories' | 'location' = 'care';
    let playButton: HTMLButtonElement | null = null;
    let menu: ModalHandle;
    const playWish = () => {
      const line = lines[available[wish].id];
      if (!game.voice.canSpeakEnglish(content, line)) {
        retried = true;
        showWords = true;
      }
      game.speakEn(line);
    };
    const body = h('div', { class: 'pet-menu' });
    let callTimer = 0;
    const idleCall = () => {
      callTimer = window.setTimeout(() => {
        if (!body.isConnected) return;
        if (document.visibilityState === 'visible' && !menu.el.classList.contains('is-under') && !game.s.pet.sleeping) {
          game.audio.petCall(game.s.pet.kind);
        }
        idleCall();
      }, 22_000 + Math.random() * 28_000);
    };
    const paint = () => {
      const cur = game.s;
      const def = content.petDef(cur.pet.kind);
      if (!def) return;
      const stage = h('button', { type: 'button', class: 'pet-stage', 'data-action': cur.pet.sleeping ? 'sleep' : action ?? 'idle',
        'aria-label': `和${cur.pet.name}打招呼`, disabled: cur.pet.sleeping, onclick: () => {
          game.audio.petCall(cur.pet.kind);
          reaction.textContent = def.sound;
          burst(stage);
        } });
      const reaction = h('span', { class: 'pet-reaction', role: 'status' });
      // pet-alive：待机时轻轻弹跳（关闭动效时停）
      stage.innerHTML = renderPetSVG(cur.pet.kind, def, { action, accessory: cur.pet.accessory, sleeping: cur.pet.sleeping, happy: Boolean(action), size: 150 }).replace('class="pet-svg"', 'class="pet-svg pet-alive"');
      const spot = this.room.petSpot;
      const spotBtn = (label: string, target: PetSpot, title: string) =>
        h(
          'button',
          {
            type: 'button',
            class: `mini-chip${JSON.stringify(spot) === JSON.stringify(target) ? ' selected' : ''}`,
            title,
            onclick: () => {
              void game.do({ type: 'setPetSpot', spot: target }).then((ok) => {
                if (!ok || !body.isConnected) return;
                game.audio.click();
                game.speakEn(label === 'on the bed' ? 'Put your pet on the bed.' : label);
                paint();
              });
            },
          },
          this.label(label, title),
        );
      mount(
        body,
        h('div', { class: 'pet-portrait' }, stage, reaction,
          h('div', { class: 'pet-name' }, `${cur.pet.name} `, h('span', { class: 'muted' }, '· ', this.label(def.en.charAt(0).toUpperCase() + def.en.slice(1), def.name), ' · '), h('span', { class: 'muted' }, this.label(`Affinity ${cur.pet.affinity}`, `亲密度 ${cur.pet.affinity}`))),
          careFeedback ? h('p', { class: 'pet-reaction', role: 'status' }, this.label('Your pet looks happy!', '它看起来很开心！')) : null),
        h('div', { class: 'pet-controls' },
        tabBar([
          { id: 'care' as const, label: this.label('Care', '照顾') },
          { id: 'accessories' as const, label: this.label('Accessories', '戴饰品') },
          { id: 'location' as const, label: this.label('Location', '待在哪里') },
        ], panel, (id) => { panel = id; game.voice.stop(); paint(); }, game),
        panel === 'care' ? h('section', { class: 'pet-lesson' },
          h('strong', null, this.label("Pet's Wish", '宠物心愿')),
          wish < 0 ? candyBtn(this.label('Listen', '听英语照顾它'), 'purple', () => {
            wish = 0;
            retried = false;
            showWords = false;
            message = '';
            playWish();
            paint();
          }, { 'aria-label': '听英语照顾它' }) : h('div', null,
            showWords || !cur.settings.voice ? h('p', { lang: 'en' }, lines[available[wish].id]) : null,
            candyBtn(this.label('Show Words', '看英文提示'), 'cream', () => { showWords = true; retried = true; paint(); }),
            candyBtn(this.label('Listen Again', '再听一次'), 'cream', () => { playWish(); paint(); }),
            candyBtn(this.label('Free Care', '自由照顾'), 'cream', () => { wish = -1; message = ''; paint(); })),
          message ? h('p', { role: 'status' }, message) : null) : null,
        panel === 'care' && cur.pet.unlockedActions.includes('play') ? (playButton = candyBtn(this.label('Play with Your Pet', '陪小伙伴玩'), 'purple', () => {
          // 陪玩是独立的活动弹窗：先把这一层收起来，不让两层一样大的弹窗叠在一起露出两套标题和关闭按钮
          menu.el.classList.add('is-under');
          openPetPlay(game, () => {
            menu.el.classList.remove('is-under');
            playButton?.focus({ preventScroll: true });
          });
        })) : null,
        panel === 'care' ? h(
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
                    playWish();
                    paint();
                    return;
                  }
                  pending = true;
                  void game.do({ type: 'petAction', action: a.id,
                    ...(wish >= 0 ? { practice: retried || !cur.settings.voice ? 'hinted' as const : 'independent' as const } : {}),
                  }).then((ok) => {
                    pending = false;
                    if (!ok || !body.isConnected) return;
                    this.happyUntil = Date.now() + 1600;
                    action = a.id === 'sleep' ? undefined : a.id;
                    if (wish >= 0) {
                      retried = false;
                      message = '做对啦！再听听它的新心愿。';
                      wish = (wish + 1) % available.length;
                      showWords = false;
                      playWish();
                    } else {
                      careFeedback = true;
                      game.speakPrompt(PET_LABELS[a.id][1]);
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
              h('span', { 'aria-hidden': 'true' }, unlocked ? a.label.split(' ')[0] : '🔒'),
              this.label(PET_LABELS[a.id][0], a.label.replace(/^\S+\s+/, '')),
            );
          }),
        ) : null,
        panel !== 'care' ? h(
          'div',
          { class: 'pet-extra' },
          panel === 'accessories' ? h(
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
                  onclick: () => void game.do({ type: 'petAccessory', itemId: item.id }).then((ok) => {
                    if (!ok || !body.isConnected) return;
                    game.speakAction(item.none ? 'No accessory' : item.en);
                    paint();
                  }),
                },
                artNode(content, item.assetId, { size: 34 }),
              );
            }),
          ) : null,
          panel === 'location' ? h(
            'div',
            { class: 'tray-row wrap' },
            spotBtn('On the floor', { kind: 'floor', x: 0.5, y: 0.84 }, '回到地板上'),
            ...this.room.furniture
              .filter((p) => this.defs.get(p.furnitureId)?.canHoldPet)
              .flatMap((p) => {
                const fdef = this.defs.get(p.furnitureId)!;
                return [
                  spotBtn(`on the ${fdef.en}`, { kind: 'furniture', instanceId: p.instanceId, relation: 'on' }, `到${fdef.name}上`),
                  spotBtn(`under the ${fdef.en}`, { kind: 'furniture', instanceId: p.instanceId, relation: 'under' }, `到${fdef.name}下面`),
                ];
              }),
          ) : null,
        ) : null),
      );
    };
    menu = openModal({
      title: '我的小伙伴',
      titleContent: this.label('My Little Friend', '我的小伙伴'),
      closeContent: this.label('Close', '关闭'),
      className: 'modal-pet',
      kind: 'activity',
      onClose: () => { window.clearTimeout(callTimer); window.clearTimeout(this.petReset); game.voice.stop(); },
      content: body,
      actions: [{ label: this.label('Done', '好了'), variant: 'pink' }],
    });
    paint();
    idleCall();
  }
}
