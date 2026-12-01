// 翅膀（画在身体后面）和妆容（口红、腮红、眼影）。
import { heart, star, svg } from './render.mjs';

const WING_LEFT = 'M122 170 C96 128 34 124 24 168 C16 206 62 222 108 212 C64 234 40 276 74 292 C102 304 122 264 126 226 Z';
const WING_RIGHT = 'M134 170 C160 128 222 124 232 168 C240 206 194 222 148 212 C192 234 216 276 182 292 C154 304 134 264 130 226 Z';

/** 精灵翅膀：粉色、樱花、蓝色三种，颜色由物品给 */
export function wings({ wings }) {
  const { fill, light, sakura } = wings;
  const defs = sakura
    ? '<defs><linearGradient id="wingSakura" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#FEF08A"/><stop offset="0.5" stop-color="#F9A8D4"/><stop offset="1" stop-color="#C084FC"/></linearGradient></defs>'
    : '';
  const stroke = `fill="${fill}" stroke="#FFFFFF" stroke-width="2.6" stroke-linejoin="round" opacity="0.94"`;
  const glow = sakura ? star(92, 282, 7, '#FEF08A') + star(164, 282, 7, '#FEF08A') + star(128, 226, 5, '#FFFFFF') : '';
  return svg(
    defs +
      `<path d="${WING_LEFT}" ${stroke}/>` +
      `<path d="${WING_RIGHT}" ${stroke}/>` +
      `<circle cx="72" cy="192" r="8" fill="#FFFFFF" opacity="0.6"/><circle cx="184" cy="192" r="8" fill="#FFFFFF" opacity="0.6"/>` +
      `<path d="M112 186 C96 160, 70 150, 50 158" stroke="${light}" stroke-width="5" fill="none" stroke-linecap="round" opacity="0.7"/>` +
      `<path d="M144 186 C160 160, 186 150, 206 158" stroke="${light}" stroke-width="5" fill="none" stroke-linecap="round" opacity="0.7"/>` +
      glow,
  );
}

/** 口红：盖在默认的微笑上面 */
export function lips({ lips }) {
  return svg(
    `<path d="M115 129 Q121 124 128 129 Q135 124 141 129 Q137 141 128 142 Q119 141 115 129 Z" fill="${lips.color}" stroke="#FFFFFF" stroke-width="1.4" stroke-linejoin="round"/>` +
      `<path d="M117 129 Q128 132 139 129" stroke="#9D174D" stroke-width="1" fill="none" opacity="0.55"/>` +
      `<circle cx="122" cy="135" r="2.2" fill="#FFFFFF" opacity="0.5"/>`,
  );
}

/** 腮红：两团淡淡的颜色 */
export function blush({ blush }) {
  return svg(
    `<ellipse cx="84" cy="120" rx="12" ry="6.5" fill="${blush.color}" opacity="0.55"/><ellipse cx="172" cy="120" rx="12" ry="6.5" fill="${blush.color}" opacity="0.55"/>`,
  );
}

/** 眼影：眼皮上的一抹颜色 */
export function eyeshadow({ shadow }) {
  const lid = (cx) => `<path d="M${cx - 14} 97 Q${cx} 82 ${cx + 14} 97 Q${cx} 90 ${cx - 14} 97 Z" fill="${shadow.color}" opacity="0.9"/>`;
  return svg(lid(100) + lid(156));
}
