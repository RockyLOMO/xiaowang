/**
 * DOM 工具：所有界面文本都走 textContent，属性逐个设置，不拼接 HTML 字符串。
 * 这个文件不依赖 Phaser，可以在 Node 里单测纯函数部分。
 */

export type Child = Node | string | number | null | undefined | false;

export interface ElProps {
  id?: string;
  class?: string;
  text?: string;
  attrs?: Record<string, string | number | boolean | undefined>;
  onClick?: (event: MouseEvent) => void;
}

function apply<T extends HTMLElement>(node: T, props: ElProps, children: readonly Child[]): T {
  if (props.id) node.id = props.id;
  if (props.class) node.className = props.class;
  if (props.text !== undefined) node.textContent = props.text;
  if (props.attrs) {
    for (const [name, value] of Object.entries(props.attrs)) {
      if (value === undefined || value === false) continue;
      if (value === true) node.setAttribute(name, '');
      else node.setAttribute(name, String(value));
    }
  }
  if (props.onClick) node.addEventListener('click', props.onClick);
  for (const child of children) {
    if (child === null || child === undefined || child === false) continue;
    node.append(child instanceof Node ? child : String(child));
  }
  return node;
}

/** 建一个元素。children 里可以放节点、字符串、数字，null / undefined / false 会被跳过 */
export function el<K extends keyof HTMLElementTagNameMap>(tag: K, props: ElProps = {}, children: readonly Child[] = []): HTMLElementTagNameMap[K] {
  return apply(document.createElement(tag), props, children);
}

export interface ButtonOptions {
  /** 额外的样式类 */
  class?: string;
  /** 读屏软件读出来的说明；按钮上只有图标或不是文字时必填 */
  ariaLabel?: string;
  testId?: string;
  disabled?: boolean;
  /** 主要动作：粉底白字 */
  primary?: boolean;
  /** 面板或弹窗打开时自动获得焦点 */
  autofocus?: boolean;
}

/** 一个至少 48×48 CSS 像素的按钮 */
export function button(label: string, onClick: () => void, options: ButtonOptions = {}): HTMLButtonElement {
  const classes = ['xw-btn'];
  if (options.primary) classes.push('xw-btn-primary');
  if (options.class) classes.push(...options.class.split(/\s+/).filter(Boolean));
  const node = el('button', {
    class: classes.join(' '),
    attrs: { type: 'button', 'aria-label': options.ariaLabel, 'data-testid': options.testId, disabled: options.disabled, autofocus: options.autofocus },
    onClick: () => onClick(),
  });
  node.append(label);
  return node;
}

export function clear(node: Node): void {
  while (node.firstChild) node.removeChild(node.firstChild);
}

/** 只有图标的按钮：必须有 aria-label，读屏软件才知道它是干什么的 */
export function iconButton(name: IconName, label: string, onClick: () => void, options: { class?: string; testId?: string } = {}): HTMLButtonElement {
  const node = el('button', {
    class: `xw-btn xw-btn-icon${options.class ? ` ${options.class}` : ''}`,
    attrs: { type: 'button', 'aria-label': label, 'data-testid': options.testId },
    onClick: () => onClick(),
  });
  node.append(icon(name, 26));
  return node;
}

export function show(node: HTMLElement, visible: boolean): void {
  node.hidden = !visible;
}

/** 星星轮廓的路径（五角星） */
export function starPath(cx: number, cy: number, r: number): string {
  const points: string[] = [];
  for (let index = 0; index < 10; index++) {
    const radius = index % 2 === 0 ? r : r * 0.45;
    const angle = -Math.PI / 2 + (index * Math.PI) / 5;
    points.push(`${(cx + Math.cos(angle) * radius).toFixed(2)} ${(cy + Math.sin(angle) * radius).toFixed(2)}`);
  }
  return `M${points.join(' L')} Z`;
}

export function heartPath(cx: number, cy: number, r: number): string {
  return `M${cx} ${cy + r} C${cx - r} ${cy}, ${cx - r * 0.9} ${cy - r}, ${cx - r * 0.4} ${cy - r} C${cx - r * 0.1} ${cy - r}, ${cx} ${cy - r * 0.5}, ${cx} ${cy - r * 0.4} C${cx} ${cy - r * 0.5}, ${cx + r * 0.1} ${cy - r}, ${cx + r * 0.4} ${cy - r} C${cx + r * 0.9} ${cy - r}, ${cx + r} ${cy}, ${cx} ${cy + r} Z`;
}

const SVG_NS = 'http://www.w3.org/2000/svg';
type Shape = readonly [tag: string, attrs: Record<string, string>];

const GOLD = '#FBBF24';
const GOLD_DARK = '#D97706';
const INK = '#4A1D42';

/** 界面小图标：全部是手工写的矢量图形，不依赖字体，所以不受系统 emoji 字体新旧的影响 */
const ICONS = {
  coin: [
    ['circle', { cx: '24', cy: '24', r: '19', fill: GOLD, stroke: GOLD_DARK, 'stroke-width': '2.4' }],
    ['circle', { cx: '24', cy: '24', r: '13', fill: '#FDE047' }],
    ['path', { d: starPath(24, 24, 9), fill: GOLD_DARK }],
  ],
  star: [
    ['path', { d: starPath(24, 25, 19), fill: '#FDE047', stroke: '#F59E0B', 'stroke-width': '2', 'stroke-linejoin': 'round' }],
    ['path', { d: 'M24 9 L25.6 21 L36 24', stroke: '#FEF9C3', 'stroke-width': '3', fill: 'none', 'stroke-linecap': 'round' }],
  ],
  house: [
    ['path', { d: 'M7 24 L24 9 L41 24 Z', fill: '#FF8AC2', stroke: '#DB2777', 'stroke-width': '2.2', 'stroke-linejoin': 'round' }],
    ['rect', { x: '12', y: '24', width: '24', height: '16', rx: '3', fill: '#FFF1F7', stroke: '#DB2777', 'stroke-width': '2.2' }],
    ['rect', { x: '20.5', y: '30', width: '7', height: '10', rx: '2.5', fill: '#FF8AC2' }],
    ['circle', { cx: '24', cy: '9', r: '3', fill: '#FDE047' }],
  ],
  sound: [
    ['path', { d: 'M8 19 H15 L25 10 V38 L15 29 H8 Z', fill: '#C084FC', stroke: '#7E22CE', 'stroke-width': '2.2', 'stroke-linejoin': 'round' }],
    ['path', { d: 'M31 18 C36 21, 36 27, 31 30 M35 13 C43 19, 43 29, 35 35', fill: 'none', stroke: '#7E22CE', 'stroke-width': '2.6', 'stroke-linecap': 'round' }],
  ],
  mute: [
    ['path', { d: 'M8 19 H15 L25 10 V38 L15 29 H8 Z', fill: '#E9D5FF', stroke: '#7E22CE', 'stroke-width': '2.2', 'stroke-linejoin': 'round' }],
    ['path', { d: 'M32 18 L43 30 M43 18 L32 30', stroke: '#BE123C', 'stroke-width': '3', 'stroke-linecap': 'round' }],
  ],
  speaker: [
    ['path', { d: 'M6 19 H13 L23 10 V38 L13 29 H6 Z', fill: '#C084FC', stroke: '#7E22CE', 'stroke-width': '2.2', 'stroke-linejoin': 'round' }],
    ['path', { d: 'M29 17 C35 21, 35 27, 29 31 M34 12 C43 18, 43 30, 34 36', fill: 'none', stroke: '#7E22CE', 'stroke-width': '2.8', 'stroke-linecap': 'round' }],
  ],
  lock: [
    ['rect', { x: '10', y: '21', width: '28', height: '21', rx: '6', fill: '#94A3B8' }],
    ['path', { d: 'M16 21 L16 15 A8 8 0 0 1 32 15 L32 21', fill: 'none', stroke: '#94A3B8', 'stroke-width': '4' }],
    ['circle', { cx: '24', cy: '31', r: '3.4', fill: '#F1F5F9' }],
  ],
  bulb: [
    ['path', { d: 'M24 6 C15 6, 10 13, 10 20 C10 26, 14 29, 16 33 L32 33 C34 29, 38 26, 38 20 C38 13, 33 6, 24 6 Z', fill: '#FEF08A', stroke: '#F59E0B', 'stroke-width': '2.2' }],
    ['rect', { x: '18', y: '35', width: '12', height: '4', rx: '2', fill: '#F59E0B' }],
    ['rect', { x: '20', y: '40', width: '8', height: '4', rx: '2', fill: '#F59E0B' }],
  ],
  skip: [
    ['path', { d: 'M10 12 L30 24 L10 36 Z', fill: '#F9A8D4', stroke: '#DB2777', 'stroke-width': '2.2', 'stroke-linejoin': 'round' }],
    ['rect', { x: '33', y: '11', width: '5', height: '26', rx: '2.5', fill: '#DB2777' }],
  ],
  check: [['path', { d: 'M10 25 L20 35 L38 13', fill: 'none', stroke: '#10B981', 'stroke-width': '6', 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }]],
  close: [['path', { d: 'M13 13 L35 35 M35 13 L13 35', fill: 'none', stroke: INK, 'stroke-width': '4', 'stroke-linecap': 'round' }]],
  heart: [['path', { d: heartPath(24, 25, 17), fill: '#FB7185' }]],
  arrow: [['path', { d: 'M8 24 H38 M27 13 L38 24 L27 35', fill: 'none', stroke: 'currentColor', 'stroke-width': '4.5', 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }]],
  back: [['path', { d: 'M40 24 H10 M21 13 L10 24 L21 35', fill: 'none', stroke: 'currentColor', 'stroke-width': '4.5', 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }]],
  cart: [
    ['path', { d: 'M8 10 H13 L17 30 H36 L40 15 H15', fill: 'none', stroke: '#0F766E', 'stroke-width': '3', 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }],
    ['circle', { cx: '19', cy: '37', r: '3.2', fill: '#0F766E' }],
    ['circle', { cx: '34', cy: '37', r: '3.2', fill: '#0F766E' }],
  ],
  pin: [['path', { d: 'M24 44 C16 34, 10 28, 10 20 A14 14 0 0 1 38 20 C38 28, 32 34, 24 44 Z', fill: '#FB7185', stroke: '#BE123C', 'stroke-width': '2' }], ['circle', { cx: '24', cy: '20', r: '4', fill: '#fff' }]],
  key: [['circle', { cx: '17', cy: '20', r: '9', fill: 'none', stroke: GOLD, 'stroke-width': '5' }], ['path', { d: '23 26 L38 41 M33 36 L38 31 M28 31 L32 27', stroke: GOLD, 'stroke-width': '5', 'stroke-linecap': 'round' }]],
} satisfies Record<string, readonly Shape[]>;

export type IconName = keyof typeof ICONS;

/** 画一个界面图标（内联 SVG） */
export function icon(name: IconName, size = 24): SVGSVGElement {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 48 48');
  svg.setAttribute('width', String(size));
  svg.setAttribute('height', String(size));
  svg.setAttribute('aria-hidden', 'true');
  svg.classList.add('xw-icon');
  for (const [tag, attrs] of ICONS[name]) {
    const shape = document.createElementNS(SVG_NS, tag);
    for (const [attr, value] of Object.entries(attrs)) shape.setAttribute(attr, value);
    svg.append(shape);
  }
  return svg;
}

const PICTOGRAPH = /([\p{Extended_Pictographic}\u{1F3FB}-\u{1F3FF}])(?![︎️‍⃣])/gu;
/** 数字、#、* 也算「扩展图形字符」，但它们不是 emoji，不能加变体选择符 */
const NOT_EMOJI = new Set(['0', '1', '2', '3', '4', '5', '6', '7', '8', '9', '#', '*']);

/**
 * 默认以文字样式呈现的 emoji 后面补上变体选择符（U+FE0F），让老字体也画成彩色的。
 * 系统字体很旧（Windows 10 LTSC）时，不补的话会显示成黑白的符号；部分新 emoji 没有字形，所以界面图标优先用 icon()。
 */
export function emojiSafe(text: string): string {
  return text.replace(PICTOGRAPH, (match, char: string) => (NOT_EMOJI.has(char) ? match : `${char}️`));
}

/** 带难度星星的文本：D1 → "难度 ★"（不用 emoji，画出来的是矢量星） */
export function tierStars(tier: number): SVGSVGElement {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 120 24');
  svg.setAttribute('width', '120');
  svg.setAttribute('height', '24');
  svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label', `难度 ${tier} 星，共 5 星`);
  svg.classList.add('xw-icon');
  for (let index = 0; index < 5; index++) {
    const lit = index < tier;
    const path = document.createElementNS(SVG_NS, 'path');
    path.setAttribute('d', starPath(12 + index * 24, 12, 10));
    path.setAttribute('fill', lit ? '#FDE047' : '#F3D3E6');
    path.setAttribute('stroke', lit ? '#F59E0B' : '#E7BBD3');
    path.setAttribute('stroke-width', '1.5');
    path.setAttribute('stroke-linejoin', 'round');
    svg.append(path);
  }
  return svg;
}
