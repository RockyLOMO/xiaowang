// 裙子：泡泡袖 + 上衣 + 裙身，颜色和花边由物品数据给（items.json 里 12 条裙子的 color / accent / trim / gradient）。
// 一套形状配不同的颜色和花边，不用每条裙子单独画一张图。
import { bow, heart, star, svg } from './render.mjs';

const SKIRT = 'M104 164 L152 164 C154 186 152 208 150 224 C168 246 184 266 194 284 C150 300 106 300 62 284 C72 266 88 246 106 224 C104 208 102 186 104 164 Z';

/** 裙摆上的花边，按物品的 trim 选一种 */
function trim(kind, accent) {
  switch (kind) {
    case 'starry':
      return star(128, 250, 8, '#FEF08A') + star(106, 266, 5.5, '#FFFFFF') + star(152, 270, 5, '#FEF08A') + star(128, 284, 6, '#FFFFFF');
    case 'ruffle':
      return `<path d="M70 276 Q82 268 92 278 Q104 268 114 278 Q128 268 142 278 Q154 268 164 278 Q176 268 186 276" fill="none" stroke="${accent}" stroke-width="4" stroke-linecap="round"/>`;
    case 'lace':
      return [76, 88, 100, 112, 128, 144, 156, 168, 180]
        .map((x) => `<circle cx="${x}" cy="${(292 - Math.abs(x - 128) * 0.16).toFixed(1)}" r="3.4" fill="#FFFFFF"/>`)
        .join('');
    case 'polka':
      return [
        [112, 246],
        [146, 250],
        [128, 266],
        [100, 266],
        [158, 268],
        [112, 282],
        [148, 282],
      ]
        .map(([x, y]) => `<circle cx="${x}" cy="${y}" r="4.6" fill="#FFFFFF" opacity="0.9"/>`)
        .join('');
    case 'bows':
      return bow(112, 252, 5, '#FFFFFF', accent) + bow(146, 268, 4.4, '#FFFFFF', accent);
    case 'hearts':
      return heart(112, 250, 5, '#FFFFFF') + heart(146, 262, 4.4, '#FECDD3') + heart(126, 280, 4.2, '#FFFFFF');
    default:
      return '';
  }
}

export function dress({ dress }) {
  const { accent, fill, trim: kind } = dress;
  const gradient = fill.startsWith('url')
    ? '<defs><linearGradient id="aurora" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#FF7EB6"/><stop offset="0.5" stop-color="#C084FC"/><stop offset="1" stop-color="#38BDF8"/></linearGradient></defs>'
    : '';
  const sleeve = (cx) => `<ellipse cx="${cx}" cy="182" rx="17" ry="16" fill="${fill}" stroke="#FFFFFF" stroke-width="2.2"/>`;
  return svg(
    gradient +
      sleeve(98) +
      sleeve(158) +
      `<path d="${SKIRT}" fill="${fill}" stroke="#FFFFFF" stroke-width="2.4" stroke-linejoin="round"/>` +
      // 白色的小圆领和腰带
      `<path d="M110 164 Q128 176 146 164 Q128 170 110 164 Z" fill="#FFFFFF"/>` +
      `<path d="M106 222 L150 222 L151 230 L105 230 Z" fill="${accent}"/>` +
      `<defs><clipPath id="skirt"><path d="${SKIRT}"/></clipPath></defs>` +
      `<g clip-path="url(#skirt)">${trim(kind, accent)}</g>`,
  );
}
