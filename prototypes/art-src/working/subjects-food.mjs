// 核心食材和工具：草莓、蓝莓、奶油、面团、鸡蛋、碗（前后两层）、勺、蛋糕、盘子。
// 都画在 200×200 的逻辑画布上，统一「从斜上方约 30° 看」的透视，光从左上来。
// 两套风格共用这里的几何，只是画笔（p）不同。
import { blob, curve, ellipse, symmetric, star, mix } from './svgkit.mjs';

/** 以画布中心为基准把形体略鼓一点（S2） */
const puffPts = (pts, f) => pts.map(([x, y]) => [100 + (x - 100) * f, 100 + (y - 100) * f]);
const f1 = (v) => Math.round(v * 100) / 100;

/** 在别的素材里按小比例复用一个食材 */
function mini(draw, p, s, cx, cy, k, extra = '') {
  return `<g transform="translate(${f1(cx - 100 * k)} ${f1(cy - 100 * k)}) scale(${k})"${extra}>${draw(p, s)}</g>`;
}

function strawberryBody(p, s) {
  const c = s.palette.food;
  const out = [];
  const body = blob(puffPts(symmetric([[100, 64], [136, 68], [156, 96], [150, 130], [128, 158], [100, 176]], 100), s.puff), 0.55);
  out.push(p.shape(body, { base: c.strawberry, light: c.strawberryLight, dark: c.strawberryDark }, { c: [100, 118] }));
  const seeds = [[70, 92, -18], [100, 86, 0], [130, 92, 18], [58, 116, -24], [86, 114, -8], [114, 114, 8], [142, 116, 24], [72, 142, -20], [100, 138, 0], [128, 142, 20], [88, 162, -10], [112, 162, 10]];
  const seedColor = s.shading === 'soft' ? mix(s.palette.accent.butter, '#FFFFFF', 0.35) : s.palette.accent.butter;
  for (const [x, y, rot] of seeds) out.push(p.dot(x, y, s.shading === 'soft' ? 2.6 : 3.4, seedColor, { ry: 4.6, rot }));
  if (s.shading === 'bold') out.push(p.gloss(76, 96, 9, 15, { rot: -30, alpha: 0.55 }));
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
  // 顶上那个五角星形的口
  const crownY = cy - r * 0.6;
  out.push(`<path d="${star(cx, crownY, r * 0.25, r * 0.12)}" fill="${mix(c.blueberryDark, '#1E1B4B', 0.5)}"/>`);
  // 表面的一层白霜
  if (s.shading === 'soft') out.push(p.dot(cx + r * 0.3, cy + r * 0.25, r * 0.42, '#FFFFFF', { alpha: 0.16 }));
  else out.push(p.gloss(cx - r * 0.35, cy - r * 0.25, r * 0.2, r * 0.3, { rot: -30, alpha: 0.6 }));
  return out.join('');
}

export const FOOD = {
  strawberry: {
    label: '草莓',
    anchor: [0.5, 0.84],
    draw: strawberryBody,
  },
  blueberry: {
    label: '蓝莓',
    anchor: [0.5, 0.84],
    draw(p, s) {
      return [blueberryOne(p, s, 104, 70, 31), blueberryOne(p, s, 136, 116, 37), blueberryOne(p, s, 70, 124, 43)].join('');
    },
  },
  cream: {
    label: '奶油',
    anchor: [0.5, 0.8],
    draw(p, s) {
      const c = s.palette.food;
      const soft = s.shading === 'soft';
      const pts = puffPts([[50, 160], [38, 136], [54, 122], [46, 102], [64, 90], [62, 68], [80, 56], [86, 36], [100, 24], [118, 30], [114, 46], [132, 58], [126, 78], [148, 92], [140, 112], [164, 128], [154, 154], [138, 162]], s.puff);
      const out = [p.shape(blob(pts, 0.42), { base: c.cream, light: c.creamLight, dark: c.creamDark }, { c: [100, 106] })];
      // 三道旋纹：每一层的下沿
      const ridges = [[[50, 126], [100, 142], [150, 124]], [[58, 92], [100, 106], [140, 90]], [[74, 60], [100, 70], [122, 58]]];
      ridges.forEach((r) => out.push(p.line(curve(r, 0.5), { ow: soft ? 2.4 : 4, color: c.creamDark, alpha: soft ? 0.55 : 0.6 })));
      if (soft) out.push(p.dot(76, 96, 13, '#FFFFFF', { ry: 6, alpha: 0.5, rot: -20 }));
      return out.join('');
    },
  },
  dough: {
    label: '面团',
    anchor: [0.5, 0.82],
    draw(p, s) {
      const c = s.palette.food;
      const soft = s.shading === 'soft';
      const pin = { base: s.palette.wood.base, light: s.palette.wood.light, dark: s.palette.wood.dark };
      const out = [
        // 后面横着一根擀面杖，一看就知道是在备面（右边的把手别伸到画布边上：玩具风格的线更粗，会被切到）
        p.limb([[16, 54], [38, 63]], pin, soft ? 13 : 15),
        p.limb([[165, 108], [181, 115]], pin, soft ? 13 : 15),
        p.limb([[40, 64], [164, 108]], pin, soft ? 32 : 34),
        p.shape(blob(puffPts([[44, 160], [36, 128], [54, 100], [86, 86], [120, 92], [136, 120], [130, 156], [114, 164], [62, 164]], s.puff), 0.55), { base: c.dough, light: c.doughLight, dark: c.doughDark }, { c: [86, 126] }),
      ];
      // 面团上的一点干粉和一道浅褶
      out.push(p.line(curve([[62, 136], [80, 146], [100, 141]], 0.5), { ow: soft ? 2 : 3.4, color: c.doughDark, alpha: soft ? 0.4 : 0.6 }));
      for (const [x, y, r] of [[78, 112, 3], [98, 108, 2.2], [112, 122, 2.6], [66, 128, 2], [92, 124, 1.8]]) out.push(p.dot(x, y, soft ? r : r * 1.3, '#FFFFFF', { alpha: 0.85 }));
      if (!soft) out.push(p.gloss(76, 116, 11, 7, { rot: -20, alpha: 0.4 }));
      return out.join('');
    },
  },
  egg: {
    label: '鸡蛋',
    anchor: [0.5, 0.86],
    draw(p, s) {
      const c = s.palette.food;
      const soft = s.shading === 'soft';
      const out = [p.shape('M100 30C130 30 152 78 152 122C152 156 130 178 100 178C70 178 48 156 48 122C48 78 70 30 100 30Z', { base: c.egg, light: c.eggLight, dark: c.eggDark }, { c: [100, 118] })];
      for (const [x, y, r] of [[84, 98, 3], [116, 128, 2.6], [94, 150, 2.2], [124, 84, 2]]) out.push(p.dot(x, y, soft ? r : r * 1.25, c.eggDark, { alpha: 0.7 }));
      return out.join('');
    },
  },
  'bowl-back': {
    label: '碗（里层）',
    anchor: [0.5, 0.5],
    draw(p, s) {
      const soft = s.shading === 'soft';
      const light = mix(s.palette.main.mint, '#FFFFFF', 0.72);
      const dark = mix(s.palette.main.mint, s.palette.ink, 0.16);
      const out = [`<path d="${ellipse(100, 72, 76, 27)}" fill="${light}"/>`];
      // 靠里侧（远处的内壁）暗一些
      if (soft) out.push(`<path d="${ellipse(100, 72, 76, 27)}" fill="${p.linear('bowlInner', 0, 0, 0, 1, [[0, dark, 0.8], [0.48, dark, 0.3], [0.7, dark, 0]])}"/>`);
      else out.push(`<path d="M24 72A76 27 0 0 1 176 72Z" fill="${dark}"/>`);
      return out.join('');
    },
  },
  'bowl-front': {
    label: '碗（外层）',
    anchor: [0.5, 0.5],
    draw(p, s) {
      const m = s.palette.main;
      const soft = s.shading === 'soft';
      const base = { base: m.mint, light: mix(m.mint, '#FFFFFF', 0.55), dark: mix(m.mint, s.palette.ink, 0.26) };
      const body = 'M22 72C24 128 58 172 100 172C142 172 176 128 178 72A78 28 0 0 1 22 72Z';
      const out = [p.shape(body, base, { c: [100, 122], outline: false })];
      // 碗身上的一圈装饰：S1 一排小圆点，S2 一条宽粉带
      if (soft) {
        for (let x = 52; x <= 148; x += 16) out.push(p.dot(x, 128 - Math.abs(x - 100) * 0.2, 3.4, '#FFFFFF', { alpha: 0.8 }));
      } else {
        out.push(p.line(curve([[34, 108], [100, 144], [166, 108]], 0.5), { ow: 15, color: s.palette.main.pink }));
      }
      // 轮廓线：柔和风格也用够深的线，碗是薄荷色这种浅色，线太淡的话缩到 48 像素就散了
      out.push(p.line(body, { ow: s.outlineWidth, color: soft ? mix(base.dark, s.palette.ink, 0.6) : s.palette.ink, alpha: 1 }));
      // 卷边
      out.push(p.line('M24 72A76 27 0 0 1 176 72', { ow: soft ? 6 : 10, color: mix(m.mint, '#FFFFFF', soft ? 0.5 : 0.45) }));
      return out.join('');
    },
  },
  spoon: {
    label: '勺',
    anchor: [0.5, 0.5],
    draw(p, s) {
      const w = s.palette.wood;
      const soft = s.shading === 'soft';
      const wood = { base: w.base, light: w.light, dark: w.dark };
      const out = [`<g transform="rotate(42 100 100)">`];
      out.push(p.limb([[100, 80], [100, 176]], wood, soft ? 15 : 17));
      out.push(p.shape(ellipse(100, 60, 29, 37), wood, { c: [100, 60] }));
      out.push(`<path d="${ellipse(100, 58, 18, 26)}" fill="${w.dark}" fill-opacity="${soft ? 0.26 : 0.4}"/>`);
      out.push('</g>');
      return out.join('');
    },
  },
  cake: {
    label: '蛋糕',
    anchor: [0.5, 0.8],
    draw(p, s) {
      const c = s.palette.food;
      const soft = s.shading === 'soft';
      const sponge = { base: c.sponge, light: c.spongeLight, dark: c.spongeDark };
      const cream = { base: c.cream, light: c.creamLight, dark: c.creamDark };
      const out = [];
      out.push(p.shape(ellipse(100, 158, 76, 22), { base: s.palette.main.pink, light: mix(s.palette.main.pink, '#FFFFFF', 0.5), dark: mix(s.palette.main.pink, s.palette.ink, 0.2) }, { c: [100, 158], ow: s.outlineWidth * 0.7 }));
      // 蛋糕胚的侧面
      out.push(p.shape('M40 100A60 21 0 0 0 160 100L164 150A64 22 0 0 1 36 150Z', sponge, { c: [100, 126] }));
      // 顶面和奶油
      out.push(p.shape(ellipse(100, 100, 60, 21), sponge, { c: [100, 100] }));
      const drips = [[52, 16], [78, 26], [104, 14], [130, 30], [150, 18]];
      out.push(p.shape(ellipse(100, 94, 63, 22), cream, { c: [100, 94] }));
      for (const [x, len] of drips) {
        const d = `M${x - 8} 102L${x - 8} ${102 + len}A8 8 0 0 0 ${x + 8} ${102 + len}L${x + 8} 100Z`;
        out.push(p.shape(d, cream, { c: [x, 106], flat: soft }));
      }
      out.push(p.shape(ellipse(100, 94, 63, 22), cream, { c: [100, 94], flat: true }));
      // 顶上的草莓和蓝莓
      out.push(blueberryOne(p, s, 96, 86, 9));
      out.push(blueberryOne(p, s, 112, 80, 8.5));
      out.push(blueberryOne(p, s, 104, 94, 8));
      out.push(mini(strawberryBody, p, s, 68, 80, 0.26));
      out.push(mini(strawberryBody, p, s, 132, 76, 0.26));
      return out.join('');
    },
  },
  plate: {
    label: '盘子',
    anchor: [0.5, 0.5],
    draw(p, s) {
      const soft = s.shading === 'soft';
      const paper = s.palette.paper;
      const out = [p.shape(ellipse(100, 118, 84, 38), { base: paper, light: '#FFFFFF', dark: mix(paper, s.palette.ink, soft ? 0.16 : 0.24) }, { c: [100, 118] })];
      out.push(p.shape(ellipse(100, 112, 58, 24), { base: soft ? '#FFF3E6' : s.palette.main.cream, light: '#FFFFFF', dark: mix(s.palette.main.pink, s.palette.ink, 0.14) }, { c: [100, 112], ow: s.outlineWidth * 0.5 }));
      // 边上那圈莓红线是盘子的记号：缩到 48 像素时也要看得出是个盘子，所以柔和风格也画得够粗、够实
      out.push(p.line(ellipse(100, 115, 71, 31.5), { ow: soft ? 5.5 : 6, color: s.palette.accent.berry, alpha: soft ? 0.9 : 1 }));
      return out.join('');
    },
  },
};

export const FOOD_IDS = Object.keys(FOOD);
/** 画一个食材，返回 200×200 画布上的 SVG 片段 */
export const drawFood = (id, painter, style) => FOOD[id].draw(painter, style);
