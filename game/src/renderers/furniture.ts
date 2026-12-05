/**
 * 家具渲染器。每件家具在自己的 artW × artH 画布里绘制，锚点为「底边中心」，
 * 由 room.artTransform 负责摆到房间的正确位置。
 */
import type { FurnitureDef } from '../core/types';
import { P2_FURNITURE_ART } from './furnitureExpansion';

export interface FurnitureArtOptions {
  /** 房间主题色（床单、地毯等跟着主题变） */
  accent?: string;
  state?: Record<string, string | boolean>;
}

const WOOD = '#E8B98A';
const WOOD_D = '#C98A5B';

function star(cx: number, cy: number, r: number, fill: string, opacity = 1): string {
  const s = r * 0.42;
  return `<path d="M${cx} ${cy - r} L${cx + s} ${cy - s} L${cx + r} ${cy} L${cx + s} ${cy + s} L${cx} ${cy + r} L${cx - s} ${cy + s} L${cx - r} ${cy} L${cx - s} ${cy - s} Z" fill="${fill}" opacity="${opacity}"/>`;
}

function heart(cx: number, cy: number, r: number, fill: string): string {
  return `<path d="M${cx} ${cy + r} C${cx - r} ${cy}, ${cx - r * 0.9} ${cy - r}, ${cx - r * 0.4} ${cy - r} C${cx - r * 0.1} ${cy - r}, ${cx} ${cy - r * 0.5}, ${cx} ${cy - r * 0.4} C${cx} ${cy - r * 0.5}, ${cx + r * 0.1} ${cy - r}, ${cx + r * 0.4} ${cy - r} C${cx + r * 0.9} ${cy - r}, ${cx + r} ${cy}, ${cx} ${cy + r} Z" fill="${fill}"/>`;
}

function miniCupcake(x: number, y: number, s = 1): string {
  return `<g transform="translate(${x} ${y}) scale(${s})"><path d="M-6 0 L6 0 L4.5 8 L-4.5 8 Z" fill="#FBCFE8" stroke="#DB2777" stroke-width="1"/><path d="M-6.5 -0.5 C-6 -7, 0 -10, 0 -11 C0 -10, 6 -7, 6.5 -0.5 Z" fill="#E9D5FF" stroke="#9333EA" stroke-width="1"/><circle cy="-11" r="2" fill="#FB7185"/></g>`;
}

function miniDonut(x: number, y: number, s = 1): string {
  return `<g transform="translate(${x} ${y}) scale(${s})"><ellipse rx="9" ry="7" fill="#F9A8D4" stroke="#DB2777" stroke-width="1"/><ellipse rx="3.4" ry="2.6" fill="#FFF7ED" stroke="#DB2777" stroke-width="0.8"/><path d="M-6 -2 L-4 0 M0 -4 L2 -2 M4 1 L6 3" stroke="#A78BFA" stroke-width="1" stroke-linecap="round"/></g>`;
}

const ART: Record<string, (o: FurnitureArtOptions) => string> = {
  bed: ({ accent = '#FF8AC2', state }) => {
    const sleeping = !!state?.sleeping;
    return `
      <rect x="4" y="2" width="72" height="44" rx="14" fill="#F9A8D4" stroke="#DB2777" stroke-width="2.2"/>
      <circle cx="12" cy="8" r="8" fill="#F9A8D4" stroke="#DB2777" stroke-width="2.2"/>
      <circle cx="68" cy="8" r="8" fill="#F9A8D4" stroke="#DB2777" stroke-width="2.2"/>
      ${star(40, 22, 7, '#FEF08A')}
      <rect x="8" y="38" width="64" height="72" rx="10" fill="#FFFFFF" stroke="#FBCFE8" stroke-width="2"/>
      <ellipse cx="40" cy="50" rx="21" ry="9" fill="#FFFDF5" stroke="#C4B5FD" stroke-width="1.8"/>
      ${
        sleeping
          ? `<circle cx="40" cy="49" r="11" fill="#FFE2CE" stroke="#F5C2A8" stroke-width="1.2"/>
             <path d="M29 47 C29 34, 51 34, 51 47 C47 40, 33 40, 29 47 Z" fill="#FCD34D" stroke="#D97706" stroke-width="1"/>
             <path d="M34 51 Q36 53 38 51 M42 51 Q44 53 46 51" fill="none" stroke="#4A1D42" stroke-width="1.3" stroke-linecap="round"/>`
          : ''
      }
      <path d="M8 ${sleeping ? 58 : 64} Q16 ${sleeping ? 52 : 58} 24 ${sleeping ? 58 : 64} Q32 ${sleeping ? 52 : 58} 40 ${sleeping ? 58 : 64} Q48 ${sleeping ? 52 : 58} 56 ${sleeping ? 58 : 64} Q64 ${sleeping ? 52 : 58} 72 ${sleeping ? 58 : 64} L72 100 Q72 110 62 110 L18 110 Q8 110 8 100 Z" fill="${accent}" stroke="#FFFFFF" stroke-width="2"/>
      <circle cx="24" cy="82" r="2.4" fill="#FFFFFF" opacity="0.85"/><circle cx="44" cy="92" r="2.4" fill="#FFFFFF" opacity="0.85"/><circle cx="58" cy="78" r="2.4" fill="#FFFFFF" opacity="0.85"/><circle cx="34" cy="100" r="2" fill="#FFFFFF" opacity="0.7"/>
      <rect x="10" y="108" width="7" height="10" rx="2" fill="${WOOD_D}"/><rect x="63" y="108" width="7" height="10" rx="2" fill="${WOOD_D}"/>`;
  },
  table: ({ state }) => `
      <path d="M10 34 L14 68 L22 68 L24 38 M56 38 L58 68 L66 68 L70 34" fill="${WOOD}" stroke="#D97706" stroke-width="2" stroke-linejoin="round"/>
      <path d="M6 33 L74 33 L70 46 L10 46 Z" fill="#FFE4F0" stroke="#F9A8D4" stroke-width="2" stroke-linejoin="round"/>
      <ellipse cx="40" cy="33" rx="34" ry="11" fill="#FFF7FA" stroke="#F9A8D4" stroke-width="2"/>
      <ellipse cx="40" cy="33" rx="23" ry="6.5" fill="none" stroke="#FDE68A" stroke-width="1.4" stroke-dasharray="3 2"/>
      ${
        state?.tea
          ? `<ellipse cx="31" cy="30" rx="8" ry="2.8" fill="#fff" stroke="#A855F7" stroke-width="1"/><path d="M27 21 L35 21 L34 28 L28 28 Z" fill="#FFF" stroke="#A855F7" stroke-width="1.3"/><path d="M35 22 C38.5 22, 38.5 26, 35 26" fill="none" stroke="#A855F7" stroke-width="1.3"/>
             <ellipse cx="50" cy="28" rx="8" ry="6" fill="#C084FC" stroke="#7E22CE" stroke-width="1.4"/><path d="M42 27 L37 23" stroke="#7E22CE" stroke-width="2.2" stroke-linecap="round"/><path d="M53 22 C56 19, 51 16, 54 13" fill="none" stroke="#A78BFA" stroke-width="1.4"/><circle cx="50" cy="21" r="1.6" fill="#FDE047"/>`
          : ''
      }`,
  rug: ({ accent = '#7C9CF5' }) => `
      <ellipse cx="60" cy="40" rx="56" ry="34" fill="#FFFFFF" stroke="#C7D2FE" stroke-width="2.4"/>
      <ellipse cx="60" cy="40" rx="43" ry="24" fill="none" stroke="${accent}" stroke-width="2" stroke-dasharray="5 4" opacity="0.7"/>
      ${star(60, 40, 7, accent, 0.8)}${star(36, 34, 4, accent, 0.6)}${star(84, 34, 4, accent, 0.6)}${star(48, 52, 3, accent, 0.5)}${star(72, 52, 3, accent, 0.5)}`,
  lamp: ({ state }) => `
      ${state?.on ? '<circle cx="22" cy="54" r="26" fill="rgba(253,230,138,0.5)"/>' : ''}
      <ellipse cx="22" cy="99" rx="13" ry="4.5" fill="#FBBF24" stroke="#B45309" stroke-width="1.6"/>
      <rect x="19.5" y="46" width="5" height="52" rx="2.5" fill="#FBBF24" stroke="#B45309" stroke-width="1.2"/>
      <path d="M8 48 L36 48 L31 16 L13 16 Z" fill="${state?.on ? '#FEF08A' : '#FDE68A'}" stroke="#F59E0B" stroke-width="2" stroke-linejoin="round"/>
      ${star(22, 32, 6, '#FB7185')}`,
  wardrobe: ({ state }) => `
      <path d="M6 28 Q40 6 74 28 L74 32 L6 32 Z" fill="#C084FC" stroke="#7E22CE" stroke-width="2"/>
      <rect x="6" y="30" width="68" height="94" rx="8" fill="#E9D5FF" stroke="#A855F7" stroke-width="2.2"/>
      <rect x="10" y="36" width="60" height="26" rx="5" fill="#F3E8FF" stroke="#C084FC" stroke-width="1.4"/>
      <circle cx="40" cy="49" r="3.2" fill="#FBBF24"/>
      ${
        state?.open
          ? `<rect x="12" y="66" width="56" height="54" rx="4" fill="#FFF7FA" stroke="#FBCFE8" stroke-width="1.4"/>
             <path d="M14 70 L66 70" stroke="#F9A8D4" stroke-width="2"/>
             <path d="M22 72 L22 80 L14 100 L30 100 L22 80" fill="#FF8AC2" stroke="#fff" stroke-width="1"/><path d="M40 72 L40 80 L32 100 L48 100 L40 80" fill="#60A5FA" stroke="#fff" stroke-width="1"/><path d="M58 72 L58 80 L50 100 L66 100 L58 80" fill="#FBBF24" stroke="#fff" stroke-width="1"/>`
          : `<line x1="40" y1="68" x2="40" y2="120" stroke="#A855F7" stroke-width="2"/><circle cx="34" cy="93" r="2.8" fill="#FBBF24"/><circle cx="46" cy="93" r="2.8" fill="#FBBF24"/>${heart(20, 82, 4, '#F9A8D4')}${heart(60, 82, 4, '#F9A8D4')}`
      }
      <rect x="10" y="122" width="8" height="6" rx="2" fill="#7E22CE"/><rect x="62" y="122" width="8" height="6" rx="2" fill="#7E22CE"/>`,
  sofa: () => `
      <rect x="14" y="8" width="92" height="32" rx="13" fill="#FBCFE8" stroke="#F472B6" stroke-width="2.2"/>
      <rect x="6" y="32" width="108" height="26" rx="11" fill="#F9A8D4" stroke="#F472B6" stroke-width="2.2"/>
      <path d="M60 35 L60 56" stroke="#F472B6" stroke-width="1.6"/>
      <rect x="2" y="22" width="20" height="36" rx="9" fill="#FBCFE8" stroke="#F472B6" stroke-width="2.2"/>
      <rect x="98" y="22" width="20" height="36" rx="9" fill="#FBCFE8" stroke="#F472B6" stroke-width="2.2"/>
      <rect x="12" y="58" width="7" height="9" rx="2" fill="${WOOD_D}"/><rect x="101" y="58" width="7" height="9" rx="2" fill="${WOOD_D}"/>`,
  bookshelf: () => `
      <rect x="6" y="4" width="68" height="110" rx="6" fill="${WOOD}" stroke="#D97706" stroke-width="2.2"/>
      <g stroke="#fff" stroke-width="1">
        <rect x="12" y="12" width="7" height="25" fill="#FF8AC2"/><rect x="21" y="16" width="8" height="21" fill="#60A5FA"/><rect x="31" y="13" width="6" height="24" fill="#FDE047"/><rect x="39" y="18" width="9" height="19" fill="#6EE7B7"/><rect x="50" y="12" width="7" height="25" fill="#C084FC"/><path d="M60 37 L60 15 L68 20 L68 37 Z" fill="#FB7185"/>
        <rect x="12" y="48" width="8" height="25" fill="#6EE7B7"/><rect x="22" y="52" width="6" height="21" fill="#FB7185"/><rect x="30" y="47" width="9" height="26" fill="#60A5FA"/><ellipse cx="54" cy="61" rx="9" ry="8" fill="#FBCFE8"/><circle cx="54" cy="61" r="4" fill="#E5AE78"/>
        <rect x="12" y="84" width="10" height="25" fill="#FDE047"/><rect x="24" y="88" width="7" height="21" fill="#C084FC"/><rect x="33" y="85" width="9" height="24" fill="#FF8AC2"/><rect x="46" y="94" width="22" height="15" rx="2" fill="#A78BFA"/>
      </g>
      <rect x="8" y="38" width="64" height="5" fill="${WOOD_D}"/><rect x="8" y="74" width="64" height="5" fill="${WOOD_D}"/><rect x="8" y="110" width="64" height="4" fill="${WOOD_D}"/>`,
  painting: () => `
      <rect x="2" y="2" width="76" height="46" rx="6" fill="#FBBF24" stroke="#B45309" stroke-width="2.2"/>
      <rect x="8" y="8" width="64" height="34" rx="3" fill="#E0F2FE"/>
      <path d="M14 40 Q40 8 66 40" stroke="#FB7185" stroke-width="4" fill="none"/><path d="M19 40 Q40 16 61 40" stroke="#FDE047" stroke-width="4" fill="none"/><path d="M24 40 Q40 24 56 40" stroke="#6EE7B7" stroke-width="4" fill="none"/>
      <ellipse cx="24" cy="39" rx="8" ry="4.5" fill="#fff"/><ellipse cx="56" cy="39" rx="8" ry="4.5" fill="#fff"/>${star(62, 15, 3.5, '#FDE047')}`,
  clock: () => {
    const now = new Date();
    const hDeg = (((now.getHours() % 12) + now.getMinutes() / 60) * 30).toFixed(1);
    const mDeg = ((now.getMinutes() + now.getSeconds() / 60) * 6).toFixed(1);
    const sDeg = (now.getSeconds() * 6).toFixed(1);
    return `
      <path d="M10 18 L6 4 L19 11 Z" fill="#F9A8D4" stroke="#DB2777" stroke-width="1.8" stroke-linejoin="round"/>
      <path d="M34 18 L38 4 L25 11 Z" fill="#F9A8D4" stroke="#DB2777" stroke-width="1.8" stroke-linejoin="round"/>
      <circle cx="22" cy="27" r="19" fill="#FFF" stroke="#F472B6" stroke-width="2.4"/>
      <line x1="22" y1="10" x2="22" y2="13" stroke="#F472B6" stroke-width="1.6" stroke-linecap="round"/>
      <line x1="39" y1="27" x2="36" y2="27" stroke="#F472B6" stroke-width="1.6" stroke-linecap="round"/>
      <line x1="22" y1="44" x2="22" y2="41" stroke="#F472B6" stroke-width="1.6" stroke-linecap="round"/>
      <line x1="5" y1="27" x2="8" y2="27" stroke="#F472B6" stroke-width="1.6" stroke-linecap="round"/>
      <circle cx="15" cy="24" r="1.4" fill="#FDA4AF"/><circle cx="29" cy="24" r="1.4" fill="#FDA4AF"/>
      <line data-clock-hour="1" x1="22" y1="27" x2="22" y2="17" stroke="#4A1D42" stroke-width="2.4" stroke-linecap="round" transform="rotate(${hDeg} 22 27)"/>
      <line data-clock-min="1" x1="22" y1="27" x2="22" y2="13" stroke="#4A1D42" stroke-width="1.8" stroke-linecap="round" transform="rotate(${mDeg} 22 27)"/>
      <line data-clock-sec="1" x1="22" y1="29" x2="22" y2="12" stroke="#EC4899" stroke-width="1.1" stroke-linecap="round" transform="rotate(${sDeg} 22 27)"/>
      <circle cx="22" cy="27" r="2.2" fill="#EC4899"/>`;
  },
  wallshelf: () => `
      <path d="M12 26 L13 16 L23 16 L24 26 Z" fill="#FDBA74" stroke="#EA580C" stroke-width="1.4"/>
      <path d="M18 17 L18 12" stroke="#059669" stroke-width="1.6"/><circle cx="18" cy="11" r="4" fill="#F9A8D4"/><circle cx="18" cy="11" r="1.6" fill="#FDE047"/>
      ${star(44, 17, 7, '#FDE047')}<rect x="40" y="23" width="8" height="3" rx="1" fill="#F59E0B"/>
      <rect x="56" y="21" width="18" height="5" rx="1" fill="#93C5FD"/><rect x="58" y="16" width="14" height="5" rx="1" fill="#F9A8D4"/>
      <rect x="2" y="26" width="76" height="8" rx="3" fill="${WOOD}" stroke="#D97706" stroke-width="1.8"/>`,
  teddy: () => `
      <circle cx="12" cy="12" r="6" fill="#D99B66" stroke="#92400E" stroke-width="1.6"/><circle cx="28" cy="12" r="6" fill="#D99B66" stroke="#92400E" stroke-width="1.6"/>
      <ellipse cx="20" cy="33" rx="11" ry="11" fill="#E5AE78" stroke="#92400E" stroke-width="1.8"/>
      <ellipse cx="20" cy="34" rx="6" ry="6.5" fill="#FFF3D6"/>
      <circle cx="20" cy="19" r="12" fill="#E5AE78" stroke="#92400E" stroke-width="1.8"/>
      <circle cx="15.5" cy="17" r="1.7" fill="#4A1D42"/><circle cx="24.5" cy="17" r="1.7" fill="#4A1D42"/><ellipse cx="20" cy="22" rx="2.4" ry="1.8" fill="#78350F"/>`,
  plant: () => `
      <ellipse cx="20" cy="22" rx="6" ry="14" transform="rotate(-28 20 22)" fill="#6EE7B7" stroke="#059669" stroke-width="1.4"/>
      <ellipse cx="26" cy="20" rx="6" ry="15" transform="rotate(22 26 20)" fill="#34D399" stroke="#059669" stroke-width="1.4"/>
      <path d="M23 36 L23 18" stroke="#059669" stroke-width="2"/>
      <circle cx="23" cy="13" r="5" fill="#F9A8D4" stroke="#DB2777" stroke-width="1.2"/><circle cx="23" cy="13" r="2" fill="#FDE047"/>
      <path d="M11 39 L35 39 L32 58 L14 58 Z" fill="#FDBA74" stroke="#EA580C" stroke-width="1.8"/>
      <rect x="8" y="34" width="30" height="7" rx="3" fill="#FDBA74" stroke="#EA580C" stroke-width="1.8"/>`,
  vanity: () => `
      <ellipse cx="40" cy="30" rx="22" ry="27" fill="#FBBF24" stroke="#B45309" stroke-width="2"/>
      <ellipse cx="40" cy="30" rx="18" ry="23" fill="#E0F2FE" stroke="#BAE6FD"/>
      <path d="M30 20 C34 12, 44 12, 48 18" stroke="#fff" stroke-width="3" fill="none" stroke-linecap="round"/>
      <rect x="26" y="48" width="8" height="12" rx="2" fill="#C084FC" stroke="#7E22CE"/><rect x="44" y="51" width="10" height="9" rx="2" fill="#FDE047" stroke="#D97706"/>
      <rect x="4" y="60" width="72" height="9" rx="4" fill="#F9A8D4" stroke="#DB2777" stroke-width="2"/>
      <path d="M10 69 L12 105 L20 105 L22 69 M58 69 L60 105 L68 105 L70 69" fill="#FBCFE8" stroke="#DB2777" stroke-width="2" stroke-linejoin="round"/>
      <rect x="26" y="73" width="28" height="14" rx="4" fill="#FFF" stroke="#F9A8D4" stroke-width="1.6"/><circle cx="40" cy="80" r="2.2" fill="#FBBF24"/>`,
  toybox: ({ state }) => `
      <rect x="4" y="22" width="72" height="32" rx="6" fill="#BAE6FD" stroke="#38BDF8" stroke-width="2.2"/>
      ${star(40, 40, 8, '#FDE047')}
      ${
        state?.open
          ? `<path d="M8 20 L72 8 L73 14 L9 26 Z" fill="#E0F2FE" stroke="#38BDF8" stroke-width="2.2" stroke-linejoin="round"/>
             <circle cx="26" cy="20" r="6" fill="#FB7185"/><rect x="38" y="12" width="10" height="10" rx="2" fill="#FDE047" stroke="#D97706"/><circle cx="58" cy="19" r="5" fill="#34D399"/>`
          : `<rect x="2" y="14" width="76" height="10" rx="5" fill="#E0F2FE" stroke="#38BDF8" stroke-width="2.2"/>`
      }`,
  petbed: ({ accent = '#FF8AC2' }) => `
      <path d="M4 25 C4 6, 76 6, 76 25" fill="#FED7AA" stroke="#EA580C" stroke-width="2.2"/>
      <ellipse cx="40" cy="26" rx="38" ry="13" fill="#FDBA74" stroke="#EA580C" stroke-width="2.2"/>
      <ellipse cx="40" cy="28" rx="28" ry="8" fill="#FFF7ED"/>
      ${heart(40, 28, 4.5, accent)}`,
  nightlight: ({ state }) => `
      ${state?.on ? '<circle cx="20" cy="22" r="18" fill="rgba(254,240,138,0.55)"/>' : ''}
      <path d="M24 5 C12 7, 8 24, 18 34 C22 38, 30 38, 34 34 C24 36, 16 26, 18 16 C19 11, 21 7, 24 5 Z" fill="#FEF08A" stroke="#F59E0B" stroke-width="1.6"/>
      <rect x="14" y="42" width="12" height="8" rx="2" fill="#FBBF24" stroke="#B45309" stroke-width="1.4"/>
      <ellipse cx="20" cy="51" rx="12" ry="3.5" fill="#FBBF24" stroke="#B45309" stroke-width="1.4"/>`,
  teaset: () => `
      <ellipse cx="17" cy="17" rx="10" ry="7.5" fill="#C084FC" stroke="#7E22CE" stroke-width="1.4"/>
      <path d="M7 16 L2 12" stroke="#7E22CE" stroke-width="2.2" stroke-linecap="round"/>
      <path d="M24 15 C29 15, 29 21, 24 20" fill="none" stroke="#7E22CE" stroke-width="1.4"/>
      <ellipse cx="17" cy="9.5" rx="4" ry="2" fill="#E9D5FF" stroke="#7E22CE"/><circle cx="17" cy="6.8" r="1.6" fill="#FDE047"/>
      <path d="M30 18 L39 18 L37.5 25.5 L31.5 25.5 Z" fill="#FFF" stroke="#A855F7" stroke-width="1.2"/>
      <path d="M23 13 Q26 9 24 6 M34 14 Q37 10 35 7" stroke="#C4B5FD" stroke-width="1.2" fill="none" stroke-linecap="round"/>`,
  flower: ({ accent = '#FF8AC2' }) => `
      <path d="M20 31 L12 14 M20 31 L20 10 M20 31 L28 14" stroke="#34D399" stroke-width="1.8"/>
      <circle cx="12" cy="12" r="4.5" fill="${accent}" stroke="#DB2777" stroke-width="1"/><circle cx="12" cy="12" r="1.8" fill="#FDE047"/>
      <circle cx="20" cy="8" r="4.5" fill="#FFF" stroke="#C4B5FD" stroke-width="1"/><circle cx="20" cy="8" r="1.8" fill="#FDE047"/>
      <circle cx="28" cy="12" r="4.5" fill="${accent}" stroke="#DB2777" stroke-width="1"/><circle cx="28" cy="12" r="1.8" fill="#FDE047"/>
      <path d="M14 28 C10 38, 12 48, 20 48 C28 48, 30 38, 26 28 Z" fill="#BAE6FD" stroke="#38BDF8" stroke-width="1.8"/>`,
  musicbox: ({ state }) => `
      <path d="M4 15 L8 4 L36 4 L36 15 Z" fill="#FBCFE8" stroke="#DB2777" stroke-width="1.8" stroke-linejoin="round"/>
      ${star(22, 9.5, 3.6, '#FDE047')}
      <rect x="4" y="14" width="32" height="16" rx="4" fill="#F9A8D4" stroke="#DB2777" stroke-width="1.8"/>
      ${state?.playing ? '<circle cx="32" cy="6" r="1.8" fill="#7E22CE"/><path d="M33.8 6 L33.8 0.5" stroke="#7E22CE" stroke-width="1.2"/><circle cx="8" cy="8" r="1.8" fill="#7E22CE"/><path d="M9.8 8 L9.8 2.5" stroke="#7E22CE" stroke-width="1.2"/>' : ''}
      <circle cx="12" cy="22" r="2" fill="#fff"/><circle cx="28" cy="22" r="2" fill="#fff"/>`,
  mirror: () => `
      <path d="M12 97 L23 72 L34 97" fill="none" stroke="#B45309" stroke-width="2.4" stroke-linecap="round"/>
      <ellipse cx="23" cy="42" rx="20" ry="38" fill="#FBBF24" stroke="#B45309" stroke-width="2"/>
      <ellipse cx="23" cy="42" rx="16" ry="34" fill="#E0F2FE" stroke="#BAE6FD"/>
      <path d="M14 28 C18 18, 28 16, 32 22" stroke="#fff" stroke-width="3.2" fill="none" stroke-linecap="round"/>
      <circle cx="23" cy="4" r="3.4" fill="#FDE047" stroke="#B45309"/>`,
  dresser: ({ state }) => `
      <rect x="4" y="6" width="72" height="64" rx="8" fill="#FBCFE8" stroke="#F472B6" stroke-width="2.2"/>
      ${heart(66, 20, 3.6, '#F472B6')}${heart(14, 38, 3.6, '#F472B6')}${star(66, 57, 4, '#FBBF24')}
      <rect x="10" y="12" width="52" height="15" rx="4" fill="#FFF7FA" stroke="#F9A8D4" stroke-width="1.4"/><circle cx="36" cy="19.5" r="2.2" fill="#FBBF24"/>
      <rect x="10" y="31" width="52" height="15" rx="4" fill="#FFF7FA" stroke="#F9A8D4" stroke-width="1.4"/><circle cx="36" cy="38.5" r="2.2" fill="#FBBF24"/>
      ${
        state?.open
          ? `<path d="M14 50 L64 50 L60 74 L18 74 Z" fill="#F9A8D4" stroke="#DB2777" stroke-width="1.4"/><rect x="20" y="54" width="18" height="12" rx="2" fill="#E9D5FF"/><rect x="40" y="56" width="14" height="10" rx="2" fill="#FDE047"/><circle cx="37" cy="66" r="2.2" fill="#fff"/>`
          : `<rect x="10" y="50" width="52" height="15" rx="4" fill="#FFF7FA" stroke="#F9A8D4" stroke-width="1.4"/><circle cx="36" cy="57.5" r="2.2" fill="#FBBF24"/>`
      }
      <rect x="10" y="70" width="8" height="7" rx="2" fill="#DB2777"/><rect x="62" y="70" width="8" height="7" rx="2" fill="#DB2777"/>`,
  cushion: ({ accent = '#FF8AC2' }) => `
      <ellipse cx="20" cy="13" rx="19" ry="10" fill="${accent}" stroke="#DB2777" stroke-width="2"/>
      <ellipse cx="20" cy="11.5" rx="14" ry="6.5" fill="none" stroke="#FFD1E8" stroke-width="1.4"/>
      <ellipse cx="12" cy="11" rx="1.1" ry="1.7" fill="#FDE047"/><ellipse cx="20" cy="15" rx="1.1" ry="1.7" fill="#FDE047"/><ellipse cx="28" cy="11" rx="1.1" ry="1.7" fill="#FDE047"/><ellipse cx="20" cy="8" rx="1.1" ry="1.7" fill="#FDE047"/>`,
  counter: () => `
      <rect x="10" y="30" width="100" height="36" rx="4" fill="#FDE68A" stroke="#D97706" stroke-width="2"/>
      <path d="M30 30 L30 66 M50 30 L50 66 M70 30 L70 66 M90 30 L90 66" stroke="#FCA5A5" stroke-width="8" opacity="0.5"/>
      <ellipse cx="60" cy="48" rx="10" ry="9" fill="#F9A8D4" stroke="#DB2777" stroke-width="1.6"/><ellipse cx="60" cy="48" rx="3.8" ry="3.4" fill="#FDE68A" stroke="#DB2777" stroke-width="1.2"/>
      <path d="M22 22 L22 12 L32 10 L32 22 Z" fill="#FFFBEB" stroke="#F59E0B" stroke-width="1.4"/><path d="M22 15 L32 13" stroke="#FDA4AF" stroke-width="2.4"/><path d="M26 10 C23 8, 26 5, 27 4" stroke="#F43F5E" stroke-width="3" stroke-linecap="round"/>
      <path d="M84 22 L84 13 L96 13 L96 22 Z" fill="#FDE2C8" stroke="#B45309" stroke-width="1.4"/><path d="M88 14 L90 6" stroke="#EC4899" stroke-width="2" stroke-linecap="round"/>
      <rect x="2" y="22" width="116" height="12" rx="6" fill="#FFF7ED" stroke="#D97706" stroke-width="2"/>`,
  btable: () => `
      <path d="M10 34 L14 67 L22 67 L24 38 M56 38 L58 67 L66 67 L70 34" fill="${WOOD}" stroke="#D97706" stroke-width="2" stroke-linejoin="round"/>
      <ellipse cx="40" cy="32" rx="36" ry="13" fill="#FFF7FA" stroke="#F9A8D4" stroke-width="2.2"/>
      <g fill="#FBCFE8"><circle cx="22" cy="31" r="2.4"/><circle cx="34" cy="28" r="2.4"/><circle cx="46" cy="31" r="2.4"/><circle cx="58" cy="33" r="2.4"/><circle cx="28" cy="36" r="2.4"/><circle cx="52" cy="38" r="2.4"/><circle cx="40" cy="38" r="2.4"/></g>
      <ellipse cx="40" cy="29" rx="10" ry="3.4" fill="#fff" stroke="#C084FC" stroke-width="1"/>
      <path d="M33 21 L47 21 L45 28 L35 28 Z" fill="#E9D5FF" stroke="#7E22CE" stroke-width="1.4"/>
      <path d="M47 22 C51 22, 51 26, 47 26" fill="none" stroke="#7E22CE" stroke-width="1.4"/>`,
  sign: () => `
      <path d="M20 0 L24 16 M100 0 L96 16" stroke="#B45309" stroke-width="2.2" stroke-linecap="round"/>
      <rect x="4" y="14" width="112" height="42" rx="12" fill="#FF8AC2" stroke="#DB2777" stroke-width="2.6"/>
      <ellipse cx="30" cy="35" rx="13" ry="11" fill="#FDE68A" stroke="#D97706" stroke-width="1.6"/>
      <path d="M18 32 C24 24, 36 24, 42 32" stroke="#F472B6" stroke-width="3.4" fill="none" stroke-linecap="round"/>
      <ellipse cx="30" cy="35" rx="4.6" ry="3.8" fill="#FF8AC2" stroke="#DB2777" stroke-width="1"/>
      <path d="M22 30 L24 31 M30 27 L31 29 M37 31 L35 32" stroke="#A78BFA" stroke-width="1.4" stroke-linecap="round"/>
      ${star(66, 35, 6, '#FDE047')}${heart(86, 35, 6.5, '#FFFFFF')}${star(106, 35, 6, '#FDE047')}`,
  menu: () => `
      <path d="M6 58 L14 6 L26 6 L34 58 Z" fill="#FFF7ED" stroke="#B45309" stroke-width="2" stroke-linejoin="round"/>
      ${miniCupcake(20, 24, 0.9)}
      <path d="M16 31 L24 31 M17 35 L23 35 M17 39 L22 39" stroke="#C4B5FD" stroke-width="1.3" stroke-linecap="round"/>
      <path d="M16 46 L24 46 M17 50 L23 50" stroke="#F9A8D4" stroke-width="1.3" stroke-linecap="round"/>`,
  displayshelf: () => `
      <rect x="6" y="4" width="68" height="104" rx="6" fill="#FBCFE8" stroke="#F472B6" stroke-width="2.2"/>
      <rect x="12" y="10" width="56" height="92" rx="3" fill="#F0F9FF" stroke="#BAE6FD" stroke-width="1.2"/>
      ${miniCupcake(24, 30, 0.85)}${miniDonut(50, 30, 0.8)}
      <rect x="12" y="38" width="56" height="5" fill="#F472B6"/>
      <path d="M20 68 L20 58 L32 52 L32 68 Z" fill="#FFFBEB" stroke="#F59E0B" stroke-width="1.2"/><path d="M20 60 L32 54" stroke="#FDA4AF" stroke-width="2.4"/><path d="M26 52 C23 50, 26 47, 27 46" stroke="#F43F5E" stroke-width="2.6" stroke-linecap="round"/>
      <circle cx="50" cy="61" r="6" fill="#FDE68A" stroke="#D97706" stroke-width="1.2"/><circle cx="48" cy="59" r="1" fill="#B45309"/><circle cx="52" cy="62" r="1" fill="#B45309"/>
      <rect x="12" y="72" width="56" height="5" fill="#F472B6"/>
      ${miniDonut(26, 92, 0.85)}${miniCupcake(50, 100, 0.8)}
      <path d="M16 92 L56 14" stroke="rgba(255,255,255,0.55)" stroke-width="4"/>`,
  oven: ({ state }) => `
      <rect x="6" y="6" width="68" height="78" rx="8" fill="#DDD6FE" stroke="#8B5CF6" stroke-width="2.2"/>
      <circle cx="18" cy="16" r="3.4" fill="#fff" stroke="#7C3AED" stroke-width="1.4"/><circle cx="30" cy="16" r="3.4" fill="#fff" stroke="#7C3AED" stroke-width="1.4"/>
      <rect x="44" y="13" width="24" height="6" rx="3" fill="#A78BFA"/>
      <rect x="14" y="26" width="52" height="34" rx="6" fill="#312E81" stroke="#7C3AED" stroke-width="2"/>
      <rect x="18" y="30" width="44" height="26" rx="4" fill="${state?.bake ? '#FEF08A' : '#FDE68A'}" opacity="${state?.bake ? 1 : 0.8}"/>
      <ellipse cx="40" cy="47" rx="13" ry="6" fill="#FDBA74" stroke="#D97706" stroke-width="1.2"/><path d="M33 45 Q40 40 47 45" stroke="#FCD34D" stroke-width="2" fill="none"/>
      <rect x="14" y="66" width="52" height="6" rx="3" fill="#A78BFA"/>
      <rect x="12" y="84" width="8" height="6" rx="2" fill="#7C3AED"/><rect x="60" y="84" width="8" height="6" rx="2" fill="#7C3AED"/>`,
  // ───────── P1 新家具 ─────────
  // 落地鲜花架：两层白色小梯架，摆着三盆花。点一下（bloom）花从花苞开成花
  flower_stand: ({ state }) => {
    const open = !!state?.bloom;
    const pot = (x: number, y: number, color: string) =>
      `<path d="M${x} ${y - 8} L${x} ${y - 20} M${x - 2} ${y - 10} L${x - 8} ${y - 14} M${x + 2} ${y - 12} L${x + 8} ${y - 16}" fill="none" stroke="#10B981" stroke-width="1.8" stroke-linecap="round"/>` +
      (open
        ? `${[0, 72, 144, 216, 288].map((deg) => `<circle cx="${(x + 4.6 * Math.cos((deg * Math.PI) / 180)).toFixed(1)}" cy="${(y - 21 + 4.6 * Math.sin((deg * Math.PI) / 180)).toFixed(1)}" r="3.7" fill="${color}"/>`).join('')}<circle cx="${x}" cy="${y - 21}" r="2.2" fill="#FDE047"/>`
        : `<ellipse cx="${x}" cy="${y - 20}" rx="3.4" ry="4.8" fill="#A7F3D0" stroke="#34D399" stroke-width="1.2"/>`) +
      `<path d="M${x - 8} ${y - 9} L${x + 8} ${y - 9} L${x + 6} ${y} L${x - 6} ${y} Z" fill="#FDBA74" stroke="#EA580C" stroke-width="1.5" stroke-linejoin="round"/>`;
    return `
      <rect x="8" y="14" width="5" height="88" rx="2.5" fill="#FFFFFF" stroke="#F9A8D4" stroke-width="1.8"/>
      <rect x="67" y="14" width="5" height="88" rx="2.5" fill="#FFFFFF" stroke="#F9A8D4" stroke-width="1.8"/>
      ${pot(22, 40, '#FB7185')}${pot(58, 40, '#FDE047')}${pot(40, 77, '#C4B5FD')}
      <rect x="4" y="40" width="72" height="7" rx="3.5" fill="#FBCFE8" stroke="#F472B6" stroke-width="1.8"/>
      <rect x="4" y="77" width="72" height="7" rx="3.5" fill="#FBCFE8" stroke="#F472B6" stroke-width="1.8"/>
      <rect x="0" y="100" width="80" height="6" rx="3" fill="#F9A8D4"/>`;
  },
  // 星星小帐篷：紫色的小尖帐篷。可以开灯（门帘里透出暖光），小伙伴可以待在里面
  star_tent: ({ state }) => `
      ${state?.on ? '<ellipse cx="42" cy="84" rx="40" ry="12" fill="rgba(253,230,138,0.55)"/>' : ''}
      <path d="M34 16 L30 3 M50 16 L54 3" stroke="#D97706" stroke-width="2.6" stroke-linecap="round"/>
      <path d="M4 92 L42 8 L80 92 Z" fill="#C4B5FD" stroke="#7C3AED" stroke-width="2.2" stroke-linejoin="round"/>
      <path d="M19 59 L65 59 M27 41 L57 41 M34 25 L50 25" stroke="#FDE047" stroke-width="3" stroke-linecap="round"/>
      ${star(42, 31, 5.5, '#FDE047')}${star(22, 76, 4, '#FFFFFF')}${star(62, 76, 4, '#FFFFFF')}${heart(42, 84, 4, '#F9A8D4')}
      <path d="M29 92 L42 52 L55 92 Z" fill="${state?.on ? '#FFF7C2' : '#4C1D95'}" stroke="#7C3AED" stroke-width="1.6" stroke-linejoin="round"/>
      <rect x="2" y="90" width="80" height="6" rx="3" fill="#E9D5FF" stroke="#C4B5FD" stroke-width="1.2"/>`,
  // 泡泡宠物浴盆：给小伙伴洗澡的圆浴盆。点一下（bubbles）搓出泡泡
  pet_tub: ({ state }) => `
      <ellipse cx="40" cy="50" rx="34" ry="5" fill="rgba(120, 80, 140, 0.12)"/>
      <path d="M72 26 L72 14 Q72 6 63 8" fill="none" stroke="#38BDF8" stroke-width="3.2" stroke-linecap="round"/>
      <path d="M6 24 L10 45 Q12 53 22 53 L58 53 Q68 53 70 45 L74 24 Z" fill="#FFFFFF" stroke="#93C5FD" stroke-width="2.2" stroke-linejoin="round"/>
      <ellipse cx="40" cy="24" rx="34" ry="9" fill="#BAE6FD" stroke="#93C5FD" stroke-width="2"/>
      <ellipse cx="40" cy="24" rx="27" ry="6" fill="#E0F2FE"/>
      <path d="M18 38 Q22 34 26 38 M50 44 Q54 40 58 44" stroke="#38BDF8" stroke-width="2" fill="none" stroke-linecap="round"/>
      ${
        state?.bubbles
          ? `<path d="M12 21 Q18 12 24 20 Q30 11 36 19 Q42 10 48 19 Q54 11 60 20 Q64 13 68 21" fill="#FFFFFF" stroke="#E0F2FE" stroke-width="1.4"/>
             <circle cx="30" cy="12" r="4" fill="rgba(255,255,255,0.9)" stroke="#93C5FD" stroke-width="1.2"/><circle cx="43" cy="5" r="5.5" fill="rgba(255,255,255,0.9)" stroke="#93C5FD" stroke-width="1.2"/><circle cx="56" cy="11" r="3.4" fill="rgba(255,255,255,0.9)" stroke="#93C5FD" stroke-width="1.2"/><circle cx="20" cy="5" r="2.8" fill="rgba(255,255,255,0.9)" stroke="#93C5FD" stroke-width="1.2"/>
             <circle cx="42" cy="4" r="1.4" fill="#FFFFFF"/><circle cx="29" cy="11" r="1.1" fill="#FFFFFF"/>`
          : `<ellipse cx="30" cy="16" rx="8" ry="3" fill="#FFFFFF" stroke="#FDE68A" stroke-width="1.2"/><path d="M24 13 C24 8, 36 8, 36 13 Z" fill="#FDE047"/><circle cx="31" cy="10" r="1.2" fill="#4A1D42"/>`
      }`,
  // 玻璃甜品柜：两层玻璃柜，摆着蛋糕和甜甜圈。可以开灯
  dessert_case: ({ state }) => `
      <rect x="8" y="6" width="104" height="74" rx="8" fill="${state?.on ? 'rgba(254,240,138,0.6)' : 'rgba(224,242,254,0.75)'}" stroke="#38BDF8" stroke-width="2.4"/>
      <rect x="15" y="13" width="34" height="30" rx="3" fill="rgba(255,255,255,0.5)"/>
      <rect x="10" y="43" width="100" height="5" rx="2" fill="#FFFFFF" stroke="#F9A8D4" stroke-width="1"/>
      <g transform="translate(34 43)"><path d="M-10 -8 L10 -8 L9 0 L-9 0 Z" fill="#FFFBEB" stroke="#F59E0B" stroke-width="1"/><rect x="-9.6" y="-5" width="19.2" height="2.6" fill="#FDA4AF"/><path d="M-11 -8 Q-6 -12 0 -8 Q6 -12 11 -8 L10 -6 L-10 -6 Z" fill="#fff"/><circle cy="-11" r="2.2" fill="#F43F5E"/></g>
      ${miniDonut(62, 43, 0.85)}${miniCupcake(90, 43, 0.85)}
      ${miniCupcake(34, 79, 0.9)}${miniDonut(60, 79, 0.9)}
      <rect x="2" y="0" width="116" height="8" rx="4" fill="#FDE68A" stroke="#D97706" stroke-width="1.8"/>
      <rect x="2" y="79" width="116" height="9" rx="4" fill="#FBCFE8" stroke="#F472B6" stroke-width="1.8"/>`,
};

export function renderFurnitureSVG(def: FurnitureDef, options: FurnitureArtOptions = {}): string {
  const extra = P2_FURNITURE_ART[def.id]?.(options);
  const art = extra
    ? `<g transform="scale(${def.artW / 80} ${def.artH / 80})">${extra}</g>`
    : ART[def.id]?.(options) ?? '';
  return `<svg width="${def.artW}" height="${def.artH}" viewBox="0 0 ${def.artW} ${def.artH}" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="${def.name}">${art}</svg>`;
}
