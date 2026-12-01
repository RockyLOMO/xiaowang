// 纸娃娃模板共用的外壳：每个部件都画在同一张 256×384 的设计坐标上，输出 1024×1536 的 SVG。
// 这样所有图层左上角对齐、原点在左上角就能严丝合缝地叠起来，和图集裁掉了多少透明边无关。
export const DESIGN_WIDTH = 256;
export const DESIGN_HEIGHT = 384;
export const SVG_WIDTH = 1024;
export const SVG_HEIGHT = 1536;

/** 把一段 SVG 内容包成独立的一张图 */
export function svg(inner) {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${SVG_WIDTH}" height="${SVG_HEIGHT}" viewBox="0 0 ${DESIGN_WIDTH} ${DESIGN_HEIGHT}">${inner}</svg>`;
}

/** 五角星路径 */
export function star(cx, cy, r, fill, opacity = 1) {
  const points = [];
  for (let index = 0; index < 10; index++) {
    const radius = index % 2 === 0 ? r : r * 0.45;
    const angle = -Math.PI / 2 + (index * Math.PI) / 5;
    points.push(`${(cx + Math.cos(angle) * radius).toFixed(2)} ${(cy + Math.sin(angle) * radius).toFixed(2)}`);
  }
  return `<path d="M${points.join(' L')} Z" fill="${fill}" opacity="${opacity}"/>`;
}

/** 爱心路径 */
export function heart(cx, cy, r, fill, stroke = '', width = 0) {
  return `<path d="M${cx} ${cy + r} C${cx - r} ${cy}, ${cx - r * 0.9} ${cy - r}, ${cx - r * 0.4} ${cy - r} C${cx - r * 0.1} ${cy - r}, ${cx} ${cy - r * 0.5}, ${cx} ${cy - r * 0.4} C${cx} ${cy - r * 0.5}, ${cx + r * 0.1} ${cy - r}, ${cx + r * 0.4} ${cy - r} C${cx + r * 0.9} ${cy - r}, ${cx + r} ${cy}, ${cx} ${cy + r} Z" fill="${fill}"${stroke ? ` stroke="${stroke}" stroke-width="${width}"` : ''}/>`;
}

/** 小蝴蝶结 */
export function bow(cx, cy, size, fill, stroke) {
  return `<path d="M${cx} ${cy} C${cx - size * 1.5} ${cy - size}, ${cx - size * 1.7} ${cy + size}, ${cx - size * 0.7} ${cy + size * 0.6} Z" fill="${fill}" stroke="${stroke}" stroke-width="1.6"/>
  <path d="M${cx} ${cy} C${cx + size * 1.5} ${cy - size}, ${cx + size * 1.7} ${cy + size}, ${cx + size * 0.7} ${cy + size * 0.6} Z" fill="${fill}" stroke="${stroke}" stroke-width="1.6"/>
  <circle cx="${cx}" cy="${cy}" r="${size * 0.45}" fill="#FDE047" stroke="${stroke}" stroke-width="1.2"/>`;
}

/** 小花：一圈花瓣加花心 */
export function flower(cx, cy, r, petal, center = '#FDE047') {
  const petals = [0, 72, 144, 216, 288]
    .map((deg) => `<circle cx="${(cx + r * 0.8 * Math.cos((deg * Math.PI) / 180)).toFixed(2)}" cy="${(cy + r * 0.8 * Math.sin((deg * Math.PI) / 180)).toFixed(2)}" r="${(r * 0.62).toFixed(2)}" fill="${petal}"/>`)
    .join('');
  return `${petals}<circle cx="${cx}" cy="${cy}" r="${(r * 0.5).toFixed(2)}" fill="${center}"/>`;
}
