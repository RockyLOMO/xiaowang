/**
 * E1 关键画面：兔兔甜品店。这是「实际布局 + 真实可操作区域」的预览，不是玩法原型。
 *
 * 画面里能操作的东西：
 *   - 食材：点一下飞进碗里；也可以拖着放到碗上，松手不在碗里就弹回托盘
 *   - 碗：拖动时亮起来表示「放这里」
 *   - 撤销：拿走最后放的一样
 *   - 送给兔兔：订单齐了才能送；做好的蛋糕、兔兔的道谢、飞进金币栏的金币都在这一屏
 *   - 返回、静音
 * 状态规则在 src/shared/prototypeState.ts（纯函数，有单测）；这里只负责把状态画出来、把操作接上。
 */
import type { Expression, StyleId } from '../shared/palette.ts';
import { CHARACTER, computeStage, square, type StageLayout, type ViewName } from '../shared/layout.ts';
import { AssetRegistry, characterAsset, foodAsset, sceneAsset, uiAsset } from '../shared/assetRegistry.ts';
import {
  FOODS,
  FOOD_LABEL,
  SERVE_REWARD,
  WRONG_HINT_AFTER,
  addIngredient,
  canUndo,
  createInitialState,
  createStore,
  missing,
  nextNeeded,
  nextOrder,
  serve,
  undo,
  type FoodId,
  type Phase,
  type SceneState,
  type Store,
} from '../shared/prototypeState.ts';
import { DEMO_ORDERS } from '../shared/fixtures.ts';
import { applyStyle } from '../shared/styleTokens.ts';
import { bindPressDrag } from '../shared/pointer.ts';
import { createSoundKit, type SoundKit } from '../shared/audio.ts';
import { cancelAnimations, duration, floatText, flyGhost, pop, rectOf, wobble, type Rect } from '../shared/feedback.ts';
import { sceneAssetIds } from './assetIds.ts';
import { make, picture, px } from '../shared/dom.ts';
import './scene.css';

export interface SceneOptions {
  style: StyleId;
  view: ViewName;
  /** 外面已经有声音就传进来（多个画面共用一个静音开关）；不传就自己建一个 */
  sound?: SoundKit;
}

export interface SceneHandle {
  store: Store<SceneState>;
  /** 用到的素材都解码完了 */
  ready: Promise<void>;
  dispose(): void;
}

interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}
interface Dragging {
  food: FoodId;
  button: HTMLButtonElement;
}

const place = (el: HTMLElement, box: Box): void => {
  el.style.left = px(box.x);
  el.style.top = px(box.y);
  el.style.width = px(box.width);
  el.style.height = px(box.height);
};

/**
 * 按钮按下去的样子。触摸屏上 :active 不一定生效（浏览器要看元素上有没有触摸监听），
 * 所以自己记一个类，鼠标、手指都一样。返回解绑函数。
 */
const pressable = (button: HTMLElement): (() => void) => {
  const release = (): void => button.classList.remove('is-pressed');
  const press = (event: PointerEvent): void => {
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    button.classList.add('is-pressed');
  };
  button.addEventListener('pointerdown', press);
  button.addEventListener('pointerup', release);
  button.addEventListener('pointercancel', release);
  button.addEventListener('pointerleave', release);
  window.addEventListener('blur', release);
  return () => {
    button.removeEventListener('pointerdown', press);
    button.removeEventListener('pointerup', release);
    button.removeEventListener('pointercancel', release);
    button.removeEventListener('pointerleave', release);
    window.removeEventListener('blur', release);
  };
};

/**
 * 碗里东西的摆位：按 200×200 的碗画布算的中心点，最多四样一循环。
 * back 的两格画在勺子后面；front 的两格压在勺子前面，下沿被碗的外壁挡住一截——看得出是「在碗里」，又都露在外面认得出来。
 */
const BOWL_ITEM = 68;
const BOWL_SEATS: ReadonlyArray<readonly [number, number, 'back' | 'front']> = [
  [60, 64, 'back'],
  [96, 54, 'back'],
  [78, 82, 'front'],
  [122, 80, 'front'],
];
/** 一共八格：后四格在原来的位置上错开一点（演示订单最多四样，平时用不到后四格） */
const BOWL_SLOTS: ReadonlyArray<{ x: number; y: number; layer: 'back' | 'front' }> = [
  ...BOWL_SEATS.map(([x, y, layer]) => ({ x, y, layer })),
  ...BOWL_SEATS.map(([x, y, layer]) => ({ x: x + 10, y: y - 8, layer })),
];

/** 兔兔的脸在画面里的位置：按版式算，不用量图片 */
const customerFace = (layout: StageLayout): Rect => {
  const k = layout.customer.scale;
  const size = 150 * k;
  return { left: layout.customer.x - size / 2, top: layout.customer.y - (CHARACTER.footY - 214) * k - size / 2, width: size, height: size };
};
/** 蛋糕飞到兔兔胸口（领结下面一点），像捧在手里；不是糊在脸上。坐标是画面坐标 */
const customerHands = (layout: StageLayout): { x: number; y: number } => ({ x: layout.customer.x, y: layout.customer.y - (CHARACTER.footY - 338) * layout.customer.scale });

export function mountScene(host: HTMLElement, registry: AssetRegistry, options: SceneOptions): SceneHandle {
  const { style, view } = options;
  const layout = computeStage(view);
  const url = (id: string): string => registry.url(style, id);
  const sound = options.sound ?? createSoundKit();
  const store = createStore<SceneState>(createInitialState(DEMO_ORDERS));

  const timers = new Set<number>();
  let disposed = false;
  /** 延一会儿再做；系统要求减少动效时 ms 会变成 0（立刻做） */
  const later = (fn: () => void, ms: number): void => {
    const id = window.setTimeout(() => {
      timers.delete(id);
      if (!disposed) fn();
    }, duration(ms));
    timers.add(id);
  };

  // ───────── 骨子：位置全部来自版式 ─────────
  applyStyle(host, style);
  host.dataset.view = view;

  const stage = make('div', 'stage', host);
  stage.dataset.style = style;
  stage.dataset.view = view;
  place(stage, { x: 0, y: 0, width: layout.size.width, height: layout.size.height });

  picture('layer', url(sceneAsset('back', view)), stage);
  const k = layout.customer.scale;
  const customer = make('div', 'customer', stage);
  place(customer, { x: layout.customer.x - CHARACTER.footX * k, y: layout.customer.y - CHARACTER.footY * k, width: CHARACTER.width * k, height: CHARACTER.height * k });
  const layerEars = picture('', '', customer);
  picture('', url(characterAsset('bunny', 'body')), customer);
  const layerFace = picture('', '', customer);
  const layerArms = picture('', '', customer);
  picture('layer', url(sceneAsset('counter', view)), stage);

  const ingredients = new Map<FoodId, HTMLButtonElement>();
  layout.slots.forEach((slot, i) => {
    const food = FOODS[i];
    const button = make('button', 'ingredient', stage);
    place(button, slot);
    button.type = 'button';
    button.dataset.food = food;
    button.setAttribute('aria-label', `把${FOOD_LABEL[food]}放进碗里`);
    picture('art', url(foodAsset(food)), button);
    ingredients.set(food, button);
  });

  const bowl = make('div', 'bowl', stage);
  place(bowl, square(layout.bowl));
  bowl.dataset.drop = 'bowl';
  picture('', url(foodAsset('bowl-back')), bowl);
  const bowlBack = make('div', 'bowl-contents', bowl);
  picture('spoon', url(foodAsset('spoon')), bowl);
  const bowlFront = make('div', 'bowl-contents', bowl);
  picture('', url(foodAsset('bowl-front')), bowl);

  const plate = make('div', 'plate', stage);
  place(plate, square(layout.plate));
  picture('', url(foodAsset('plate')), plate);
  const cake = picture('cake', url(foodAsset('cake')), plate, '做好的蛋糕');
  const cakeSize = layout.plate.size * 0.96;
  Object.assign(cake.style, { left: px((layout.plate.size - cakeSize) / 2), top: px(layout.plate.size * 0.52 - cakeSize * 0.8), width: px(cakeSize), height: px(cakeSize) });
  cake.hidden = true;

  const bubble = make('div', 'bubble', stage);
  // 高度不定死：跟着文字走，字体回退到别的机器字体时最多变矮胖，不会把字挤出气泡
  bubble.style.left = px(layout.bubble.x);
  bubble.style.top = px(layout.bubble.y);
  bubble.style.width = px(layout.bubble.width);
  bubble.setAttribute('role', 'status');
  bubble.setAttribute('aria-live', 'polite');
  const bubbleTitle = make('span', 'bubble-title', bubble);
  const orderList = make('ul', 'order', bubble);
  const bubbleHint = make('p', 'bubble-hint', bubble);

  const backButton = make('button', 'top back', stage);
  const muteButton = make('button', 'top mute', stage);
  const coins = make('div', 'top coins', stage);
  place(backButton, layout.topItems.back);
  place(muteButton, layout.topItems.mute);
  place(coins, layout.topItems.coins);
  backButton.type = 'button';
  muteButton.type = 'button';
  backButton.setAttribute('aria-label', '返回');
  muteButton.setAttribute('aria-label', '静音');
  muteButton.setAttribute('aria-pressed', 'false');
  picture('', url(uiAsset('back')), backButton);
  const muteIcon = picture('', url(uiAsset('sound')), muteButton);
  picture('', url(uiAsset('coin')), coins);
  const coinsValue = make('span', 'coins-value', coins, '0');

  const undoButton = make('button', 'action secondary', stage);
  const giveButton = make('button', 'action primary', stage);
  place(undoButton, layout.actions.undo);
  place(giveButton, layout.actions.give);
  undoButton.type = 'button';
  giveButton.type = 'button';
  undoButton.setAttribute('aria-label', '撤销：拿走最后放的一样');
  const unpress = [pressable(undoButton), pressable(giveButton), pressable(backButton), pressable(muteButton)];
  picture('', url(uiAsset('undo')), undoButton);
  const giveLabel = make('span', '', giveButton);

  const fx = make('div', 'fx', stage);
  const flyLayer = make('div', 'fly-layer', document.body);
  // 副本的影子按风格给（tokens.css 的 --drag-shadow）。这个浮层挂在 body 上、不在画面里，要自己标上是哪套风格
  applyStyle(flyLayer, style);

  /** 画面自己的坐标 ↔ 页面坐标。外面把画面缩放着显示时，两者不一样 */
  const stageScale = (): number => stage.getBoundingClientRect().width / layout.size.width;
  const stageRect = (el: Element): Rect => {
    const box = stage.getBoundingClientRect();
    const r = el.getBoundingClientRect();
    const scale = stageScale();
    return { left: (r.left - box.left) / scale, top: (r.top - box.top) / scale, width: r.width / scale, height: r.height / scale };
  };
  const toViewport = (r: Rect): Rect => {
    const box = stage.getBoundingClientRect();
    const scale = stageScale();
    return { left: box.left + r.left * scale, top: box.top + r.top * scale, width: r.width * scale, height: r.height * scale };
  };

  // ───────── 表情：只换最上面三张图 ─────────
  let confusedTimer = 0;
  const applyExpression = (): void => {
    const expr: Expression = confusedTimer ? 'confused' : store.get().expression;
    layerEars.src = url(characterAsset('bunny', `ears.${expr}`));
    layerFace.src = url(characterAsset('bunny', `face.${expr}`));
    layerArms.src = url(characterAsset('bunny', `arms.${expr}`));
  };
  const showConfused = (ms = 900): void => {
    if (confusedTimer) window.clearTimeout(confusedTimer);
    // 先记下「正在困惑」再换图：applyExpression 是看这个计时器决定画哪张脸的，顺序反了就永远是原来的表情
    confusedTimer = window.setTimeout(
      () => {
        confusedTimer = 0;
        applyExpression();
      },
      duration(ms),
    );
    applyExpression();
  };
  /** 放对了就马上不困惑了，不用等那 0.9 秒走完 */
  const clearConfused = (): void => {
    if (confusedTimer) window.clearTimeout(confusedTimer);
    confusedTimer = 0;
  };

  // ───────── 碗里的东西 ─────────
  const bowlNodes: HTMLImageElement[] = [];
  const syncBowl = (): void => {
    const items = store.get().bowl;
    // 只有「在原来的基础上往后加」才接着画，其它情况整碗重画
    if (!items.every((food, i) => bowlNodes[i]?.dataset.food === food)) {
      bowlBack.replaceChildren();
      bowlFront.replaceChildren();
      bowlNodes.length = 0;
    }
    while (bowlNodes.length > items.length) bowlNodes.pop()?.remove();
    for (const food of items.slice(bowlNodes.length)) {
      const slot = BOWL_SLOTS[bowlNodes.length % BOWL_SLOTS.length];
      const node = picture('bowl-item', url(foodAsset(food)), slot.layer === 'back' ? bowlBack : bowlFront);
      node.style.left = `${(slot.x - BOWL_ITEM / 2) / 2}%`;
      node.style.top = `${(slot.y - BOWL_ITEM / 2) / 2}%`;
      node.dataset.food = food;
      bowlNodes.push(node);
    }
  };

  // ───────── 订单气泡 ─────────
  interface OrderRow {
    food: FoodId;
    line: HTMLLIElement;
  }
  let rows: OrderRow[] = [];
  let shownOrder = -1;
  /** 兔兔接到蛋糕以后才道谢：刚点「送」的那一刻气泡还写着「送给我吧」，蛋糕飞到手里才换过来 */
  let thanked = false;
  /** 竖屏的气泡窄：同样的话说短一点，字号不缩 */
  const COPY = {
    title: layout.orientation === 'landscape' ? '我想要一份' : '我要',
    start: layout.orientation === 'landscape' ? '点一下食材，放进碗里' : '点一下，放进碗里',
    ready: '做好啦！送给我吧',
    thanks: '谢谢！好香呀 ',
  } as const;
  const buildOrder = (): void => {
    const { order } = store.get();
    bubbleTitle.replaceChildren(COPY.title);
    make('b', '', bubbleTitle, order.name);
    orderList.replaceChildren();
    rows = order.lines.map(({ food, count }) => {
      const line = make('li', 'order-line', orderList);
      picture('', url(foodAsset(food)), line);
      make('span', 'order-name', line, FOOD_LABEL[food]);
      make('span', 'order-count', line, `×${count}`);
      picture('order-check', url(uiAsset('check')), line);
      return { food, line };
    });
    shownOrder = store.get().orderIndex;
  };
  const renderBubble = (): void => {
    const state = store.get();
    if (shownOrder !== state.orderIndex) buildOrder();
    for (const row of rows) row.line.classList.toggle('is-done', missing(state, row.food) === 0);
    bubbleHint.replaceChildren();
    const need = nextNeeded(state);
    if (state.phase === 'mixing') {
      if (!need || state.bowl.length === 0) bubbleHint.append(COPY.start);
      else {
        bubbleHint.append('再放 ');
        make('b', '', bubbleHint, `${missing(state, need)} 个${FOOD_LABEL[need]}`);
      }
    } else if (state.phase === 'ready' || !thanked) {
      bubbleHint.append(COPY.ready);
    } else {
      bubbleHint.append(COPY.thanks);
      picture('inline-icon', url(uiAsset('heart')), bubbleHint);
    }
  };

  // ───────── 连续点错后的手势提示 ─────────
  let gestureLabel: HTMLElement | null = null;
  let gestureTimer = 0;
  const clearHint = (): void => {
    if (gestureTimer) window.clearTimeout(gestureTimer);
    gestureTimer = 0;
    gestureLabel?.remove();
    gestureLabel = null;
    for (const button of ingredients.values()) button.classList.remove('is-hinted');
  };
  const showHint = (food: FoodId): void => {
    clearHint();
    const button = ingredients.get(food);
    if (!button) return;
    button.classList.add('is-hinted');
    gestureLabel = make('div', 'gesture-hint', stage, `点${FOOD_LABEL[food]}放进碗里`);
    const slot = stageRect(button);
    // 提示牌居中对准那一格，但不出画面
    const half = gestureLabel.offsetWidth / 2;
    const center = Math.min(Math.max(slot.left + slot.width / 2, half + 6), layout.size.width - half - 6);
    gestureLabel.style.left = px(center);
    gestureLabel.style.top = px(slot.top - 46);
    gestureLabel.style.transform = 'translateX(-50%)';
    gestureTimer = window.setTimeout(clearHint, 5000);
  };

  // ───────── 放食材：先改状态，再播动画 ─────────
  const commit = (food: FoodId, button: HTMLButtonElement, flight: 'from-slot' | 'already-flying' | 'none'): void => {
    const current = store.get();
    // 这一份已经做好了，或者已经送出去了：食材现在用不上。轻轻晃一下就够了——
    // 孩子并没有点错，不该让兔兔露出困惑的样子，也不该提示「放进碗里」
    if (current.phase !== 'mixing') {
      wobble(button);
      return;
    }
    const result = addIngredient(current, food);
    if (!result.accepted) {
      store.set(result.state); // 只记一次点错，碗不变
      wobble(button);
      sound.play('wrong');
      showConfused();
      if (result.state.wrongStreak >= WRONG_HINT_AFTER && result.hint) showHint(result.hint);
      return;
    }
    clearConfused();
    clearHint();
    store.set(result.state);
    // 碗里的图等副本落下来再出现（数据已经改了）
    later(() => {
      sound.play('drop');
      syncBowl();
    }, flight === 'from-slot' ? 220 : flight === 'already-flying' ? 150 : 0);
    if (flight === 'from-slot') {
      sound.play('pick');
      const art = button.querySelector('img');
      if (art) void flyGhost(art, rectOf(art), rectOf(bowl), 240, flyLayer);
    }
  };

  // ───────── 拖动 ─────────
  let ghost: HTMLImageElement | null = null;
  let ghostBox: Rect | null = null;
  let dragging: Dragging | null = null;
  let pointerKind = 'mouse';
  /** 副本悬在指针上方：手指按在它下面，不会挡住正在拖的东西。
   *  触摸抬得高一些（36 像素）：手指头的接触点有二十来像素宽，副本的底边要整个让到手指上面才看得清 */
  const LIFT = { mouse: 8, touch: 36 } as const;
  const ghostAt = (point: { x: number; y: number }): string => {
    const lift = LIFT[pointerKind === 'mouse' ? 'mouse' : 'touch'];
    return `${point.x - (ghostBox?.width ?? 0) / 2}px ${point.y - (ghostBox?.height ?? 0) - lift}px`;
  };
  const dropGhost = (): HTMLImageElement | null => {
    const node = ghost;
    ghost = null;
    ghostBox = null;
    return node;
  };
  /** 没放进碗（或者被打断）：副本飞回托盘，东西不会丢 */
  const springBack = (flying: HTMLImageElement | null, from: Dragging | null): void => {
    from?.button.classList.remove('is-lifted');
    if (!flying) return;
    const home = from ? rectOf(from.button.querySelector('img') ?? from.button) : null;
    const time = duration(220);
    if (!time || !home) {
      flying.remove();
      return;
    }
    flying.classList.add('ghost');
    flying.classList.remove('drag-ghost');
    void flying.animate([{ translate: flying.style.translate || '0 0', scale: '1.22' }, { translate: `${home.left}px ${home.top}px`, scale: '1' }], { duration: time, easing: 'cubic-bezier(0.3, 0.7, 0.3, 1)', fill: 'forwards' }).finished.catch(() => undefined).then(() => flying.remove());
  };

  for (const [food, button] of ingredients) {
    bindPressDrag(button, {
      canDrag: () => store.get().phase === 'mixing',
      onStart: (event, point) => {
        const art = button.querySelector('img');
        if (!art) return;
        pointerKind = event.pointerType;
        ghostBox = rectOf(art);
        ghost = art.cloneNode() as HTMLImageElement;
        ghost.classList.add('drag-ghost');
        Object.assign(ghost.style, { position: 'fixed', inset: 'auto', left: '0px', top: '0px', width: px(ghostBox.width), height: px(ghostBox.height) });
        ghost.style.translate = ghostAt(point);
        flyLayer.appendChild(ghost);
        button.classList.add('is-lifted');
        bowl.classList.add('is-target');
        dragging = { food, button };
        sound.play('tap');
      },
      onMove: (event, point) => {
        pointerKind = event.pointerType;
        if (ghost) ghost.style.translate = ghostAt(point);
      },
      onEnd: (_event, point, droppedOn) => {
        bowl.classList.remove('is-target');
        const current = dragging;
        dragging = null;
        const flying = dropGhost();
        if (!flying || !current) return;
        if (droppedOn !== bowl) {
          springBack(flying, current);
          return;
        }
        current.button.classList.remove('is-lifted');
        const start = ghostBox ? ghostAt(point) : flying.style.translate;
        const target = rectOf(bowl);
        const time = duration(160);
        if (!time) flying.remove();
        else {
          flying.animate([{ translate: start, scale: '1.22' }, { translate: `${target.left + target.width * 0.4}px ${target.top + target.height * 0.28}px`, scale: '0.45' }], { duration: time, easing: 'ease-in', fill: 'forwards' }).finished.catch(() => undefined).then(() => flying.remove());
        }
        commit(current.food, current.button, 'already-flying');
      },
      onCancel: () => {
        bowl.classList.remove('is-target');
        const current = dragging;
        dragging = null;
        springBack(dropGhost(), current);
      },
      onTap: () => commit(food, button, 'from-slot'),
    });
  }

  // ───────── 撤销、送出去、下一份 ─────────
  let shownCoins = 0;
  const setCoins = (value: number): void => {
    shownCoins = value;
    coinsValue.textContent = String(value);
  };

  undoButton.addEventListener('click', () => {
    const before = store.get();
    const after = undo(before);
    if (after === before) return;
    const last = bowlNodes[bowlNodes.length - 1];
    const home = ingredients.get(before.bowl[before.bowl.length - 1]);
    sound.play('undo');
    store.set(after);
    syncBowl();
    if (last && home) void flyGhost(last, rectOf(last), rectOf(home.querySelector('img') ?? home), 220, flyLayer);
  });

  /** 送出去的那一小段动画还没走完。这期间再点「送」不算数：连点两下不该直接跳到下一份 */
  let serving = false;

  giveButton.addEventListener('click', () => {
    if (serving) return;
    const state = store.get();
    if (state.phase === 'ready') {
      const after = serve(state);
      if (!after) return; // 只有「做好了」才发币；连点两下，第二下什么也不发生
      store.set(after);
      playServe();
    } else if (state.phase === 'served') {
      clearHint();
      thanked = false;
      cake.hidden = true;
      store.set(nextOrder(state, DEMO_ORDERS));
      syncBowl();
    } else {
      // 还没做好：轻轻提醒一下差什么，不弹窗
      wobble(giveButton);
      sound.play('wrong');
      showConfused();
      const need = nextNeeded(state);
      if (need) showHint(need);
    }
  });

  /** 做好的蛋糕端起来、飞到兔兔手里、金币飞进金币栏：全在同一屏。走完之前按钮不响应 */
  const playServe = (): void => {
    serving = true;
    sound.play('serve');
    cake.hidden = false;
    pop(cake);
    later(() => {
      const { x, y } = customerHands(layout);
      // 目标框和蛋糕一样大：飞过去不缩不放
      void flyGhost(cake, rectOf(cake), toViewport({ left: x - cakeSize / 2, top: y - cakeSize / 2, width: cakeSize, height: cakeSize }), 420, flyLayer);
      cake.hidden = true;
    }, 340);
    later(() => {
      // 接到蛋糕了：道谢、跳一下、爱心往上飘
      thanked = true;
      renderBubble();
      cancelAnimations(customer);
      customer.classList.add('is-happy');
      later(() => customer.classList.remove('is-happy'), 600);
      const face = customerFace(layout);
      (['heart', 'star', 'heart'] as const).forEach((name, i) => {
        const icon = picture('float-icon', url(uiAsset(name)), fx);
        icon.style.left = px(face.left + face.width * (0.2 + i * 0.3) - 14);
        icon.style.top = px(face.top - 12);
        const time = duration(900 + i * 120);
        if (!time) icon.remove();
        else void icon.animate([{ translate: '0 0', opacity: 1, scale: '0.6' }, { translate: `${(i - 1) * 22}px -70px`, opacity: 0, scale: '1.15' }], { duration: time, easing: 'ease-out', fill: 'forwards' }).finished.catch(() => undefined).then(() => icon.remove());
      });
    }, 720);
    later(() => {
      // 一枚金币从兔兔手里飞进右上角的金币栏
      const target = stageRect(coins);
      const from = customerFace(layout);
      const coin = picture('ghost', url(uiAsset('coin')), fx);
      Object.assign(coin.style, { position: 'absolute', left: px(target.left + 12), top: px(target.top + 9), width: '30px', height: '30px', opacity: '0' });
      const settle = (): void => {
        coin.remove();
        setCoins(store.get().coins);
        sound.play('coin');
        pop(coins);
        // 「+3」贴着数字变的地方冒出来：在金币栏正下方，只往上飘一点，不压住金币栏，也不挡兔兔的脸
        floatText(`+${SERVE_REWARD}`, target.left + target.width / 2, target.top + target.height + 6, stage, 'float-text', 1000, 14);
        serving = false;
      };
      const time = duration(380);
      if (!time) {
        settle();
        return;
      }
      void coin
        .animate(
          [
            { translate: `${from.left - target.left + from.width / 2 - 12}px ${from.top - target.top - 40}px`, opacity: 1 },
            { translate: '0 0', opacity: 1 },
          ],
          { duration: time, easing: 'cubic-bezier(0.3, 0.7, 0.3, 1)', fill: 'forwards' },
        )
        .finished.catch(() => undefined)
        .then(settle);
    }, 780);
  };

  backButton.addEventListener('click', () => {
    window.location.hash = '#/';
  });
  muteButton.addEventListener('click', () => {
    const state = store.get();
    sound.setMuted(!state.muted);
    store.set({ ...state, muted: !state.muted });
  });

  // ───────── 状态变了以后画出来 ─────────
  let shownPhase: Phase | null = null;
  const render = (): void => {
    const state = store.get();
    renderBubble();
    applyExpression();
    giveLabel.textContent = state.phase === 'served' ? '再做一份' : '送给兔兔';
    giveButton.setAttribute('aria-disabled', state.phase === 'mixing' ? 'true' : 'false');
    undoButton.disabled = !canUndo(state);
    muteIcon.src = url(uiAsset(state.muted ? 'muted' : 'sound'));
    muteButton.setAttribute('aria-label', state.muted ? '打开声音' : '静音');
    muteButton.setAttribute('aria-pressed', state.muted ? 'true' : 'false');
    if (state.phase !== 'served' && shownCoins !== state.coins) setCoins(state.coins);
    // 齐了：蛋糕端上盘子。送出去以后由 playServe 接管（端起来飞走）；换下一份时收掉
    if (state.phase === 'mixing') cake.hidden = true;
    else if (state.phase === 'ready' && shownPhase !== 'ready') {
      cake.hidden = false;
      pop(cake);
    }
    shownPhase = state.phase;
  };
  const unsubscribe = store.subscribe(render);
  buildOrder();
  render();
  syncBowl();

  const handle: SceneHandle = {
    store,
    ready: registry.preload(style, sceneAssetIds(view)),
    dispose() {
      disposed = true;
      unsubscribe();
      for (const id of timers) window.clearTimeout(id);
      timers.clear();
      if (confusedTimer) window.clearTimeout(confusedTimer);
      if (gestureTimer) window.clearTimeout(gestureTimer);
      for (const unbind of unpress) unbind();
      cancelAnimations(customer);
      flyLayer.remove();
      bowl.classList.remove('is-target');
      if (!options.sound) sound.dispose();
      stage.remove();
    },
  };
  // 素材全部解码完才打标记：截图脚本和端到端测试等这个标记，不会拍到还没加载的图。
  // 读不出来就在画面里写出来是哪一个，不悄悄留着空图。
  void handle.ready.then(
    () => {
      if (!disposed) stage.dataset.ready = 'true';
    },
    (error: unknown) => {
      if (disposed) return;
      stage.dataset.ready = 'error';
      const box = make('div', 'error-box', stage, error instanceof Error ? error.message : String(error));
      Object.assign(box.style, { position: 'absolute', left: '16px', right: '16px', top: '96px', zIndex: '200' });
    },
  );
  return handle;
}
