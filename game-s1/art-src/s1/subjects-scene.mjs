// 甜品店场景里「不能点」的东西：橱窗、置物架，以及可以平铺 / 拉伸的底纹（墙、护墙板、台面板、垂幔、柜身、食材格）。
//
// 和 E1 小样不一样的地方：E1 是给三个固定视口各画一整张背景；这里改成「单独的装饰图 + 能平铺的小块」，
// 由页面按实际的宽高自己摆（桌面、平板、手机、窗口拉大缩小都用同一套图）。橱窗和置物架的画法迁自
// prototypes/art-src/working/scene-background.mjs（E1 小样）。
import { ellipse, rrect, mix } from './svgkit.mjs';

const cloud = (cx, cy, r, color) => `<g fill="${color}"><circle cx="${cx - r * 0.9}" cy="${cy + r * 0.3}" r="${r * 0.72}"/><circle cx="${cx + r * 0.9}" cy="${cy + r * 0.38}" r="${r * 0.62}"/><circle cx="${cx}" cy="${cy}" r="${r}"/><rect x="${cx - r * 1.3}" y="${cy + r * 0.2}" width="${r * 2.6}" height="${r * 0.85}" rx="${r * 0.4}"/></g>`;

/** 橱窗：木框、天上的云和太阳、远处的薄荷色小山、窗台。画布 260×340 */
function windowBox(p, s) {
  const c = s.palette;
  const x = 12;
  const y = 4;
  const w = 236;
  const h = 314;
  const line = 2.5;
  const wood = { base: c.wood.light, light: mix(c.wood.light, '#FFFFFF', 0.5), dark: c.wood.base };
  const bar = { base: c.wood.base, light: c.wood.light, dark: c.wood.dark };
  const out = [];
  // 窗台
  out.push(p.shape(rrect(x - 12, y + h - 8, w + 24, 20, 9), wood, { c: [x + w / 2, y + h + 2], ow: line, flat: true }));
  const inner = rrect(x + 13, y + 13, w - 26, h - 26, 12);
  const clip = p.clip(inner);
  const hills = mix(c.sky.bottom, c.main.mint, 0.5);
  const cx = x + w / 2;
  out.push(`<path d="${rrect(x, y, w, h, 22)}" fill="${c.wood.light}"/>`);
  out.push(`<g clip-path="${clip}">`);
  out.push(`<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${p.linear('sky', 0, 0, 0, 1, [[0, c.sky.top, 1], [1, c.sky.bottom, 1]])}"/>`);
  const sr = Math.min(w, h) * 0.11;
  const sx = x + w * 0.72;
  const sy = y + h * 0.2;
  out.push(p.dot(sx, sy, sr * 2.2, '#FFFFFF', { alpha: 0.4 }));
  out.push(p.dot(sx, sy, sr, c.accent.butter));
  out.push(cloud(x + w * 0.3, y + h * 0.2, w * 0.09, c.sky.cloud));
  out.push(cloud(x + w * 0.56, y + h * 0.4, w * 0.068, c.sky.cloud));
  out.push(cloud(x + w * 0.24, y + h * 0.56, w * 0.05, c.sky.cloud));
  out.push(`<ellipse cx="${x + w * 0.22}" cy="${y + h * 0.9}" rx="${w * 0.52}" ry="${h * 0.2}" fill="${hills}"/>`);
  out.push(`<ellipse cx="${x + w * 0.9}" cy="${y + h * 0.94}" rx="${w * 0.46}" ry="${h * 0.22}" fill="${mix(hills, c.sky.bottom, 0.35)}"/>`);
  out.push('</g>');
  // 窗棂
  out.push(p.shape(rrect(cx - 5, y + 12, 10, h - 24, 4), bar, { c: [cx, y + h / 2], ow: 1.6, flat: true }));
  out.push(p.shape(rrect(x + 12, y + h / 2 - 5, w - 24, 10, 4), bar, { c: [cx, y + h / 2], ow: 1.6, flat: true }));
  out.push(`<path d="${inner}" fill="none" stroke="${mix(c.wood.base, c.ink, 0.3)}" stroke-width="1.6"/>`);
  out.push(p.line(rrect(x, y, w, h, 22), { ow: line }));
  return out.join('');
}

/** 置物架：两层木板，上面放着饼干罐、蜂蜜罐、杯子、一盆薄荷和一罐蓝莓。画布 204×216 */
function shelf(p, s) {
  const c = s.palette;
  const x = 0;
  const w = 204;
  const boards = [96, 184];
  const small = 1.8;
  const wood = { base: c.wood.base, light: c.wood.light, dark: c.wood.dark };
  const cream = { base: c.main.cream, light: '#FFFFFF', dark: mix(c.main.cream, c.ink, 0.16) };
  const berry = { base: c.accent.berry, light: mix(c.accent.berry, '#FFFFFF', 0.4), dark: mix(c.accent.berry, c.ink, 0.3) };
  const butter = { base: c.accent.butter, light: '#FFF6CC', dark: '#D99A1E' };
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

// ───────────────────── 能平铺 / 拉伸的小块 ─────────────────────

/** 墙：左边一半是竖条。按 128×128 平铺，页面用 background-size 调竖条的宽窄 */
function wallTile(p, s) {
  const c = s.palette.scene;
  return `<rect width="128" height="128" fill="${c.wall}"/><rect width="64" height="128" fill="${c.wallStripe}"/>` + p.texture(128, 128);
}

/** 护墙板：奶白色，每隔一格一道竖线。按 96×高 平铺 */
function beadboardTile(p, s) {
  const c = s.palette;
  return `<rect width="96" height="96" fill="${c.scene.wainscot}"/><path d="M0.5 0V96" stroke="${mix(c.scene.wainscot, c.ink, 0.16)}" stroke-width="2"/>` + p.texture(96, 96);
}

/** 护墙板上面的木条。按 64×18 平铺 */
function railTile(p, s) {
  const c = s.palette;
  return p.shape(rrect(-4, 1, 72, 16, 7), { base: c.wood.light, light: mix(c.wood.light, '#FFFFFF', 0.5), dark: c.wood.base }, { c: [32, 9], flat: true, ow: 2 });
}

/** 柜台台面板：奶白的木头，一道浅色的木纹。按 150×36 平铺 */
function counterTile(p, s) {
  const c = s.palette;
  const out = [];
  out.push(p.shape(rrect(-10, -3, 170, 42, 12), { base: c.wood.light, light: mix(c.wood.light, '#FFFFFF', 0.45), dark: c.wood.base }, { c: [75, 16], flat: true }));
  out.push(p.line('M30 19Q80 23 134 19', { ow: 1.4, color: c.wood.dark, alpha: 0.4 }));
  out.push(`<rect x="0" y="3" width="150" height="4" fill="${mix(c.wood.light, '#FFFFFF', 0.5)}"/>`);
  out.push(p.line('M0 0.5H150', { ow: 2.5 }));
  out.push(p.line('M0 35.5H150', { ow: 2.5 }));
  return out.join('');
}

/** 台面板下面的一排垂幔（一个弧）。按 34×22 平铺 */
function valanceTile(p, s) {
  const c = s.palette;
  const trim = { base: c.scene.trim, light: mix(c.scene.trim, '#FFFFFF', 0.5), dark: mix(c.scene.trim, c.ink, 0.22) };
  return `<rect width="34" height="3" fill="${c.scene.trim}"/>` + p.shape('M0 2A17 17 0 0 0 34 2Z', trim, { c: [17, 10], ow: 1.8, flat: true, line: mix(c.accent.berry, c.ink, 0.35) });
}

/** 柜身：奶白的木板，每隔一格一道竖线。按 56×高 平铺 */
function panelTile(p, s) {
  const c = s.palette;
  return `<rect width="56" height="56" fill="${c.scene.panel}"/><path d="M1 0V56" stroke="${mix(c.scene.panel, c.ink, 0.14)}" stroke-width="2" stroke-opacity="0.5"/>` + p.texture(56, 56);
}

/** 食材格：木托盘里的一个圆口。四角固定、中间拉伸（border-image） */
function pitTile(p, s) {
  const c = s.palette;
  const pit = mix(c.wood.dark, c.ink, 0.2);
  const out = [];
  out.push(p.shape(rrect(0, 0, 72, 72, 20), { base: c.wood.base, light: c.wood.light, dark: c.wood.dark }, { c: [36, 36], flat: true }));
  out.push(`<path d="${rrect(6, 6, 60, 60, 15)}" fill="${pit}"/>`);
  const hole = { base: mix(pit, '#000000', 0.22), light: pit, dark: mix(pit, '#000000', 0.3) };
  out.push(p.shape(rrect(9, 10, 54, 53, 16), hole, { c: [36, 36], flat: true, outline: false }));
  out.push(p.line('M20 60Q36 66 52 60', { ow: 2, color: mix(pit, '#FFFFFF', 0.22) }));
  return out.join('');
}

// ───────────────────── 清单 ─────────────────────

/** 独立的装饰图（PNG，透明） */
export const DECOR = {
  window: { label: '橱窗', canvas: [260, 340], anchor: [0.5, 1], purpose: '墙上的橱窗', draw: windowBox },
  shelf: { label: '置物架', canvas: [204, 216], anchor: [0.5, 1], purpose: '墙上的置物架', draw: shelf },
};

/**
 * 能平铺或拉伸的小块。
 * repeat：background-repeat 的方向；slice：border-image 四边固定的像素（逻辑像素）；tile：平铺周期（逻辑像素）
 */
export const TILES = {
  wall: { label: '墙', canvas: [128, 128], repeat: 'repeat', tile: [128, 128], purpose: '带竖条和纸纹的墙', draw: wallTile },
  beadboard: { label: '护墙板', canvas: [96, 96], repeat: 'repeat', tile: [96, 96], purpose: '护墙板', draw: beadboardTile },
  rail: { label: '护墙板木条', canvas: [64, 18], repeat: 'repeat-x', tile: [64, 18], purpose: '护墙板顶上的木条', draw: railTile },
  counter: { label: '柜台台面板', canvas: [150, 36], repeat: 'repeat-x', tile: [150, 36], purpose: '柜台台面', draw: counterTile },
  valance: { label: '垂幔', canvas: [34, 22], repeat: 'repeat-x', tile: [34, 22], purpose: '台面板下面的垂幔', draw: valanceTile },
  panel: { label: '柜身', canvas: [56, 56], repeat: 'repeat', tile: [56, 56], purpose: '柜台柜身', draw: panelTile },
  pit: { label: '食材格', canvas: [72, 72], repeat: 'slice', slice: 20, purpose: '食材托盘里的一个格', draw: pitTile },
};
