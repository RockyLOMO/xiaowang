import { bilingual } from '../ui/bilingual';

/**
 * 收银台：一道数学题 + 几种等价的输入方式（玩具纸币 / 数字键盘 / 实物教具 / 数图形 / 用直尺量）。
 * 答错只有温柔提示和自动展开的「魔法提示」，没有红叉、不扣分。
 */
import type { Game } from '../game';
import type { MathHint, MathInput, MathTask, Outcome, ShapeKind } from '../core/types';
import { RULER_MAX, SHAPE_ZH } from '../core/mathgen';
import { h, mount, svgNode } from '../ui/dom';

const DENOMS = [1, 5, 10, 20, 50];

/** 过家家玩具人民币（沿用原型造型） */
export function renderMoneySVG(val: number): string {
  if (val === 1) {
    return `<svg width="44" height="44" viewBox="0 0 50 50" aria-hidden="true"><circle cx="25" cy="25" r="21" fill="#FDE047" stroke="#D97706" stroke-width="2.5"/><circle cx="25" cy="25" r="16" fill="#FEF9C3" stroke="#F59E0B" stroke-width="1.5" stroke-dasharray="3 2"/><text x="25" y="31" text-anchor="middle" font-size="18" font-weight="900" fill="#B45309" font-family="'Comic Sans MS','Microsoft YaHei',sans-serif">¥1</text></svg>`;
  }
  const styles: Record<number, [string, string, string]> = {
    5: ['#E9D5FF', '#9333EA', '#6B21A8'],
    10: ['#BAE6FD', '#0284C7', '#0369A1'],
    20: ['#FED7AA', '#EA580C', '#9A3412'],
    50: ['#BBF7D0', '#16A34A', '#166534'],
  };
  const [bg, border, text] = styles[val] ?? styles[5];
  return `<svg width="62" height="40" viewBox="0 0 70 42" aria-hidden="true"><rect x="2" y="2" width="66" height="38" rx="8" fill="${bg}" stroke="${border}" stroke-width="2.4"/><rect x="6" y="6" width="58" height="30" rx="5" fill="none" stroke="#FFFFFF" stroke-width="1.6" stroke-dasharray="3 2"/><text x="35" y="27" text-anchor="middle" font-size="17" font-weight="900" fill="${text}" font-family="'Comic Sans MS','Microsoft YaHei',sans-serif">¥${val}</text></svg>`;
}

function starDots(n: number, cls: string): string {
  return Array.from({ length: n }, () => `<span class="dot-star ${cls}">★</span>`).join('');
}

/** 图形题里的四种图形：颜色固定，长方形绿、正方形蓝、三角形粉、圆形黄 */
const SHAPE_COLOR: Record<ShapeKind, [string, string]> = {
  rectangle: ['#6EE7B7', '#059669'],
  square: ['#93C5FD', '#2563EB'],
  triangle: ['#F9A8D4', '#DB2777'],
  circle: ['#FDE047', '#D97706'],
};

/** 一个图形小饼干（size × size） */
function shapeSvg(kind: ShapeKind, size: number): string {
  const [fill, stroke] = SHAPE_COLOR[kind];
  const attrs = `fill="${fill}" stroke="${stroke}" stroke-width="2.4" stroke-linejoin="round"`;
  const shine = (d: string) => `<path d="${d}" fill="none" stroke="#FFFFFF" stroke-width="3" stroke-linecap="round" opacity="0.85"/>`;
  const body =
    kind === 'rectangle'
      ? `<rect x="6" y="14" width="36" height="20" rx="3" ${attrs}/>${shine('M13 21 L27 21')}`
      : kind === 'square'
        ? `<rect x="9" y="9" width="30" height="30" rx="3" ${attrs}/>${shine('M14 20 L20 14')}`
        : kind === 'triangle'
          ? `<path d="M24 6 L43 41 L5 41 Z" ${attrs}/>${shine('M19 22 L23 15')}`
          : `<circle cx="24" cy="24" r="18" ${attrs}/><circle cx="31" cy="17" r="4" fill="#FFFFFF" opacity="0.75"/><circle cx="20" cy="27" r="1.8" fill="#B45309"/><circle cx="27" cy="31" r="1.8" fill="#B45309"/><circle cx="28" cy="22" r="1.6" fill="#B45309"/>`;
  return `<svg width="${size}" height="${size}" viewBox="0 0 48 48" xmlns="http://www.w3.org/2000/svg" class="shape-svg">${body}</svg>`;
}

/** 直尺上放大镜（滑块）的一半宽度。刻度和丝带都按这个留白对齐，放大镜的中心正好落在刻度上 */
const RULER_PAD = 14;
const rulerPos = (cm: number): string => `calc(${RULER_PAD}px + (100% - ${RULER_PAD * 2}px) * ${cm / RULER_MAX})`;

/** 可视化提示：凑十法十格阵 / 找零 / 乘法点阵 / 平均分 / 数一数 / 百以内加法 / 图形分类 / 厘米测量 */
function hintText(hint: MathHint): HTMLElement | null {
  switch (hint.kind) {
    case 'make10':
      return h(
        'div',
        null,
        h('div', { class: 'hint-title' }, `✨ 先把 ${hint.a} 凑成 10！`),
        h(
          'div',
          { class: 'make-ten-visual' },
          h('div', { class: 'ten-frame-box', 'aria-label': `${hint.a} 颗加 ${hint.need} 颗凑成 10` }, starDots(hint.a, 'dot-a'), starDots(hint.need, 'dot-b-ten'), h('span', { class: 'hint-num' }, '= 10')),
          h('span', { class: 'hint-op' }, '+'),
          h('div', { class: 'ten-frame-box' }, starDots(hint.rem, 'dot-b-rem'), h('span', { class: 'hint-num' }, `(${hint.rem})`)),
        ),
        h('p', { class: 'hint-text' }, `把 ${hint.b} 分成 ${hint.need} 和 ${hint.rem}：先算 ${hint.a} + ${hint.need} = 10，再算 10 + ${hint.rem} = ?`),
      );
    case 'change':
      return h(
        'div',
        null,
        h('div', { class: 'hint-title' }, '✨ 收银找零小秘诀'),
        h('p', { class: 'hint-text' }, `客人付了 ${hint.paid} 元，一共要 ${hint.total} 元。从 ${hint.total} 往上数，数到 ${hint.paid}，数了几元就找几元（${hint.paid} − ${hint.total} = ?）。`),
        hint.paid === 50 ? h('p', { class: 'hint-text' }, '可以先找零钱凑到整十，再给纸币：比如先凑到 20 或 40，再补上剩下的人民币。') : null,
      );
    case 'mul':
      return h(
        'div',
        null,
        h('div', { class: 'hint-title' }, `✨ ${hint.qty} 个 ${hint.unit} 相加`),
        h(
          'div',
          { class: 'dot-array' },
          ...Array.from({ length: hint.qty }, (_, r) => h('div', { class: 'dot-array-row' }, h('span', { class: 'hint-num' }, `第${r + 1}份`), starDots(hint.unit, 'dot-a'))),
        ),
        h('p', { class: 'hint-text' }, `数一数一共有多少颗星：${Array(hint.qty).fill(hint.unit).join(' + ')}，也就是 ${hint.qty} × ${hint.unit}。`),
      );
    case 'share':
      return h(
        'div',
        null,
        h('div', { class: 'hint-title' }, `✨ 一颗一颗轮流分给 ${hint.groups} 只小猫`),
        h(
          'div',
          { class: 'dot-array' },
          ...Array.from({ length: hint.each }, (_, round) => h('div', { class: 'dot-array-row' }, h('span', { class: 'hint-num' }, `第${round + 1}轮`), starDots(hint.groups, 'dot-a'))),
        ),
        h('p', { class: 'hint-text' }, `每一轮每只小猫分到 1 颗，分了这么多轮，每只就有这么多颗。`),
      );
    case 'count':
      return h(
        'div',
        null,
        h('div', { class: 'hint-title' }, '✨ 用十格阵数一数'),
        h('p', { class: 'hint-text' }, `盘子里已经有 ${hint.have} 颗。从 ${hint.have} 接着往上数，一直数到 ${hint.need}：数了几颗，就还要再放几颗。也可以在下面的格子里点一点试试。`),
      );
    case 'add100':
      return h(
        'div',
        null,
        h('div', { class: 'hint-title' }, '✨ 先算十位，再算个位'),
        h('p', { class: 'hint-text' }, `${Math.floor(hint.a / 10) * 10} + ${Math.floor(hint.b / 10) * 10} = ${Math.floor(hint.a / 10) * 10 + Math.floor(hint.b / 10) * 10}，${hint.a % 10} + ${hint.b % 10} = ${(hint.a % 10) + (hint.b % 10)}，再合起来。`),
      );
    case 'shape': {
      // 把要数的那一种（或两种）图形单独排成一排，编上号：数一数有几个
      const names = hint.ask.map((kind) => SHAPE_ZH[kind]);
      const target = hint.shapes.filter((kind) => hint.ask.includes(kind));
      return h(
        'div',
        null,
        h('div', { class: 'hint-title' }, `✨ 只看${names.join('和')}`),
        h('p', { class: 'hint-text' }, `先把${names.join('、')}挑出来放在一起，再指着下面的图形一个一个数：1、2、3……`),
        h('div', { class: 'hint-shape-row' }, ...target.map((kind, i) => h('span', { class: 'hint-shape' }, svgNode(shapeSvg(kind, 30), { class: 'shape-svg', 'aria-hidden': 'true' }), h('i', null, String(i + 1))))),
      );
    }
    case 'measure': {
      // 一把小尺子：从起点刻度到终点刻度的格子涂上颜色，一格就是 1 厘米
      const cells = Array.from({ length: RULER_MAX + 1 }, (_, cm) => cm);
      return h(
        'div',
        null,
        h('div', { class: 'hint-title' }, '✨ 数一数中间有几格'),
        h(
          'p',
          { class: 'hint-text' },
          hint.start === 0
            ? `丝带的一头对着 0 刻度，另一头对着 ${hint.end} 刻度。从 0 开始，一格一格数到 ${hint.end}。`
            : `这把尺子是从 ${hint.start} 刻度开始的。丝带的一头对着 ${hint.start}，另一头对着 ${hint.end}：不是直接读 ${hint.end}，要数一数中间隔了几格。`,
        ),
        h(
          'div',
          { class: 'measure-cells' },
          ...cells.map((cm) => h('span', { class: `measure-cell${cm >= hint.start && cm <= hint.end ? ' in-range' : ''}${cm === hint.start ? ' is-start' : ''}${cm === hint.end ? ' is-end' : ''}` }, String(cm))),
        ),
        h('p', { class: 'hint-text' }, `涂色的格子从 ${hint.start} 到 ${hint.end}，一共 ${hint.length} 格，每格 1 厘米，所以丝带长 ${hint.length} 厘米。`),
      );
    }
  }
  return null;
}

export interface CashierCallbacks {
  onDone: (outcome: Outcome) => void;
  onSkip?: () => void;
  skipLabel?: string;
  confirmLabel?: string;
}

export class Cashier {
  readonly el = h('div', { class: 'cashier' });
  private mode: MathInput;
  private chips: number[] = [];
  private digits = '';
  private added = 0;
  /** 数图形：点过的图形在排列里的序号 */
  private picked = new Set<number>();
  /** 用直尺量：放大镜指着几厘米 */
  private pointer = 0;
  private wrong = 0;
  private hintOpen = false;
  private usedHint = false;
  private finished = false;
  private feedback: { kind: 'gentle' | 'success'; text: string } | null = null;
  private readonly task: MathTask;

  constructor(
    private game: Game,
    task: MathTask,
    private cb: CashierCallbacks,
  ) {
    this.task = task;
    this.mode = task.input.includes('money') ? 'money' : task.input[0];
    if (this.mode === 'ruler') this.pointer = (task.hint as { start: number }).start;
    // 构造时就渲染好：调用方可以直接把 el 挂到页面上
    this.render();
    this.game.speakPrompt(this.instruction());
  }

  private instruction(): string {
    const hint = this.task.hint;
    switch (hint.kind) {
      case 'change': return `The customer paid ${hint.paid}. The price is ${hint.total}. How much change?`;
      case 'share': return `Share ${hint.total} treats among ${hint.groups} friends. How many does each friend get?`;
      case 'count': return `You have ${hint.have} treats. You need ${hint.need}. How many more?`;
      case 'add100': case 'make10': return `What is ${hint.a} plus ${hint.b}?`;
      case 'mul': return `There are ${hint.qty} treats. Each costs ${hint.unit} coins. How much altogether?`;
      case 'shape': return `Count the ${hint.ask.join(' and ')} shapes.`;
      case 'measure': return 'How many centimeters long is the ribbon?';
      case 'compare': return 'Which plate has more treats?';
      case 'sub': return `What is ${hint.counts[0]} minus ${hint.counts[1]}?`;
      case 'pattern': return 'Look at the flower pattern. What comes next?';
      case 'time': return 'What time is it?';
    }
  }

  private get unit(): string {
    return this.task.unit ?? (this.task.topic === 'div' || this.task.topic === 'count' ? '颗' : '元');
  }

  /** 这种输入方式本身已经帮孩子做了一部分（十格阵摆好、点图形自动归类、断尺时自动相减）：算「提示后完成」 */
  private get assisted(): boolean {
    return this.mode === 'objects' || this.mode === 'shapes' || (this.mode === 'ruler' && (this.task.hint as { start: number }).start !== 0);
  }

  private value(): number | null {
    if (this.mode === 'money') return this.chips.length ? this.chips.reduce((a, b) => a + b, 0) : null;
    if (this.mode === 'objects') return this.added || null;
    if (this.mode === 'shapes') return this.picked.size || null;
    if (this.mode === 'ruler') return this.pointer > (this.task.hint as { start: number }).start ? this.pointer - (this.task.hint as { start: number }).start : null;
    return this.digits ? Number(this.digits) : null;
  }

  mount(parent: HTMLElement): HTMLElement {
    parent.appendChild(this.el);
    return this.el;
  }

  private clear(): void {
    this.chips = [];
    this.digits = '';
    this.added = 0;
    this.picked.clear();
  }

  private confirm(): void {
    if (this.finished) return;
    const val = this.value();
    if (val === null) {
      this.game.audio.gentle();
      const prompt = { money: '先点一点纸币或硬币，再按确认哦～', objects: '先点一点草莓，再按确认哦～', shapes: '先把要数的图形点出来，再按确认哦～', ruler: '先把直尺上的小放大镜移到丝带的另一头～', keypad: '先点一点数字，再按确认哦～' }[this.mode];
      this.feedback = { kind: 'gentle', text: `🌸 ${prompt}` };
      this.render();
      return;
    }
    if (val === this.task.answer) {
      this.finished = true;
      this.game.audio.coin();
      this.game.speakPrompt(`Well done! The answer is ${val}.`);
      window.setTimeout(() => this.game.audio.fanfare(), 160);
      this.feedback = { kind: 'success', text: `🎉 答对啦！正好是 ${this.task.answer} ${this.unit}！` };
      this.render();
      const outcome: Outcome = this.wrong > 0 || this.usedHint || this.assisted ? 'hinted' : 'independent';
      window.setTimeout(() => this.cb.onDone(outcome), 1100);
      return;
    }
    this.wrong += 1;
    this.usedHint = true;
    this.hintOpen = true;
    this.game.audio.gentle();
    this.game.speakPrompt('Nearly there. Try again.');
    const dir = val < this.task.answer ? '比正确答案少了一点点' : '比正确答案多了一点点';
    this.feedback = { kind: 'gentle', text: `💛 差一点点就对啦（${val} ${this.unit}${dir}），我帮你打开了魔法提示，再试一次吧～` };
    this.clear();
    this.render();
  }

  private render(): void {
    const t = this.task;
    const val = this.value();
    const disabled = this.finished;
    const modes = (
      [
        { id: 'money', label: '💴 用纸币硬币' },
        { id: 'objects', label: '🍓 用草莓数一数' },
        { id: 'shapes', label: '🔷 点图形数一数' },
        { id: 'ruler', label: '📏 用直尺量一量' },
        { id: 'keypad', label: '🔢 用数字键盘' },
      ] as Array<{ id: MathInput; label: string }>
    ).filter((m) => t.input.includes(m.id));

    const inputArea =
      this.mode === 'money'
        ? h(
            'div',
            { class: 'money-area' },
            h(
              'div',
              { class: 'cash-tray-chips' },
              this.chips.length
                ? this.chips.map((v, i) => h('button', { type: 'button', class: 'cash-chip', disabled, 'aria-label': `拿回 ${v} 元`, onclick: () => (this.chips.splice(i, 1), this.render()) }, `¥${v} ✕`))
                : h('span', { class: 'muted small' }, '点下面的纸币或硬币凑出金额（点已选的可退回）'),
            ),
            h(
              'div',
              { class: 'toy-money-grid' },
              ...DENOMS.map((v) =>
                h(
                  'button',
                  {
                    type: 'button',
                    class: 'money-btn',
                    disabled: disabled || (val ?? 0) + v > 99,
                    'aria-label': `放入 ${v} 元`,
                    onclick: () => (this.chips.push(v), this.game.audio.coin(), this.render()),
                  },
                  svgNode(renderMoneySVG(v)),
                  h('span', { class: 'money-label' }, `${v} 元`),
                ),
              ),
            ),
          )
        : this.mode === 'objects'
          ? h(
              'div',
              { class: 'ten-frames' },
              ...Array.from({ length: 2 }, (_, row) =>
                h(
                  'div',
                  { class: 'ten-frame' },
                  ...Array.from({ length: 10 }, (_, col) => {
                    const idx = row * 10 + col;
                    const hint = t.hint as { have: number; need: number };
                    const pre = idx < hint.have;
                    const added = !pre && idx < hint.have + this.added;
                    return h('button', {
                      type: 'button',
                      class: `frame-cell${pre ? ' prefilled' : added ? ' added' : ''}`,
                      disabled: disabled || pre || (!added && this.added >= hint.need - hint.have),
                      'aria-label': pre ? `已经有 ${idx + 1}` : added ? `拿回第 ${idx - hint.have + 1} 颗` : `放上第 ${this.added + 1} 颗草莓`,
                      onclick: () => {
                        if (added) this.added -= 1;
                        else this.added += 1;
                        this.game.audio.pop();
                        this.render();
                      },
                    }, pre || added ? '🍓' : '');
                  }),
                ),
              ),
              h('p', { class: 'muted small center' }, `已经放了 ${this.added} 颗，盘子里一共 ${hintHave(t) + this.added} 颗（需要 ${(t.hint as { need: number }).need} 颗）`),
            )
          : this.mode === 'shapes'
            ? (() => {
                const hint = t.hint as Extract<MathHint, { kind: 'shape' }>;
                const names = hint.ask.map((kind) => SHAPE_ZH[kind]).join('和');
                return h(
                  'div',
                  { class: 'shape-tray-wrap' },
                  h(
                    'div',
                    { class: 'shape-tray', 'data-ask': hint.ask.join(',') },
                    // 排列来自题目数据（已经打乱过），每次重绘都一样
                    ...hint.shapes.map((kind, i) =>
                      h(
                        'button',
                        {
                          type: 'button',
                          class: `shape-gem${this.picked.has(i) ? ' picked' : ''}`,
                          'data-shape': kind,
                          'aria-pressed': this.picked.has(i) ? 'true' : 'false',
                          'aria-label': `${SHAPE_ZH[kind]}，第 ${i + 1} 个`,
                          disabled,
                          onclick: () => {
                            if (this.picked.has(i)) this.picked.delete(i);
                            else this.picked.add(i);
                            this.game.audio.pop();
                            this.render();
                          },
                        },
                        svgNode(shapeSvg(kind, 44), { class: 'shape-svg', 'aria-hidden': 'true' }),
                      ),
                    ),
                  ),
                  h('p', { class: 'muted small center' }, `把${names}都点出来，再按确认。已经点了 ${this.picked.size} 个（点错了可以再点一下取消）。`),
                );
              })()
            : this.mode === 'ruler'
              ? (() => {
                  const hint = t.hint as Extract<MathHint, { kind: 'measure' }>;
                  return h(
                    'div',
                    { class: 'ruler-wrap' },
                    // 丝带：一头对着起点刻度，另一头对着终点刻度
                    h(
                      'div',
                      { class: 'ruler-object', 'aria-hidden': 'true' },
                      h(
                        'span',
                        { class: 'ruler-ribbon', style: { left: rulerPos(hint.start), width: `calc((100% - ${RULER_PAD * 2}px) * ${hint.length / RULER_MAX})` } },
                        h('span', { class: 'ruler-bow' }),
                      ),
                    ),
                    h(
                      'div',
                      { class: 'ruler', 'data-start': hint.start, 'data-end': hint.end },
                      ...Array.from({ length: RULER_MAX * 2 + 1 }, (_, half) =>
                        h('span', { class: `ruler-tick${half % 2 === 0 ? ' ruler-tick-cm' : ''}`, style: { left: rulerPos(half / 2) } }, half % 2 === 0 ? String(half / 2) : ''),
                      ),
                      h('span', { class: 'ruler-pointer-label', style: { left: rulerPos(this.pointer) }, 'aria-hidden': 'true' }, String(this.pointer)),
                      h('input', {
                        type: 'range',
                        class: 'ruler-pointer',
                        min: 0,
                        max: RULER_MAX,
                        step: 1,
                        value: this.pointer,
                        disabled,
                        'aria-label': '直尺上的小放大镜：指着几厘米',
                        'aria-valuetext': `${this.pointer} 厘米`,
                        // 拖动放大镜时只改这几个数字，不重绘整块收银台：重绘会换掉正在拖的滑块，也会丢掉键盘焦点
                        oninput: (e: Event) => {
                          this.pointer = Number((e.target as HTMLInputElement).value);
                          const label = this.el.querySelector<HTMLElement>('.ruler-pointer-label');
                          if (label) {
                            label.textContent = String(this.pointer);
                            label.style.left = rulerPos(this.pointer);
                          }
                          (e.target as HTMLInputElement).setAttribute('aria-valuetext', `${this.pointer} 厘米`);
                          const shown = this.el.querySelector('.answer-value');
                          if (shown) shown.textContent = String(this.value() ?? '?');
                        },
                      }),
                    ),
                    h('p', { class: 'muted small center' }, '沿着直尺移动小放大镜，对准丝带的另一头，读出丝带有多长。'),
                  );
                })()
              : h(
              'div',
              { class: 'keypad' },
              ...['1', '2', '3', '4', '5', '6', '7', '8', '9', '清空', '0', '⌫'].map((k) =>
                h(
                  'button',
                  {
                    type: 'button',
                    class: `key-btn${/^[0-9]$/.test(k) ? '' : ' key-action'}`,
                    disabled,
                    onclick: () => {
                      if (k === '清空') this.digits = '';
                      else if (k === '⌫') this.digits = this.digits.slice(0, -1);
                      else if (this.digits.length < 2) this.digits = this.digits === '0' ? k : this.digits + k;
                      this.game.audio.click();
                      this.render();
                    },
                  },
                  k,
                ),
              ),
            );

    mount(
      this.el,
      h(
        'div',
        { class: 'math-screen' },
        h(
          'div',
          { class: 'row between' },
          h('span', { class: 'math-topic' }, t.label),
          h(
            'button',
            {
              type: 'button',
              class: 'candy-btn btn-purple btn-sm',
              'aria-expanded': this.hintOpen ? 'true' : 'false',
              onclick: () => {
                this.hintOpen = !this.hintOpen;
                this.usedHint = true;
                this.game.audio.sparkle();
                this.render();
              },
            },
            '✨ 魔法提示',
          ),
        ),
        h('p', { class: 'math-eq' }, t.question),
        h('div', { class: 'row wrap' },
          bilingual(this.instruction(), '听听收银题。', this.game.s.settings.languageMode),
          h('button', { type: 'button', class: 'candy-btn btn-cream btn-sm', onclick: () => this.game.speakEn(this.instruction()) }, bilingual('Listen', '听一听', this.game.s.settings.languageMode))),
        h('div', { class: 'math-answer' }, h('span', null, `${t.answerLabel}：`), h('b', { class: 'answer-value' }, val === null ? '?' : String(val)), h('span', null, this.unit)),
      ),
      this.hintOpen ? h('div', { class: 'magic-hint-panel show' }, hintText(t.hint)) : null,
      this.feedback ? h('div', { class: `friendly-feedback show ${this.feedback.kind}`, role: 'status' }, this.feedback.text) : null,
      modes.length > 1
        ? h('div', { class: 'input-modes' }, ...modes.map((m) => h('button', { type: 'button', class: `input-mode-btn${this.mode === m.id ? ' active' : ''}`, disabled, onclick: () => ((this.mode = m.id), this.clear(), this.render()) }, m.label)))
        : null,
      h('div', { class: 'cashier-input' }, inputArea),
      h(
        'div',
        { class: 'row cashier-buttons' },
        h('button', { type: 'button', class: 'candy-btn btn-cream', disabled, onclick: () => (this.clear(), this.render()) }, '🧹 重填'),
        this.cb.onSkip
          ? h('button', { type: 'button', class: 'candy-btn btn-cream', disabled: this.finished, onclick: () => this.cb.onSkip?.() }, this.cb.skipLabel ?? '跳过这一题')
          : null,
        h('button', { type: 'button', class: 'candy-btn btn-mint cashier-confirm', disabled, onclick: () => this.confirm() }, this.cb.confirmLabel ?? '🛎️ 叮咚！确认结账'),
      ),
    );
  }
}

function hintHave(task: MathTask): number {
  return (task.hint as { have?: number }).have ?? 0;
}
