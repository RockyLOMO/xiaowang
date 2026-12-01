// 脸上的表情帧：睁眼（四种眼睛颜色）、闭眼（眨眼用）、默认的微笑。
import { svg } from './render.mjs';

const LASH = '#3B1F33';

/** 睁开的眼睛：白眼球、虹膜、瞳孔、高光，上面一条眼线 */
export function open({ iris }) {
  const eye = (cx) =>
    `<ellipse cx="${cx}" cy="104" rx="12.5" ry="15" fill="#FFFFFF" stroke="${LASH}" stroke-width="1.6"/>` +
    `<circle cx="${cx}" cy="106" r="9.4" fill="${iris.mid}"/>` +
    `<circle cx="${cx}" cy="110" r="5.6" fill="${iris.light}"/>` +
    `<circle cx="${cx}" cy="106" r="4.9" fill="${iris.dark}"/>` +
    `<circle cx="${cx - 3.6}" cy="99.5" r="3" fill="#FFFFFF"/>` +
    `<circle cx="${cx + 3.4}" cy="111" r="1.5" fill="#FFFFFF" opacity="0.8"/>` +
    `<path d="M${cx - 12} 99 Q${cx} 86 ${cx + 12} 99" stroke="${LASH}" stroke-width="3" fill="none" stroke-linecap="round"/>`;
  return svg(
    eye(100) +
      eye(156) +
      `<path d="M88 99 L83.5 94.5" stroke="${LASH}" stroke-width="2" stroke-linecap="round"/>` +
      `<path d="M168 99 L172.5 94.5" stroke="${LASH}" stroke-width="2" stroke-linecap="round"/>`,
  );
}

/** 闭眼：两条弯弯的线。眨眼时换上这一帧 */
export function closed() {
  const line = (cx) => `<path d="M${cx - 11} 105 Q${cx} 114 ${cx + 11} 105" stroke="${LASH}" stroke-width="3" fill="none" stroke-linecap="round"/>`;
  return svg(line(100) + line(156));
}

/** 默认的微笑。戴了口红图层时它会被盖住 */
export function mouth() {
  return svg('<path d="M118 130 Q128 140 138 130" stroke="#C2557A" stroke-width="2.8" fill="none" stroke-linecap="round"/>');
}
