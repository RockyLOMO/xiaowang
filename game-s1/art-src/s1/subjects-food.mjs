// 食材、顶料、容器、工具和蛋糕胚的几何。都按 S1 的规定画（见 art-src/s1/README.md）：
//   · 逻辑画布 200×200（顶料小图 100×100，烤箱 240×240），统一「从斜上方约 30° 看」，光从左上來；
//   · 细的彩色轮廓线（线色 = 形体自己的深色再和墨线混 45%），柔和的渐变亮部和阴影；
//   · 浅色的东西（面粉、牛奶、糖、奶油、鸡蛋）靠形状、投影和一点自己的记号区分，不只靠颜色。
//
// 来源：草莓、蓝莓、奶油、鸡蛋、勺子、盘子、蛋糕胚的画法迁自 prototypes/art-src/working/subjects-food.mjs（E1 小样）；
// 其余是 R1-A 按原版 public/content/recipes.json 的配料 / 顶料 id 补画的。
import { blob, curve, ellipse, rrect, symmetric, star, sparkle, mix } from './svgkit.mjs';

const f1 = (v) => Math.round(v * 100) / 100;

/** 在别的素材里按小比例复用一个画法（k 是相对 200 画布的比例） */
function mini(draw, p, s, cx, cy, k) {
  return `<g transform="translate(${f1(cx - 100 * k)} ${f1(cy - 100 * k)}) scale(${k})">${draw(p, s)}</g>`;
}

/** 一个被旋转过的椭圆叶子 / 圆 */
function turned(angle, cx, cy, inner) {
  return `<g transform="rotate(${angle} ${f1(cx)} ${f1(cy)})">${inner}</g>`;
}

// ───────────────────── 共用的形状 ─────────────────────

/** 玻璃罐的轮廓：脖子略细、肩膀圆、底部收成圆角。rightHalf 从上到下，第一个点在脖子处 */
const jarPath = (cx, top, w, h) => blob(symmetric([[cx + w * 0.37, top], [cx + w * 0.48, top + h * 0.2], [cx + w * 0.5, top + h * 0.55], [cx + w * 0.42, top + h * 0.9], [cx, top + h]], cx), 0.5);

/**
 * 一只玻璃罐：罐身 + 里面的东西 + 左上的反光 + 盖子。
 * content(clip) 画出罐子里的东西，用 clip（罐身的裁剪）把多出来的部分裁掉。
 * o = { cx, top, w, h, content, lid: { base, light, dark } }
 */
function jar(p, s, o) {
  const c = s.palette.pantry;
  const body = jarPath(o.cx, o.top, o.w, o.h);
  const clip = p.clip(body);
  const out = [];
  out.push(p.shape(body, { base: c.glass, light: '#FFFFFF', dark: c.glassDark }, { c: [o.cx, o.top + o.h * 0.6] }));
  out.push(`<g clip-path="${clip}">${o.content(clip)}</g>`);
  out.push(p.line(curve([[o.cx - o.w * 0.33, o.top + o.h * 0.3], [o.cx - o.w * 0.38, o.top + o.h * 0.5], [o.cx - o.w * 0.3, o.top + o.h * 0.7]], 0.5), { ow: 5, color: '#FFFFFF', alpha: 0.85 }));
  out.push(p.shape(rrect(o.cx - o.w * 0.45, o.top - 24, o.w * 0.9, 32, 10), o.lid, { c: [o.cx, o.top - 8], flat: true }));
  out.push(p.line(`M${f1(o.cx - o.w * 0.3)} ${f1(o.top - 16)}H${f1(o.cx + o.w * 0.3)}`, { ow: 2.4, color: '#FFFFFF', alpha: 0.7 }));
  return out.join('');
}

/** 罐子里装的东西：从 yLevel 往下填满，上面一个椭圆的表面。more 画在同一层里（已经被罐身裁剪） */
const fillOf = (clip, cx, top, w, h, yLevel, color, surface, more = '') =>
  `<g clip-path="${clip}"><rect x="${f1(cx - w)}" y="${f1(yLevel)}" width="${f1(w * 2)}" height="${f1(top + h - yLevel + 20)}" fill="${color}"/><ellipse cx="${f1(cx)}" cy="${f1(yLevel)}" rx="${f1(w * 0.48)}" ry="${f1(w * 0.11)}" fill="${surface}"/>${more}</g>`;

const sparkleDots = (p, spots, color = '#FFFFFF', r = 3) => spots.map(([x, y]) => p.dot(x, y, r, color, { alpha: 0.95 })).join('');

// ───────────────────── 水果（整颗的和蛋糕上的小图共用画法） ─────────────────────

function strawberryBody(p, s) {
  const c = s.palette.food;
  const out = [];
  const body = blob(symmetric([[100, 64], [136, 68], [156, 96], [150, 130], [128, 158], [100, 176]], 100), 0.55);
  out.push(p.shape(body, { base: c.strawberry, light: c.strawberryLight, dark: c.strawberryDark }, { c: [100, 118] }));
  const seeds = [[70, 92, -18], [100, 86, 0], [130, 92, 18], [58, 116, -24], [86, 114, -8], [114, 114, 8], [142, 116, 24], [72, 142, -20], [100, 138, 0], [128, 142, 20], [88, 162, -10], [112, 162, 10]];
  const seedColor = mix(s.palette.accent.butter, '#FFFFFF', 0.35);
  for (const [x, y, rot] of seeds) out.push(p.dot(x, y, 2.6, seedColor, { ry: 4.6, rot }));
  // 顶上的叶子和梗
  const leaves = [[-96, 44], [-50, 46], [50, 46], [96, 44]];
  for (const [deg, len] of leaves) {
    const a = (deg * Math.PI) / 180;
    const tip = [100 + Math.sin(a) * len, 64 - Math.cos(a) * len];
    const mid = [100 + Math.sin(a) * len * 0.5, 64 - Math.cos(a) * len * 0.5];
    const nx = Math.cos(a) * 13;
    const ny = Math.sin(a) * 13;
    const leaf = `M100 66Q${f1(mid[0] + nx)} ${f1(mid[1] + ny)} ${f1(tip[0])} ${f1(tip[1])}Q${f1(mid[0] - nx)} ${f1(mid[1] - ny)} 100 66Z`;
    out.push(p.shape(leaf, { base: c.leaf, light: mix(c.leaf, '#FFFFFF', 0.3), dark: c.leafDark }, { c: mid, ow: s.outlineWidth * 0.7 }));
  }
  out.push(p.limb([[100, 66], [100, 44], [106, 32]], { base: c.leafDark, light: c.leaf, dark: c.leafDark }, s.outlineWidth * 2.4, { w: 0.7 }));
  return out.join('');
}

function blueberryOne(p, s, cx, cy, r) {
  const c = s.palette.food;
  const out = [];
  out.push(p.shape(ellipse(cx, cy, r, r), { base: c.blueberry, light: c.blueberryLight, dark: c.blueberryDark }, { c: [cx, cy] }));
  const crownY = cy - r * 0.6;
  out.push(`<path d="${star(cx, crownY, r * 0.25, r * 0.12)}" fill="${mix(c.blueberryDark, '#1E1B4B', 0.5)}"/>`);
  out.push(p.dot(cx + r * 0.3, cy + r * 0.25, r * 0.42, '#FFFFFF', { alpha: 0.16 }));
  return out.join('');
}

/** 一片叶子（cx, cy 是中心；angle 逆时针为正） */
function leafShape(p, s, cx, cy, rx, ry, angle) {
  const c = s.palette.food;
  const col = { base: c.leaf, light: mix(c.leaf, '#FFFFFF', 0.35), dark: c.leafDark };
  return turned(angle, cx, cy, p.shape(ellipse(cx, cy, rx, ry), col, { c: [cx, cy], ow: s.outlineWidth * 0.8 }) + p.line(`M${f1(cx)} ${f1(cy + ry * 0.72)}Q${f1(cx + rx * 0.1)} ${f1(cy)} ${f1(cx)} ${f1(cy - ry * 0.7)}`, { ow: 1.8, color: c.leafDark, alpha: 0.55 }));
}

/** 薄荷叶（颜色比草莓的叶子更鲜一点） */
function mintLeaf(p, s, cx, cy, rx, ry, angle) {
  const c = s.palette.pantry;
  const col = { base: c.mint, light: c.mintLight, dark: c.mintDark };
  return turned(angle, cx, cy, p.shape(ellipse(cx, cy, rx, ry), col, { c: [cx, cy], ow: s.outlineWidth * 0.8 }) + p.line(`M${f1(cx)} ${f1(cy + ry * 0.7)}L${f1(cx)} ${f1(cy - ry * 0.7)}`, { ow: 1.8, color: c.mintDark, alpha: 0.6 }));
}

/** 一颗樱桃（带一小段梗） */
function cherryOne(p, s, cx, cy, r, stemTo) {
  const c = s.palette.pantry;
  const out = [];
  if (stemTo) out.push(p.line(curve([[cx, cy - r * 0.8], [(cx + stemTo[0]) / 2 + 6, (cy + stemTo[1]) / 2], stemTo], 0.5), { ow: 4, color: s.palette.food.leafDark }));
  out.push(p.shape(ellipse(cx, cy, r, r), { base: c.cherry, light: c.cherryLight, dark: c.cherryDark }, { c: [cx - r * 0.3, cy - r * 0.3] }));
  out.push(p.dot(cx - r * 0.38, cy - r * 0.42, r * 0.2, '#FFFFFF', { ry: r * 0.13, rot: -30, alpha: 0.8 }));
  return out.join('');
}

// ───────────────────── 基础材料 ─────────────────────

function flour(p, s) {
  const c = s.palette.pantry;
  const paper = { base: c.flour, light: c.flourLight, dark: c.flourDark };
  const out = [];
  out.push(p.shape('M58 68H142L154 164Q156 180 140 180H60Q44 180 46 164Z', paper, { c: [100, 128] }));
  // 折口
  out.push(p.shape('M50 42H150Q156 42 156 48V62Q156 68 150 68H50Q44 68 44 62V48Q44 42 50 42Z', { base: mix(c.flour, '#FFFFFF', 0.3), light: '#FFFFFF', dark: c.flourDark }, { c: [100, 54], flat: true }));
  out.push(p.line('M44 60H156', { ow: 2, color: c.flourDark, alpha: 0.5 }));
  out.push(p.line('M64 72L56 172', { ow: 2, color: c.flourDark, alpha: 0.35 }));
  // 标签：粉色的圆，里面一支麦穗
  const pink = s.palette.main.pink;
  out.push(p.shape(ellipse(100, 126, 31, 31), { base: pink, light: mix(pink, '#FFFFFF', 0.5), dark: mix(pink, s.palette.ink, 0.16) }, { c: [100, 118], ow: 2.4 }));
  out.push(p.line('M100 144V112', { ow: 3, color: s.palette.wood.dark }));
  for (const [i, side] of [[0, -1], [0, 1], [1, -1], [1, 1], [2, -1], [2, 1]]) {
    const y = 138 - i * 9;
    const x = 100 + side * 8;
    out.push(turned(side * 38, x, y, p.shape(ellipse(x, y, 4.6, 7.4), { base: s.palette.accent.butter, light: '#FFF3C4', dark: '#D99A1E' }, { c: [x, y], outline: false })));
  }
  // 袋口撒出的一点面粉
  out.push(sparkleDots(p, [[70, 34], [86, 26], [118, 28], [134, 36]], '#FFFFFF', 2.6));
  return out.join('');
}

function milk(p, s) {
  const c = s.palette.pantry;
  const out = [];
  const body = 'M66 80H134V168Q134 180 122 180H78Q66 180 66 168Z';
  out.push(p.shape('M66 80L84 52H116L134 80Z', { base: mix(c.milk, c.milkDark, 0.25), light: c.milkLight, dark: c.milkDark }, { c: [100, 66], flat: true }));
  out.push(p.shape(rrect(84, 45, 32, 9, 3.5), { base: c.milkDark, light: c.milkLight, dark: mix(c.milkDark, s.palette.ink, 0.2) }, { c: [100, 49.5], flat: true, ow: 2.4 }));
  out.push(p.shape(body, { base: c.milk, light: c.milkLight, dark: c.milkDark }, { c: [88, 130] }));
  // 右侧暗一点
  out.push(`<path d="${body}" fill="${p.linear('milkSide', 0, 0, 1, 0, [[0.55, c.milkDark, 0], [1, c.milkDark, 0.42]])}"/>`);
  // 标签：浅蓝的一条，中间一滴奶
  out.push(p.shape(rrect(66, 112, 68, 36, 0), { base: mix(c.milkLabel, '#FFFFFF', 0.42), light: mix(c.milkLabel, '#FFFFFF', 0.7), dark: c.milkLabel }, { c: [100, 130], flat: true, outline: false }));
  out.push(p.shape('M100 118C93 128 90 132 90 136A10 10 0 0 0 110 136C110 132 107 128 100 118Z', { base: '#FFFFFF', light: '#FFFFFF', dark: c.milkLabel }, { c: [100, 130], ow: 2.2, line: c.milkLabel }));
  out.push(p.line(body, { ow: s.outlineWidth }));
  return out.join('');
}

function sugar(p, s) {
  const c = s.palette.pantry;
  const lid = { base: c.sugarLid, light: mix(c.sugarLid, '#FFFFFF', 0.45), dark: c.sugarLidDark };
  return jar(p, s, {
    cx: 100, top: 64, w: 118, h: 118, lid,
    content: (clip) => fillOf(clip, 100, 64, 118, 118, 96, '#FFFFFF', mix(c.sugarDark, '#FFFFFF', 0.45), sparkleDots(p, [[78, 120], [104, 116], [126, 132], [88, 148], [116, 156]], '#FFFFFF', 4)),
  });
}

function peach(p, s) {
  const c = s.palette.pantry;
  const out = [];
  const body = blob(symmetric([[100, 56], [150, 66], [174, 106], [164, 150], [132, 176], [100, 184]], 100), 0.55);
  out.push(p.shape(body, { base: c.peach, light: c.peachLight, dark: c.peachDark }, { c: [100, 120] }));
  // 右下那一抹红晕
  out.push(`<path d="${body}" fill="${p.linear('peachBlush', 0.1, 0.1, 0.9, 0.95, [[0.3, c.peachBlush, 0], [1, c.peachBlush, 0.6]])}"/>`);
  // 中间那道凹痕
  out.push(p.line(curve([[106, 60], [97, 112], [109, 170]], 0.5), { ow: 2.6, color: c.peachDark, alpha: 0.55 }));
  // 梗和叶子
  out.push(p.limb([[100, 58], [102, 38]], { base: s.palette.wood.dark, light: s.palette.wood.base, dark: s.palette.wood.dark }, 7, { w: 0.8 }));
  out.push(leafShape(p, s, 128, 50, 24, 11, -28));
  return out.join('');
}

function cherry(p, s) {
  const wood = { base: s.palette.wood.dark, light: s.palette.wood.base, dark: s.palette.wood.dark };
  const out = [];
  out.push(p.line(curve([[86, 150], [80, 96], [104, 48]], 0.5), { ow: 4, color: s.palette.food.leafDark }));
  out.push(p.line(curve([[134, 152], [122, 98], [104, 48]], 0.5), { ow: 4, color: s.palette.food.leafDark }));
  out.push(leafShape(p, s, 128, 62, 25, 11, -36));
  out.push(cherryOne(p, s, 84, 152, 30));
  out.push(cherryOne(p, s, 136, 158, 32));
  out.push(p.limb([[104, 50], [104, 40]], wood, 6, { w: 0.8 }));
  return out.join('');
}

function creamBody(p, s) {
  const c = s.palette.food;
  const pts = [[50, 160], [38, 136], [54, 122], [46, 102], [64, 90], [62, 68], [80, 56], [86, 36], [100, 24], [118, 30], [114, 46], [132, 58], [126, 78], [148, 92], [140, 112], [164, 128], [154, 154], [138, 162]];
  const out = [p.shape(blob(pts, 0.42), { base: c.cream, light: c.creamLight, dark: c.creamDark }, { c: [100, 106] })];
  // 三道旋纹：每一层的下沿
  const ridges = [[[50, 126], [100, 142], [150, 124]], [[58, 92], [100, 106], [140, 90]], [[74, 60], [100, 70], [122, 58]]];
  ridges.forEach((r) => out.push(p.line(curve(r, 0.5), { ow: 2.4, color: c.creamDark, alpha: 0.55 })));
  out.push(p.dot(76, 96, 13, '#FFFFFF', { ry: 6, alpha: 0.5, rot: -20 }));
  return out.join('');
}

/** 蛋糕上的一坨奶油（顶料） */
function creamDollop(p, s, cx = 50, cy = 50, k = 1) {
  const c = s.palette.food;
  const at = (pts) => pts.map(([x, y]) => [cx + (x - 50) * k, cy + (y - 50) * k]);
  const pts = at([[18, 84], [10, 64], [26, 52], [20, 36], [38, 28], [40, 12], [56, 6], [66, 20], [80, 28], [76, 44], [92, 54], [86, 72], [90, 84]]);
  const out = [p.shape(blob(pts, 0.42), { base: c.cream, light: c.creamLight, dark: c.creamDark }, { c: [cx, cy + 10 * k], ow: s.outlineWidth * 0.8 })];
  out.push(p.line(curve(at([[22, 60], [50, 70], [80, 58]]), 0.5), { ow: 1.8, color: c.creamDark, alpha: 0.55 }));
  out.push(p.line(curve(at([[34, 36], [52, 42], [70, 34]]), 0.5), { ow: 1.8, color: c.creamDark, alpha: 0.55 }));
  return out.join('');
}

function egg(p, s) {
  const c = s.palette.food;
  const out = [p.shape('M100 30C130 30 152 78 152 122C152 156 130 178 100 178C70 178 48 156 48 122C48 78 70 30 100 30Z', { base: c.egg, light: c.eggLight, dark: c.eggDark }, { c: [100, 118] })];
  for (const [x, y, r] of [[84, 98, 3], [116, 128, 2.6], [94, 150, 2.2], [124, 84, 2]]) out.push(p.dot(x, y, r, c.eggDark, { alpha: 0.7 }));
  return out.join('');
}

// ───────────────────── 装饰料（罐、瓶、叶、花瓣） ─────────────────────

function choco(p, s) {
  const c = s.palette.pantry;
  const body = 'M70 78C70 66 130 66 130 78L136 160Q138 180 118 180H82Q62 180 64 160Z';
  const out = [];
  out.push(p.shape(body, { base: c.choco, light: c.chocoLight, dark: c.chocoDark }, { c: [100, 130] }));
  // 瓶口的巧克力酱盖
  out.push(p.shape(rrect(86, 44, 28, 34, 7), { base: mix(c.chocoDark, '#FFFFFF', 0.18), light: c.choco, dark: c.chocoDark }, { c: [100, 60], flat: true }));
  out.push(p.line('M90 54H110M90 64H110', { ow: 2, color: c.chocoLight, alpha: 0.5 }));
  // 标签：奶油色，上面一道淋酱
  out.push(p.shape(rrect(76, 104, 48, 46, 9), { base: s.palette.main.cream, light: '#FFFFFF', dark: mix(s.palette.main.cream, s.palette.ink, 0.14) }, { c: [100, 127], flat: true, ow: 2.4 }));
  out.push(p.line('M84 126Q90 116 96 126T108 126T116 126', { ow: 4.4, color: c.chocoDark, cap: 'round' }));
  out.push(p.line('M100 126V138', { ow: 4.4, color: c.chocoDark }));
  out.push(p.dot(78, 92, 7, '#FFFFFF', { ry: 12, alpha: 0.22 }));
  return out.join('');
}

function sprinkle(p, s) {
  const c = s.palette.pantry;
  const colors = [s.palette.accent.berry, s.palette.accent.butter, c.mint, s.palette.food.blueberry, '#C7A6F2'];
  let rods = '';
  const spots = [[76, 104, 30], [100, 100, -20], [124, 108, 60], [84, 124, -50], [110, 126, 15], [128, 136, -35], [72, 144, 10], [96, 148, 70], [118, 158, -10], [82, 166, 40], [108, 172, -60], [130, 172, 25]];
  spots.forEach(([x, y, a], i) => {
    const r = (a * Math.PI) / 180;
    rods += `<path d="M${f1(x - Math.cos(r) * 9)} ${f1(y - Math.sin(r) * 9)}L${f1(x + Math.cos(r) * 9)} ${f1(y + Math.sin(r) * 9)}" stroke="${colors[i % colors.length]}" stroke-width="5" stroke-linecap="round"/>`;
  });
  const content = (clip) => fillOf(clip, 100, 64, 118, 118, 88, mix(s.palette.main.cream, '#FFFFFF', 0.4), '#FFFFFF', rods);
  const lid = { base: c.sugarLid, light: mix(c.sugarLid, '#FFFFFF', 0.45), dark: c.sugarLidDark };
  return jar(p, s, { cx: 100, top: 64, w: 118, h: 118, content, lid });
}

function pearl(p, s) {
  const c = s.palette.pantry;
  let dots = '';
  for (const [x, y] of [[82, 146], [106, 142], [126, 150], [72, 162], [96, 164], [120, 166], [136, 164], [86, 178], [110, 180], [130, 180]]) {
    dots += `<circle cx="${x}" cy="${y}" r="10.5" fill="${c.pearl}"/><circle cx="${x - 3.5}" cy="${y - 4}" r="2.6" fill="${c.pearlLight}" opacity="0.9"/>`;
  }
  const content = (clip) => fillOf(clip, 100, 64, 118, 118, 136, mix(c.pearlDark, '#FFFFFF', 0.12), mix(c.pearl, '#FFFFFF', 0.1), dots);
  const lid = { base: s.palette.wood.base, light: s.palette.wood.light, dark: s.palette.wood.dark };
  return jar(p, s, { cx: 100, top: 64, w: 118, h: 118, content, lid });
}

function mint(p, s) {
  const c = s.palette.pantry;
  const out = [];
  out.push(p.line(curve([[100, 180], [96, 124], [104, 74]], 0.5), { ow: 5, color: c.mintDark }));
  out.push(mintLeaf(p, s, 74, 112, 21, 29, -42));
  out.push(mintLeaf(p, s, 126, 106, 21, 29, 42));
  out.push(mintLeaf(p, s, 102, 64, 23, 32, -4));
  return out.join('');
}

function candle(p, s) {
  const c = s.palette.pantry;
  const pink = s.palette.main.pink;
  const out = [];
  // 小托碟
  out.push(p.shape(ellipse(100, 172, 42, 12), { base: s.palette.accent.butter, light: '#FFF3C4', dark: '#D99A1E' }, { c: [100, 166], ow: 2.4 }));
  const body = rrect(82, 68, 36, 104, 10);
  out.push(p.shape(body, { base: s.palette.main.cream, light: '#FFFFFF', dark: mix(s.palette.main.cream, s.palette.ink, 0.12) }, { c: [92, 120] }));
  out.push(`<g clip-path="${p.clip(body)}">${p.line('M56 96L144 68M56 128L144 100M56 160L144 132M56 192L144 164', { ow: 9, color: pink })}</g>`);
  out.push(p.line(body, { ow: s.outlineWidth }));
  out.push(p.line('M100 68V56', { ow: 3.4, color: s.palette.ink }));
  out.push(p.shape('M100 22C112 36 115 46 109 55A10.5 10.5 0 0 1 91 55C85 46 88 36 100 22Z', { base: c.flame, light: c.flameLight, dark: mix(c.flame, '#D9691E', 0.5) }, { c: [100, 44], ow: 2.4 }));
  out.push(p.shape('M100 38C105 45 106 50 103 53A5 5 0 0 1 97 53C94 50 95 45 100 38Z', { base: c.flameLight, light: '#FFFFFF', dark: c.flameLight }, { c: [100, 48], outline: false }));
  return out.join('');
}

const petalPath = (cx, cy, k) => `M${f1(cx)} ${f1(cy - 40 * k)}C${f1(cx - 18 * k)} ${f1(cy - 40 * k)} ${f1(cx - 26 * k)} ${f1(cy - 14 * k)} ${f1(cx - 14 * k)} ${f1(cy + 12 * k)}C${f1(cx - 8 * k)} ${f1(cy + 26 * k)} ${f1(cx)} ${f1(cy + 42 * k)} ${f1(cx)} ${f1(cy + 42 * k)}C${f1(cx)} ${f1(cy + 42 * k)} ${f1(cx + 8 * k)} ${f1(cy + 26 * k)} ${f1(cx + 14 * k)} ${f1(cy + 12 * k)}C${f1(cx + 26 * k)} ${f1(cy - 14 * k)} ${f1(cx + 18 * k)} ${f1(cy - 40 * k)} ${f1(cx)} ${f1(cy - 40 * k)}Z`;

function rosePetal(p, s) {
  const c = s.palette.pantry;
  const rose = (light) => ({ base: light ? c.roseLight : c.rose, light: mix(c.roseLight, '#FFFFFF', 0.35), dark: c.roseDark });
  const out = [];
  out.push(`<g transform="rotate(-16 104 84)">${p.shape(petalPath(104, 84, 0.86), rose(false), { c: [104, 84], ow: 2.6 })}${p.line(`M104 ${f1(84 - 30 * 0.86)}Q100 84 104 ${f1(84 + 34 * 0.86)}`, { ow: 1.8, color: c.roseDark, alpha: 0.55 })}</g>`);
  out.push(`<g transform="rotate(14 82 124)">${p.shape(petalPath(82, 124, 0.95), rose(true), { c: [82, 124], ow: 2.8 })}${p.line(`M82 ${f1(124 - 34 * 0.95)}Q86 124 82 ${f1(124 + 38 * 0.95)}`, { ow: 1.8, color: c.roseDark, alpha: 0.5 })}</g>`);
  out.push(`<g transform="rotate(-6 130 132)">${p.shape(petalPath(130, 132, 0.8), rose(false), { c: [130, 132], ow: 2.6 })}${p.line(`M130 ${f1(132 - 28 * 0.8)}Q127 132 130 ${f1(132 + 32 * 0.8)}`, { ow: 1.8, color: c.roseDark, alpha: 0.55 })}</g>`);
  return out.join('');
}

function honey(p, s) {
  const c = s.palette.pantry;
  const more = `<path d="M62 112C72 104 82 120 92 112C102 104 112 120 122 112C132 104 140 116 146 112" fill="none" stroke="${c.honeyLight}" stroke-width="3" opacity="0.7"/><path d="M86 112C83 104 86 98 89 92C93 86 95 82 95 78C97 82 99 86 102 92C105 98 106 104 103 112C100 118 89 118 86 112Z" fill="${s.palette.accent.berry}"/>`;
  const content = (clip) => fillOf(clip, 100, 64, 118, 118, 84, c.honey, c.honeyLight, more);
  const lid = { base: s.palette.wood.base, light: s.palette.wood.light, dark: s.palette.wood.dark };
  return jar(p, s, { cx: 100, top: 64, w: 118, h: 118, content, lid });
}

// ───────────────────── 容器、工具、蛋糕胚 ─────────────────────

function plate(p, s) {
  const paper = s.palette.paper;
  const out = [p.shape(ellipse(100, 118, 84, 38), { base: paper, light: '#FFFFFF', dark: mix(paper, s.palette.ink, 0.16) }, { c: [100, 118] })];
  out.push(p.shape(ellipse(100, 112, 58, 24), { base: '#FFF3E6', light: '#FFFFFF', dark: mix(s.palette.main.pink, s.palette.ink, 0.14) }, { c: [100, 112], ow: s.outlineWidth * 0.5 }));
  // 边上那圈莓红线是盘子的记号：缩到 48 像素时也要看得出是个盘子，所以画得够粗、够实
  out.push(p.line(ellipse(100, 115, 71, 31.5), { ow: 5.5, color: s.palette.accent.berry, alpha: 0.9 }));
  return out.join('');
}

/** 杯子（奶茶、果冻）：后层是杯子的里面，前层是杯身。两层同一张画布，叠在一起。 */
function cupBack(p, s) {
  const light = mix(s.palette.main.pink, '#FFFFFF', 0.72);
  const dark = mix(s.palette.main.pink, s.palette.ink, 0.16);
  return `<path d="${ellipse(100, 74, 56, 20)}" fill="${light}"/>` + `<path d="${ellipse(100, 74, 56, 20)}" fill="${p.linear('cupInner', 0, 0, 0, 1, [[0, dark, 0.8], [0.48, dark, 0.3], [0.7, dark, 0]])}"/>`;
}

function cupFront(p, s) {
  const m = s.palette.main;
  const base = { base: m.cream, light: '#FFFFFF', dark: mix(m.cream, s.palette.ink, 0.16) };
  const body = 'M44 74L62 166Q64 178 78 178H122Q136 178 138 166L156 74A56 20 0 0 1 44 74Z';
  const out = [p.shape(body, base, { c: [100, 126], outline: false })];
  // 杯身上的一条粉带和一排小圆点
  out.push(`<g clip-path="${p.clip(body)}">${p.line('M40 136Q100 156 160 136', { ow: 18, color: m.pink })}</g>`);
  for (const [x, y] of [[78, 136], [100, 141], [122, 136]]) out.push(p.dot(x, y, 3.6, '#FFFFFF', { alpha: 0.9 }));
  out.push(p.line(body, { ow: s.outlineWidth, color: mix(base.dark, s.palette.ink, 0.6) }));
  out.push(p.line('M44 74A56 20 0 0 1 156 74', { ow: 6, color: mix(m.cream, '#FFFFFF', 0.6) }));
  return out.join('');
}

/** 玻璃杯（果汁、奶昔）：后层是里面，前层是杯壁。 */
function glassBack(p, s) {
  const light = mix(s.palette.main.mint, '#FFFFFF', 0.7);
  return `<path d="${ellipse(100, 54, 50, 15)}" fill="${light}"/>`;
}

function glassFront(p, s) {
  const c = s.palette.pantry;
  const body = 'M50 54L64 172Q65 180 74 180H126Q135 180 136 172L150 54A50 15 0 0 1 50 54Z';
  const out = [`<path d="${body}" fill="${c.glass}" fill-opacity="0.42"/>`];
  // 左边两道竖的反光
  out.push(p.line('M72 70L82 164', { ow: 6, color: '#FFFFFF', alpha: 0.75 }));
  out.push(p.line('M86 66L90 96', { ow: 3.4, color: '#FFFFFF', alpha: 0.6 }));
  out.push(p.line(body, { ow: s.outlineWidth, color: mix(c.glassDark, s.palette.ink, 0.4) }));
  out.push(p.line('M50 54A50 15 0 0 1 150 54', { ow: 4.4, color: '#FFFFFF', alpha: 0.95 }));
  return out.join('');
}

function spoon(p, s) {
  const w = s.palette.wood;
  const wood = { base: w.base, light: w.light, dark: w.dark };
  const out = [`<g transform="rotate(42 100 100)">`];
  out.push(p.limb([[100, 80], [100, 176]], wood, 15));
  out.push(p.shape(ellipse(100, 60, 29, 37), wood, { c: [100, 60] }));
  out.push(`<path d="${ellipse(100, 58, 18, 26)}" fill="${w.dark}" fill-opacity="0.26"/>`);
  out.push('</g>');
  return out.join('');
}

/** 烤箱：state = idle（待机）/ hot（工作中）/ done（烤好了）。三张同一张画布、同一个位置。 */
function oven(p, s, state) {
  const o = s.palette.oven;
  const ink = s.palette.ink;
  const line = mix(o.bodyDark, ink, 0.45);
  const out = [];
  // 两条小腿
  for (const x of [62, 178]) out.push(p.shape(rrect(x - 12, 190, 24, 20, 7), { base: o.dark, light: mix(o.dark, '#FFFFFF', 0.3), dark: mix(o.dark, ink, 0.3) }, { c: [x, 200], flat: true, ow: 2.4 }));
  // 箱体
  const body = rrect(28, 40, 184, 158, 22);
  out.push(p.shape(body, { base: o.body, light: o.bodyLight, dark: o.bodyDark }, { c: [100, 110] }));
  // 顶上的一块台面
  out.push(p.shape(rrect(20, 34, 200, 20, 9), { base: s.palette.wood.light, light: mix(s.palette.wood.light, '#FFFFFF', 0.45), dark: s.palette.wood.base }, { c: [120, 44], flat: true, ow: 2.6 }));
  // 炉门
  const door = rrect(52, 84, 136, 92, 16);
  out.push(p.shape(door, { base: o.door, light: '#FFFFFF', dark: mix(o.door, ink, 0.1) }, { c: [110, 130], flat: true, ow: 2.6 }));
  // 门上的玻璃窗
  const win = rrect(64, 96, 112, 68, 12);
  if (state === 'idle') out.push(p.shape(win, { base: '#E6EDF3', light: '#FFFFFF', dark: '#C9D6E0' }, { c: [110, 130], flat: true, ow: 2.4 }));
  else {
    out.push(`<path d="${win}" fill="${p.linear('ovenGlow', 0, 0, 0, 1, state === 'hot' ? [[0, o.glow, 0.95], [1, '#FF9A52', 0.95]] : [[0, '#FFE7A8', 0.95], [1, o.glow, 0.95]])}"/>`);
    out.push(`<g clip-path="${p.clip(win)}">`);
    if (state === 'hot') {
      // 下面两根发红的加热管
      for (const y of [150, 158]) out.push(p.line(`M58 ${y}Q84 ${y - 5} 110 ${y}T182 ${y}`, { ow: 4, color: '#FF8A4C', alpha: 0.9 }));
    } else {
      // 烤盘上的蛋糕胚
      out.push(p.shape(ellipse(120, 152, 36, 7), { base: '#D9DEE4', light: '#FFFFFF', dark: '#B9C2CB' }, { c: [120, 152], flat: true, ow: 2 }));
      out.push(p.shape('M92 132A28 9 0 0 0 148 132L150 146A30 10 0 0 1 90 146Z', { base: s.palette.food.sponge, light: s.palette.food.spongeLight, dark: s.palette.food.spongeDark }, { c: [120, 140], ow: 2.2 }));
      out.push(p.shape(ellipse(120, 132, 28, 9), { base: s.palette.food.spongeLight, light: '#FFFFFF', dark: s.palette.food.sponge }, { c: [120, 132], flat: true, ow: 2.2 }));
    }
    out.push('</g>');
    out.push(p.line(win, { ow: 2.4, color: ink }));
  }
  // 玻璃上的斜反光
  out.push(p.line('M78 152L126 100', { ow: 7, color: '#FFFFFF', alpha: state === 'idle' ? 0.7 : 0.35 }));
  // 木质把手
  out.push(p.shape(rrect(66, 66, 108, 14, 7), { base: s.palette.wood.base, light: s.palette.wood.light, dark: s.palette.wood.dark }, { c: [120, 73], flat: true, ow: 2.6 }));
  // 指示灯和两个旋钮
  const lamp = state === 'idle' ? { base: '#D5CDD0', light: '#FFFFFF', dark: '#B5ABB0' } : state === 'hot' ? { base: '#FF8A4C', light: '#FFD9A8', dark: '#D9562A' } : { base: s.palette.main.mint, light: '#FFFFFF', dark: mix(s.palette.main.mint, ink, 0.3) };
  out.push(p.shape(ellipse(166, 182, 7, 7), lamp, { c: [166, 182], ow: 2.2 }));
  for (const x of [62, 88]) {
    out.push(p.shape(ellipse(x, 196 - 10, 9, 9), { base: o.dark, light: mix(o.dark, '#FFFFFF', 0.3), dark: mix(o.dark, ink, 0.3) }, { c: [x, 188], flat: true, ow: 2.2 }));
    out.push(p.line(`M${x} 183V188`, { ow: 2.2, color: '#FFFFFF', alpha: 0.8 }));
  }
  out.push(p.line(body, { ow: s.outlineWidth, color: line }));
  return out.join('');
}

/** 搅好的面糊（放在盘子上） */
function cakeBatter(p, s) {
  const c = s.palette.pantry;
  const batter = { base: c.batter, light: c.batterLight, dark: c.batterDark };
  const out = [];
  out.push(p.shape(blob(symmetric([[100, 92], [146, 104], [168, 132], [150, 160], [100, 168]], 100), 0.55), batter, { c: [100, 128] }));
  // 用勺子搅出来的旋纹
  out.push(p.line(curve([[62, 140], [96, 150], [134, 138], [112, 120], [82, 122]], 0.5), { ow: 3, color: c.batterDark, alpha: 0.5 }));
  out.push(p.line(curve([[118, 104], [140, 116], [126, 128]], 0.5), { ow: 2.6, color: c.batterDark, alpha: 0.4 }));
  out.push(sparkleDots(p, [[76, 110], [92, 100], [124, 98]], '#FFFFFF', 2.6));
  return out.join('');
}

/** 烤好的蛋糕胚（没有顶料）。顶料是单独的小图，摆在奶油顶面 toppingZone 上 */
function cakeBase(p, s) {
  const c = s.palette.food;
  const sponge = { base: c.sponge, light: c.spongeLight, dark: c.spongeDark };
  const cream = { base: c.cream, light: c.creamLight, dark: c.creamDark };
  const out = [];
  // 蛋糕胚的侧面
  out.push(p.shape('M40 100A60 21 0 0 0 160 100L164 150A64 22 0 0 1 36 150Z', sponge, { c: [100, 126] }));
  // 中间一条粉色的夹心
  out.push(`<g clip-path="${p.clip('M40 100A60 21 0 0 0 160 100L164 150A64 22 0 0 1 36 150Z')}">${p.line('M34 126Q100 150 166 126', { ow: 6, color: s.palette.main.pink })}</g>`);
  // 顶面和奶油
  out.push(p.shape(ellipse(100, 100, 60, 21), sponge, { c: [100, 100] }));
  const drips = [[52, 16], [78, 26], [104, 14], [130, 30], [150, 18]];
  out.push(p.shape(ellipse(100, 94, 63, 22), cream, { c: [100, 94] }));
  for (const [x, len] of drips) {
    const d = `M${x - 8} 102L${x - 8} ${102 + len}A8 8 0 0 0 ${x + 8} ${102 + len}L${x + 8} 100Z`;
    out.push(p.shape(d, cream, { c: [x, 106], flat: true }));
  }
  out.push(p.shape(ellipse(100, 94, 63, 22), cream, { c: [100, 94], flat: true }));
  return out.join('');
}

// ───────────────────── 蛋糕上的顶料（100×100 的小图，落在 [0.5, 0.9]） ─────────────────────

/** 顶料落在蛋糕上时的大小（相对 100 画布的比例）。平铺的那种（彩针、淋酱）用 zone 里给的 */
const TOP = {
  strawberry: { k: 0.5, anchor: [0.5, 0.9], draw: (p, s) => mini(strawberryBody, p, s, 50, 50, 0.4) },
  blueberry: { k: 0.5, anchor: [0.5, 0.9], draw: (p, s) => [blueberryOne(p, s, 36, 46, 15), blueberryOne(p, s, 62, 52, 16), blueberryOne(p, s, 48, 68, 17)].join('') },
  peach: { k: 0.5, anchor: [0.5, 0.9], draw: peachSlice },
  cherry: { k: 0.5, anchor: [0.5, 0.9], draw: (p, s) => leafShape(p, s, 62, 26, 15, 7, -30) + cherryOne(p, s, 50, 62, 22, [60, 18]) },
  cream: { k: 0.52, anchor: [0.5, 0.92], draw: (p, s) => creamDollop(p, s, 50, 50, 0.92) },
  choco: { k: 0.7, anchor: [0.5, 0.5], flat: true, draw: chocoDrizzle },
  sprinkle: { k: 0.7, anchor: [0.5, 0.5], flat: true, draw: sprinkleScatter },
  pearl: { k: 0.46, anchor: [0.5, 0.9], draw: (p, s) => [0, 1, 2].map((i) => pearlOne(p, s, [34, 62, 50][i], [44, 48, 74][i])).join('') },
  mint: { k: 0.46, anchor: [0.5, 0.9], draw: (p, s) => mintLeaf(p, s, 38, 62, 15, 21, -34) + mintLeaf(p, s, 62, 58, 15, 21, 36) },
  candle: { k: 0.52, anchor: [0.5, 0.98], draw: candleTop },
  rose_petal: { k: 0.62, anchor: [0.5, 0.9], draw: (p, s) => `<g transform="translate(-3 -2) scale(0.5)">${rosePetal(p, s)}</g>` },
  honey: { k: 0.66, anchor: [0.5, 0.5], flat: true, draw: honeyDrip },
};

function peachSlice(p, s) {
  const c = s.palette.pantry;
  // 一弯月牙形的桃子片：外面一层皮，里面是果肉
  const flesh = 'M18 74C14 44 34 18 66 12C78 10 88 16 90 26C64 30 44 48 38 78Z';
  const out = [p.shape(flesh, { base: c.peachLight, light: '#FFFFFF', dark: c.peach }, { c: [54, 46], ow: 2.6 })];
  out.push(p.line('M24 70C22 48 38 28 62 20', { ow: 6, color: c.peach, cap: 'round' }));
  out.push(p.line('M46 66C50 50 60 38 76 32', { ow: 1.8, color: c.peachDark, alpha: 0.45 }));
  return out.join('');
}

function chocoDrizzle(p, s) {
  const c = s.palette.pantry;
  const lines = ['M14 40Q24 28 34 40T54 40T74 40T90 40', 'M20 58Q30 46 40 58T60 58T80 58', 'M28 74Q36 64 44 74T62 74T78 74'];
  return lines.map((d) => p.line(d, { ow: 6.5, color: c.chocoDark, cap: 'round' })).join('') + lines.map((d) => p.line(d, { ow: 2.2, color: c.chocoLight, cap: 'round', alpha: 0.7 })).join('');
}

function sprinkleScatter(p, s) {
  const c = s.palette.pantry;
  const colors = [s.palette.accent.berry, s.palette.accent.butter, c.mint, s.palette.food.blueberry, '#C7A6F2'];
  const spots = [[26, 30, 20], [48, 24, -30], [70, 34, 50], [20, 52, -50], [42, 48, 10], [64, 56, -20], [86, 52, 40], [32, 72, 60], [56, 74, -10], [76, 78, 25]];
  return spots.map(([x, y, a], i) => {
    const r = (a * Math.PI) / 180;
    return `<path d="M${f1(x - Math.cos(r) * 8)} ${f1(y - Math.sin(r) * 8)}L${f1(x + Math.cos(r) * 8)} ${f1(y + Math.sin(r) * 8)}" stroke="${mix(colors[i % colors.length], s.palette.ink, 0.5)}" stroke-width="7.4" stroke-linecap="round"/><path d="M${f1(x - Math.cos(r) * 8)} ${f1(y - Math.sin(r) * 8)}L${f1(x + Math.cos(r) * 8)} ${f1(y + Math.sin(r) * 8)}" stroke="${colors[i % colors.length]}" stroke-width="5" stroke-linecap="round"/>`;
  }).join('');
}

function pearlOne(p, s, cx, cy) {
  const c = s.palette.pantry;
  return p.shape(ellipse(cx, cy, 13, 13), { base: c.pearl, light: c.pearlLight, dark: c.pearlDark }, { c: [cx - 4, cy - 4], ow: 2.2 }) + p.dot(cx - 4, cy - 4.5, 3, c.pearlLight, { alpha: 0.95 });
}

function candleTop(p, s) {
  const c = s.palette.pantry;
  const pink = s.palette.main.pink;
  const out = [];
  const body = rrect(38, 36, 24, 60, 7);
  out.push(p.shape(body, { base: s.palette.main.cream, light: '#FFFFFF', dark: mix(s.palette.main.cream, s.palette.ink, 0.12) }, { c: [44, 66], ow: 2.4 }));
  out.push(`<g clip-path="${p.clip(body)}">${p.line('M22 50L78 34M22 70L78 54M22 90L78 74', { ow: 6, color: pink })}</g>`);
  out.push(p.line('M50 36V28', { ow: 2.6, color: s.palette.ink }));
  out.push(p.shape('M50 8C58 18 60 25 56 31A7 7 0 0 1 44 31C40 25 42 18 50 8Z', { base: c.flame, light: c.flameLight, dark: mix(c.flame, '#D9691E', 0.5) }, { c: [50, 22], ow: 2.2 }));
  out.push(p.shape('M50 19C53 23 53.5 26 52 28A3.4 3.4 0 0 1 48 28C46.5 26 47 23 50 19Z', { base: c.flameLight, light: '#FFFFFF', dark: c.flameLight }, { c: [50, 25], outline: false }));
  return out.join('');
}

function honeyDrip(p, s) {
  const c = s.palette.pantry;
  const out = [p.shape('M18 46C18 30 82 30 82 46C82 56 72 62 62 60L58 78A7 7 0 0 1 44 78L40 62C28 64 18 56 18 46Z', { base: c.honey, light: c.honeyLight, dark: c.honeyDark }, { c: [50, 50], ow: 2.6 })];
  out.push(p.dot(36, 44, 5, '#FFFFFF', { ry: 3.4, rot: -24, alpha: 0.7 }));
  return out.join('');
}

// ───────────────────── 清单 ─────────────────────

/** 食材（原版 recipes.json 的 16 个配料 id）。画布 200×200，落在 [0.5, 0.84] 附近 */
export const INGREDIENTS = {
  flour: { label: '面粉', draw: flour },
  egg: { label: '鸡蛋', draw: egg },
  milk: { label: '牛奶', draw: milk },
  sugar: { label: '糖', draw: sugar },
  strawberry: { label: '草莓', draw: strawberryBody },
  blueberry: { label: '蓝莓', draw: (p, s) => [blueberryOne(p, s, 104, 70, 31), blueberryOne(p, s, 136, 116, 37), blueberryOne(p, s, 70, 124, 43)].join('') },
  peach: { label: '桃子', draw: peach },
  cherry: { label: '樱桃', draw: cherry },
  cream: { label: '奶油', draw: creamBody },
  choco: { label: '巧克力酱', draw: choco },
  sprinkle: { label: '彩针', draw: sprinkle },
  pearl: { label: '珍珠', draw: pearl },
  mint: { label: '薄荷叶', draw: mint },
  candle: { label: '蜡烛', draw: candle },
  rose_petal: { label: '玫瑰花瓣', draw: rosePetal },
  honey: { label: '蜂蜜', draw: honey },
};

/** 蛋糕上的顶料（原版的 12 个顶料 id）。画布 100×100 */
export const TOPPINGS = TOP;

/**
 * 容器、工具、蛋糕胚。画布 200×200（烤箱 240×240）。
 * 盘子和「放在盘子上的东西」（面糊、蛋糕胚）用同一张画布、同样的坐标，显示时叠成一样大的方块就自然对齐。
 */
export const KITCHEN = {
  'vessel.plate': { label: '盘子', anchor: [0.5, 0.5], draw: plate },
  'vessel.cup-back': { label: '杯子（里层）', anchor: [0.5, 0.5], draw: cupBack },
  'vessel.cup-front': { label: '杯子（外层）', anchor: [0.5, 0.5], draw: cupFront },
  'vessel.glass-back': { label: '玻璃杯（里层）', anchor: [0.5, 0.5], draw: glassBack },
  'vessel.glass-front': { label: '玻璃杯（外层）', anchor: [0.5, 0.5], draw: glassFront },
  'tool.spoon': { label: '勺子', anchor: [0.5, 0.5], draw: spoon },
  'tool.oven': { label: '烤箱（待机）', anchor: [0.5, 1], canvas: [240, 240], draw: (p, s) => oven(p, s, 'idle') },
  'tool.oven-hot': { label: '烤箱（工作中）', anchor: [0.5, 1], canvas: [240, 240], draw: (p, s) => oven(p, s, 'hot') },
  'tool.oven-done': { label: '烤箱（烤好了）', anchor: [0.5, 1], canvas: [240, 240], draw: (p, s) => oven(p, s, 'done') },
  'dish.cake.batter': { label: '蛋糕：搅好的面糊', anchor: [0.5, 0.5], draw: cakeBatter },
  'dish.cake.base': { label: '蛋糕：烤好的蛋糕胚', anchor: [0.5, 0.5], draw: cakeBase },
};

/** 原版每种容器对应的两层图（没有前层的只画一层） */
export const VESSEL_LAYERS = { plate: ['vessel.plate'], cup: ['vessel.cup-back', 'vessel.cup-front'], glass: ['vessel.glass-back', 'vessel.glass-front'] };
