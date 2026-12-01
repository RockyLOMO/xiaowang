// 鞋子（三条）、头饰（四种）、手持物（两个包、三根魔法棒）。
// 它们都是单独的图层：换一只不会影响别的，也不会重画整个人。
import { bow, flower, heart, star, svg } from './render.mjs';

/** 鞋：穿在脚上（脚在 x≈110 / 146、y≈356）。水晶鞋是半透明的 */
export function shoes({ shoes }) {
  const { fill, glass, stroke, strap } = shoes;
  const shoe = (cx) =>
    `<ellipse cx="${cx}" cy="360" rx="18" ry="10.5" fill="${fill}" stroke="${stroke}" stroke-width="2.2"/>` +
    `<path d="M${cx - 13} 356 Q${cx} 347 ${cx + 13} 356" stroke="${strap}" stroke-width="3.8" fill="none" stroke-linecap="round"/>` +
    `<circle cx="${cx}" cy="353" r="2.4" fill="#FEF08A"/>` +
    (glass ? star(cx - 6, 361, 3.4, '#FFFFFF') + star(cx + 7, 358, 2.4, '#FFFFFF') : '');
  return svg(shoe(110) + shoe(146));
}

/** 黄金小皇冠 */
export function crownGold() {
  return svg(
    `<path d="M104 52 L97 14 L116 30 L128 6 L140 30 L159 14 L152 52 Z" fill="#FBBF24" stroke="#B45309" stroke-width="2.4" stroke-linejoin="round"/>` +
      `<rect x="103" y="46" width="50" height="9" rx="4.5" fill="#F59E0B" stroke="#B45309" stroke-width="1.8"/>` +
      `<circle cx="128" cy="38" r="4" fill="#EC4899" stroke="#FFFFFF" stroke-width="1.2"/>` +
      `<circle cx="112" cy="42" r="2.2" fill="#FFFFFF"/><circle cx="144" cy="42" r="2.2" fill="#FFFFFF"/>`,
  );
}

/** 珍珠皇冠 */
export function crownPearl() {
  return svg(
    `<path d="M106 52 L104 24 L120 32 L128 16 L136 32 L152 24 L150 52 Z" fill="#E9D5FF" stroke="#A855F7" stroke-width="2.4" stroke-linejoin="round"/>` +
      `<rect x="105" y="47" width="46" height="8" rx="4" fill="#D8B4FE" stroke="#A855F7" stroke-width="1.6"/>` +
      [[104, 20], [128, 12], [152, 20]].map(([cx, cy]) => `<circle cx="${cx}" cy="${cy}" r="4.6" fill="#FFFFFF" stroke="#C084FC" stroke-width="1.4"/>`).join('') +
      `<circle cx="128" cy="40" r="3.6" fill="#FFFFFF"/>`,
  );
}

/** 粉色蝴蝶结：别在头的右上角 */
export function crownBow() {
  return svg(bow(170, 44, 14, '#FF6FA8', '#BE185D'));
}

/** 小花环：一圈小花戴在头顶 */
export function crownFlower() {
  const flowers = [
    [74, 58, '#F9A8D4'],
    [92, 44, '#FFFFFF'],
    [112, 36, '#F9A8D4'],
    [128, 33, '#FFFFFF'],
    [146, 36, '#F9A8D4'],
    [164, 44, '#FFFFFF'],
    [182, 58, '#F9A8D4'],
  ]
    .map(([cx, cy, petal]) => flower(cx, cy, 8, petal))
    .join('');
  return svg(`<path d="M70 60 Q128 20 186 60" stroke="#6EE7B7" stroke-width="3.6" fill="none" stroke-linecap="round"/>${flowers}`);
}

/** 爱心小拎包：挂在左手（84,252）下面 */
export function bagHeart() {
  return svg(
    `<path d="M84 254 Q78 262 76 270" stroke="#BE185D" stroke-width="3" fill="none" stroke-linecap="round"/>` +
      heart(77, 280, 18, '#FB7185', '#BE185D', 2) +
      `<circle cx="71" cy="276" r="3" fill="#FFFFFF" opacity="0.7"/>`,
  );
}

/** 星星小包：挂在左手下面 */
export function bagStar() {
  return svg(
    `<path d="M84 254 Q80 262 79 270" stroke="#D97706" stroke-width="3" fill="none" stroke-linecap="round"/>` +
      `<path d="M62 272 C62 264, 96 264, 96 272 L93 294 C90 302, 68 302, 65 294 Z" fill="#FDE047" stroke="#D97706" stroke-width="2.2" stroke-linejoin="round"/>` +
      star(79, 281, 7, '#F59E0B'),
  );
}

/** 魔法棒握在右手（172,252） */
function wand(stick, top) {
  return svg(`<line x1="169" y1="256" x2="194" y2="208" stroke="${stick}" stroke-width="5" stroke-linecap="round"/>${top}`);
}

export function wandStar() {
  return wand('#F472B6', star(198, 202, 17, '#FBBF24') + star(198, 202, 8, '#FEF08A') + star(214, 190, 4, '#FFFFFF') + star(186, 186, 3, '#FFFFFF'));
}

export function wandHeart() {
  return wand('#FB7185', heart(198, 200, 16, '#FB7185', '#FFFFFF', 1.6) + star(186, 186, 3.4, '#FFFFFF'));
}

export function wandRainbow() {
  return wand('#C084FC', star(198, 202, 17, '#C084FC') + star(198, 202, 11, '#60A5FA') + star(198, 202, 5.6, '#FDE047') + star(214, 190, 4, '#FFFFFF'));
}
