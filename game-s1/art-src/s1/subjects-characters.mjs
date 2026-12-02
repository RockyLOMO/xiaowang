// 两个角色：兔兔和小熊。坐标按 400×560 的绘制空间来写，脚点（锚点）在 (200, 545)，头心在 (200, 206)。
//
// 每个角色拆成可以单独替换的图层（同一张画布、同一个脚点，叠在一起就是对齐的）：
//   耳朵（在头后面）→ 身体（含头）→ 表情 → 胳膊
// 表情和胳膊各做三套：开心、期待、困惑。换表情只是换最上面两张图，身体不用动。
//
// 视角：正面为主，头和耳朵略侧、两只胳膊姿势不同，看起来有三分之四的活泼劲儿，又不会让左右脸对不齐。
//
// 实际画布比绘制空间大一圈（四周留透明边，见下面的 CHARACTER_PAD）：
// 竖起来的耳朵尖会伸到绘制空间上面约 15 格、困惑时右耳伸到右边约 3 格，不留边就被画布切平了。
//
// 来源：迁自 prototypes/art-src/working/subjects-characters.mjs（E1 小样，2026-12-02）。几何没有改；
// 这里只生成 S1（柔和风格），「玩具风格」的分支留着不执行。游戏里的居民：rabbit → bunny，bear → bear；
// 其它物种暂时走原版头像（docs/14 第 6.2 节）。
import { blob, curve, ellipse, ribbon, sparkle, mix } from './svgkit.mjs';
import { EXPRESSIONS, EXPRESSION_LABEL } from './palette.mjs';

/** 四周留的透明边（逻辑像素）。所有图层共用，叠起来才对得齐 */
export const CHARACTER_PAD = { x: 20, y: 40 };
/** 角色原图的逻辑画布和脚点（锚点）在画布里的位置 */
export const CHARACTER = { width: 440, height: 600, footX: 220, footY: 585 };
/** 头心在画布里的位置（脸有没有被挡住时用） */
export const CHARACTER_HEAD = { x: 220, y: 246, rx: 118, ry: 106 };

/** 画布是 200 的 2 倍：描边和色阶偏移都按这个比例放大 */
const U = 2;

const SPEC = {
  bunny: {
    fur: (s) => ({ base: s.palette.bunny.fur, light: s.palette.bunny.light, dark: s.palette.bunny.dark }),
    inner: (s) => s.palette.bunny.innerEar,
    head: [[200, 100], [258, 110], [300, 148], [310, 206], [292, 260], [248, 300], [200, 312], [152, 300], [108, 260], [90, 206], [100, 148], [142, 110]],
    torso: [[200, 288], [256, 302], [294, 356], [302, 428], [284, 494], [200, 522], [116, 494], [98, 428], [106, 356], [144, 302]],
    belly: { cx: 200, cy: 418, rx: 62, ry: 72, color: () => '#FFFFFF' },
    feet: { y: 518, rx: 48, ry: 27, dx: 50 },
    eye: { xs: [158, 242], y: 200 },
    armWidth: 44,
    lashes: true,
    /** 每种表情下左右两只耳朵：起点、控制点、终点，和三处的半宽 */
    ears: {
      happy: [
        { start: [160, 130], control: [136, 64], end: [118, 16], w: [34, 37, 25] },
        { start: [240, 130], control: [266, 56], end: [290, 14], w: [34, 37, 25] },
      ],
      expectant: [
        { start: [162, 130], control: [150, 62], end: [138, 10], w: [34, 37, 25] },
        { start: [238, 130], control: [250, 62], end: [262, 10], w: [34, 37, 25] },
      ],
      confused: [
        { start: [160, 130], control: [132, 70], end: [104, 22], w: [34, 37, 25] },
        { start: [240, 130], control: [318, 44], end: [376, 140], w: [34, 34, 23] },
      ],
    },
  },
  bear: {
    fur: (s) => ({ base: s.palette.bear.fur, light: s.palette.bear.light, dark: s.palette.bear.dark }),
    inner: (s) => s.palette.bear.muzzle,
    head: [[200, 92], [262, 102], [306, 144], [318, 206], [300, 266], [252, 306], [200, 318], [148, 306], [100, 266], [82, 206], [94, 144], [138, 102]],
    torso: [[200, 296], [262, 306], [306, 356], [314, 432], [292, 500], [200, 526], [108, 500], [86, 432], [94, 356], [138, 306]],
    belly: { cx: 200, cy: 420, rx: 70, ry: 80, color: (s) => s.palette.bear.muzzle },
    feet: { y: 519, rx: 54, ry: 28, dx: 54 },
    eye: { xs: [150, 250], y: 198 },
    armWidth: 54,
    lashes: false,
    /** 小熊的耳朵是圆的：每种表情下左右耳的位置和半径 */
    ears: {
      happy: [{ cx: 122, cy: 112, r: 47 }, { cx: 278, cy: 112, r: 47 }],
      expectant: [{ cx: 120, cy: 104, r: 49 }, { cx: 280, cy: 104, r: 49 }],
      confused: [{ cx: 112, cy: 118, r: 45 }, { cx: 284, cy: 104, r: 49 }],
    },
  },
};

/** 每种表情下两只胳膊：肩膀、中间点、爪子（画成有粗细的平滑线） */
const ARMS = {
  happy: [
    [[136, 338], [76, 300], [74, 206]],
    [[264, 338], [324, 300], [326, 206]],
  ],
  expectant: [
    [[136, 342], [150, 404], [183, 393]],
    [[264, 342], [250, 404], [217, 393]],
  ],
  confused: [
    [[136, 342], [104, 408], [112, 464]],
    [[264, 338], [328, 272], [296, 156]],
  ],
};

const lerp = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];

/**
 * 兔兔头顶那一小撮毛，直接画进头的轮廓里（不是事后补的一小块），描边和光影就跟头连成一体。
 * 三撮：中间一撮高，两边各一撮矮。两头的 (168,102)、(232,102) 落在原来头顶的弧线上。
 * 撮与撮之间要留得够宽：玩具风格的描边有 9 个单位粗，凹口太窄会被线填满，看上去像一道黑缝。
 */
const TUFT = [
  [168, 102],
  [176, 82],
  [188, 96],
  [200, 62],
  [212, 96],
  [224, 82],
  [232, 102],
];
/** 头的轮廓：兔兔的头顶带一撮毛（SPEC 里的第一个点是头顶，这里把它换掉） */
const headPath = (who, points) => (who === 'bunny' ? blob([...TUFT, ...points.slice(1)], 0.55) : blob(points, 0.55));

// ───────────────────── 身体 ─────────────────────

function neckwear(who, p, s, fw) {
  const o = { unit: U, ow: fw(7, 8.5) };
  if (who === 'bunny') {
    // 脖子上的领结
    const c = { base: s.palette.accent.berry, light: mix(s.palette.accent.berry, '#FFFFFF', 0.4), dark: mix(s.palette.accent.berry, s.palette.ink, 0.3) };
    return [
      p.shape('M194 320L148 300Q137 321 148 343L194 328Z', c, { ...o, c: [166, 322] }),
      p.shape('M206 320L252 300Q263 321 252 343L206 328Z', c, { ...o, c: [234, 322] }),
      p.shape(ellipse(200, 324, 14, 15), { base: c.light, light: '#FFFFFF', dark: c.dark }, { ...o, c: [200, 324] }),
    ].join('');
  }
  // 小熊围一条薄荷色围巾
  const c = { base: s.palette.main.mint, light: mix(s.palette.main.mint, '#FFFFFF', 0.5), dark: mix(s.palette.main.mint, s.palette.ink, 0.25) };
  return [
    p.shape(ribbon([148, 302], [200, 332], [252, 302], [15, 21, 15]), c, { ...o, c: [200, 314] }),
    p.shape(ribbon([216, 328], [228, 354], [220, 386], [13, 14, 10]), c, { ...o, c: [222, 356] }),
  ].join('');
}

function body(who, p, s, fw) {
  const k = SPEC[who];
  const fur = k.fur(s);
  const o = { unit: U };
  const out = [];
  out.push(p.shape(blob(k.torso, 0.55), fur, { ...o, c: [200, 406] }));
  if (k.belly) out.push(p.shape(ellipse(k.belly.cx, k.belly.cy, k.belly.rx, k.belly.ry), { base: k.belly.color(s), light: '#FFFFFF', dark: fur.dark }, { ...o, c: [k.belly.cx, k.belly.cy], ow: fw(5, 6.5), line: mix(fur.dark, s.palette.ink, 0.3) }));
  out.push(neckwear(who, p, s, fw));
  for (const dx of [-k.feet.dx, k.feet.dx]) out.push(p.shape(ellipse(200 + dx, k.feet.y, k.feet.rx, k.feet.ry), fur, { ...o, c: [200 + dx, k.feet.y] }));
  out.push(p.shape(headPath(who, k.head), fur, { ...o, c: [200, 206] }));
  return out.join('');
}

// ───────────────────── 耳朵 ─────────────────────

function ears(who, expr, p, s, fw) {
  const k = SPEC[who];
  const fur = k.fur(s);
  const soft = s.shading === 'soft';
  const o = { unit: U };
  const out = [];
  const list = k.ears[expr];
  if (who === 'bear') {
    for (const e of list) {
      out.push(p.shape(ellipse(e.cx, e.cy, e.r, e.r), fur, { ...o, c: [e.cx, e.cy] }));
      out.push(p.shape(ellipse(e.cx, e.cy + 2, e.r * 0.58, e.r * 0.58), { base: k.inner(s), light: mix(k.inner(s), '#FFFFFF', 0.5), dark: mix(k.inner(s), s.palette.ink, 0.14) }, { ...o, c: [e.cx, e.cy + 2], ow: fw(5, 6.5), line: mix(k.inner(s), s.palette.ink, 0.4) }));
    }
    return out.join('');
  }
  const innerC = { base: k.inner(s), light: mix(k.inner(s), '#FFFFFF', 0.4), dark: mix(k.inner(s), s.palette.ink, 0.16) };
  for (const e of list) {
    out.push(p.shape(ribbon(e.start, e.control, e.end, e.w), fur, { ...o, c: lerp(e.start, e.end, 0.5) }));
    const start = lerp(e.start, e.end, 0.13);
    const control = lerp(e.control, e.end, 0.08);
    const end = lerp(e.end, e.start, 0.2);
    // 玩具风格里耳朵里侧不描边（外面那圈粗线已经够清楚了），柔和风格里留一道淡线
    out.push(p.shape(ribbon(start, control, end, e.w.map((w) => w * 0.5)), innerC, { ...o, c: lerp(start, end, 0.5), outline: soft, ow: 3.5, line: mix(k.inner(s), s.palette.ink, 0.35) }));
  }
  return out.join('');
}

// ───────────────────── 表情 ─────────────────────

function face(who, expr, p, s, fw) {
  const k = SPEC[who];
  const soft = s.shading === 'soft';
  const ink = s.palette.ink;
  const { xs: [lx, rx], y: ey } = k.eye;
  const inner = k.inner(s);
  const mouth = mix(s.palette.accent.berry, '#3A1020', 0.55);
  const iris = mix(ink, soft ? '#C77B46' : '#E0407A', 0.5);
  const out = [];
  const o = { unit: U };

  // 腮红
  for (const x of [130, 270]) out.push(p.dot(x, 244, 21, inner, { ry: 12, alpha: expr === 'confused' ? 0.3 : soft ? 0.5 : 0.75 }));

  // 眼睛
  if (expr === 'happy') {
    for (const x of [lx, rx]) out.push(p.line(curve([[x - 22, ey + 9], [x, ey - 18], [x + 22, ey + 9]], 0.6), { ...o, ow: fw(11, 12), color: ink }));
  } else if (expr === 'expectant') {
    for (const x of [lx, rx]) {
      out.push(p.shape(ellipse(x, ey, 22, 26), { base: ink, light: ink, dark: ink }, { ...o, c: [x, ey], outline: false }));
      out.push(p.dot(x + 1, ey + 8, 15, iris, { ry: 16 }));
      out.push(p.dot(x - 8, ey - 11, 8, '#FFFFFF'));
      out.push(p.dot(x + 10, ey + 13, 4.5, '#FFFFFF', { alpha: 0.9 }));
      if (k.lashes) for (const a of [-10, -40, -70]) {
        const rad = (a * Math.PI) / 180;
        const dir = x < 200 ? -1 : 1;
        const bx = x + dir * Math.cos(rad) * 22;
        const by = ey + Math.sin(rad) * 26;
        const tip = ((a - 22) * Math.PI) / 180;
        out.push(p.line(`M${bx.toFixed(1)} ${by.toFixed(1)}L${(bx + dir * Math.cos(tip) * 12).toFixed(1)} ${(by + Math.sin(tip) * 12).toFixed(1)}`, { ...o, ow: fw(6, 6.5), color: ink }));
      }
    }
    for (const x of [lx, rx]) out.push(p.line(curve([[x - 20, ey - 40], [x, ey - 49], [x + 20, ey - 42]], 0.5), { ...o, ow: fw(5.5, 6.5), color: ink, alpha: 0.9 }));
  } else {
    for (const x of [lx, rx]) {
      out.push(p.shape(ellipse(x, ey, 23, 19), { base: '#FFFFFF', light: '#FFFFFF', dark: mix('#FFFFFF', ink, 0.2) }, { ...o, c: [x, ey], ow: fw(7, 9) }));
      out.push(p.dot(x + 9, ey - 1, 10.5, ink));
    }
    // 一边眉毛挑高，一边压低
    out.push(p.line(curve([[lx - 22, ey - 38], [lx, ey - 52], [lx + 22, ey - 42]], 0.5), { ...o, ow: fw(7.5, 8.5), color: ink }));
    out.push(p.line(curve([[rx - 22, ey - 27], [rx, ey - 24], [rx + 22, ey - 29]], 0.5), { ...o, ow: fw(7.5, 8.5), color: ink }));
  }

  // 鼻子和嘴
  const noseFill = who === 'bunny' ? mix(inner, ink, 0.12) : mix(ink, '#7A4A2A', 0.35);
  const nose = who === 'bunny' ? 'M185 229Q200 218 215 229Q215 240 200 246Q185 240 185 229Z' : 'M181 237Q200 224 219 237Q219 252 200 257Q181 252 181 237Z';
  const mouthY = who === 'bunny' ? 256 : 266;
  const noseBottom = who === 'bunny' ? 246 : 257;
  if (who === 'bear') out.push(p.shape(ellipse(200, 254, 61, 45), { base: inner, light: mix(inner, '#FFFFFF', 0.6), dark: mix(inner, s.palette.ink, 0.12) }, { ...o, c: [200, 254], outline: false }));
  out.push(p.shape(nose, { base: noseFill, light: mix(noseFill, '#FFFFFF', 0.35), dark: mix(noseFill, '#000000', 0.25) }, { ...o, c: [200, 236], ow: fw(6.5, 8) }));
  if (who === 'bunny') {
    for (const dir of [-1, 1]) {
      out.push(p.line(`M${200 + dir * 34} 232L${200 + dir * 68} 225`, { ...o, ow: fw(3.6, 4.2), color: ink, alpha: soft ? 0.45 : 0.85 }));
      out.push(p.line(`M${200 + dir * 33} 246L${200 + dir * 66} 253`, { ...o, ow: fw(3.6, 4.2), color: ink, alpha: soft ? 0.45 : 0.85 }));
    }
  }
  if (expr === 'happy') {
    out.push(p.line(`M200 ${noseBottom}V${mouthY - 4}`, { ...o, ow: fw(5.5, 6.5), color: ink }));
    const w = who === 'bunny' ? 27 : 24;
    out.push(p.shape(`M${200 - w} ${mouthY}Q200 ${mouthY + 38} ${200 + w} ${mouthY}Q200 ${mouthY + 13} ${200 - w} ${mouthY}Z`, { base: mouth, light: mix(mouth, '#FFFFFF', 0.2), dark: mouth }, { ...o, c: [200, mouthY + 12], flat: true, ow: fw(6, 7.5) }));
    out.push(p.dot(200, mouthY + 21, 11, mix(inner, '#FFFFFF', 0.1), { ry: 5.5 }));
  } else if (expr === 'expectant') {
    out.push(p.line(`M200 ${noseBottom}V${mouthY - 6}`, { ...o, ow: fw(5.5, 6.5), color: ink }));
    out.push(p.shape(ellipse(200, mouthY + 5, 9, 11), { base: mouth, light: mouth, dark: mouth }, { ...o, c: [200, mouthY + 5], flat: true, ow: fw(5.5, 7) }));
  } else {
    out.push(p.line(curve([[176, mouthY + 6], [188, mouthY - 3], [200, mouthY + 7], [212, mouthY - 3], [224, mouthY + 6]], 0.5), { ...o, ow: fw(6.5, 7.5), color: ink }));
  }

  // 表情旁边的小记号
  const butter = { base: s.palette.accent.butter, light: '#FFF6CC', dark: '#D99A1E' };
  const mark = { ...o, ow: fw(5.5, 4.5) };
  if (expr === 'happy') {
    out.push(p.shape(sparkle(330, 92, 20), butter, { ...mark, c: [330, 92] }));
    out.push(p.shape(sparkle(74, 120, 14), butter, { ...mark, c: [74, 120] }));
    out.push(p.shape(sparkle(300, 136, 10), butter, { ...mark, c: [300, 136], outline: false }));
  } else if (expr === 'expectant') {
    out.push(p.shape(sparkle(326, 100, 16), butter, { ...mark, c: [326, 100] }));
    out.push(p.shape(sparkle(80, 112, 12), butter, { ...mark, c: [80, 112] }));
    out.push(p.shape('M344 150C334 141 330 134 330 129C330 123 335 119 340 119C342 119 344 120 344 121C344 120 346 119 348 119C353 119 358 123 358 129C358 134 354 141 344 150Z', { base: s.palette.accent.berry, light: '#FFA3B8', dark: '#B8324F' }, { ...mark, c: [344, 134] }));
  } else {
    const berry = s.palette.accent.berry;
    out.push(p.line(curve([[302, 92], [322, 66], [342, 92], [322, 116], [322, 132]], 0.5), { ...o, ow: fw(14, 16), color: berry }));
    out.push(p.dot(322, 154, 9, berry));
    out.push(p.shape('M92 160C82 178 80 188 92 194C104 188 102 178 92 160Z', { base: '#9BDCF7', light: '#E4F8FF', dark: '#4FAEE0' }, { ...mark, c: [92, 180] }));
  }
  return out.join('');
}

// ───────────────────── 胳膊 ─────────────────────

function arms(who, expr, p, s) {
  const fur = SPEC[who].fur(s);
  const o = { unit: U };
  return ARMS[expr].map((pts) => p.limb(pts, fur, SPEC[who].armWidth, o)).join('');
}

// ───────────────────── 对外 ─────────────────────

export const CHARACTER_LAYERS = [
  { id: 'body', label: '身体（三种表情共用）' },
  ...EXPRESSIONS.flatMap((e) => [
    { id: `ears.${e}`, label: `耳朵·${EXPRESSION_LABEL[e]}` },
    { id: `face.${e}`, label: `表情·${EXPRESSION_LABEL[e]}` },
    { id: `arms.${e}`, label: `胳膊·${EXPRESSION_LABEL[e]}` },
  ]),
];

export function drawCharacterLayer(who, layerId, p, style) {
  const [kind, expr] = layerId.split('.');
  // 脸上的线用绝对线宽（画布单位）：柔和风格细一点，玩具风格粗一点，但都不至于吃掉五官
  const fw = (softWidth, boldWidth) => (style.shading === 'soft' ? softWidth : boldWidth);
  let drawing;
  if (kind === 'body') drawing = body(who, p, style, fw);
  else {
    if (!EXPRESSIONS.includes(expr)) throw new Error(`未知的表情：${layerId}`);
    if (kind === 'ears') drawing = ears(who, expr, p, style, fw);
    else if (kind === 'face') drawing = face(who, expr, p, style, fw);
    else if (kind === 'arms') drawing = arms(who, expr, p, style);
    else throw new Error(`未知的角色图层：${layerId}`);
  }
  // 整体挪进画布留出的透明边里；所有图层挪得一样多，叠起来才对得齐
  return `<g transform="translate(${CHARACTER_PAD.x} ${CHARACTER_PAD.y})">${drawing}</g>`;
}
