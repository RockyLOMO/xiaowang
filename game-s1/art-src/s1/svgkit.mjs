// 画原创矢量图用的一把小画笔：把点连成平滑曲线，再按风格给形状上色。
// 纯字符串拼 SVG，不依赖任何库；生成结果由 build.mjs 用本机 Chrome 栅格化成 PNG / WebP。
//
// 来源：迁自 prototypes/art-src/working/svgkit.mjs（E1 小样，2026-12-02），内容没有改，只在上面加这几行说明。
// 迁入后 game-s1/art-src/s1/svgkit.mjs 是唯一会改的一份；prototypes 里的那一份是冻结的历史参考。
//
// 两套风格共用同一套几何（姿态、构图、食材形状都一样），区别只在「怎么上色」：
//   soft（S1 精致柔和绘本）：柔和的渐变亮部和阴影，细的深色轮廓线，轻一点的高光
//   bold（S2 卡通玩具盒）：硬边的三层色阶，粗的深色轮廓线，明显的亮斑，形体略鼓
// S2 已暂停，game-s1/ 里只用 soft；bold 的分支留着不执行。

let counter = 0;
const nid = (prefix) => `${prefix}${++counter}`;
/** 每生成一个素材前调用一次，让 id 从头编，同样的输入得到同样的输出 */
export const resetSvgKit = () => {
  counter = 0;
};
const n = (v) => Math.round(v * 100) / 100;

// ───────────────────── 路径 ─────────────────────

/** 把一组点连成平滑的闭合曲线（Catmull-Rom 转三次贝塞尔）。tension 越大越弯，0.5 是标准值 */
export function blob(points, tension = 0.5) {
  const p = points;
  const N = p.length;
  const k = tension / 3;
  let d = '';
  for (let i = 0; i < N; i++) {
    const p0 = p[(i - 1 + N) % N];
    const p1 = p[i];
    const p2 = p[(i + 1) % N];
    const p3 = p[(i + 2) % N];
    if (i === 0) d += `M${n(p1[0])} ${n(p1[1])}`;
    d += `C${n(p1[0] + (p2[0] - p0[0]) * k)} ${n(p1[1] + (p2[1] - p0[1]) * k)} ${n(p2[0] - (p3[0] - p1[0]) * k)} ${n(p2[1] - (p3[1] - p1[1]) * k)} ${n(p2[0])} ${n(p2[1])}`;
  }
  return d + 'Z';
}

/** 平滑的开放曲线（眉毛、嘴、褶皱线） */
export function curve(points, tension = 0.5) {
  const p = points;
  const k = tension / 3;
  let d = `M${n(p[0][0])} ${n(p[0][1])}`;
  for (let i = 0; i < p.length - 1; i++) {
    const p0 = p[i - 1] ?? p[i];
    const p1 = p[i];
    const p2 = p[i + 1];
    const p3 = p[i + 2] ?? p2;
    d += `C${n(p1[0] + (p2[0] - p0[0]) * k)} ${n(p1[1] + (p2[1] - p0[1]) * k)} ${n(p2[0] - (p3[0] - p1[0]) * k)} ${n(p2[1] - (p3[1] - p1[1]) * k)} ${n(p2[0])} ${n(p2[1])}`;
  }
  return d;
}

export const ellipse = (cx, cy, rx, ry) => `M${n(cx - rx)} ${n(cy)}A${n(rx)} ${n(ry)} 0 1 0 ${n(cx + rx)} ${n(cy)}A${n(rx)} ${n(ry)} 0 1 0 ${n(cx - rx)} ${n(cy)}Z`;

/** 圆角矩形 */
export const rrect = (x, y, w, h, r) => {
  const k = Math.min(r, w / 2, h / 2);
  return `M${n(x + k)} ${n(y)}H${n(x + w - k)}A${n(k)} ${n(k)} 0 0 1 ${n(x + w)} ${n(y + k)}V${n(y + h - k)}A${n(k)} ${n(k)} 0 0 1 ${n(x + w - k)} ${n(y + h)}H${n(x + k)}A${n(k)} ${n(k)} 0 0 1 ${n(x)} ${n(y + h - k)}V${n(y + k)}A${n(k)} ${n(k)} 0 0 1 ${n(x + k)} ${n(y)}Z`;
};

/** 以 cx 为轴把右半边的点镜像成左右对称的一圈点（先给右半边，从上到下） */
export function symmetric(rightHalf, cx) {
  const left = rightHalf.slice(1, -1).reverse().map(([x, y]) => [cx * 2 - x, y]);
  return [...rightHalf, ...left];
}

/** 五角星路径 */
export function star(cx, cy, outer, inner, pointsCount = 5, rotation = -Math.PI / 2) {
  let d = '';
  for (let i = 0; i < pointsCount * 2; i++) {
    const r = i % 2 === 0 ? outer : inner;
    const a = rotation + (i * Math.PI) / pointsCount;
    d += `${i === 0 ? 'M' : 'L'}${n(cx + Math.cos(a) * r)} ${n(cy + Math.sin(a) * r)}`;
  }
  return d + 'Z';
}

/**
 * 一条两头粗细不同的「带子」：沿一条二次贝塞尔中线（起点、控制点、终点）两侧各偏移一个宽度，围成闭合形状。
 * 用来画耳朵、围巾这类会弯的部件。w = [起点宽, 控制点处宽, 终点宽]（半宽）。
 */
export function ribbon(start, control, end, w, samples = 16) {
  const point = (t) => [0, 1].map((k) => (1 - t) * (1 - t) * start[k] + 2 * (1 - t) * t * control[k] + t * t * end[k]);
  const tangent = (t) => [0, 1].map((k) => 2 * (1 - t) * (control[k] - start[k]) + 2 * t * (end[k] - control[k]));
  const width = (t) => (1 - t) * (1 - t) * w[0] + 2 * (1 - t) * t * w[1] + t * t * w[2];
  const left = [];
  const right = [];
  for (let i = 0; i <= samples; i++) {
    const t = i / samples;
    const [x, y] = point(t);
    const [dx, dy] = tangent(t);
    const len = Math.hypot(dx, dy) || 1;
    const nx = -dy / len;
    const ny = dx / len;
    const r = width(t);
    left.push([x + nx * r, y + ny * r]);
    right.unshift([x - nx * r, y - ny * r]);
  }
  // 两头补成半圆，免得端点是平的
  const cap = (pt, r, [dx, dy], sign) => {
    const len = Math.hypot(dx, dy) || 1;
    const nx = (-dy / len) * sign;
    const ny = (dx / len) * sign;
    const out = [];
    for (let a = 1; a < 6; a++) out.push([pt[0] + (nx * Math.cos((a * Math.PI) / 6) + (dx / len) * Math.sin((a * Math.PI) / 6)) * r, pt[1] + (ny * Math.cos((a * Math.PI) / 6) + (dy / len) * Math.sin((a * Math.PI) / 6)) * r]);
    return out;
  };
  const t0 = tangent(0);
  const t1 = tangent(1);
  const pts = [...left, ...cap(end, w[2], t1, -1).reverse(), ...right, ...cap(start, w[0], t0, 1).reverse()];
  return 'M' + pts.map(([x, y]) => `${n(x)} ${n(y)}`).join('L') + 'Z';
}

/** 四角闪光（十字形的花瓣） */
export function sparkle(cx, cy, r) {
  const k = r * 0.22;
  return `M${n(cx)} ${n(cy - r)}C${n(cx + k)} ${n(cy - k)} ${n(cx + k)} ${n(cy - k)} ${n(cx + r)} ${n(cy)}C${n(cx + k)} ${n(cy + k)} ${n(cx + k)} ${n(cy + k)} ${n(cx)} ${n(cy + r)}C${n(cx - k)} ${n(cy + k)} ${n(cx - k)} ${n(cy + k)} ${n(cx - r)} ${n(cy)}C${n(cx - k)} ${n(cy - k)} ${n(cx - k)} ${n(cy - k)} ${n(cx)} ${n(cy - r)}Z`;
}

// ───────────────────── 颜色 ─────────────────────

const hexToRgb = (hex) => {
  const h = hex.replace('#', '');
  const v = h.length === 3 ? h.split('').map((c) => c + c).join('') : h;
  return [parseInt(v.slice(0, 2), 16), parseInt(v.slice(2, 4), 16), parseInt(v.slice(4, 6), 16)];
};
const toHex = (rgb) => '#' + rgb.map((c) => Math.max(0, Math.min(255, Math.round(c))).toString(16).padStart(2, '0')).join('');
/** 两个颜色之间取 t（0→a，1→b） */
export const mix = (a, b, t) => toHex(hexToRgb(a).map((x, i) => x + (hexToRgb(b)[i] - x) * t));
/** 压暗或提亮：amount 正数提亮到白，负数压暗到黑 */
export const shade = (color, amount) => mix(color, amount >= 0 ? '#FFFFFF' : '#000000', Math.abs(amount));

// ───────────────────── 画笔 ─────────────────────

/**
 * 给一套风格建一支画笔。
 * 画笔产出 SVG 片段，并攒下用到的渐变和裁剪；最后用 paint.defs() 取出来放进 <defs>。
 */
export function createPainter(style) {
  const soft = style.shading === 'soft';
  /** 定义表：键是「名字」的存 id（去重用），键是「id」的存真正的标记 */
  const defs = new Map();
  const grad = (key, make) => {
    const name = `name:${key}`;
    if (!defs.has(name)) {
      const id = nid('g');
      defs.set(name, id);
      defs.set(id, make(id));
    }
    return `url(#${defs.get(name)})`;
  };
  const clip = (d) => {
    const id = nid('c');
    defs.set(id, `<clipPath id="${id}"><path d="${d}"/></clipPath>`);
    return `url(#${id})`;
  };
  const filterSoft = () => grad('soft', (id) => `<filter id="${id}" x="-40%" y="-40%" width="180%" height="180%"><feGaussianBlur stdDeviation="6"/></filter>`);
  const defsMarkup = () => {
    const list = [...defs.entries()].filter(([key]) => !key.startsWith('name:')).map(([, markup]) => markup);
    return list.length ? `<defs>${list.join('')}</defs>` : '';
  };

  /** 轮廓线颜色：S1 用该形状自己的深色（彩色线稿），S2 统一用深色墨线 */
  const lineColor = (c, o) => o.line ?? (soft ? mix(c.dark ?? c.base, style.palette.ink, 0.45) : style.palette.ink);
  // 大图（角色）上的描边不按比例跟着变粗，否则脸会被线条吃掉
  const widthOf = (o) => o.ow ?? ((o.unit ?? 1) > 1 ? style.outlineWidthLarge : style.outlineWidth) * (o.unit ?? 1);

  return {
    style,
    defs: defsMarkup,
    /** 把后面的内容裁进一个闭合形状里，返回 url(#…) */
    clip: (d) => clip(d),
    /** 很淡的纸纹，铺满整个画布（只有柔和风格用） */
    texture(w, h, opacity = 0.07, rgb = '0.35 0.2 0.15') {
      return `<rect width="${w}" height="${h}" filter="${grad(`grain${opacity}`, (id) => `<filter id="${id}" x="0" y="0" width="100%" height="100%"><feTurbulence type="fractalNoise" baseFrequency="0.9" numOctaves="2" seed="7" stitchTiles="stitch"/><feColorMatrix type="matrix" values="0 0 0 0 ${rgb.split(' ')[0]} 0 0 0 0 ${rgb.split(' ')[1]} 0 0 0 0 ${rgb.split(' ')[2]} 0 0 0 ${opacity} 0"/></filter>`)}"/>`;
    },

    /**
     * 给一个闭合形状上色。
     * c = { base, light, dark }；o.c = [cx, cy] 形状中心（S2 的硬边色阶按它偏移）；
     * o.unit = 画布比例（200 的画布是 1，400 的角色画布是 2）；o.flat = true 只平涂不画光影。
     */
    shape(d, c, o = {}) {
      const ow = widthOf(o);
      const parts = [`<path d="${d}" fill="${c.base}"/>`];
      if (!o.flat) {
        if (soft) {
          parts.push(`<path d="${d}" fill="${grad(`L${c.light}`, (id) => `<radialGradient id="${id}" cx="0.36" cy="0.3" r="0.85"><stop offset="0" stop-color="${c.light}" stop-opacity="0.9"/><stop offset="0.55" stop-color="${c.light}" stop-opacity="0.22"/><stop offset="1" stop-color="${c.light}" stop-opacity="0"/></radialGradient>`)}"/>`);
          parts.push(`<path d="${d}" fill="${grad(`D${c.dark}`, (id) => `<linearGradient id="${id}" x1="0.2" y1="0" x2="0.75" y2="1"><stop offset="0.42" stop-color="${c.dark}" stop-opacity="0"/><stop offset="1" stop-color="${c.dark}" stop-opacity="0.5"/></linearGradient>`)}"/>`);
          parts.push(`<path d="${d}" fill="none" stroke="${c.dark}" stroke-opacity="0.2" stroke-width="${n(ow * 2.6)}" clip-path="${clip(d)}"/>`);
        } else {
          const [cx, cy] = o.c ?? [0, 0];
          const u = o.unit ?? 1;
          const clipId = clip(d);
          const moved = (s, dx, dy) => `translate(${n(cx + dx * u)} ${n(cy + dy * u)}) scale(${s}) translate(${n(-cx)} ${n(-cy)})`;
          // 裁剪必须套在外面这一层 <g> 上。写在带 transform 的路径自己身上时，裁剪区域会跟着路径一起挪，
          // 等于没裁：亮部会露到轮廓线外面，每个形状的左上都多出一圈浅色的边。
          parts.push(`<g clip-path="${clipId}"><path d="${d}" fill="${c.base}" transform="${moved(0.955, -3, -4)}"/><path d="${d}" fill="${c.light}" transform="${moved(0.84, -9, -15)}"/></g>`);
        }
      }
      if (o.outline !== false) {
        parts.push(`<path d="${d}" fill="none" stroke="${lineColor(c, o)}" stroke-width="${n(ow)}" stroke-linejoin="round" stroke-linecap="round"${soft ? ' stroke-opacity="0.9"' : ''}/>`);
      }
      return parts.join('');
    },

    /** 一条线（轮廓线粗细的倍数） */
    line(d, o = {}) {
      const w = (o.w ?? 1) * widthOf(o);
      return `<path d="${d}" fill="none" stroke="${o.color ?? style.palette.ink}" stroke-width="${n(w)}" stroke-linecap="${o.cap ?? 'round'}" stroke-linejoin="round" stroke-opacity="${o.alpha ?? 1}"/>`;
    },

    /**
     * 一条有粗细的肢体（胳膊、腿）：先画一圈轮廓线的宽线，再画本色 的窄线，两头是圆的。
     * points 给 2–3 个点，画成平滑曲线。
     */
    limb(points, c, thickness, o = {}) {
      const d = curve(points, 0.6);
      const ow = widthOf(o);
      const parts = [`<path d="${d}" fill="none" stroke="${lineColor(c, o)}" stroke-width="${n(thickness + ow * 2)}" stroke-linecap="round"/>`];
      parts.push(`<path d="${d}" fill="none" stroke="${c.base}" stroke-width="${n(thickness)}" stroke-linecap="round"/>`);
      if (soft) parts.push(`<path d="${d}" fill="none" stroke="${c.light}" stroke-width="${n(thickness * 0.4)}" stroke-linecap="round" stroke-opacity="0.55" transform="translate(${n(-thickness * 0.16)} ${n(-thickness * 0.2)})"/>`);
      else parts.push(`<path d="${d}" fill="none" stroke="${c.light}" stroke-width="${n(thickness * 0.34)}" stroke-linecap="round" transform="translate(${n(-thickness * 0.2)} ${n(-thickness * 0.24)})"/>`);
      return parts.join('');
    },

    /** 亮斑：S2 是边缘清楚的白色亮斑加一个小点，S1 是柔和的一抹 */
    gloss(cx, cy, rx, ry, o = {}) {
      const rot = o.rot ?? -28;
      if (soft) {
        return `<ellipse cx="${n(cx)}" cy="${n(cy)}" rx="${n(rx)}" ry="${n(ry)}" transform="rotate(${rot} ${n(cx)} ${n(cy)})" fill="#FFFFFF" fill-opacity="${o.alpha ?? 0.6}" filter="${filterSoft()}"/>`;
      }
      const u = o.unit ?? 1;
      return `<ellipse cx="${n(cx)}" cy="${n(cy)}" rx="${n(rx)}" ry="${n(ry)}" transform="rotate(${rot} ${n(cx)} ${n(cy)})" fill="#FFFFFF" fill-opacity="${o.alpha ?? 0.78}"/><circle cx="${n(cx + rx * 0.9 * u)}" cy="${n(cy + ry * 1.5 * u)}" r="${n(rx * 0.26)}" fill="#FFFFFF" fill-opacity="${o.alpha ?? 0.78}"/>`;
    },

    /** 自己定义的一个线性渐变，返回 url(#…)。stops = [[位置, 颜色, 不透明度], …]，坐标是 0–1 的画面比例 */
    linear: (key, x1, y1, x2, y2, stops) => grad(key, (id) => `<linearGradient id="${id}" x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}">${stops.map(([o, c, a]) => `<stop offset="${o}" stop-color="${c}" stop-opacity="${a ?? 1}"/>`).join('')}</linearGradient>`),

    /** 纯色小圆点（种子、面粉粒、糖珠） */
    dot(cx, cy, r, color, o = {}) {
      return `<${o.ry ? `ellipse cx="${n(cx)}" cy="${n(cy)}" rx="${n(r)}" ry="${n(o.ry)}"${o.rot ? ` transform="rotate(${o.rot} ${n(cx)} ${n(cy)})"` : ''}` : `circle cx="${n(cx)}" cy="${n(cy)}" r="${n(r)}"`} fill="${color}" fill-opacity="${o.alpha ?? 1}"/>`;
    },
  };
}

/** 拼成完整的 SVG 文件。逻辑画布是 viewBox 的尺寸，输出像素是它的 scale 倍 */
export function wrapSvg(viewWidth, viewHeight, body, painter, { scale = 2, background } = {}) {
  const bg = background ? `<rect width="${viewWidth}" height="${viewHeight}" fill="${background}"/>` : '';
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${n(viewWidth * scale)}" height="${n(viewHeight * scale)}" viewBox="0 0 ${viewWidth} ${viewHeight}">${painter.defs()}${bg}${body}</svg>`;
}
