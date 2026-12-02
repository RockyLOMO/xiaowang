// 甜品店的背景，分两层，尺寸和视口一样大：
//   back    后景：墙、护墙板、橱窗、吊旗、置物架。只放不能点的东西。
//   counter 前层：柜台台面、柜身、食材托盘（格子里是空的，食材是单独的图，摆在上面）。
// 顾客夹在两层之间，所以腿被柜台挡住。
//
// 版式来自 src/shared/layout.ts：橱窗、置物架都避开气泡和顶部控件，托盘正好开在食材格的位置上，
// 气泡和操作台后面的墙保持干净——背景给界面留位置，不把能点的东西画死在背景里。
import { ellipse, rrect, mix } from './svgkit.mjs';
import { computeStage } from '../../src/shared/layout.ts';

/**
 * 每个视口的装饰位置（CSS 像素）。
 * 置物架：横屏是两层的大架子；竖屏墙太窄，只在气泡下面挂一层小架子（scale 是把同一个架子整体缩小）。
 */
const DECOR = {
  desktop: { window: { x: 48, y: 92, w: 236, h: 326 }, shelf: { x: 1052, w: 204, boards: [404, 492] }, bunting: { y: 60, sag: 0.035, flag: 34 }, wainscot: 120, stripe: 64 },
  phone: { window: { x: 14, y: 84, w: 148, h: 172 }, shelf: { x: 240, y: 352, scale: 0.5 }, bunting: { y: 56, sag: 0.05, flag: 20 }, wainscot: 86, stripe: 48 },
  small: { window: { x: 12, y: 80, w: 138, h: 164 }, shelf: { x: 225, y: 322, scale: 0.42 }, bunting: { y: 56, sag: 0.05, flag: 19 }, wainscot: 80, stripe: 48 },
};

const cloud = (cx, cy, r, color) => `<g fill="${color}"><circle cx="${cx - r * 0.9}" cy="${cy + r * 0.3}" r="${r * 0.72}"/><circle cx="${cx + r * 0.9}" cy="${cy + r * 0.38}" r="${r * 0.62}"/><circle cx="${cx}" cy="${cy}" r="${r}"/><rect x="${cx - r * 1.3}" y="${cy + r * 0.2}" width="${r * 2.6}" height="${r * 0.85}" rx="${r * 0.4}"/></g>`;

function windowBox(p, s, { x, y, w, h }, line) {
  const c = s.palette;
  const soft = s.shading === 'soft';
  const wood = { base: c.wood.light, light: mix(c.wood.light, '#FFFFFF', 0.5), dark: c.wood.base };
  const bar = { base: c.wood.base, light: c.wood.light, dark: c.wood.dark };
  const radius = Math.min(22, w * 0.13);
  const out = [];
  out.push(p.shape(rrect(x - 12, y + h - 8, w + 24, 20, 9), wood, { c: [x + w / 2, y + h + 2], ow: line, flat: true }));
  const inner = rrect(x + 13, y + 13, w - 26, h - 26, Math.min(12, w * 0.07));
  const clip = p.clip(inner);
  const hills = mix(c.sky.bottom, c.main.mint, 0.5);
  const cx = x + w / 2;
  out.push(`<path d="${rrect(x, y, w, h, radius)}" fill="${c.wood.light}"/>`);
  out.push(`<g clip-path="${clip}">`);
  out.push(`<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${p.linear('sky', 0, 0, 0, 1, [[0, c.sky.top, 1], [1, c.sky.bottom, 1]])}"/>`);
  const sr = Math.min(w, h) * 0.11;
  const sx = x + w * 0.72;
  const sy = y + h * 0.25;
  out.push(p.dot(sx, sy, sr * (soft ? 2.2 : 1.5), soft ? '#FFFFFF' : c.accent.butter, { alpha: soft ? 0.4 : 0.3 }));
  out.push(p.dot(sx, sy, sr, c.accent.butter));
  if (!soft) out.push(p.dot(sx - sr * 0.32, sy - sr * 0.32, sr * 0.28, '#FFFFFF', { alpha: 0.6 }));
  out.push(cloud(x + w * 0.3, y + h * 0.24, w * 0.09, c.sky.cloud));
  out.push(cloud(x + w * 0.52, y + h * 0.46, w * 0.068, c.sky.cloud));
  out.push(`<ellipse cx="${x + w * 0.22}" cy="${y + h * 0.9}" rx="${w * 0.52}" ry="${h * 0.2}" fill="${hills}"/>`);
  out.push(`<ellipse cx="${x + w * 0.9}" cy="${y + h * 0.94}" rx="${w * 0.46}" ry="${h * 0.22}" fill="${mix(hills, c.sky.bottom, 0.35)}"/>`);
  out.push('</g>');
  const barLine = soft ? 1.6 : 3;
  out.push(p.shape(rrect(cx - 5, y + 12, 10, h - 24, 4), bar, { c: [cx, y + h / 2], ow: barLine, flat: true }));
  out.push(p.shape(rrect(x + 12, y + h / 2 - 5, w - 24, 10, 4), bar, { c: [cx, y + h / 2], ow: barLine, flat: true }));
  out.push(`<path d="${inner}" fill="none" stroke="${soft ? mix(c.wood.base, c.ink, 0.3) : c.ink}" stroke-width="${barLine}"/>`);
  out.push(p.line(rrect(x, y, w, h, radius), { ow: line }));
  return out.join('');
}

function shelf(p, s, { x, w, boards }, line) {
  const c = s.palette;
  const soft = s.shading === 'soft';
  const wood = { base: c.wood.base, light: c.wood.light, dark: c.wood.dark };
  const cream = { base: c.main.cream, light: '#FFFFFF', dark: mix(c.main.cream, c.ink, 0.16) };
  const berry = { base: c.accent.berry, light: mix(c.accent.berry, '#FFFFFF', 0.4), dark: mix(c.accent.berry, c.ink, 0.3) };
  const butter = { base: c.accent.butter, light: '#FFF6CC', dark: '#D99A1E' };
  const small = soft ? 1.8 : 3.2;
  const out = [];
  boards.forEach((by, i) => {
    if (i === 0) {
      // 饼干罐
      const jx = x + 46;
      out.push(p.shape(rrect(jx - 30, by - 60, 60, 60, 17), cream, { c: [jx, by - 30], ow: small }));
      out.push(p.dot(jx - 12, by - 30, 5, c.accent.berry, { alpha: 0.75 }));
      out.push(p.dot(jx + 10, by - 20, 4, c.accent.berry, { alpha: 0.75 }));
      out.push(p.dot(jx + 12, by - 42, 3.5, c.accent.berry, { alpha: 0.75 }));
      out.push(p.shape(rrect(jx - 34, by - 74, 68, 18, 9), berry, { c: [jx, by - 65], ow: small }));
      out.push(p.shape(ellipse(jx, by - 78, 8, 6), butter, { c: [jx, by - 78], ow: small }));
      // 蜂蜜罐
      const hx = x + 118;
      out.push(p.shape(rrect(hx - 23, by - 46, 46, 46, 17), butter, { c: [hx, by - 23], ow: small }));
      out.push(p.shape(`M${hx} ${by - 30}C${hx - 9} ${by - 37} ${hx - 12} ${by - 27} ${hx} ${by - 19}C${hx + 12} ${by - 27} ${hx + 9} ${by - 37} ${hx} ${by - 30}Z`, berry, { c: [hx, by - 26], flat: true, outline: false }));
      out.push(p.shape(rrect(hx - 19, by - 56, 38, 13, 6), wood, { c: [hx, by - 50], ow: small, flat: true }));
      // 叠起来的杯子
      const kx = x + 172;
      out.push(p.shape(`M${kx - 19} ${by - 24}H${kx + 19}L${kx + 15} ${by}H${kx - 15}Z`, cream, { c: [kx, by - 12], ow: small, flat: true }));
      out.push(p.line(`M${kx - 17.5} ${by - 17}H${kx + 17.5}`, { ow: small * 0.9, color: c.accent.berry }));
      out.push(p.shape(`M${kx - 16} ${by - 46}H${kx + 16}L${kx + 12.5} ${by - 24}H${kx - 12.5}Z`, cream, { c: [kx, by - 35], ow: small, flat: true }));
      out.push(p.line(`M${kx - 14.6} ${by - 39}H${kx + 14.6}`, { ow: small * 0.9, color: c.accent.berry }));
    } else {
      // 一小盆薄荷
      const px = x + 48;
      const leaf = { base: c.main.mint, light: mix(c.main.mint, '#FFFFFF', 0.5), dark: mix(c.main.mint, c.ink, 0.28) };
      for (const [dx, dy, rot] of [[-22, -66, -38], [20, -70, 36], [-4, -84, -4], [-34, -46, -66], [32, -48, 64]]) {
        out.push(`<g transform="rotate(${rot} ${px + dx} ${by + dy})">`);
        out.push(p.shape(ellipse(px + dx, by + dy, 13, 21), leaf, { c: [px + dx, by + dy], ow: small }));
        out.push('</g>');
      }
      out.push(p.line(`M${px} ${by - 6}Q${px - 2} ${by - 30} ${px - 4} ${by - 60}`, { ow: small * 0.8, color: leaf.dark }));
      out.push(p.shape(`M${px - 24} ${by - 34}H${px + 24}L${px + 17} ${by}H${px - 17}Z`, berry, { c: [px, by - 17], ow: small, flat: true }));
      out.push(p.shape(rrect(px - 27, by - 42, 54, 12, 5), { base: mix(c.accent.berry, '#FFFFFF', 0.22), light: mix(c.accent.berry, '#FFFFFF', 0.5), dark: c.accent.berry }, { c: [px, by - 36], ow: small, flat: true }));
      // 蓝莓罐
      const bx = x + 128;
      out.push(p.shape(rrect(bx - 24, by - 50, 48, 50, 15), { base: mix(c.food.blueberryLight, '#FFFFFF', 0.55), light: '#FFFFFF', dark: c.food.blueberryLight }, { c: [bx, by - 25], ow: small }));
      for (const [dx, dy] of [[-9, -12], [7, -13], [-2, -24], [-11, -30], [10, -31]]) out.push(p.dot(bx + dx, by + dy, 7, c.food.blueberry));
      out.push(p.shape(rrect(bx - 27, by - 60, 54, 14, 7), wood, { c: [bx, by - 53], ow: small, flat: true }));
    }
    out.push(p.shape(rrect(x, by, w, 13, 6), wood, { c: [x + w / 2, by + 6], ow: small, flat: true }));
    for (const bx of [x + 16, x + w - 16]) out.push(p.shape(`M${bx - 7} ${by + 13}H${bx + 7}L${bx} ${by + 30}Z`, wood, { c: [bx, by + 18], ow: small * 0.8, flat: true }));
  });
  return out.join('');
}

function bunting(p, s, W, { y, sag, flag }) {
  const c = s.palette;
  const soft = s.shading === 'soft';
  const colors = [c.main.pink, c.main.mint, c.accent.butter, mix(c.accent.berry, '#FFFFFF', 0.4)];
  const control = y + W * sag;
  const at = (t) => [-10 + (W + 20) * t, (1 - t) * (1 - t) * y + 2 * (1 - t) * t * control + t * t * y];
  const count = Math.max(4, Math.round(W / 78));
  const out = [p.line(`M-10 ${y}Q${W / 2} ${control} ${W + 10} ${y}`, { ow: soft ? 2 : 3, color: c.inkSoft, alpha: 0.75 })];
  for (let i = 1; i < count; i++) {
    const t = i / count;
    const [x, fy] = at(t);
    const [x2, y2] = at(t + 0.01);
    const angle = (Math.atan2(y2 - fy, x2 - x) * 180) / Math.PI;
    const col = colors[i % colors.length];
    const d = `M${x - flag * 0.5} ${fy}L${x + flag * 0.5} ${fy}L${x} ${fy + flag}Z`;
    const body = p.shape(d, { base: col, light: mix(col, '#FFFFFF', 0.45), dark: mix(col, c.ink, 0.24) }, { c: [x, fy + flag * 0.45], ow: soft ? 2 : 3.4, line: soft ? mix(col, c.ink, 0.4) : c.ink });
    out.push(`<g transform="rotate(${angle.toFixed(2)} ${x.toFixed(1)} ${fy.toFixed(1)})">${body}</g>`);
  }
  return out.join('');
}

/** 后景：整张不透明 */
export function drawSceneBack(view, p, s) {
  const L = computeStage(view);
  const { width: W, height: H } = L.size;
  const d = DECOR[view];
  const c = s.palette;
  const soft = s.shading === 'soft';
  const line = soft ? 2.5 : 5;
  const out = [];
  // 墙和竖条
  out.push(`<rect width="${W}" height="${H}" fill="${c.scene.wall}"/>`);
  for (let x = 0; x < W; x += d.stripe * 2) out.push(`<rect x="${x}" y="0" width="${d.stripe}" height="${H}" fill="${c.scene.wallStripe}"/>`);
  // 护墙板
  const railY = L.counterY - d.wainscot;
  out.push(`<rect x="0" y="${railY}" width="${W}" height="${H - railY}" fill="${c.scene.wainscot}"/>`);
  const beads = [];
  for (let x = d.stripe * 0.75; x < W; x += d.stripe * 1.5) beads.push(`M${x} ${railY + 18}V${H}`);
  out.push(`<path d="${beads.join('')}" stroke="${soft ? mix(c.scene.wainscot, c.ink, 0.16) : c.wood.light}" stroke-width="${soft ? 2 : 6}" fill="none"/>`);
  out.push(`<rect x="0" y="${railY - 14}" width="${W}" height="16" fill="${c.wood.light}"/>`);
  out.push(p.line(`M0 ${railY + 2}H${W}`, { ow: line * 0.7 }));
  // 橱窗和置物架
  out.push(windowBox(p, s, d.window, line));
  if (d.shelf) {
    if (d.shelf.scale) {
      out.push(`<g transform="translate(${d.shelf.x} ${d.shelf.y}) scale(${d.shelf.scale})">${shelf(p, s, { x: 0, w: 204, boards: [0] }, line)}</g>`);
    } else out.push(shelf(p, s, d.shelf, line));
  }
  // 吊旗
  out.push(bunting(p, s, W, d.bunting));
  if (soft) out.push(p.texture(W, H));
  return out.join('');
}

/** 前层：柜台。台面上沿以上是透明的 */
export function drawSceneCounter(view, p, s) {
  const L = computeStage(view);
  const { width: W, height: H } = L.size;
  const top = L.counterY;
  const c = s.palette;
  const soft = s.shading === 'soft';
  const line = soft ? 2.5 : 5;
  const wood = { base: c.wood.base, light: c.wood.light, dark: c.wood.dark };
  const trim = { base: c.scene.trim, light: mix(c.scene.trim, '#FFFFFF', 0.5), dark: mix(c.scene.trim, c.ink, 0.22) };
  const out = [];
  // 柜身
  out.push(`<rect x="0" y="${top + 20}" width="${W}" height="${H - top - 20}" fill="${c.scene.panel}"/>`);
  const beads = [];
  const step = soft ? 56 : 84;
  for (let x = step; x < W; x += step) beads.push(`M${x} ${top + 44}V${H}`);
  out.push(`<path d="${beads.join('')}" stroke="${soft ? mix(c.scene.panel, c.ink, 0.14) : c.wood.dark}" stroke-width="${soft ? 2 : 5}" fill="none" stroke-opacity="${soft ? 0.5 : 0.3}"/>`);
  // 台面板下面的一排垂幔
  const r = soft ? 17 : 20;
  for (let x = r; x < W + r; x += r * 2) out.push(p.shape(`M${x - r} ${top + 30}A${r} ${r} 0 0 0 ${x + r} ${top + 30}Z`, trim, { c: [x, top + 38], ow: line * 0.7, flat: true, line: soft ? mix(c.accent.berry, c.ink, 0.35) : c.ink }));
  // 台面板
  const board = rrect(-6, top, W + 12, 32, 9);
  out.push(p.shape(board, { base: soft ? c.wood.light : c.wood.base, light: mix(c.wood.light, '#FFFFFF', 0.45), dark: c.wood.base }, { c: [W / 2, top + 16], flat: true }));
  for (let x = 30; x < W; x += 150) out.push(p.line(`M${x} ${top + 19}Q${x + 50} ${top + 23} ${x + 104} ${top + 19}`, { ow: soft ? 1.4 : 2.2, color: c.wood.dark, alpha: soft ? 0.4 : 0.55 }));
  out.push(`<rect x="0" y="${top + 3}" width="${W}" height="4" fill="${mix(c.wood.light, '#FFFFFF', 0.5)}"/>`);
  out.push(p.line(board, { ow: line }));
  // 食材托盘：格子里是空的
  const first = L.slots[0];
  const last = L.slots[L.slots.length - 1];
  const pad = soft ? 13 : 15;
  const x0 = first.x - pad;
  const y0 = first.y - pad;
  const x1 = last.x + last.width + pad;
  const y1 = last.y + last.height + pad;
  out.push(p.shape(rrect(x0, y0, x1 - x0, y1 - y0, 20), wood, { c: [(x0 + x1) / 2, (y0 + y1) / 2], flat: true, ow: line }));
  const pit = mix(c.wood.dark, c.ink, soft ? 0.2 : 0.3);
  out.push(`<path d="${rrect(x0 + 7, y0 + 7, x1 - x0 - 14, y1 - y0 - 14, 13)}" fill="${pit}"/>`);
  for (const slot of L.slots) {
    const hole = { base: mix(pit, '#000000', 0.22), light: pit, dark: mix(pit, '#000000', 0.3) };
    out.push(p.shape(rrect(slot.x + 2, slot.y + 3, slot.width - 4, slot.height - 5, slot.width * 0.3), hole, { c: [slot.x + slot.width / 2, slot.y + slot.height / 2], flat: true, outline: false }));
    out.push(p.line(`M${slot.x + slot.width * 0.28} ${slot.y + slot.height - 9}Q${slot.x + slot.width / 2} ${slot.y + slot.height - 4} ${slot.x + slot.width * 0.72} ${slot.y + slot.height - 9}`, { ow: soft ? 2 : 3.4, color: mix(pit, '#FFFFFF', 0.22) }));
  }
  // 碗和盘子在台面上的落影（它们本身是单独的图）
  for (const item of [L.bowl, L.plate]) {
    const k = item.size / 200;
    const baseY = item.y - item.size / 2 + (item === L.bowl ? 172 : 156) * k;
    out.push(p.dot(item.x, baseY - 2, item.size * 0.33, c.ink, { ry: item.size * 0.07, alpha: soft ? 0.14 : 0.2 }));
  }
  return out.join('');
}
