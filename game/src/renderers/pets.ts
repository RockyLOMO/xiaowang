import { newPetAccessory } from './wardrobe';
/**
 * 宠物渲染器（100×100，脚底对齐底边）。三类宠物共用一套动作框架：
 * 喂食、摸摸、玩球、梳毛、洗澡、睡觉，区别在耳朵、尾巴、花色和叫声。
 */
import type { PetDef, PetKind } from '../core/types';

export interface PetRenderOptions {
  action?: string;
  accessory?: string;
  sleeping?: boolean;
  size?: number;
  /** 刚被照顾后的开心表情 */
  happy?: boolean;
}

const EAR: Record<PetKind, (c: string, s: string) => string> = {
  duck: () => '',
  rabbit: (c, s) => `
    <ellipse cx="36" cy="22" rx="8" ry="19" transform="rotate(-10 36 22)" fill="${c}" stroke="${s}" stroke-width="2.2"/>
    <ellipse cx="36" cy="24" rx="4" ry="12" transform="rotate(-10 36 24)" fill="#FFC2DF"/>
    <ellipse cx="64" cy="22" rx="8" ry="19" transform="rotate(10 64 22)" fill="${c}" stroke="${s}" stroke-width="2.2"/>
    <ellipse cx="64" cy="24" rx="4" ry="12" transform="rotate(10 64 24)" fill="#FFC2DF"/>`,
  cat: (c, s) => `
    <path d="M30 36 L24 10 L46 26 Z" fill="${c}" stroke="${s}" stroke-width="2.2" stroke-linejoin="round"/>
    <path d="M70 36 L76 10 L54 26 Z" fill="${c}" stroke="${s}" stroke-width="2.2" stroke-linejoin="round"/>
    <path d="M33 31 L30 18 L41 26 Z" fill="#F9A8D4"/><path d="M67 31 L70 18 L59 26 Z" fill="#F9A8D4"/>`,
  dog: (_c, s) => `
    <ellipse cx="25" cy="46" rx="9" ry="16" transform="rotate(16 25 46)" fill="#C98852" stroke="${s}" stroke-width="2.2"/>
    <ellipse cx="75" cy="46" rx="9" ry="16" transform="rotate(-16 75 46)" fill="#C98852" stroke="${s}" stroke-width="2.2"/>`,
};

const TAIL: Record<PetKind, (c: string, s: string) => string> = {
  duck: (c, s) => `<path d="M65 77 Q83 74 84 66 Q87 79 73 85" fill="${c}" stroke="${s}" stroke-width="2"/>`,
  rabbit: (c, s) => `<circle cx="68" cy="82" r="7" fill="${c}" stroke="${s}" stroke-width="2"/>`,
  cat: (c, s) => `<path d="M69 80 C84 78, 84 62, 76 60" fill="none" stroke="${s}" stroke-width="7" stroke-linecap="round"/><path d="M69 80 C84 78, 84 62, 76 60" fill="none" stroke="${c}" stroke-width="4" stroke-linecap="round"/>`,
  dog: (c, s) => `<path d="M68 80 C82 78, 84 66, 79 62" fill="none" stroke="${s}" stroke-width="7" stroke-linecap="round"/><path d="M68 80 C82 78, 84 66, 79 62" fill="none" stroke="${c}" stroke-width="4" stroke-linecap="round"/>`,
};

function accessorySVG(accessory: string | undefined): string {
  const extra = newPetAccessory(accessory ?? '');
  if (extra) return `<g transform="translate(50 66) scale(.83)">${extra}</g>`;
  switch (accessory) {
    case 'petacc_bow':
      return `<path d="M33 24 C24 18, 20 28, 27 32 Z M33 24 C42 18, 46 28, 39 32 Z" fill="#FF6FA8" stroke="#BE185D" stroke-width="1.4"/><circle cx="33" cy="26" r="2.4" fill="#FDE047"/>`;
    case 'petacc_hat':
      return `<path d="M32 26 C32 12, 68 12, 68 26 Z" fill="#FDE68A" stroke="#D97706" stroke-width="1.8"/><ellipse cx="50" cy="26" rx="26" ry="5" fill="#FDE68A" stroke="#D97706" stroke-width="1.8"/><path d="M34 22 L66 22" stroke="#FF6FA8" stroke-width="3"/>`;
    case 'petacc_flower':
      return `<g transform="translate(68 26)">${[0, 72, 144, 216, 288].map((deg) => `<circle cx="${6 * Math.cos((deg * Math.PI) / 180)}" cy="${6 * Math.sin((deg * Math.PI) / 180)}" r="4.6" fill="#F9A8D4"/>`).join('')}<circle r="3.2" fill="#FDE047"/></g>`;
    default:
      return '';
  }
}

export function renderPetSVG(kind: PetKind, def: PetDef, opts: PetRenderOptions = {}): string {
  const c = def.color;
  const s = def.stroke;
  const sleeping = !!opts.sleeping || opts.action === 'sleep';
  const happy = !!opts.happy && !sleeping;
  const dark = kind === 'dog' ? '#5B2C0F' : kind === 'cat' ? '#7C2D12' : '#4A1D42';
  const eye = (x: number) =>
    sleeping
      ? `<path d="M${x - 5} 48 Q${x} 44 ${x + 5} 48" fill="none" stroke="${dark}" stroke-width="2.4" stroke-linecap="round"/>`
      : happy
        ? `<path d="M${x - 5} 50 Q${x} 43 ${x + 5} 50" fill="none" stroke="${dark}" stroke-width="2.4" stroke-linecap="round"/>`
        : `<circle cx="${x}" cy="48" r="3.1" fill="${dark}"/><circle cx="${x - 1}" cy="47" r="1.1" fill="#fff"/>`;
  const beak = '<path d="M40 55 Q50 50 60 55 Q58 65 50 65 Q42 65 40 55Z" fill="#FB923C" stroke="#C2410C" stroke-width="1.6"/><path d="M42 57 Q50 61 58 57" fill="none" stroke="#C2410C"/>';
  const nose = kind === 'rabbit'  ? `<path d="M47 54 L53 54 L50 58 Z" fill="#FB7185"/>` : `<ellipse cx="50" cy="55" rx="3.2" ry="2.4" fill="${kind === 'dog' ? '#4A2511' : '#FB7185'}"/>`;
  const mouth = happy
    ? `<path d="M44 59 Q50 66 56 59 Z" fill="#FB7185" stroke="#BE185D" stroke-width="1.2"/>`
    : `<path d="M50 58 Q46 62 43 59 M50 58 Q54 62 57 59" fill="none" stroke="${dark}" stroke-width="1.6" stroke-linecap="round"/>`;
  const whiskers = kind === 'rabbit' ? '' : `<path d="M22 52 L33 53 M22 58 L33 57 M78 52 L67 53 M78 58 L67 57" stroke="${s}" stroke-width="1.2" stroke-linecap="round" opacity="0.7"/>`;
  const spots = kind === 'cat' ? `<path d="M38 28 C42 22, 50 24, 50 30 C46 34, 40 33, 38 28 Z" fill="#FDE68A"/>` : kind === 'dog' ? `<ellipse cx="50" cy="38" rx="9" ry="6" fill="#FDE68A" opacity="0.8"/>` : '';

  let fx = '';
  switch (opts.action) {
    case 'feed':
      fx = `<g><path d="M28 92 L72 92 L66 80 L34 80 Z" fill="#FF8AC2" stroke="#DB2777" stroke-width="2"/>${
        kind === 'cat' ? `<path d="M42 80 C46 74, 54 74, 58 80 Z" fill="#FDBA74"/>` : kind === 'rabbit' ? `<path d="M46 80 L50 70 L54 80 Z" fill="#FB7185"/><path d="M48 70 L52 66 M50 70 L50 65" stroke="#34D399" stroke-width="2"/>` : `<path d="M44 78 L56 78 M42 76 a3 3 0 1 0 0.1 0 Z M58 76 a3 3 0 1 0 0.1 0 Z" stroke="#fff" stroke-width="3" stroke-linecap="round"/>`
      }</g>`;
      break;
    case 'play':
      fx = `<circle cx="80" cy="86" r="8" fill="#FDE047" stroke="#F59E0B" stroke-width="1.8"/><path d="M73 83 Q80 88 87 83" fill="none" stroke="#FB7185" stroke-width="2"/>`;
      break;
    case 'brush':
      fx = `<g transform="translate(78 44) rotate(24)"><rect x="-5" y="-14" width="10" height="18" rx="3" fill="#C084FC" stroke="#7E22CE" stroke-width="1.4"/><path d="M-4 4 L4 4 L3 10 L-3 10 Z" fill="#FDE68A"/>${[
        [3, 3],
        [12, -2],
        [9, 8],
      ]
        .map(([x, y]) => `<path d="M${x - 2} ${y - 2} L${x} ${y - 6} L${x + 2} ${y - 2} L${x + 6} ${y} L${x + 2} ${y + 2} L${x} ${y + 6} L${x - 2} ${y + 2} L${x - 6} ${y} Z" fill="#FEF08A"/>`)
        .join('')}</g>`;
      break;
    case 'wash':
      fx = `<g fill="none" stroke="#38BDF8" stroke-width="1.6">${[
        [22, 30, 5],
        [76, 34, 4],
        [80, 60, 6],
        [18, 64, 4],
        [60, 14, 3.5],
      ]
        .map(([x, y, r]) => `<circle cx="${x}" cy="${y}" r="${r}" fill="rgba(224,242,254,0.9)"/>`)
        .join('')}</g><path d="M30 30 C34 20, 44 24, 44 30 C48 22, 58 24, 56 31 C62 28, 66 34, 62 38 L32 38 C26 36, 26 31, 30 30 Z" fill="#FFFFFF" stroke="#BAE6FD" stroke-width="1.6"/>`;
      break;
    case 'pet':
      fx = `<path d="M30 24 C24 18, 20 26, 30 31 C40 26, 36 18, 30 24 Z" fill="#FB7185"/><path d="M72 14 C67 9, 64 16, 72 20 C80 16, 77 9, 72 14 Z" fill="#F9A8D4"/><path d="M84 34 C80 30, 78 35, 84 38 C90 35, 88 30, 84 34 Z" fill="#FB7185"/>`;
      break;
    case 'sleep':
      fx = '';
      break;
  }
  const zzz = sleeping
    ? `<g fill="#A78BFA" font-family="'Comic Sans MS','Microsoft YaHei',sans-serif" font-weight="700"><text x="72" y="26" font-size="13">z</text><text x="82" y="14" font-size="10">z</text></g>`
    : '';

  return `<svg width="${opts.size ?? 96}" height="${opts.size ?? 96}" viewBox="0 0 100 100" class="pet-svg" data-expression="${sleeping ? 'sleeping' : happy ? 'happy' : 'awake'}" role="img" aria-label="${def.name}">
    <ellipse cx="50" cy="94" rx="25" ry="4.5" fill="rgba(219,39,119,0.12)"/>
    ${TAIL[kind](c, s)}
    <ellipse cx="50" cy="76" rx="21" ry="17" fill="${c}" stroke="${s}" stroke-width="2.2"/>
    <ellipse cx="40" cy="91" rx="6.5" ry="3.6" fill="${c}" stroke="${s}" stroke-width="1.6"/>
    <ellipse cx="60" cy="91" rx="6.5" ry="3.6" fill="${c}" stroke="${s}" stroke-width="1.6"/>
    <ellipse cx="50" cy="80" rx="11" ry="8" fill="#FFF" opacity="0.55"/>
    ${EAR[kind](c, s)}
    <circle cx="50" cy="46" r="25" fill="${c}" stroke="${s}" stroke-width="2.2"/>
    ${spots}
    ${eye(40)}${eye(60)}
    <ellipse cx="33" cy="55" rx="4.5" ry="2.8" fill="#FDA4AF" opacity="0.7"/>
    <ellipse cx="67" cy="55" rx="4.5" ry="2.8" fill="#FDA4AF" opacity="0.7"/>
    ${kind === 'duck' ? beak : nose + mouth + whiskers}
    ${accessorySVG(opts.accessory)}
    ${zzz}${fx}
  </svg>`;
}
