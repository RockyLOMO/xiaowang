/**
 * 分层角色渲染器。沿用原型的 320×400 坐标系：
 * 脚底 y≈382、眼睛 y≈148、头顶 y≈70、手 (96,268) / (224,268)。
 * 层叠顺序固定：背部装饰 → 后发 → 身体与服装 → 面部妆容 → 前发 → 头饰 → 手持物。
 * 每次渲染的 defs id 都带实例前缀，多个角色同页不会冲突。
 */
import type { Content } from '../core/content';
import type { Expression, ItemDef, Look, Pose, Species } from '../core/types';
import { normalizeOutfit } from '../core/default';
import { NEW_BANGS, newBagSVG, newCrownSVG, newDressSVG, newHairBack, newShoeSVG, newWandHead, newWingsSVG } from './wardrobe';

export interface CharacterRenderOptions {
  expression?: Expression;
  pose?: Pose;
  species?: Species;
  /** 关闭眨眼动画（照片、缩略图） */
  still?: boolean;
  className?: string;
  label?: string;
  shadow?: boolean;
}

const SKINS: Record<string, { base: string; leg: string; light: string; dark: string; stroke: string }> = {
  peach: { base: '#FFE2CE', leg: '#FFE6D5', light: '#FFF2E6', dark: '#FFE0CC', stroke: '#F5C2A8' },
  cream: { base: '#FFF0E2', leg: '#FFF3E8', light: '#FFF9F2', dark: '#FFE9D6', stroke: '#F8D6C0' },
  honey: { base: '#F5CFAE', leg: '#F6D6B8', light: '#FBE3CB', dark: '#EDBF99', stroke: '#D9A077' },
  cocoa: { base: '#B97B56', leg: '#BE835E', light: '#D19A74', dark: '#A96A46', stroke: '#8A5234' },
};

const IRIS: Record<string, [string, string, string]> = {
  violet: ['#4C1D95', '#9333EA', '#F472B6'],
  brown: ['#3B2110', '#8B5A2B', '#D9A066'],
  blue: ['#1E3A8A', '#2563EB', '#7DD3FC'],
  green: ['#064E3B', '#059669', '#6EE7B7'],
};

let uidCounter = 0;

function star(cx: number, cy: number, r: number, fill: string, opacity = 1): string {
  const s = r * 0.42;
  return `<path d="M${cx} ${cy - r} L${cx + s} ${cy - s} L${cx + r} ${cy} L${cx + s} ${cy + s} L${cx} ${cy + r} L${cx - s} ${cy + s} L${cx - r} ${cy} L${cx - s} ${cy - s} Z" fill="${fill}" opacity="${opacity}"/>`;
}

function heart(cx: number, cy: number, r: number, fill: string, opacity = 1): string {
  return `<path d="M${cx} ${cy + r} C${cx - r * 0.9} ${cy + r * 0.2}, ${cx - r} ${cy - r * 0.7}, ${cx - r * 0.45} ${cy - r * 0.75} C${cx - r * 0.1} ${cy - r * 0.8}, ${cx} ${cy - r * 0.4}, ${cx} ${cy - r * 0.35} C${cx} ${cy - r * 0.4}, ${cx + r * 0.1} ${cy - r * 0.8}, ${cx + r * 0.45} ${cy - r * 0.75} C${cx + r} ${cy - r * 0.7}, ${cx + r * 0.9} ${cy + r * 0.2}, ${cx} ${cy + r} Z" fill="${fill}" opacity="${opacity}"/>`;
}

/** 头发上的柔光：顶部一圈白色高光往下淡出，发梢带一点阴影，像水彩晕染出来的层次。盖在头发形状的上面 */
function hairSheen(d: string, uid: string): string {
  return `<path d="${d}" fill="url(#hairSheen_${uid})"/>`;
}

function backHair(style: string, color: string, shade: string): string {
  const extra = newHairBack(style, color, shade);
  if (extra) return `<g class="layer-back-hair">${extra}</g>`;
  switch (style) {
    case 'twin':
      return `<g class="layer-back-hair">
        <path d="M104 128 C68 135, 52 195, 66 252 C74 282, 100 288, 108 265 C102 238, 108 188, 114 152 Z" fill="${color}" stroke="${shade}" stroke-width="2.6"/>
        <path d="M216 128 C252 135, 268 195, 254 252 C246 282, 220 288, 212 265 C218 238, 212 188, 206 152 Z" fill="${color}" stroke="${shade}" stroke-width="2.6"/>
        <circle cx="102" cy="134" r="10" fill="#FF85B8" stroke="#fff" stroke-width="2"/>
        <circle cx="218" cy="134" r="10" fill="#FF85B8" stroke="#fff" stroke-width="2"/>
        <ellipse cx="160" cy="132" rx="64" ry="60" fill="${color}" stroke="${shade}" stroke-width="2.5"/>
      </g>`;
    case 'bob':
      return `<g class="layer-back-hair">
        <path d="M98 124 C88 160, 90 190, 104 206 C120 216, 200 216, 216 206 C230 190, 232 160, 222 124 C212 78, 108 78, 98 124 Z" fill="${color}" stroke="${shade}" stroke-width="2.6"/>
      </g>`;
    case 'buns':
      return `<g class="layer-back-hair">
        <circle cx="104" cy="82" r="21" fill="${color}" stroke="${shade}" stroke-width="2.5"/>
        <circle cx="216" cy="82" r="21" fill="${color}" stroke="${shade}" stroke-width="2.5"/>
        <path d="M92 90 Q104 76 116 90" fill="none" stroke="rgba(255,255,255,0.6)" stroke-width="3.5" stroke-linecap="round"/>
        <path d="M204 90 Q216 76 228 90" fill="none" stroke="rgba(255,255,255,0.6)" stroke-width="3.5" stroke-linecap="round"/>
        <ellipse cx="160" cy="132" rx="64" ry="60" fill="${color}" stroke="${shade}" stroke-width="2.5"/>
      </g>`;
    case 'curly':
      return `<g class="layer-back-hair">
        <path d="M96 126 C84 180, 86 226, 98 258 C120 274, 200 274, 222 258 C234 226, 236 180, 224 126 C214 78, 106 78, 96 126 Z" fill="${color}" stroke="${shade}" stroke-width="2.6"/>
        ${[
          [100, 268],
          [124, 284],
          [150, 290],
          [176, 288],
          [202, 278],
          [222, 258],
          [86, 236],
          [234, 232],
        ]
          .map(([x, y], i) => `<circle cx="${x}" cy="${y}" r="${15 - (i % 2)}" fill="${color}" stroke="${shade}" stroke-width="2.4"/>`)
          .join('')}
      </g>`;
    case 'pony':
      return `<g class="layer-back-hair">
        <path d="M212 108 C252 92, 276 128, 266 182 C260 214, 244 240, 230 240 C242 198, 240 150, 208 128 Z" fill="${color}" stroke="${shade}" stroke-width="2.6"/>
        <circle cx="222" cy="112" r="7" fill="#FF85B8" stroke="#fff" stroke-width="2"/>
        <ellipse cx="160" cy="132" rx="64" ry="60" fill="${color}" stroke="${shade}" stroke-width="2.5"/>
      </g>`;
    default:
      return `<g class="layer-back-hair">
        <path d="M96 126 C84 185, 86 246, 100 284 C122 298, 198 298, 220 284 C234 246, 236 185, 224 126 C214 78, 106 78, 96 126 Z" fill="${color}" stroke="${shade}" stroke-width="2.6"/>
      </g>`;
  }
}

function frontHair(style: string, color: string, shade: string, uid: string): string {
  const base = (d: string) => `<g class="layer-front-hair">
        <path d="${d}" fill="${color}" stroke="${shade}" stroke-width="2.4" stroke-linejoin="round"/>
        ${hairSheen(d, uid)}
        <path d="M126 92 Q146 84 166 90" fill="none" stroke="rgba(255,255,255,0.62)" stroke-width="4.5" stroke-linecap="round"/>
        <path d="M178 93 Q188 95 194 101" fill="none" stroke="rgba(255,255,255,0.55)" stroke-width="3.5" stroke-linecap="round"/>
      </g>`;
  if (NEW_BANGS[style]) return base(NEW_BANGS[style]);
  switch (style) {
    case 'bob':
      return base(
        'M102 136 C100 84, 134 68, 160 70 C186 68, 220 84, 218 136 C210 128, 196 124, 186 128 C178 122, 168 124, 160 128 C152 124, 142 122, 134 128 C124 124, 110 128, 102 136 Z',
      );
    case 'buns':
      return base(
        'M102 136 C100 84, 134 68, 160 70 C186 68, 220 84, 218 136 C208 116, 196 104, 166 104 C163 108, 162 112, 160 118 C158 112, 157 108, 154 104 C124 104, 112 116, 102 136 Z',
      );
    case 'pony':
      return base('M102 136 C100 84, 134 68, 160 70 C186 68, 220 84, 218 136 C204 112, 180 104, 150 112 C132 118, 118 124, 102 136 Z');
    default:
      return base(
        'M102 136 C100 84, 134 68, 160 70 C186 68, 220 84, 218 136 C210 116, 198 110, 190 124 C185 108, 172 104, 164 123 C156 105, 140 106, 134 124 C126 110, 112 116, 102 136 Z',
      );
  }
}

function ears(species: Species): string {
  switch (species) {
    case 'rabbit':
      return `<g class="layer-ears">
        <ellipse cx="126" cy="42" rx="12" ry="30" transform="rotate(-9 126 42)" fill="#FFFFFF" stroke="#F472B6" stroke-width="2.5"/>
        <ellipse cx="126" cy="46" rx="6" ry="19" transform="rotate(-9 126 46)" fill="#FFC2DF"/>
        <ellipse cx="194" cy="42" rx="12" ry="30" transform="rotate(9 194 42)" fill="#FFFFFF" stroke="#F472B6" stroke-width="2.5"/>
        <ellipse cx="194" cy="46" rx="6" ry="19" transform="rotate(9 194 46)" fill="#FFC2DF"/>
      </g>`;
    case 'kitty':
      return `<g class="layer-ears">
        <path d="M110 78 L100 32 L148 60 Z" fill="#FEF3C7" stroke="#D97706" stroke-width="2.6" stroke-linejoin="round"/>
        <path d="M116 70 L110 44 L138 60 Z" fill="#F9A8D4"/>
        <path d="M210 78 L220 32 L172 60 Z" fill="#FEF3C7" stroke="#D97706" stroke-width="2.6" stroke-linejoin="round"/>
        <path d="M204 70 L210 44 L182 60 Z" fill="#F9A8D4"/>
      </g>`;
    case 'bear':
      return `<g class="layer-ears">
        <circle cx="104" cy="80" r="21" fill="#E5AE78" stroke="#92400E" stroke-width="2.6"/>
        <circle cx="104" cy="80" r="10" fill="#FDE68A"/>
        <circle cx="216" cy="80" r="21" fill="#E5AE78" stroke="#92400E" stroke-width="2.6"/>
        <circle cx="216" cy="80" r="10" fill="#FDE68A"/>
      </g>`;
    case 'fox':
      return `<g class="layer-ears">
        <path d="M106 82 L92 18 L154 58 Z" fill="#FDBA74" stroke="#C2410C" stroke-width="2.6" stroke-linejoin="round"/>
        <path d="M114 70 L106 34 L144 58 Z" fill="#FFFFFF"/>
        <path d="M214 82 L228 18 L166 58 Z" fill="#FDBA74" stroke="#C2410C" stroke-width="2.6" stroke-linejoin="round"/>
        <path d="M206 70 L214 34 L176 58 Z" fill="#FFFFFF"/>
      </g>`;
    case 'sheep':
      return `<g class="layer-ears">
        <ellipse cx="98" cy="140" rx="12" ry="18" transform="rotate(18 98 140)" fill="#FFF7D6" stroke="#D97706" stroke-width="2.4"/>
        <ellipse cx="222" cy="140" rx="12" ry="18" transform="rotate(-18 222 140)" fill="#FFF7D6" stroke="#D97706" stroke-width="2.4"/>
        <circle cx="128" cy="74" r="13" fill="#FFFDF5" stroke="#E9D5FF" stroke-width="2"/>
        <circle cx="152" cy="66" r="14" fill="#FFFDF5" stroke="#E9D5FF" stroke-width="2"/>
        <circle cx="178" cy="70" r="13" fill="#FFFDF5" stroke="#E9D5FF" stroke-width="2"/>
      </g>`;
    default:
      return '';
  }
}

function wingsSVG(item: ItemDef | undefined, uid: string): string {
  if (!item || item.none) return '';
  const extra = newWingsSVG(item);
  if (extra) return `<g class="layer-wings" transform="translate(10 115) scale(5 4.6)">${extra}</g>`;
  const variant = item.variant ?? 'plain';
  const butterfly = variant === 'butterfly';
  // 梦幻蝶翼：一圈彩虹色；樱花水晶翅：黄 → 粉 → 紫；其余是从浅色到主题色的渐变
  const grad = variant === 'sakura' ? `url(#wingSakura_${uid})` : butterfly ? `url(#wingRainbow_${uid})` : `url(#wing_${uid})`;
  const light = variant === 'sakura' ? '#FEF08A' : butterfly ? '#FFF7BA' : variant === 'plain' && item.color === '#93C5FD' ? '#E0F2FE' : '#FFE4F2';
  const glow =
    variant === 'sakura'
      ? star(92, 285, 7, '#FEF08A') + star(228, 285, 7, '#FEF08A') + star(160, 232, 5, '#FFFFFF')
      : butterfly
        ? star(92, 285, 7, '#FFFFFF') + star(228, 285, 7, '#FFFFFF') + star(160, 232, 5, '#FDE047')
        : '';
  // 蝶翼下方的两对翅膀上各有一枚圆斑
  const spots = butterfly
    ? `<circle cx="98" cy="292" r="8" fill="#FDE047" opacity="0.92"/><circle cx="222" cy="292" r="8" fill="#FDE047" opacity="0.92"/><circle cx="72" cy="198" r="4" fill="#A78BFA" opacity="0.8"/><circle cx="248" cy="198" r="4" fill="#A78BFA" opacity="0.8"/>`
    : '';
  return `<defs>
      <linearGradient id="wing_${uid}" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stop-color="${light}"/>
        <stop offset="100%" stop-color="${item.color}"/>
      </linearGradient>
      <linearGradient id="wingSakura_${uid}" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stop-color="#FEF08A"/>
        <stop offset="50%" stop-color="#F9A8D4"/>
        <stop offset="100%" stop-color="#C084FC"/>
      </linearGradient>
      <linearGradient id="wingRainbow_${uid}" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stop-color="#FFF7BA"/>
        <stop offset="40%" stop-color="#F9A8D4"/>
        <stop offset="75%" stop-color="#C4B5FD"/>
        <stop offset="100%" stop-color="#93C5FD"/>
      </linearGradient>
    </defs>
    <g class="layer-wings">
      <path d="M155 215 C95 145, 22 145, 36 210 C46 250, 98 252, 138 242 C85 260, 56 305, 86 322 C112 336, 146 292, 155 262 Z" fill="${grad}" stroke="#FFFFFF" stroke-width="2.5" opacity="0.92"/>
      <path d="M165 215 C225 145, 298 145, 284 210 C274 250, 222 252, 182 242 C235 260, 264 305, 234 322 C208 336, 174 292, 165 262 Z" fill="${grad}" stroke="#FFFFFF" stroke-width="2.5" opacity="0.92"/>
      ${spots}
      <circle cx="72" cy="198" r="7" fill="#FFFFFF" opacity="0.65"/>
      <circle cx="248" cy="198" r="7" fill="#FFFFFF" opacity="0.65"/>
      ${glow}
    </g>`;
}

function dressSVG(
  dress: ItemDef,
  shoes: ItemDef | undefined,
  pose: Pose,
  skin: { base: string; leg: string },
  uid: string,
): string {
  const aurora = dress.gradient === 'aurora';
  const skirt = aurora ? `url(#auroraDress_${uid})` : `url(#dressGrad_${uid})`;
  const bodice = aurora ? '#F472B6' : dress.color ?? '#FF8AC2';
  const accent = dress.accent ?? '#FFD1E8';
  const trim = dress.trim ?? 'none';
  const shoeFill = shoes?.glass ? 'rgba(186,230,253,0.78)' : aurora ? '#C084FC' : shoes?.color ?? bodice;
  const shoeStroke = shoes?.glass ? '#38BDF8' : '#831843';
  const shoeGlow = shoes?.glass
    ? `${star(146, 372, 4, '#FFFFFF')}<circle cx="138" cy="380" r="1.6" fill="#fff"/>`
    : `<circle cx="141" cy="374" r="2.2" fill="#FEF08A"/><circle cx="179" cy="374" r="2.2" fill="#FEF08A"/>`;

  const legs = pose === 'jump' ? { y: 352, h: 20, shoe: 374 } : pose === 'sit' ? { y: 348, h: 36, shoe: 392 } : { y: 346, h: 30, shoe: 378 };
  const arm = (d: string) => `<path d="${d}" stroke="${skin.base}" stroke-width="13" stroke-linecap="round" fill="none"/>`;
  const hand = (x: number, y: number) => `<circle cx="${x}" cy="${y}" r="7.5" fill="${skin.base}"/>`;
  let arms: string;
  switch (pose) {
    case 'wave':
      arms = arm('M126 208 C108 220, 96 244, 96 266') + arm('M194 208 C212 202, 226 184, 232 166') + hand(96, 268) + hand(233, 162);
      break;
    case 'twirl':
      arms = arm('M126 208 C110 214, 92 224, 80 234') + arm('M194 208 C210 214, 228 224, 240 234') + hand(78, 236) + hand(242, 236);
      break;
    case 'jump':
      arms = arm('M126 208 C108 198, 96 178, 94 158') + arm('M194 208 C212 198, 224 178, 226 158') + hand(93, 154) + hand(227, 154);
      break;
    default:
      arms = arm('M126 208 C108 220, 96 244, 96 266') + arm('M194 208 C212 220, 224 244, 224 266') + hand(96, 268) + hand(224, 268);
  }

  const trims: Record<string, string> = {
    none: '',
    starry:
      star(150, 298, 7, '#FEF08A') + star(178, 318, 5.5, '#FFFFFF') + star(132, 328, 5, '#FEF08A') + star(196, 296, 5, '#FEF08A') + star(166, 268, 4, '#FFFFFF'),
    ruffle: `<path d="M90 344 C104 334, 112 358, 128 344 C144 358, 152 336, 168 350 C184 336, 192 358, 208 344 C216 352, 224 350, 230 344 L229 350 C208 362, 112 362, 91 350 Z" fill="${accent}" stroke="#FFFFFF" stroke-width="2"/>`,
    lace: [100, 116, 132, 148, 164, 180, 196, 212, 224]
      .map((x, i) => `<circle cx="${x}" cy="${344 + [0, 3, 5, 6, 6, 6, 5, 3, 0][i]}" r="3.2" fill="#FFFFFF" opacity="0.95"/>`)
      .join(''),
    polka: [
      [146, 280],
      [176, 270],
      [160, 312],
      [132, 318],
      [190, 322],
      [206, 292],
      [118, 292],
    ]
      .map(([x, y]) => `<circle cx="${x}" cy="${y}" r="4.5" fill="#FFFFFF" opacity="0.85"/>`)
      .join(''),
    bows:
      `<path d="M136 296 L126 290 C122 294, 122 299, 126 302 Z M136 296 L146 290 C150 294, 150 299, 146 302 Z" fill="#FFFFFF" stroke="${accent}" stroke-width="1.4"/><circle cx="136" cy="296" r="2.6" fill="#FBBF24"/>` +
      `<path d="M186 326 L176 320 C172 324, 172 329, 176 332 Z M186 326 L196 320 C200 324, 200 329, 196 332 Z" fill="#FFFFFF" stroke="${accent}" stroke-width="1.4"/><circle cx="186" cy="326" r="2.6" fill="#FBBF24"/>`,
    hearts: heart(150, 300, 7, '#FFFFFF', 0.92) + heart(178, 322, 6, '#FECDD3') + heart(132, 330, 5.5, '#FFFFFF', 0.9) + heart(196, 298, 5.5, '#FFFFFF', 0.9),
  };

  const newDress = newDressSVG(dress, skirt);
  const newShoe = shoes ? newShoeSVG(shoes) : '';
  return `<g class="layer-dress">
          ${newShoe ? '' : `
          <!-- 鞋子 -->
          <ellipse cx="141" cy="${legs.shoe}" rx="13" ry="8" fill="${shoeFill}" stroke="${shoeStroke}" stroke-width="1.8"/>
          <ellipse cx="179" cy="${legs.shoe}" rx="13" ry="8" fill="${shoeFill}" stroke="${shoeStroke}" stroke-width="1.8"/>
          ${shoeGlow}`}
          <!-- 小腿 -->
          <rect x="135" y="${legs.y}" width="12" height="${legs.h}" rx="6" fill="${skin.leg}"/>
          <rect x="173" y="${legs.y}" width="12" height="${legs.h}" rx="6" fill="${skin.leg}"/>

          ${newShoe ? `<g transform="translate(141 ${legs.shoe + 7})">${newShoe}</g><g transform="translate(179 ${legs.shoe + 7}) scale(-1 1)">${newShoe}</g>` : ''}
          ${newDress ? `${arms}<g transform="translate(64 183) scale(3.2)">${newDress}</g>` : `
          <!-- 蓬蓬裙底衬白纱 -->
          <path d="M104 344 Q122 364 140 348 Q160 366 180 348 Q198 364 216 344 L208 326 L112 326 Z" fill="#FFFFFF" stroke="#FBCFE8" stroke-width="2"/>

          <!-- 华丽主裙摆 -->
          <path d="M134 236 L186 236 C216 266, 236 312, 232 346 C208 358, 182 356, 160 352 C138 356, 112 358, 88 346 C84 312, 104 266, 134 236 Z" fill="${skirt}" stroke="#FFFFFF" stroke-width="2.5"/>
          ${trims[trim] ?? ''}

          <!-- 裙摆装饰高光与花边 -->
          <path d="M138 242 C125 278, 118 318, 118 348" stroke="rgba(255,255,255,0.45)" stroke-width="4" fill="none" stroke-linecap="round"/>
          <path d="M182 242 C195 278, 202 318, 202 348" stroke="rgba(255,255,255,0.45)" stroke-width="4" fill="none" stroke-linecap="round"/>
          <path d="M96 334 Q112 346 128 334 Q144 346 160 334 Q176 346 192 334 Q208 346 224 334" fill="none" stroke="#FFFFFF" stroke-width="2.4" stroke-dasharray="4 3"/>

          <!-- 裙面星光亮片 -->
          <circle cx="132" cy="296" r="3" fill="#FEF08A"/>
          <circle cx="188" cy="292" r="3" fill="#FEF08A"/>
          <circle cx="160" cy="318" r="3.5" fill="#FFFFFF"/>
          ${star(160, 284, 8, '#FEF08A')}

          <!-- 双臂 -->
          ${arms}

          <!-- 公主泡芙袖 -->
          <ellipse cx="122" cy="208" rx="17" ry="15" fill="${accent}" stroke="#FFFFFF" stroke-width="2"/>
          <ellipse cx="198" cy="208" rx="17" ry="15" fill="${accent}" stroke="#FFFFFF" stroke-width="2"/>

          <!-- 精致上身衣 -->
          <path d="M134 196 C144 206, 176 206, 186 196 L190 238 C176 245, 144 245, 130 238 Z" fill="${bodice}" stroke="#FFFFFF" stroke-width="2.2"/>
          <path d="M148 206 L160 228 L172 206" fill="none" stroke="rgba(255,255,255,0.85)" stroke-width="2.2" stroke-linecap="round"/>

          <!-- 腰间丝带与大蝴蝶结 -->
          <rect x="131" y="232" width="58" height="10" rx="5" fill="#FFFFFF" opacity="0.95"/>
          <path d="M160 237 L144 228 C139 233, 139 243, 144 246 Z" fill="#FFE4F0" stroke="#EC4899" stroke-width="1.5"/>
          <path d="M160 237 L176 228 C181 233, 181 243, 176 246 Z" fill="#FFE4F0" stroke="#EC4899" stroke-width="1.5"/>
          <circle cx="160" cy="237" r="4.5" fill="#FBBF24" stroke="#fff" stroke-width="1.4"/>`}
        </g>`;
}

function faceSVG(
  skin: { base: string; light: string; dark: string; stroke: string },
  lipsColor: string,
  blushColor: string | undefined,
  eyeshadowColor: string | undefined,
  expression: Expression,
  still: boolean,
  uid: string,
): string {
  const eyeshadow = eyeshadowColor
    ? `<path d="M119 141 Q134 128 148 140 Q134 136 119 141 Z" fill="${eyeshadowColor}" opacity="0.72"/>
        <path d="M172 140 Q186 128 201 141 Q186 136 172 140 Z" fill="${eyeshadowColor}" opacity="0.72"/>
        <circle cx="127" cy="136" r="1.6" fill="#FFFFFF"/>
        <circle cx="193" cy="136" r="1.6" fill="#FFFFFF"/>`
    : '';
  const blush = blushColor
    ? // 径向渐变的腮红：中间稍深、边缘晕开，比纯色椭圆柔和
      `<ellipse cx="120" cy="162" rx="16" ry="10" fill="url(#blushGrad_${uid})"/>
        <ellipse cx="200" cy="162" rx="16" ry="10" fill="url(#blushGrad_${uid})"/>
        <circle cx="117" cy="160" r="1.4" fill="#FFFFFF" opacity="0.7"/>
        <circle cx="203" cy="160" r="1.4" fill="#FFFFFF" opacity="0.7"/>`
    : '';
  const openEye = (cx: number, cy: number, flip: number) => `<ellipse cx="${cx}" cy="${cy}" rx="12.5" ry="13.5" fill="#FFFFFF"/>
            <ellipse cx="${cx + 0.5 * flip}" cy="${cy + 1}" rx="9.5" ry="11" fill="url(#eyeIris_${uid})"/>
            <circle cx="${cx + 0.5 * flip}" cy="${cy + 2}" r="5" fill="#2E1065"/>
            <circle cx="${cx - 3.5 * flip}" cy="${cy - 4}" r="3.6" fill="#FFFFFF"/>
            <circle cx="${cx + 4.5 * flip}" cy="${cy + 6}" r="1.8" fill="#FFFFFF"/>
            <path d="M${cx - 5.5} ${cy + 7.5} Q${cx} ${cy + 10.5} ${cx + 5.5} ${cy + 7.5}" fill="none" stroke="rgba(255,255,255,0.68)" stroke-width="2" stroke-linecap="round"/>`;
  const browL = 'M119 144 Q134 132 148 143';
  const browR = 'M172 143 Q186 132 201 144';
  const closedL = 'M122 150 Q134 139 146 150';
  const closedR = 'M174 150 Q186 139 198 150';
  const lash = (d: string) => `<path d="${d}" fill="none" stroke="#4A1D42" stroke-width="3.2" stroke-linecap="round"/>`;
  const bothOpen = `<g class="${still ? '' : 'blink'}">${openEye(134, 148, 1)}${lash(browL)}${openEye(186, 148, -1)}${lash(browR)}</g>`;
  const bothClosed = `${lash(closedL)}${lash(closedR)}`;
  const eyes =
    expression === 'happy' || expression === 'sleepy'
      ? bothClosed
      : expression === 'wink'
        ? `<g class="${still ? '' : 'blink'}">${lash(closedL)}${openEye(186, 148, -1)}${lash(browR)}</g>`
        : expression === 'surprised'
          ? `<g class="${still ? '' : 'blink'}" transform="translate(160 148) scale(1.1) translate(-160 -148)">${openEye(134, 148, 1)}${openEye(186, 148, -1)}</g>${lash('M119 140 Q134 128 148 139')}${lash('M172 139 Q186 128 201 140')}`
          : bothOpen;

  const mouths: Record<Expression, string> = {
    smile: `<path d="M150 171 Q155 168 160 171 Q165 168 170 171 Q160 181 150 171 Z" fill="${lipsColor}"/><ellipse cx="158" cy="173" rx="3.2" ry="1.2" fill="#FFFFFF" opacity="0.65"/>`,
    wink: `<path d="M150 171 Q155 168 160 171 Q165 168 170 171 Q160 181 150 171 Z" fill="${lipsColor}"/><ellipse cx="158" cy="173" rx="3.2" ry="1.2" fill="#FFFFFF" opacity="0.65"/>`,
    happy: `<path d="M146 170 Q160 187 174 170 Q160 176 146 170 Z" fill="${lipsColor}" stroke="#831843" stroke-width="1.2"/><ellipse cx="160" cy="178" rx="5" ry="2.6" fill="#FB7185"/>`,
    surprised: `<ellipse cx="160" cy="174" rx="5" ry="6" fill="${lipsColor}" stroke="#831843" stroke-width="1.2"/>`,
    sleepy: `<path d="M153 173 Q160 177 167 173" fill="none" stroke="#831843" stroke-width="2" stroke-linecap="round"/>`,
  };

  return `<g class="layer-face">
          <!-- 脖子与珍珠项链 -->
          <rect x="151" y="182" width="18" height="20" rx="8" fill="${skin.base}"/>
          <circle cx="147" cy="197" r="3" fill="#FFFFFF" stroke="#F9A8D4" stroke-width="1"/>
          <circle cx="153.5" cy="200" r="3.2" fill="#FFFFFF" stroke="#F9A8D4" stroke-width="1"/>
          <circle cx="160" cy="201" r="3.5" fill="#FEF08A" stroke="#F59E0B" stroke-width="1"/>
          <circle cx="166.5" cy="200" r="3.2" fill="#FFFFFF" stroke="#F9A8D4" stroke-width="1"/>
          <circle cx="173" cy="197" r="3" fill="#FFFFFF" stroke="#F9A8D4" stroke-width="1"/>

          <!-- 小耳朵 -->
          <circle cx="105" cy="150" r="9" fill="${skin.base}"/>
          <circle cx="215" cy="150" r="9" fill="${skin.base}"/>
          <circle cx="105" cy="156" r="2.6" fill="#FBBF24"/>
          <circle cx="215" cy="156" r="2.6" fill="#FBBF24"/>

          <!-- 圆润柔和脸蛋 -->
          <path d="M107 132 C107 98, 213 98, 213 132 C213 172, 190 190, 160 190 C130 190, 107 172, 107 132 Z" fill="url(#skinGrad_${uid})" stroke="${skin.stroke}" stroke-width="1.6"/>
          ${eyeshadow}
          ${eyes}
          <circle cx="160" cy="160" r="1.7" fill="#E5A68E"/>
          ${blush}
          ${mouths[expression]}
        </g>`;
}


function makeupFinish(outfit: Look['outfit'], expression: Expression): string {
  const cheeks = (design: string) => [119, 201].map((x) => `<g transform="translate(${x} 161)">${design}</g>`).join('');
  const blush: Record<string, string> = {
    blush_coral: '<path d="M-5 1L-2 -2M0 2L3 -1" stroke="#FFF7ED" stroke-width="1.4" stroke-linecap="round"/>',
    blush_cream_peach: '<circle cx="-3" r="1.4" fill="#FFF"/><circle cx="1" cy="2" r="1" fill="#FFF"/><circle cx="4" cy="-1" r="1.2" fill="#FFF"/>',
    blush_rose: '<path d="M-4 0Q-3 -5 0 -2Q3 -5 4 0Q3 3 0 4Q-3 3 -4 0Z" fill="#FFF1F2"/>',
  };
  const eye: Record<string, string> = {
    eyes_gold: star(122, 134, 3.4, '#FDE047') + star(198, 134, 3.4, '#FDE047'),
    eyes_silver_blue: '<path d="M117 138L124 133M196 133L203 138" stroke="#E0F2FE" stroke-width="2.2" stroke-linecap="round"/>',
    eyes_apricot: '<circle cx="122" cy="135" r="1.6" fill="#FDBA74"/><circle cx="198" cy="135" r="1.6" fill="#FDBA74"/>',
  };
  const gloss: Record<string, string> = {
    lips_melon: '<path d="M156 172Q160 174 164 172" fill="none" stroke="#FFE4E6" stroke-width="1.65" stroke-linecap="round"/>',
    lips_orange: '<ellipse cx="160" cy="174.2" rx="3.8" ry="1.2" fill="#FDBA74"/>',
    lips_berry: '<ellipse cx="156" cy="172" rx="1.6" ry="1" fill="#FCE7F3"/><ellipse cx="163" cy="173.4" rx="2.1" ry="1" fill="#FCE7F3"/>',
  };
  const glossOn = expression === 'smile' || expression === 'wink';
  return (blush[outfit.blush] ? cheeks(blush[outfit.blush]) : '') + (eye[outfit.eyeshadow] ?? '') + (glossOn ? gloss[outfit.lips] ?? '' : '');
}

function crownSVG(crown: ItemDef | undefined, uid: string): string {
  if (!crown || crown.none) return '';
  const extra = newCrownSVG(crown);
  if (extra) {
    const clip = crown.id.endsWith('_clip');
    return `<g class="layer-crown" transform="${clip ? 'translate(173 63) scale(1.35)' : 'translate(90 -7) scale(2.33)'}">${extra}</g>`;
  }
  if (crown.id === 'crown_bow') {
    return `<g class="layer-crown">
        <path d="M160 72 C136 46, 112 58, 124 80 C134 90, 150 82, 160 76 Z" fill="#FF6FA8" stroke="#BE185D" stroke-width="2"/>
        <path d="M160 72 C184 46, 208 58, 196 80 C186 90, 170 82, 160 76 Z" fill="#FF6FA8" stroke="#BE185D" stroke-width="2"/>
        <circle cx="160" cy="74" r="8" fill="#FDE047" stroke="#BE185D" stroke-width="2"/>
      </g>`;
  }
  if (crown.id === 'crown_pearl') {
    return `<g class="layer-crown">
        <path d="M128 78 C134 50, 150 40, 160 40 C170 40, 186 50, 192 78 Z" fill="url(#pearlCrown_${uid})" stroke="#A855F7" stroke-width="2"/>
        <circle cx="160" cy="38" r="6" fill="#FFFFFF" stroke="#C084FC" stroke-width="1.8"/>
        <circle cx="142" cy="48" r="4.5" fill="#FFFFFF" stroke="#C084FC" stroke-width="1.5"/>
        <circle cx="178" cy="48" r="4.5" fill="#FFFFFF" stroke="#C084FC" stroke-width="1.5"/>
        <circle cx="160" cy="65" r="5" fill="#F472B6" stroke="#fff" stroke-width="1.5"/>
      </g>`;
  }
  if (crown.id === 'crown_flower') {
    const flower = (x: number, y: number, c1: string) =>
      `<g>${[0, 72, 144, 216, 288].map((a) => `<circle cx="${x + 5.5 * Math.cos((a * Math.PI) / 180)}" cy="${y + 5.5 * Math.sin((a * Math.PI) / 180)}" r="4.6" fill="${c1}"/>`).join('')}<circle cx="${x}" cy="${y}" r="3" fill="#FDE047"/></g>`;
    return `<g class="layer-crown">
        <path d="M112 92 C130 70, 190 70, 208 92" fill="none" stroke="#6EE7B7" stroke-width="4" stroke-linecap="round"/>
        <ellipse cx="126" cy="96" rx="6" ry="3.4" transform="rotate(-30 126 96)" fill="#34D399"/>
        <ellipse cx="194" cy="96" rx="6" ry="3.4" transform="rotate(30 194 96)" fill="#34D399"/>
        ${flower(124, 86, '#F9A8D4')}${flower(148, 76, '#FFFFFF')}${flower(172, 76, '#F9A8D4')}${flower(196, 86, '#FFFFFF')}
      </g>`;
  }
  if (crown.id === 'crown_star_moon') {
    // 星月水晶冠：一弯水晶色的新月配一颗金星，戴在细细的水晶发箍上
    return `<g class="layer-crown">
        <path d="M128 84 Q160 74 192 84" fill="none" stroke="#DDD6FE" stroke-width="3.6" stroke-linecap="round"/>
        <circle cx="140" cy="82" r="2.6" fill="#FFFFFF" stroke="#A78BFA" stroke-width="1"/>
        <circle cx="180" cy="82" r="2.6" fill="#FFFFFF" stroke="#A78BFA" stroke-width="1"/>
        <path d="M154 46 A19 19 0 1 0 154 80 A25 25 0 0 1 154 46 Z" fill="${crown.color}" stroke="#7C3AED" stroke-width="1.8" stroke-linejoin="round"/>
        <path d="M146 60 A9 9 0 0 0 150 72" fill="none" stroke="#FFFFFF" stroke-width="1.8" stroke-linecap="round" opacity="0.8"/>
        ${star(176, 60, 9.5, '#FDE047')}${star(190, 77, 4.5, '#F9A8D4')}
      </g>`;
  }
  return `<g class="layer-crown">
      <path d="M130 78 L136 48 L150 64 L160 40 L170 64 L184 48 L190 78 Z" fill="url(#goldCrown_${uid})" stroke="#B45309" stroke-width="2.2" stroke-linejoin="round"/>
      <circle cx="160" cy="66" r="4.5" fill="#EC4899" stroke="#fff" stroke-width="1.4"/>
      <circle cx="144" cy="69" r="3" fill="#38BDF8"/>
      <circle cx="176" cy="69" r="3" fill="#38BDF8"/>
      <circle cx="160" cy="38" r="3.5" fill="#FEF08A"/>
    </g>`;
}

function handheldSVG(wand: ItemDef | undefined, bag: ItemDef | undefined, uid: string): string {
  let out = '';
  if (wand && !wand.none) {
    // 只有彩虹魔法棒用极光渐变；星星魔法棒是金黄色的（以前没写 variant 的魔法棒都被画成了极光色）
    const rainbow = wand.id === 'wand_rainbow';
    const extra = newWandHead(wand.id);
    const head = extra ? `<g transform="translate(0 -67) scale(1.85)">${extra}</g>` : wand.variant === 'heart'
      ? heart(0, -66, 22, '#FB7185', 1)
      : `<path d="M0 -90 L7 -74 L24 -72 L11 -61 L15 -45 L0 -54 L-15 -45 L-11 -61 L-24 -72 L-7 -74 Z" fill="${rainbow ? `url(#auroraDress_${uid})` : '#FDE047'}" stroke="#F59E0B" stroke-width="2"/>`;
    const headStroke = wand.variant === 'heart' ? `<path d="M0 -46 C-17 -58, -19 -72, -10 -76 C-4 -78, 0 -73, 0 -71 C0 -73, 4 -78, 10 -76 C19 -72, 17 -58, 0 -46 Z" fill="none" stroke="#BE185D" stroke-width="1.6"/>` : '';
    out += `<g class="layer-wand" transform="translate(228, 266) rotate(16)">
        <rect x="-3" y="-68" width="6" height="84" rx="3" fill="${wand.color ?? '#F9A8D4'}" stroke="#fff" stroke-width="1.4"/>
        ${head}${headStroke}
        <circle cx="0" cy="-68" r="4.5" fill="#FFFFFF" opacity="0.85"/>
      </g>`;
  }
  const extraBag = bag ? newBagSVG(bag) : '';
  if (extraBag) {
    out += `<g class="layer-bag" transform="translate(56 254) scale(1.07)">${extraBag}</g>`;
  } else if (bag && !bag.none && bag.id === 'bag_basket') {
    // 鲜花小提篮：编织的小提篮，上面插着几朵小花
    const bloom = (x: number, y: number, color: string) =>
      `${[0, 72, 144, 216, 288].map((deg) => `<circle cx="${(x + 3.4 * Math.cos((deg * Math.PI) / 180)).toFixed(1)}" cy="${(y + 3.4 * Math.sin((deg * Math.PI) / 180)).toFixed(1)}" r="2.9" fill="${color}"/>`).join('')}<circle cx="${x}" cy="${y}" r="1.6" fill="#FDE047"/>`;
    out += `<g class="layer-bag" transform="translate(88, 268)">
        <path d="M-9 4 C-9 -12, 9 -12, 9 4" fill="none" stroke="#B45309" stroke-width="3"/>
        <path d="M-14 4 L14 4 L10 27 L-10 27 Z" fill="${bag.color}" stroke="#B45309" stroke-width="2" stroke-linejoin="round"/>
        <path d="M-12.6 11 L12.6 11 M-11.4 19 L11.4 19 M-7 4 L-5 27 M0 4 L0 27 M7 4 L5 27" stroke="#D97706" stroke-width="1.2"/>
        ${bloom(-8, 1, '#FB7185')}${bloom(0, -3, '#FDE047')}${bloom(8, 1, '#F472B6')}
      </g>`;
  } else if (bag && !bag.none) {
    const body = bag.color ?? '#FF6FA8';
    const emblem = bag.id === 'bag_star'
      ? `<path d="M0 4 L2.4 10 L9 10.5 L4 14.6 L5.6 21 L0 17.3 L-5.6 21 L-4 14.6 L-9 10.5 L-2.4 10 Z" fill="#F59E0B"/>`
      : `<circle cx="0" cy="14" r="3.5" fill="#FEF08A"/>`;
    out += `<g class="layer-bag" transform="translate(88, 268)">
        <path d="M-11 0 C-11 -16, 11 -16, 11 0" fill="none" stroke="#FBBF24" stroke-width="3.2"/>
        <path d="M0 32 C-20 18, -22 2, -9 0 C-2 -1, 0 5, 0 5 C0 5, 2 -1, 9 0 C22 2, 20 18, 0 32 Z" fill="${body}" stroke="#FFFFFF" stroke-width="2"/>
        ${emblem}
      </g>`;
  }
  return out;
}

/** 渲染一个角色。look 里的物品 id 不合法时自动回退到默认造型 */
export function renderCharacterSVG(look: Partial<Look> | null | undefined, content: Content, opts: CharacterRenderOptions = {}): string {
  const uid = `ch${++uidCounter}`;
  const { outfit } = normalizeOutfit(look?.outfit, content);
  const skin = SKINS[look?.appearance?.skin ?? 'peach'] ?? SKINS.peach;
  const iris = IRIS[look?.appearance?.eyes ?? 'violet'] ?? IRIS.violet;
  const item = (id: string) => content.item(id);
  const hairStyle = item(outfit.hairStyle)?.hairStyle ?? 'long';
  const hairColor = item(outfit.hairColor);
  const dress = item(outfit.dress);
  const expression = opts.expression ?? 'smile';
  const pose = opts.pose ?? 'stand';
  const species = opts.species ?? 'human';
  const lipsColor = item(outfit.lips)?.color ?? '#F79BB5';
  const blushItem = item(outfit.blush);
  const eyeItem = item(outfit.eyeshadow);
  const blushColor = blushItem && !blushItem.none ? blushItem.color : undefined;
  const inner = `
        <defs>
          <radialGradient id="skinGrad_${uid}" cx="50%" cy="40%" r="60%">
            <stop offset="0%" stop-color="${skin.light}"/>
            <stop offset="100%" stop-color="${skin.dark}"/>
          </radialGradient>
          <linearGradient id="eyeIris_${uid}" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="${iris[0]}"/>
            <stop offset="60%" stop-color="${iris[1]}"/>
            <stop offset="100%" stop-color="${iris[2]}"/>
          </linearGradient>
          <linearGradient id="dressGrad_${uid}" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="${dress?.color ?? '#FF8AC2'}"/>
            <stop offset="100%" stop-color="${dress?.accent ?? '#FFD1E8'}"/>
          </linearGradient>
          <linearGradient id="auroraDress_${uid}" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stop-color="#FF7EB6"/>
            <stop offset="50%" stop-color="#C084FC"/>
            <stop offset="100%" stop-color="#67E8F9"/>
          </linearGradient>
          <linearGradient id="goldCrown_${uid}" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="#FEF08A"/>
            <stop offset="100%" stop-color="#F59E0B"/>
          </linearGradient>
          <linearGradient id="pearlCrown_${uid}" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="#FFFFFF"/>
            <stop offset="100%" stop-color="#E9D5FF"/>
          </linearGradient>
          <radialGradient id="blushGrad_${uid}" cx="50%" cy="50%" r="50%">
            <stop offset="0%" stop-color="${blushColor ?? '#FF7EB6'}" stop-opacity="0.62"/>
            <stop offset="68%" stop-color="${blushColor ?? '#FF7EB6'}" stop-opacity="0.22"/>
            <stop offset="100%" stop-color="${blushColor ?? '#FF7EB6'}" stop-opacity="0"/>
          </radialGradient>
          <linearGradient id="hairSheen_${uid}" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="#FFFFFF" stop-opacity="0.35"/>
            <stop offset="45%" stop-color="${hairColor?.color ?? '#FCD34D'}" stop-opacity="0"/>
            <stop offset="100%" stop-color="${hairColor?.shade ?? '#D97706'}" stop-opacity="0.28"/>
          </linearGradient>
        </defs>
        ${opts.shadow === false ? '' : '<ellipse cx="160" cy="384" rx="76" ry="11" fill="rgba(236, 72, 153, 0.14)"/>'}
        ${wingsSVG(item(outfit.wings), uid)}
        ${backHair(hairStyle, hairColor?.color ?? '#FCD34D', hairColor?.shade ?? '#D97706')}
        ${ears(species)}
        ${dress ? dressSVG(dress, item(outfit.shoes), pose, skin, uid) : ''}
        ${faceSVG(skin, lipsColor, blushColor, eyeItem && !eyeItem.none ? eyeItem.color : undefined, expression, Boolean(opts.still), uid)}
        ${makeupFinish(outfit, expression)}
        ${frontHair(hairStyle, hairColor?.color ?? '#FCD34D', hairColor?.shade ?? '#D97706', uid)}
        ${crownSVG(item(outfit.crown), uid)}
        ${handheldSVG(item(outfit.wand), item(outfit.bag), uid)}
      `;
  const jump = pose === 'jump' ? '<g transform="translate(0,-14)">' : '';
  return `<svg viewBox="0 0 320 400" xmlns="http://www.w3.org/2000/svg" class="character-svg ${opts.className ?? ''}" role="img" aria-label="${opts.label ?? '小公主'}">${jump}${inner}${jump ? '</g>' : ''}</svg>`;
}

/** 角色头像（只取头部），用于角色卡片和对话 */
export function renderBustSVG(look: Partial<Look> | null | undefined, content: Content, opts: CharacterRenderOptions = {}): string {
  const full = renderCharacterSVG({ ...(look ?? {}), outfit: { ...(look?.outfit ?? {}), wings: 'wings_none' } } as Partial<Look>, content, { ...opts, still: true, shadow: false });
  // 头像 = 完整角色裁切到头部区域（发型 / 头饰 / 表情都保留）
  return full
    .replace('viewBox="0 0 320 400"', 'viewBox="62 12 196 196"')
    .replace('class="character-svg', 'class="character-svg bust-svg');
}
