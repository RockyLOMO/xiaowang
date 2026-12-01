// 身体：背面那层（腿 + 衬裙）和前面那层（脖子、手臂、头）。
// 肤色四套：base 主色、leg 腿、light 高光、stroke 线稿。
import { svg } from './render.mjs';

const OUTLINE = 2.4;

/** 影子：脚下的椭圆，不随造型变化 */
export function shadow() {
  return svg('<ellipse cx="128" cy="371" rx="74" ry="9" fill="#7A5A8C" opacity="0.18"/>');
}

/** 腿和衬裙。衬裙一直穿着，所以就算裙子图层没画出来，角色也不是光着的 */
export function back({ skin }) {
  const leg = (x0, x1) =>
    `<path d="M${x0} 246 L${x1} 354" stroke="${skin.stroke}" stroke-width="20.5" stroke-linecap="round" fill="none"/>` +
    `<path d="M${x0} 246 L${x1} 354" stroke="${skin.leg}" stroke-width="16" stroke-linecap="round" fill="none"/>`;
  return svg(
    leg(114, 111) +
      leg(142, 145) +
      // 膝盖上的小高光
      `<ellipse cx="110" cy="312" rx="4.5" ry="7" fill="${skin.light}" opacity="0.7"/><ellipse cx="146" cy="312" rx="4.5" ry="7" fill="${skin.light}" opacity="0.7"/>` +
      // 衬裙：从肩到臀
      `<path d="M101 162 C99 188 100 214 103 238 C105 254 151 254 153 238 C156 214 157 188 155 162 Z" fill="#FFFFFF" stroke="${skin.stroke}" stroke-width="${OUTLINE}" stroke-linejoin="round"/>` +
      `<path d="M106 244 Q128 252 150 244" stroke="#FBCFE8" stroke-width="2" fill="none" stroke-linecap="round"/>`,
  );
}

/** 脖子、手臂、手、头和耳朵。五官（眼睛、嘴）是单独的帧，画在头的上面 */
export function front({ skin }) {
  const arm = (d) =>
    `<path d="${d}" stroke="${skin.stroke}" stroke-width="20" stroke-linecap="round" fill="none"/>` +
    `<path d="${d}" stroke="${skin.base}" stroke-width="15.6" stroke-linecap="round" fill="none"/>`;
  const hand = (cx) => `<circle cx="${cx}" cy="252" r="10.5" fill="${skin.base}" stroke="${skin.stroke}" stroke-width="2.2"/>`;
  const ear = (cx) => `<circle cx="${cx}" cy="102" r="10" fill="${skin.base}" stroke="${skin.stroke}" stroke-width="${OUTLINE}"/>`;
  return svg(
    // 脖子
    `<path d="M117 150 L139 150 L139 172 Q128 180 117 172 Z" fill="${skin.base}" stroke="${skin.stroke}" stroke-width="2"/>` +
      // 手臂从肩上垂下来，手在腰旁边
      arm('M104 176 C92 198 86 224 84 248') +
      arm('M152 176 C164 198 170 224 172 248') +
      hand(84) +
      hand(172) +
      ear(63) +
      ear(193) +
      // 头：大大的圆脸
      `<circle cx="128" cy="96" r="66" fill="${skin.base}" stroke="${skin.stroke}" stroke-width="2.6"/>` +
      `<ellipse cx="128" cy="124" rx="36" ry="22" fill="${skin.light}" opacity="0.45"/>` +
      // 眉毛
      `<path d="M88 82 Q100 76 112 82" stroke="#6B4A3F" stroke-width="2.6" fill="none" stroke-linecap="round"/>` +
      `<path d="M144 82 Q156 76 168 82" stroke="#6B4A3F" stroke-width="2.6" fill="none" stroke-linecap="round"/>` +
      // 鼻子：一个小点
      `<circle cx="128" cy="118" r="2.2" fill="${skin.stroke}"/>`,
  );
}
