/** P2 服饰的小画件。商品和穿戴共用同一轮廓，变换只负责适配原角色坐标。 */
import type { ItemDef } from '../core/types';

const star = (fill: string) => `<path d="M0 -11 L3 -3 L11 -3 L5 2 L7 10 L0 5 L-7 10 L-5 2 L-11 -3 L-3 -3Z" fill="${fill}" stroke="#fff" stroke-width="1"/>`;
const flower = (color: string, center = '#FDE047') => [0, 72, 144, 216, 288].map((a) =>
  `<ellipse cy="-6" rx="4" ry="6" transform="rotate(${a})" fill="${color}"/>`,
).join('') + `<circle r="4" fill="${center}"/>`;
const snow = (color: string) => [0, 60, 120].map((a) =>
  `<path d="M-11 0H11 M-8 0l-3 -3m3 3l-3 3 M8 0l3 -3m-3 3l3 3" transform="rotate(${a})" stroke="${color}" stroke-width="2" stroke-linecap="round"/>`,
).join('');
const moon = `<path d="M3 -11A12 12 0 1 0 9 8A10 10 0 0 1 3 -11Z" fill="#FDE047" stroke="#D97706" stroke-width="1"/>`;
const berry = `<path d="M-9 -4Q0 -10 9 -4Q10 4 0 11Q-10 4 -9 -4Z" fill="#FB7185" stroke="#BE123C"/><path d="M-7 -5L0 -10L7 -5L0 -2Z" fill="#34D399"/><path d="M-4 1v2m4 -1v2m4 -3v2" stroke="#FFF7ED" stroke-linecap="round"/>`;
const bow = (c: string) => `<path d="M0 0Q-16 -11 -15 0T0 0Q16 -11 15 0T0 0Z" fill="${c}" stroke="#fff" stroke-width="1.4"/><circle r="3.5" fill="#FDE047"/>`;
const rainbow = (radius: number) => ['#FB7185', '#FBBF24', '#34D399', '#60A5FA', '#A78BFA'].map((c,i) => {
  const r = radius - i * 2.6;
  return `<path d="M${-r} 0a${r} ${r} 0 0 1 ${2*r} 0" fill="none" stroke="${c}" stroke-width="2.8" stroke-linecap="round"/>`;
}).join('');

const DRESS_SHAPES: Record<string, string> = {
  pinafore: 'M21 18H39L49 48Q30 53 11 48Z',
  gown: 'M22 18H38Q42 29 53 49Q43 55 31 51Q17 55 7 49Q18 31 22 18Z',
  tiered: 'M22 18H38L44 29H41L49 39H45L54 48Q42 54 30 50Q18 54 6 48L15 39H11L19 29H16Z',
  petal: 'M22 18H38Q44 27 52 38Q55 47 43 46Q40 55 30 48Q20 55 17 46Q5 47 8 38Q16 27 22 18Z',
  cape: 'M23 18H37L47 48Q27 52 13 47Z',
  sport: 'M22 18H38L47 42L43 49H17L13 42Z',
};
const DRESS_BADGES: Record<string, string> = {
  dress_bear_pinafore: '<circle cx="-6" cy="-5" r="4" fill="#A65C38"/><circle cx="6" cy="-5" r="4" fill="#A65C38"/><ellipse rx="9" ry="7" fill="#D89258"/><ellipse cy="2" rx="4" ry="3" fill="#FFF1C6"/><path d="M-3 -1v1m6 -1v1" stroke="#4B2632" stroke-linecap="round"/>',
  dress_ice_princess: snow('#fff'),
  dress_candy_party: '<path d="M-5 -3L-11 -7V7L-5 3m10 -6l6 -4V7L5 3" fill="#A78BFA"/><ellipse rx="7" ry="5" fill="#FBBF24"/><path d="M-2 -3l4 6M2 -3l4 5" stroke="#fff"/>',
  dress_seashell: '<path d="M-3 8C-17 -4 -6 -12 0 -8C6 -12 17 -4 3 8Z" fill="#FCE7F3" stroke="#EC4899"/><path d="M0 -7V7M-6 -5L-2 7M6 -5L2 7" stroke="#F472B6"/>',
  dress_blueberry_apron: '<circle cx="-4" r="5" fill="#4F46E5"/><circle cx="4" cy="3" r="5" fill="#6366F1"/><path d="M-4 -4Q-1 -10 4 -8" fill="none" stroke="#10B981" stroke-width="3"/>',
  dress_berry_picnic: berry,
  dress_rain_cape: '<path d="M0 -10Q16 8 0 10Q-16 8 0 -10Z" fill="#38BDF8" stroke="#fff"/>',
  dress_moon_fairy: moon,
  dress_forest_butterfly: '<path d="M0 1C-20 -14 -14 6 -4 3C-15 9 -5 14 0 5C5 14 15 9 4 3C14 6 20 -14 0 1Z" fill="#FDE047" stroke="#fff"/><path d="M0 -2V7" stroke="#047857" stroke-width="2"/>',
  dress_pumpkin_carriage: '<ellipse rx="10" ry="7" fill="#FBBF24" stroke="#C2410C"/><ellipse rx="4" ry="7" fill="#FB923C"/><path d="M0 -6q0 -5 4 -4" fill="none" stroke="#16A34A" stroke-width="2"/>',
  dress_gift_wrap: bow('#FDBA74'),
  dress_spring_flower: flower('#FDE68A', '#FB7185'),
  dress_winter_bells: '<path d="M-7 4q3 -3 3 -7a4 4 0 0 1 8 0q0 4 3 7Z" fill="#FDE047" stroke="#D97706"/><circle cy="6" r="2" fill="#FBBF24"/>',
  dress_little_chef: '<path d="M-7 1Q-13 -6 -5 -7Q0 -14 5 -7Q13 -6 7 1L6 8H-6Z" fill="#FFF7ED" stroke="#FCA5A5"/>',
  dress_space_explorer: '<path d="M-7 7Q-4 -9 8 -10Q9 2 -5 9Z" fill="#E0E7FF" stroke="#4338CA"/><circle cx="2" cy="-3" r="3" fill="#38BDF8"/><path d="M-5 5l-5 7 7 -3" fill="#FB923C"/>',
  dress_rainbow_sport: rainbow(11),
};

export function newDressSVG(item: ItemDef, fill = item.color ?? '#F472B6'): string {
  const shape = DRESS_SHAPES[item.variant ?? ''];
  const badge = DRESS_BADGES[item.id];
  if (!shape || !badge) return '';
  const c = item.color ?? '#F472B6';
  const a = item.accent ?? '#FDE68A';
  const style = item.variant;
  return `<path d="${shape}" fill="${fill}" stroke="#fff" stroke-width="1.1" stroke-linejoin="round"/>
    <path d="M20 3Q30 8 40 3L42 19Q30 23 18 19Z" fill="${c}" stroke="#fff" stroke-width="1"/>
    ${style === 'cape' ? `<path d="M19 4Q30 -2 41 4L49 24Q38 27 30 19Q22 27 11 24Z" fill="${a}" stroke="#fff"/>` : ''}
    ${style === 'pinafore' ? `<path d="M22 4V17M38 4V17" stroke="${a}" stroke-width="4" stroke-linecap="round"/><path d="M22 19H38L43 40Q30 47 17 40Z" fill="${a}" stroke="#fff"/><path d="M25 37Q30 42 35 37" fill="none" stroke="${c}" stroke-width="1.4"/>` : ''}
    ${style === 'tiered' ? `<path d="M18 28Q30 33 42 28M14 38Q30 44 46 38" fill="none" stroke="${a}" stroke-width="2"/>` : ''}
    ${style === 'petal' ? `<path d="M27 21Q20 31 17 45M33 21Q40 31 43 45" fill="none" stroke="${a}" stroke-width="1.8"/>` : ''}
    ${style === 'gown' ? `<path d="M23 21Q17 36 11 48M37 21Q43 36 49 48M30 23V50" fill="none" stroke="${a}" stroke-width="2"/>` : ''}
    ${style === 'sport' ? `<path d="M19 34L15 44M41 34L45 44M20 46H40" fill="none" stroke="${a}" stroke-width="2"/>` : ''}
    <path d="M20 19H40" stroke="${a}" stroke-width="2.2" stroke-linecap="round"/>
    <g transform="translate(30 32) scale(.8)">${badge}</g>`;
}

export function newHairBack(style: string, c: string, s: string): string {
  const outline = `fill="${c}" stroke="${s}" stroke-width="2.5"`;
  const cap = `<ellipse cx="160" cy="132" rx="64" ry="60" ${outline}/>`;
  switch (style) {
    case 'side_pony':
      return `<path d="M212 145Q271 135 268 196Q265 229 229 245Q246 202 218 174Z" ${outline}/><path d="M244 167Q262 193 246 215" fill="none" stroke="${s}" stroke-width="3"/><circle cx="222" cy="151" r="8" fill="#F472B6"/>${cap}`;
    case 'braids':
      return [103,217].map(x => `<g transform="translate(${x} 153)">${[0,1,2,3,4].map(i => `<ellipse cx="${i%2 ? 5 : -5}" cy="${i*18}" rx="13" ry="17" ${outline}/>`).join('')}<rect x="-9" y="75" width="18" height="6" rx="3" fill="#F472B6"/><path d="M-6 81H6L9 99Q0 105 -9 99Z" ${outline}/></g>`).join('') + cap;
    case 'half_up':
      return `<path d="M98 120Q76 183 99 260Q112 285 146 267Q160 283 175 267Q211 285 223 260Q242 181 222 120Z" ${outline}/><path d="M145 79Q160 42 176 79" ${outline}/><circle cx="160" cy="71" r="7" fill="#F9A8D4"/>${cap}`;
    case 'short_curls':
      return [[103,116],[98,146],[99,177],[111,199],[209,199],[221,177],[222,146],[217,116]].map(([x,y]) => `<circle cx="${x}" cy="${y}" r="17" ${outline}/>`).join('') + cap;
    default:
      return '';
  }
}

export const NEW_BANGS: Record<string, string> = {
  side_pony: 'M100 140Q96 75 158 70Q220 65 220 135Q184 129 152 106Q130 132 100 140Z',
  braids: 'M100 138Q96 72 158 70Q224 71 220 138Q195 129 184 103Q174 123 160 129Q145 121 136 104Q122 131 100 138Z',
  half_up: 'M100 139Q99 73 157 70Q223 65 220 140Q190 117 171 104Q153 125 141 112Q124 134 100 139Z',
  short_curls: 'M100 136Q93 114 105 106Q98 89 122 85Q123 66 146 74Q160 58 177 73Q198 67 202 86Q224 90 215 107Q229 118 220 136Q204 141 193 124Q178 139 164 123Q150 141 135 124Q118 143 100 136Z',
};

export function newCrownSVG(item: ItemDef): string {
  switch (item.id) {
    case 'crown_strawberry_clip':
      return `<path d="M20 35L45 24" stroke="#FBBF24" stroke-width="6" stroke-linecap="round"/><g transform="translate(32 26) scale(1.5)">${berry}</g>`;
    case 'crown_rainbow_band':
      return `<path d="M9 41Q30 4 51 41" fill="none" stroke="#A78BFA" stroke-width="4" stroke-linecap="round"/><g transform="translate(30 34)">${rainbow(18)}</g><path d="M9 37Q8 29 14 30Q15 25 19 31Q25 31 23 37Z M37 37Q35 30 41 31Q45 24 48 30Q54 31 51 37Z" fill="#fff" stroke="#93C5FD"/>`;
    case 'crown_moon_clip':
      return `<path d="M14 38L48 25" stroke="#C084FC" stroke-width="6" stroke-linecap="round"/><g transform="translate(28 25) scale(1.5)">${moon}</g><g transform="translate(46 21) scale(.45)">${star('#FBBF24')}</g>`;
    case 'crown_bunny_band':
      return '<path d="M10 44Q30 17 50 44" fill="none" stroke="#F472B6" stroke-width="4"/><ellipse cx="22" cy="21" rx="6" ry="16" transform="rotate(-15 22 21)" fill="#fff" stroke="#F472B6"/><ellipse cx="38" cy="21" rx="6" ry="16" transform="rotate(15 38 21)" fill="#fff" stroke="#F472B6"/><path d="M19 11l4 15m17 -15l-4 15" stroke="#F9A8D4" stroke-width="3" stroke-linecap="round"/>';
    case 'crown_starfish':
      return `<path d="M8 43Q30 23 52 43" fill="none" stroke="#FB923C" stroke-width="3"/><g transform="translate(30 28) scale(1.45)">${star('#FB923C')}</g><circle cx="14" cy="39" r="4" fill="#FDE68A"/><circle cx="46" cy="39" r="4" fill="#FDE68A"/>`;
    case 'crown_snowflake':
      return `<path d="M8 45Q30 31 52 45" fill="none" stroke="#38BDF8" stroke-width="3"/><g transform="translate(30 27) scale(1.6)">${snow('#38BDF8')}</g><circle cx="15" cy="42" r="3" fill="#BAE6FD"/><circle cx="45" cy="42" r="3" fill="#BAE6FD"/>`;
    default: return '';
  }
}

/** 单只鞋以脚底中心为原点，鞋口朝上。 */
export function newShoeSVG(item: ItemDef): string {
  const c = item.color;
  const a = item.accent;
  const sole = `<path d="M-12 -4Q-13 -12 -5 -14L4 -15Q10 -12 13 -7L12 -2H-10Z" fill="${c}" stroke="#831843" stroke-width="1.4"/>`;
  switch (item.id) {
    case 'shoes_rainboots': return `<path d="M-9 -23H6L5 -11Q15 -10 13 -2H-9Z" fill="${c}" stroke="#B45309" stroke-width="1.4"/><path d="M-8 -19H5M-8 -5H12" stroke="#fff" stroke-width="2"/>`;
    case 'shoes_sneakers': return sole + `<path d="M-11 -4H12M-3 -12L2 -9M1 -14L6 -11" stroke="${a}" stroke-width="2" stroke-linecap="round"/>`;
    case 'shoes_star': return sole + `<g transform="translate(3 -9) scale(.48)">${star('#FDE047')}</g>`;
    case 'shoes_petal': return sole + `<g transform="translate(3 -9) scale(.53)">${flower('#FCE7F3')}</g>`;
    case 'shoes_pearl': return sole + '<path d="M-5 -12Q0 -2 7 -10" fill="none" stroke="#A78BFA" stroke-width="1.5"/><circle cx="-4" cy="-11" r="2" fill="#fff"/><circle cy="-8" r="2" fill="#fff"/><circle cx="5" cy="-9" r="2" fill="#fff"/>';
    case 'shoes_sandals': return `<path d="M-13 -3Q-14 -9 -7 -10H9Q15 -8 13 -3Z" fill="${c}" stroke="#0F766E"/><path d="M-7 -5L-4 -14L3 -5L9 -13" fill="none" stroke="${a}" stroke-width="3" stroke-linecap="round"/>`;
    default: return '';
  }
}

export function newBagSVG(item: ItemDef): string {
  const c = item.color;
  const strap = '<path d="M21 25Q21 6 39 25" fill="none" stroke="#F59E0B" stroke-width="3"/>';
  switch (item.id) {
    case 'bag_shell': return strap + `<path d="M22 50C-3 30 13 19 20 23Q25 14 30 22Q35 14 40 23C47 19 63 30 38 50Z" fill="${c}" stroke="#BE185D" stroke-width="2"/><path d="M20 24L26 47M30 23V48M40 24L34 47" stroke="#FCE7F3" stroke-width="2"/>`;
    case 'bag_kitten': return strap + `<path d="M12 38L11 21L24 28H36L49 21L48 38Q48 52 30 52Q12 52 12 38Z" fill="${c}" stroke="#B45309" stroke-width="2"/><path d="M22 39v1m16 -1v1m-11 4q3 4 6 0" fill="none" stroke="#78350F" stroke-width="2" stroke-linecap="round"/>`;
    case 'bag_cloud': return strap + `<path d="M14 48Q1 43 13 34Q14 25 23 28Q30 18 38 28Q48 25 50 36Q58 41 47 48Z" fill="${c}" stroke="#60A5FA" stroke-width="2"/><path d="M23 38q7 5 14 0" fill="none" stroke="#fff" stroke-width="3"/>`;
    case 'bag_candy': return strap + `<path d="M19 31L6 23V51L20 44M41 31L54 23V51L40 44" fill="#FDE047" stroke="#D97706" stroke-width="1.6"/><ellipse cx="30" cy="37" rx="17" ry="12" fill="${c}" stroke="#A855F7" stroke-width="2"/><path d="M25 29q-7 8 0 17m10 -17q7 8 0 17" fill="none" stroke="#fff" stroke-width="2"/>`;
    default: return '';
  }
}

export function newWingsSVG(item: ItemDef): string {
  let wing: string;
  switch (item.id) {
    case 'wings_leaf':
      wing = '<path d="M30 36Q6 37 5 10Q30 13 30 36Z" fill="#34D399" stroke="#fff" stroke-width="1.5"/><path d="M10 16L28 33M15 23V17M20 28L13 28" stroke="#D1FAE5" fill="none" stroke-width="1.4"/>'; break;
    case 'wings_galaxy':
      wing = `<path d="M30 35Q3 35 5 19Q6 7 18 13Q32 17 30 35Q18 51 11 44Q8 38 30 35Z" fill="#A78BFA" stroke="#fff" stroke-width="1.5"/><g transform="translate(16 22) scale(.52)">${star('#FDE047')}</g><circle cx="22" cy="29" r="2" fill="#fff"/>`; break;
    case 'wings_crystal':
      wing = '<path d="M30 35L9 31L4 9L17 14L29 5L30 35L24 47L13 39Z" fill="#7DD3FC" stroke="#fff" stroke-width="1.5"/><path d="M4 9L30 35L17 14L24 47" fill="#E0F2FE" stroke="#38BDF8" stroke-width="1"/>'; break;
    default: return '';
  }
  return wing + `<g transform="translate(60 0) scale(-1 1)">${wing}</g>`;
}

export function newWandHead(id: string): string {
  if (id === 'wand_moon') return moon;
  if (id === 'wand_flower') return flower('#F472B6');
  if (id === 'wand_snow') return snow('#38BDF8');
  return '';
}

export function newPetAccessory(id: string): string {
  if (id === 'petacc_star') return bow('#FBBF24') + `<g transform="scale(.55)">${star('#FEF08A')}</g>`;
  if (id === 'petacc_scarf') return '<path d="M-15 -5Q0 2 15 -5L14 3L6 6L9 15L1 13L-3 6L-14 3Z" fill="#FB7185" stroke="#BE185D"/><path d="M-12 0Q0 6 12 0" fill="none" stroke="#FDE047" stroke-width="2"/><path d="M-9 3Q0 8 9 3" fill="none" stroke="#7DD3FC" stroke-width="2"/>';
  if (id === 'petacc_bell') return '<path d="M-14 -6Q0 3 14 -6" fill="none" stroke="#FB7185" stroke-width="4"/><circle cy="4" r="6" fill="#FDE047" stroke="#D97706"/><path d="M-4 5H4" stroke="#B45309"/><circle cy="5" r="1.5" fill="#B45309"/>';
  return '';
}
