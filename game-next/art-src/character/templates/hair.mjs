// 发型：六种发型，每种分「后发」（画在头和身体后面）和「前发」（刘海，画在脸上面）两帧。
// 颜色由发色物品给（color 主色、shade 线稿），所以是 6 × 6 × 2 = 72 帧。
// 头是圆心 (128,96)、半径 66 的圆：头顶 y≈30，两侧 x≈62 / 194。
import { svg } from './render.mjs';

const CAP_TWIN = 'M66 96 C62 36 194 36 190 96 C190 128 182 150 172 162 L84 162 C76 150 66 128 66 96 Z';
const BOB = 'M62 96 C58 142 64 172 84 180 C110 190 146 190 172 180 C192 172 198 142 194 96 C190 30 66 30 62 96 Z';

function shape(d, hair, width = 2.6) {
  return `<path d="${d}" fill="${hair.color}" stroke="${hair.shade}" stroke-width="${width}" stroke-linejoin="round"/>`;
}

const circle = (cx, cy, r, hair) => `<circle cx="${cx}" cy="${cy}" r="${r}" fill="${hair.color}" stroke="${hair.shade}" stroke-width="2.4"/>`;

/** 后发：大块的头发放到头后面，往下垂到肩膀、腰 */
export function back({ hair, style }) {
  const shine = `<path d="M78 72 C82 52 98 40 116 36" stroke="rgba(255,255,255,0.5)" stroke-width="5" fill="none" stroke-linecap="round"/>`;
  switch (style) {
    case 'twin':
      return svg(
        shape('M62 110 C44 140 42 200 54 240 C64 252 78 248 82 236 C72 200 70 158 78 122 Z', hair) +
          shape('M194 110 C212 140 214 200 202 240 C192 252 178 248 174 236 C184 200 186 158 178 122 Z', hair) +
          shape(CAP_TWIN, hair) +
          shine,
      );
    case 'bob':
      return svg(shape(BOB, hair) + shine);
    case 'buns':
      return svg(circle(68, 44, 24, hair) + circle(188, 44, 24, hair) + shape(BOB, hair) + shine);
    case 'curly':
      return svg(
        shape(BOB, hair) +
          [[66, 170], [82, 186], [104, 194], [128, 197], [152, 194], [174, 186], [190, 170]].map(([cx, cy]) => circle(cx, cy, 14, hair)).join('') +
          shine,
      );
    case 'pony':
      return svg(
        shape('M186 62 C228 48 250 92 238 148 C230 186 214 210 200 212 C214 164 210 112 176 84 Z', hair) +
          circle(190, 66, 7, { color: '#FF85B8', shade: '#FFFFFF' }) +
          shape(CAP_TWIN, hair) +
          shine,
      );
    default:
      // long：长发垂到腰
      return svg(shape('M64 94 C60 150 58 206 52 246 C84 264 172 264 204 246 C198 206 196 150 192 94 C190 30 66 30 64 94 Z', hair) + shine);
  }
}

/** 前发：刘海盖住额头和头顶，画在脸的上面 */
export function front({ hair, style }) {
  const cap = (edge) => shape(`M62 102 C56 26 200 26 194 102 ${edge}`, hair, 2.4);
  const shine =
    `<path d="M86 58 Q108 44 130 48" stroke="rgba(255,255,255,0.6)" stroke-width="5" fill="none" stroke-linecap="round"/>` +
    `<path d="M156 54 Q168 58 176 66" stroke="rgba(255,255,255,0.5)" stroke-width="3.6" fill="none" stroke-linecap="round"/>`;
  const ribbon = (cx) => `<circle cx="${cx}" cy="86" r="9.5" fill="#FF85B8" stroke="#FFFFFF" stroke-width="2.2"/>`;
  switch (style) {
    case 'twin':
      return svg(
        cap('C192 84 186 78 178 84 C170 76 160 74 152 82 C144 72 128 70 120 78 C110 70 98 72 92 82 C82 74 72 80 68 92 C64 90 62 96 62 102 Z') + ribbon(60) + ribbon(196) + shine,
      );
    case 'bob':
      return svg(
        cap('C192 80 184 74 174 80 C164 68 150 66 140 76 C132 64 116 64 108 76 C98 66 84 70 78 82 C70 78 64 88 62 102 Z') +
          shape('M62 96 C56 128 58 158 68 176 C78 172 80 146 76 118 Z', hair, 2.2) +
          shape('M194 96 C200 128 198 158 188 176 C178 172 176 146 180 118 Z', hair, 2.2) +
          shine,
      );
    case 'buns':
      return svg(cap('C190 68 164 48 128 48 C92 48 66 68 62 102 Z') + shine);
    case 'pony':
      return svg(cap('C188 72 160 56 124 62 C96 66 72 82 62 102 Z') + shine);
    case 'curly':
      return svg(
        cap('C190 88 182 82 172 88 Z') +
          [[68, 92], [86, 80], [106, 74], [128, 72], [150, 74], [170, 80], [188, 92]].map(([cx, cy]) => circle(cx, cy, 13, hair)).join('') +
          shine,
      );
    default:
      // long：波浪刘海，两缕长发垂在脸侧
      return svg(
        cap('C190 86 184 80 176 86 C170 72 160 68 152 80 C146 66 132 64 124 76 C116 64 102 66 96 80 C88 70 78 76 74 88 C68 82 64 90 62 102 Z') +
          shape('M62 98 C56 132 56 164 64 186 C72 180 76 152 74 122 Z', hair, 2.2) +
          shape('M194 98 C200 132 200 164 192 186 C184 180 180 152 182 122 Z', hair, 2.2) +
          shine,
      );
  }
}
