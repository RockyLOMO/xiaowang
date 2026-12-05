/**
 * 应用外壳：顶部 HUD、家长验证、休息提醒。
 */
import type { Game } from '../game';
import type { SceneId } from '../core/types';
import { h, longPress, mount, svgNode, type Child } from './dom';
import { bilingual } from './bilingual';
import { bumpCoinHud, coinsLanding, openModal, toast, type ModalHandle } from './feedback';
import { npcAvatar, openGuide, openWishes, sceneName } from './kit';
import { renderCharacterSVG } from '../renderers/character';
import { renderFurnitureSVG } from '../renderers/furniture';
import { renderIconSVG } from '../renderers/icons';

export interface Scene {
  mount(root: HTMLElement): void;
  unmount(): void;
}

const COIN = renderIconSVG('coin', 22);
const GEM = renderIconSVG('sparkle', 22);

export type ShellScene = SceneId | 'parent' | 'english';
const TITLE_EN: Partial<Record<ShellScene, string>> = {
  town: 'Dream Town', home: 'My Secret House', salon: 'Dress-Up Salon', bakery: 'Magic Bakery',
  garden: 'Magic Garden', shop: 'Town Boutique', album: 'My Album', english: 'English Room',
};

/** 顶部栏的图标按钮：手机上只显示图标（48px 热区），宽屏上带文字 */
function hudButton(icon: string, label: string, text: Child, onClick: () => void): HTMLButtonElement {
  return h(
    'button',
    { type: 'button', class: 'icon-pill-btn hud-btn', title: label, 'aria-label': label, onclick: onClick },
    svgNode(renderIconSVG(icon, 24), { class: 'hud-ico', 'aria-hidden': 'true' }),
    text ? h('span', { class: 'hud-btn-text' }, text) : null,
  ) as HTMLButtonElement;
}

/** 顶部栏里会随存档变化的数字和图标：每次保存后同步一次（按钮本身不重建，长按计时不受影响）。没有打开角色时（登录页、角色选择页）什么都不画 */
function paintHud(game: Game, hud: HTMLElement): void {
  if (!game.hasProfile) return;
  const s = game.s;
  const coins = hud.querySelector('[data-hud="coins"]');
  const stars = hud.querySelector('[data-hud="stars"]');
  // 星星币变了：徽章弹一下。有金币正飞向徽章时，等它们落进去再弹
  if (coins && coins.textContent !== String(s.inventory.coins)) {
    coins.textContent = String(s.inventory.coins);
    if (!coinsLanding()) bumpCoinHud();
  }
  if (stars) stars.textContent = String(s.inventory.stars);
  const sound = hud.querySelector<HTMLButtonElement>('[data-hud="sound"]');
  if (sound) {
    const on = s.settings.sound;
    const label = soundLabel(on);
    if (sound.getAttribute('aria-label') !== label) {
      sound.setAttribute('aria-label', label);
      sound.title = label;
      sound.querySelector('.hud-ico')?.replaceWith(svgNode(renderIconSVG(on ? 'sound' : 'mute', 24), { class: 'hud-ico', 'aria-hidden': 'true' }));
    }
  }
}

const soundLabel = (on: boolean): string => (on ? '声音：开（点一下关掉）' : '声音：关（点一下打开）');

// ───────────────────── 存档状态小标记 ─────────────────────
// 只是给家长一眼能看到的提示，不可点击；详情和操作在家长中心的「账号」页
const SAVE_CHIP: Record<string, [string, string]> = {
  idle: ['☁️', '已保存'],
  syncing: ['☁️', '保存中'],
  pending: ['☁️', '待同步'],
  offline: ['📴', '离线'],
  conflict: ['⚠️', '有冲突'],
  revoked: ['🔒', '登录失效'],
  error: ['⚠️', '保存出错'],
};

function saveChip(game: Game): HTMLElement {
  const [icon, text] = SAVE_CHIP[game.sync.status().state] ?? SAVE_CHIP.idle;
  return h(
    'span',
    { class: 'save-chip', 'data-save-state': game.sync.status().state, title: '存档状态（详情在家长中心）' },
    h('span', { class: 'save-chip-icon', 'aria-hidden': 'true' }, icon),
    h('span', { class: 'save-chip-text' }, text),
  );
}

function paintSaveChip(game: Game, hud: HTMLElement): void {
  const chip = hud.querySelector<HTMLElement>('[data-save-state]');
  if (!chip) return;
  const state = game.sync.status().state;
  const [icon, text] = SAVE_CHIP[state] ?? SAVE_CHIP.idle;
  if (chip.dataset.saveState !== state) {
    chip.dataset.saveState = state;
    chip.querySelector('.save-chip-icon')!.textContent = icon;
    chip.querySelector('.save-chip-text')!.textContent = text;
  }
}

export function renderHud(game: Game, sceneId: ShellScene): HTMLElement {
  const s = game.s;
  // 声音开关：每次点击都读当前的设置。不能用渲染时记下的值——那样第二次点的还是「关」
  const soundOn = (): boolean => game.s.settings.sound;
  const sound = hudButton(soundOn() ? 'sound' : 'mute', soundLabel(soundOn()), '', () =>
    void game.do({ type: 'setSettings', patch: { sound: !soundOn() } }),
  );
  sound.setAttribute('data-hud', 'sound');
  // 家长入口：按住 3 秒，外圈有进度环；键盘上按住 Enter / 空格同样有效
  const parent = hudButton('lock', '家长中心（按住 3 秒）', '', () => undefined);
  parent.classList.add('parent-btn');
  longPress(
    parent,
    3000,
    () => void game.go('parent'),
    (ratio) => parent.style.setProperty('--hold', String(ratio)),
  );
  return h(
    'header',
    { class: 'top-hud' },
    h(
      'div',
      { class: 'hud-left' },
      sceneId === 'town' ? null : hudButton('house', '回到小镇地图', bilingual('Town', '小镇', s.settings.languageMode), () => game.goScene('town')),
      h('span', { class: 'hud-title' }, sceneId === 'town' ? svgNode(renderIconSVG('house', 28), { class: 'hud-ico', 'aria-hidden': 'true' }) : null,
        TITLE_EN[sceneId] ? bilingual(TITLE_EN[sceneId], sceneName(game, sceneId), s.settings.languageMode) : sceneName(game, sceneId)),
      saveChip(game),
      game.storageProblem ? h('span', { class: 'chip chip-warn', title: game.storageProblem }, '⚠️ 临时试玩') : null,
    ),
    h(
      'div',
      { class: 'hud-coins' },
      h('span', { class: 'stat-badge', title: '星星币：做心愿和订单可以赚到' }, svgNode(COIN, { class: 'hud-ico' }), h('b', { 'data-hud': 'coins' }, String(s.inventory.coins))),
      h('span', { class: 'stat-badge stars', title: '星星：纪念与成就' }, svgNode(GEM, { class: 'hud-ico' }), h('b', { 'data-hud': 'stars' }, String(s.inventory.stars))),
    ),
    h(
      'div',
      { class: 'hud-actions' },
      hudButton('letter', '心愿板', '', () => openWishes(game)),
      hudButton('book', '魔法贴纸图鉴', '', () => game.goScene('album')),
      sound,
      renderGuideButton(game),
      parent,
    ),
  );
}

/** HUD 向导入口 */
export function renderGuideButton(game: Game): HTMLElement {
  const guide = game.content.guide();
  const btn = h('button', { type: 'button', class: 'icon-pill-btn hud-btn guide-button', title: `${guide.name}：我该做什么？`, 'aria-label': '向导提示' });
  btn.appendChild(npcAvatar(game, guide.id, 26, true));
  btn.addEventListener('click', () => {
    game.audio.click();
    openGuide(game);
  });
  return btn;
}

// ───────────────────── 家长验证 ─────────────────────
/** 长按 3 秒之后的一道门：家长自设 PIN，或一道高年级乘法题。只是防孩子误触，不是安全认证。 */
export function requireParent(game: Game): Promise<boolean> {
  const pin = game.s.settings.parentPin;
  return pin ? pinGate(pin) : mathGate();
}

function keypad(onKey: (k: string) => void, extra: Array<[string, string]>): HTMLElement {
  const keys = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '', '0', '⌫'];
  return h(
    'div',
    { class: 'keypad' },
    keys.map((k) =>
      k ? h('button', { type: 'button', class: 'key-btn', onclick: () => onKey(k) }, k) : h('span', { class: 'key-gap' }),
    ),
    extra.map(([label, value]) => h('button', { type: 'button', class: 'key-btn key-wide', onclick: () => onKey(value) }, label)),
  );
}

function mathGate(): Promise<boolean> {
  return new Promise((resolve) => {
    const a = 13 + Math.floor(Math.random() * 7);
    const b = 6 + Math.floor(Math.random() * 4);
    let input = '';
    const display = h('div', { class: 'gate-display', 'aria-live': 'polite' }, '?');
    let settled = false;
    const finish = (ok: boolean) => {
      if (settled) return;
      settled = true;
      handle.close();
      resolve(ok);
    };
    const handle: ModalHandle = openModal({
      title: '家长验证',
      className: 'modal-gate',
      closable: true,
      content: h(
        'div',
        { class: 'gate-body' },
        h('p', { class: 'muted' }, '请家长算一算这道题（孩子一般还不会）：'),
        h('div', { class: 'gate-question' }, `${a} × ${b} = ?`),
        display,
        keypad((k) => {
          if (k === 'clear') input = '';
          else if (k === 'ok') {
            if (Number(input) === a * b) finish(true);
            else {
              input = '';
              display.textContent = '再试一次';
              display.classList.add('shake');
              window.setTimeout(() => display.classList.remove('shake'), 500);
            }
          } else if (k === '⌫') input = input.slice(0, -1);
          else if (input.length < 4) input += k;
          if (k !== 'ok') display.textContent = input || '?';
        }, [
          ['清空', 'clear'],
          ['确定', 'ok'],
        ]),
      ),
      onClose: () => finish(false),
    });
  });
}

function pinGate(pin: string): Promise<boolean> {
  return new Promise((resolve) => {
    let input = '';
    let settled = false;
    const dots = h('div', { class: 'pin-dots', 'aria-label': '请输入 4 位数字' }, ...[0, 1, 2, 3].map(() => h('span', { class: 'pin-dot' })));
    const paint = () => dots.querySelectorAll('.pin-dot').forEach((d, i) => d.classList.toggle('filled', i < input.length));
    const finish = (ok: boolean) => {
      if (settled) return;
      settled = true;
      handle.close();
      resolve(ok);
    };
    const submit = () => {
      if (input.length < pin.length) return;
      if (input === pin) finish(true);
      else {
        input = '';
        paint();
        dots.classList.add('shake');
        window.setTimeout(() => dots.classList.remove('shake'), 500);
      }
    };
    const handle: ModalHandle = openModal({
      title: '家长验证',
      className: 'modal-gate',
      closable: true,
      content: h(
        'div',
        { class: 'gate-body' },
        h('p', { class: 'muted' }, '请输入家长 PIN'),
        dots,
        keypad((k) => {
          if (k === 'clear') input = '';
          else if (k === 'forgot') {
            // 忘记 PIN：关掉这里（不给出结论），改用乘法题验证
            settled = true;
            handle.close();
            void mathGate().then(resolve);
            return;
          } else if (k === '⌫') input = input.slice(0, -1);
          else if (input.length < pin.length) input += k;
          paint();
          if (input.length === pin.length) window.setTimeout(submit, 120);
        }, [['用乘法题进入', 'forgot']]),
      ),
      onClose: () => finish(false),
    });
  });
}

// ───────────────────── 休息提醒 ─────────────────────
/** 累计前台游玩时间；到点后弹出「晚安模式」。存档在每一步操作时都已落盘，所以随时可以停。 */
export class RestTimer {
  private activeMs = 0;
  private lastTick = 0;
  private timer: number | null = null;
  private fired = false;

  constructor(private game: Game) {}

  start(): void {
    this.stop();
    this.activeMs = 0;
    this.fired = false;
    this.lastTick = performance.now();
    this.timer = window.setInterval(() => this.tick(), 10000);
    document.addEventListener('visibilitychange', this.onVisibility);
  }

  /**
   * 开始这次游玩的计时；已经在计时就接着算。
   * 换场景、进出家长中心都不该把「已经玩了多久」清零，否则在小镇里走来走去的孩子永远等不到休息提醒。
   */
  ensure(): void {
    if (this.timer === null) this.start();
  }

  stop(): void {
    if (this.timer !== null) window.clearInterval(this.timer);
    this.timer = null;
    document.removeEventListener('visibilitychange', this.onVisibility);
  }

  /** 家长允许继续后重新计时 */
  reset(): void {
    this.activeMs = 0;
    this.fired = false;
    this.lastTick = performance.now();
  }

  private onVisibility = (): void => {
    this.lastTick = performance.now();
  };

  private tick(): void {
    if (document.visibilityState !== 'visible' || !this.game.hasProfile) {
      this.lastTick = performance.now();
      return;
    }
    const now = performance.now();
    this.activeMs += now - this.lastTick;
    this.lastTick = now;
    const limit = this.game.s.settings.restMinutes;
    if (!this.fired && limit > 0 && this.activeMs >= limit * 60000) {
      this.fired = true;
      this.show();
    }
  }

  private show(): void {
    const game = this.game;
    game.audio.yawn();
    game.voice.stop();
    const s = game.s;
    const look = { appearance: s.profile.appearance, outfit: s.profile.outfit };
    const scene = h('div', { class: 'goodnight-art' });
    scene.innerHTML = `${renderFurnitureSVG(game.content.furniture.get('bed')!, { accent: game.content.roomThemes.get(s.profile.themeId)?.accent }).replace('<svg ', '<svg class="goodnight-bed" ')}${renderCharacterSVG(look, game.content, { expression: 'sleepy', pose: 'sit', still: true, shadow: false }).replace('<svg ', '<svg class="goodnight-kid" ')}`;
    const handle = openModal({
      title: '晚安模式',
      className: 'modal-goodnight',
      closable: false,
      content: h(
        'div',
        { class: 'goodnight-body' },
        scene,
        h('p', { class: 'goodnight-text' }, `${s.profile.nickname}打了个小哈欠，想去睡觉觉啦。`),
        h('p', { class: 'muted' }, '我们已经休息一下，让眼睛看看远处吧。进度都保存好了，下次回来接着玩～'),
      ),
      actions: [
        {
          label: '🌙 我去休息啦',
          variant: 'purple',
          onClick: () => {
            toast('晚安，做个好梦～ 🌙', 'info');
            void game.closeProfile().then(() => game.go('/'));
          },
        },
        {
          label: '休息好了，家长带我继续',
          variant: 'cream',
          onClick: () => {
            void requireParent(game).then((ok) => {
              if (ok) this.reset();
              else this.show(); // 没通过验证，继续留在晚安模式
            });
          },
        },
      ],
    });
    void handle;
  }
}

/** 挂载一个场景：顶部栏 + 场景内容 + 悬浮向导。返回的函数用来在换场景时取消顶部栏的订阅 */
export function mountScene(root: HTMLElement, game: Game, sceneId: ShellScene, scene: Scene): () => void {
  root.dataset.gameScene = sceneId;
  const main = h('main', { class: 'scene' });
  const view = h('div', { class: 'view game-stage' });
  const hud = renderHud(game, sceneId);
  mount(root, hud, main);
  main.appendChild(view);
  scene.mount(view);
  if (sceneId !== 'english' && sceneId !== 'parent' && TITLE_EN[sceneId]) game.speakAction(TITLE_EN[sceneId]);
  // 星星币、星星、声音开关要跟着存档变化，否则赚了币顶部栏也不动；存档状态小标记跟着同步状态变。
  // 角色被切走时这些回调会先检查「还有没有打开的角色」（角色选择页、登录页上就什么都不画）
  const offGame = game.subscribe(() => paintHud(game, hud));
  const offSync = game.sync.subscribe(() => paintSaveChip(game, hud));
  return () => {
    offGame();
    offSync();
  };
}
