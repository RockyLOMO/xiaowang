/**
 * 房间场景渲染：墙 + 窗 + 家具 + 宠物 + 角色。
 * 使用固定逻辑坐标（400×360），屏幕大小变化只影响显示缩放。
 */
import type { Content } from '../core/content';
import type { FurnitureDef, Look, PetKind, PlacedFurniture, RoomRecord, RoomTheme } from '../core/types';
import {
  CELL,
  COLS,
  FLOOR_ROWS,
  ROOM_H,
  ROOM_W,
  WALL_ROWS,
  WINDOW_H,
  WINDOW_W,
  WINDOW_X,
  WINDOW_Y,
  artTransform,
  petAnchor,
  sizeOf,
  sortForRender,
} from '../core/room';
import { renderFurnitureSVG } from './furniture';
import { renderPetSVG } from './pets';
import { renderCharacterSVG } from './character';
import { svgUid } from './uid';

export type RoomCharacterAction = 'stand' | 'sleep' | 'sing' | 'dance' | 'wave' | 'jump';

export interface RoomRenderOptions {
  mode?: 'play' | 'arrange';
  selectedId?: string | null;
  /** 正在拖动 / 预放置的家具位置（逻辑格坐标） */
  ghost?: { def: FurnitureDef; x: number; y: number; rotation: number; valid: boolean } | null;
  /** 尚未发现的隐藏星星 */
  discoveries?: { id: string; x: number; y: number }[];
  pet?: { kind: PetKind; accessory: string; sleeping: boolean; happy: boolean };
  character?: Look;
  charAction?: RoomCharacterAction;
}

const strip = (svg: string) => svg.replace(/^<svg[^>]*>/, '').replace(/<\/svg>\s*$/, '');

function starD(cx: number, cy: number, r: number): string {
  const s = r * 0.42;
  return `M${cx} ${cy - r} L${cx + s} ${cy - s} L${cx + r} ${cy} L${cx + s} ${cy + s} L${cx} ${cy + r} L${cx - s} ${cy + s} L${cx - r} ${cy} L${cx - s} ${cy - s} Z`;
}

function star(cx: number, cy: number, r: number, fill: string): string {
  return `<path d="${starD(cx, cy, r)}" fill="${fill}"/>`;
}

export const ROOM_THEME_MOTIFS: Record<string, (c: string) => string> = {
  candyland: (c) => `<path d="M15 17L9 14V26L15 23M25 17L31 14V26L25 23" fill="#C084FC"/><ellipse cx="20" cy="20" rx="8" ry="5" fill="${c}"/><path d="M18 16L22 24" stroke="#FFF" stroke-width="1.6"/>`,
  ice_castle: (c) => [0,60,120].map((a) => `<path d="M12 20H28M15 20L12 17M15 20L12 23M25 20L28 17M25 20L28 23" transform="rotate(${a} 20 20)" stroke="${c}" stroke-width="1.6" stroke-linecap="round"/>`).join(''),
  rainbow_cloud: () => '<path d="M10 22a10 10 0 0 1 20 0" fill="none" stroke="#F9A8D4" stroke-width="2"/><path d="M13 22a7 7 0 0 1 14 0" fill="none" stroke="#FBBF24" stroke-width="2"/><path d="M16 22a4 4 0 0 1 8 0" fill="none" stroke="#60A5FA" stroke-width="2"/><ellipse cx="10" cy="24" rx="5" ry="2.6" fill="#FFF"/><ellipse cx="30" cy="24" rx="5" ry="2.6" fill="#FFF"/>',
  pet_forest: (c) => `<circle cx="13" cy="17" r="2.7" fill="${c}"/><circle cx="20" cy="13" r="2.7" fill="${c}"/><circle cx="27" cy="17" r="2.7" fill="${c}"/><path d="M14 24Q14 20 20 19Q26 20 26 24Q25 29 20 26Q15 29 14 24Z" fill="${c}"/>`,
};

function wallPattern(theme: RoomTheme, tag: string): string {
  const c = theme.wallPattern;
  const motif =
    ROOM_THEME_MOTIFS[theme.id]?.(c) ?? (theme.id === 'starry'
      ? star(20, 20, 5, c)
      : theme.id === 'garden'
        ? `${[0, 72, 144, 216, 288].map((deg) => `<circle cx="${20 + 4 * Math.cos((deg * Math.PI) / 180)}" cy="${20 + 4 * Math.sin((deg * Math.PI) / 180)}" r="3.2" fill="${c}"/>`).join('')}<circle cx="20" cy="20" r="2.2" fill="#FDE047"/>`
        : `<path d="M20 14 C24 14, 27 17, 26 22 C25 26, 20 28, 20 28 C20 28, 15 26, 14 22 C13 17, 16 14, 20 14 Z" fill="${c}"/><path d="M17 14 L20 11 L23 14 Z" fill="#6EE7B7"/><circle cx="18" cy="19" r="0.9" fill="#FFF7FA"/><circle cx="22" cy="22" r="0.9" fill="#FFF7FA"/>`);
  return `<pattern id="wallpat_${tag}" width="40" height="40" patternUnits="userSpaceOnUse"><rect width="40" height="40" fill="${theme.wall}"/>${motif}</pattern>`;
}

/** 固定的窗户位置：外面是早晨 / 白天 / 傍晚 / 夜晚，以及晴天 / 雨天 / 雪天 */
function windowSVG(room: RoomRecord, tag: string): string {
  const x = WINDOW_X * CELL;
  const y = (WINDOW_Y + WALL_ROWS) * CELL;
  const w = WINDOW_W * CELL;
  const h = WINDOW_H * CELL;
  const time = room.ambience.time;
  const weather = room.ambience.weather;
  const night = time === 'night';
  const morning = time === 'morning';
  const evening = time === 'evening';
  const rain = weather === 'rainy';
  const snow = weather === 'snowy';
  const sunny = weather === 'sunny';

  const skyTop = rain
    ? (night ? '#1E293B' : evening ? '#6B4C7A' : '#64748B')
    : snow
      ? (night ? '#1E293B' : evening ? '#9D7B9E' : '#CBD5E1')
      : night
        ? '#1E1B4B'
        : evening
          ? '#F97316'
          : morning
            ? '#BAE6FD'
            : '#E0F2FE';
  const skyBot = rain
    ? (night ? '#3B4470' : evening ? '#94A3B8' : '#94A3B8')
    : snow
      ? (night ? '#334155' : evening ? '#E2E8F0' : '#F1F5F9')
      : night
        ? '#312E81'
        : evening
          ? '#F472B6'
          : morning
            ? '#FDE68A'
            : '#BAE6FD';

  let inside = '';
  if (night && sunny) {
    inside = `<circle cx="${x + w - 18}" cy="${y + 18}" r="9" fill="#FEF9C3"/>${[
      [14, 16],
      [30, 34],
      [52, 14],
      [64, 48],
      [22, 56],
    ]
      .map(([dx, dy]) => star(x + dx, y + dy, 2.6, '#FEF08A'))
      .join('')}`;
  } else if (rain) {
    inside =
      '<g class="window-rain">' +
      Array.from({ length: 14 }, (_, i) => `<line x1="${x + 8 + i * 5.4}" y1="${y + 8 + ((i * 17) % 40)}" x2="${x + 5 + i * 5.4}" y2="${y + 24 + ((i * 17) % 40)}" stroke="#E0F2FE" stroke-width="1.8" stroke-linecap="round"/>`).join('') +
      '</g>';
  } else if (snow) {
    inside =
      '<g class="window-snow">' +
      Array.from({ length: 16 }, (_, i) => {
        const sx = x + 7 + ((i * 19) % (w - 14));
        const sy = y + 8 + ((i * 23) % (h - 14));
        const r = i % 3 === 0 ? 3 : 2;
        return `<circle cx="${sx}" cy="${sy}" r="${r}" fill="#FFFFFF" opacity="0.92"/>`;
      }).join('') +
      '</g>';
  } else if (morning) {
    inside = `<circle cx="${x + 22}" cy="${y + h - 18}" r="11" fill="#FDBA74"/><circle cx="${x + 22}" cy="${y + h - 18}" r="7.5" fill="#FDE047"/><ellipse cx="${x + 56}" cy="${y + 22}" rx="12" ry="5.5" fill="#FFF7ED" opacity="0.9"/>`;
  } else if (evening) {
    inside = `<circle cx="${x + w - 20}" cy="${y + h - 16}" r="10" fill="#FB923C"/><circle cx="${x + w - 20}" cy="${y + h - 16}" r="6.5" fill="#FDE047"/><ellipse cx="${x + 24}" cy="${y + 22}" rx="13" ry="5.5" fill="#FBCFE8" opacity="0.8"/>`;
  } else {
    inside = `<circle cx="${x + 18}" cy="${y + 18}" r="9" fill="#FDE047"/><ellipse cx="${x + 54}" cy="${y + 30}" rx="13" ry="6" fill="#FFFFFF"/><ellipse cx="${x + 62}" cy="${y + 26}" rx="8" ry="5" fill="#FFFFFF"/>`;
  }

  // 晴天早晨/白天：从窗口斜射到地板上的一束暖光
  const sunbeam =
    sunny && (time === 'day' || time === 'morning')
      ? `<defs><linearGradient id="sunbeam_${tag}" x1="0" y1="0" x2="0.25" y2="1">
           <stop offset="0%" stop-color="${morning ? '#FDE68A' : '#FFF7E0'}" stop-opacity="0.24"/>
           <stop offset="100%" stop-color="${morning ? '#FDE68A' : '#FFF7E0'}" stop-opacity="0"/>
         </linearGradient></defs>
         <path d="M${x} ${y + h} L${x + w} ${y + h} L${x + w + 72} ${y + h + 122} Q${x + w / 2} ${y + h + 150} ${x + 16} ${y + h + 128} Z" fill="url(#sunbeam_${tag})"/>`
      : '';
  return `${sunbeam}<g class="room-window">
      <defs><linearGradient id="roomSky_${tag}" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="${skyTop}"/><stop offset="100%" stop-color="${skyBot}"/></linearGradient></defs>
      <rect x="${x - 5}" y="${y - 5}" width="${w + 10}" height="${h + 10}" rx="8" fill="#FFFFFF" stroke="#FDE68A" stroke-width="2.4"/>
      <rect x="${x}" y="${y}" width="${w}" height="${h}" fill="url(#roomSky_${tag})"/>
      ${inside}
      <rect x="${x + w / 2 - 2}" y="${y}" width="4" height="${h}" fill="#FFFFFF" opacity="0.9"/>
      <rect x="${x}" y="${y + h / 2 - 2}" width="${w}" height="4" fill="#FFFFFF" opacity="0.9"/>
      <ellipse cx="${x + w / 2}" cy="${y + h + 3}" rx="${w / 2 + 8}" ry="5" fill="#FFFFFF" stroke="#FDE68A" stroke-width="1.6"/>
      <g class="room-curtain">
        <path d="M${x - 14} ${y - 8} L${x + 12} ${y - 8} Q${x + 2} ${y + h * 0.5} ${x + 10} ${y + h + 8} L${x - 14} ${y + h + 8} Z" fill="currentColor" stroke="#FFFFFF" stroke-width="2"/>
        <path d="M${x + w + 14} ${y - 8} L${x + w - 12} ${y - 8} Q${x + w - 2} ${y + h * 0.5} ${x + w - 10} ${y + h + 8} L${x + w + 14} ${y + h + 8} Z" fill="currentColor" stroke="#FFFFFF" stroke-width="2"/>
      </g>
    </g>`;
}

/** 家具的摆放变换：底边中心对齐占地底边中心；镜像用 scale(-1 1) */
export function furnitureTransform(def: FurnitureDef, p: Pick<PlacedFurniture, 'x' | 'y' | 'rotation'>): string {
  if (def.layer === 'rug' && p.rotation % 2 === 1) {
    const { w, h } = sizeOf(def, p.rotation);
    const left = p.x * CELL;
    const top = (p.y + WALL_ROWS) * CELL;
    return p.rotation === 1 ? `translate(${left + w * CELL} ${top}) rotate(90)` : `translate(${left} ${top + h * CELL}) rotate(-90)`;
  }
  const t = artTransform(def, { ...p, instanceId: '', furnitureId: def.id, z: 0, state: {}, placedAt: 0 });
  return t.flip ? `translate(${t.x + def.artW} ${t.y}) scale(-1 1)` : `translate(${t.x} ${t.y})`;
}

/** 家具互动的中文说法（无障碍标签用） */
const INTERACT_VERB: Record<string, string> = {
  sleep: '睡觉或起床',
  light: '开关灯',
  open: '打开或关上',
  sit: '坐下或起来',
  tea: '摆上或收起茶点',
  mirror: '去美妆间',
  music: '听一听',
  bake: '烤一烤',
  bloom: '让鲜花开放或合上',
  bubbles: '搓出泡泡或放掉',
};
/** 开关类互动对应的状态字段：开着的时候读屏软件会读出「已按下」 */
const TOGGLE_FLAG: Record<string, string> = { light: 'on', sleep: 'sleeping', open: 'open', sit: 'sitting', tea: 'tea', bloom: 'bloom', bubbles: 'bubbles' };

function furnitureGroup(def: FurnitureDef, p: PlacedFurniture, theme: RoomTheme, selected: boolean, arrange: boolean): string {
  const body = strip(renderFurnitureSVG(def, { accent: theme.accent, state: p.state }));
  // 键盘也能操作：摆家具模式下每件家具都能聚焦、回车选中；互动模式下能开关的家具同理
  const focusable = arrange || def.interactive.length > 0;
  const key = def.interactive[0];
  const pressed = !arrange && key && (p.state as Record<string, unknown>)[TOGGLE_FLAG[key]] === true;
  const focusAttrs = focusable
    ? ` tabindex="0" role="button" aria-label="${arrange ? `选中${def.name}` : `${def.name}：按回车${INTERACT_VERB[key] ?? '看看'}`}"${
        selected || pressed ? ' aria-pressed="true"' : ''
      }`
    : '';
  return `<g class="furn${def.interactive.length ? ' furn-interactive' : ''}${selected ? ' is-selected' : ''}${def.layer === 'rug' ? ' furn-flat' : ''}" data-id="${p.instanceId}" data-def="${def.id}"${focusAttrs} transform="${furnitureTransform(def, p)}">${body}${
    selected ? `<rect x="2" y="2" width="${def.artW - 4}" height="${def.artH - 4}" rx="10" fill="none" stroke="#FDE047" stroke-width="3" stroke-dasharray="6 4"/>` : ''
  }</g>`;
}

export function renderRoomSVG(content: Content, room: RoomRecord, opts: RoomRenderOptions = {}): string {
  const defs = content.furniture;
  const theme = content.roomThemes.get(room.themeId) ?? content.raw.items.roomThemes[0];
  // 墙纸图案的 id 每次渲染都不同：同主题的两个房间同时出现时不会互相引用
  const tag = svgUid();
  const night = room.ambience.time === 'night';
  const arrange = opts.mode === 'arrange';
  const sorted = sortForRender(defs, room.furniture).filter((p) => defs.has(p.furnitureId));
  const wallItems = sorted.filter((p) => defs.get(p.furnitureId)!.wall);
  const floorItems = sorted.filter((p) => !defs.get(p.furnitureId)!.wall);

  // 宠物：在地板上闲逛，或者待在某件家具上 / 下
  let petEarly = '';
  let petLate = '';
  if (opts.pet) {
    const petDef = content.petDef(opts.pet.kind);
    const spot = room.petSpot;
    let anchor: { x: number; y: number; scale: number; under: boolean; wander: boolean } | null = null;
    if (spot.kind === 'floor') {
      anchor = { x: spot.x * ROOM_W, y: WALL_ROWS * CELL + spot.y * (FLOOR_ROWS * CELL - 14), scale: 0.52, under: false, wander: true };
    } else if (room.furniture.some((p) => p.instanceId === spot.instanceId)) {
      const placed = room.furniture.find((p) => p.instanceId === spot.instanceId)!;
      const a = petAnchor(defs, placed);
      anchor = { x: a.x, y: a.y, scale: 0.44, under: spot.relation === 'under', wander: false };
    }
    if (petDef && anchor) {
      const body = strip(renderPetSVG(opts.pet.kind, petDef, { accessory: opts.pet.accessory, sleeping: opts.pet.sleeping, happy: opts.pet.happy, size: 100 }));
      const g = `<g class="room-pet${anchor.wander ? ' pet-wander' : ''}${anchor.under ? ' pet-under' : ''}" data-pet="1" transform="translate(${anchor.x.toFixed(1)} ${anchor.y.toFixed(1)}) scale(${anchor.scale}) translate(-50 -100)">${body}</g>`;
      if (anchor.under) petEarly = g;
      else petLate = g;
    }
  }

  // 房间里的主角：默认站在房间中央附近，也可坐沙发、躺床上睡觉、唱歌、跳舞、招手、跳跃
  let characterMarkup = '';
  if (opts.character) {
    const sofa = floorItems.find((p) => p.furnitureId === 'sofa' && p.state.sitting);
    const bed = floorItems.find((p) => p.furnitureId === 'bed');
    const action: RoomCharacterAction = opts.charAction ?? (bed?.state.sleeping ? 'sleep' : 'stand');

    if (action === 'sleep' && bed) {
      const def = defs.get('bed')!;
      const t = artTransform(def, bed);
      const body = strip(renderCharacterSVG(opts.character, content, { pose: 'stand', expression: 'sleepy' }));
      const zzz = `<text x="16" y="-42" font-size="13" font-weight="900" fill="#6366F1" opacity="0.9">Z</text><text x="27" y="-54" font-size="10" font-weight="900" fill="#818CF8" opacity="0.8">z</text>`;
      characterMarkup = `<g class="room-character char-action-sleep" data-character="1" transform="translate(${(t.x + def.artW / 2).toFixed(1)} ${(t.y + 42).toFixed(1)})"><g class="char-anim"><g transform="scale(0.32) translate(-160 -200)">${body}</g>${zzz}</g></g>`;
    } else if (sofa && action === 'stand') {
      const def = defs.get('sofa')!;
      const t = artTransform(def, sofa);
      const body = strip(renderCharacterSVG(opts.character, content, { pose: 'sit', expression: 'happy' }));
      characterMarkup = `<g class="room-character char-action-sit" data-character="1" transform="translate(${(t.x + def.artW / 2).toFixed(1)} ${(t.y + 34).toFixed(1)})"><g class="char-anim"><g transform="scale(0.4) translate(-160 -360)">${body}</g></g></g>`;
    } else {
      const poseMap: Record<RoomCharacterAction, { pose: 'stand' | 'wave' | 'twirl' | 'jump'; expression: 'smile' | 'happy' | 'wink' | 'sleepy' }> = {
        stand: { pose: 'stand', expression: 'smile' },
        sleep: { pose: 'stand', expression: 'sleepy' },
        sing: { pose: 'wave', expression: 'happy' },
        dance: { pose: 'twirl', expression: 'wink' },
        wave: { pose: 'wave', expression: 'happy' },
        jump: { pose: 'jump', expression: 'happy' },
      };
      const cfg = poseMap[action];
      const body = strip(renderCharacterSVG(opts.character, content, { pose: cfg.pose, expression: cfg.expression }));
      const cx = 185;
      const cy = 296;
      let props = '';
      if (action === 'sing') {
        props = `<text x="-38" y="-110" font-size="16" font-weight="900" fill="#EC4899">♪</text><text x="26" y="-124" font-size="18" font-weight="900" fill="#8B5CF6">♫</text>`;
      } else if (action === 'dance') {
        props = `${star(-40, -108, 6, '#FDE047')}${star(38, -118, 5, '#F472B6')}`;
      } else if (action === 'wave') {
        props = `<text x="26" y="-116" font-size="14" fill="#FB7185">💖</text>`;
      } else if (action === 'jump') {
        props = `${star(-34, -126, 5.5, '#FBBF24')}${star(34, -130, 5, '#38BDF8')}`;
      } else if (action === 'sleep') {
        props = `<text x="22" y="-116" font-size="13" font-weight="900" fill="#6366F1">Zzz</text>`;
      }
      characterMarkup = `<g class="room-character char-action-${action}" data-character="1" transform="translate(${cx} ${cy})"><g class="char-anim"><g transform="scale(0.42) translate(-160 -360)">${body}</g>${props}</g></g>`;
    }
  }

  // 傍晚 / 夜晚：整体调暗或暖色暮光，开着的灯在暗色之上点亮一圈暖光
  let nightMarkup = '';
  const evening = room.ambience.time === 'evening';
  if (night || evening) {
    const glows = sorted
      .filter((p) => defs.get(p.furnitureId)!.interactive.includes('light') && p.state.on)
      .map((p) => {
        const def = defs.get(p.furnitureId)!;
        const t = artTransform(def, p);
        return `<ellipse cx="${t.x + def.artW / 2}" cy="${t.y + def.artH * 0.45}" rx="${Math.max(96, def.artW * 1.5)}" ry="${Math.max(84, def.artH * 1.2)}" fill="url(#lampGlow_${tag})"/>`;
      })
      .join('');
    const veilColor = night ? 'rgba(45,35,110,0.34)' : 'rgba(251,146,60,0.14)';
    nightMarkup = `<g class="night-veil"><defs><radialGradient id="lampGlow_${tag}" cx="50%" cy="50%" r="50%"><stop offset="0%" stop-color="#FEF08A" stop-opacity="0.42"/><stop offset="60%" stop-color="#FEF08A" stop-opacity="0.18"/><stop offset="100%" stop-color="#FEF08A" stop-opacity="0"/></radialGradient></defs><rect width="${ROOM_W}" height="${ROOM_H}" fill="${veilColor}"/>${glows}</g>`;
  }

  // 摆家具模式：半透明的落点预览，不改动正式布局
  let ghostMarkup = '';
  if (opts.ghost) {
    const g = opts.ghost;
    const { w, h } = sizeOf(g.def, g.rotation);
    const left = g.x * CELL;
    const top = (g.y + WALL_ROWS) * CELL;
    const body = strip(renderFurnitureSVG(g.def, { accent: theme.accent }));
    const fx = furnitureTransform(g.def, g);
    ghostMarkup = `<g class="room-ghost">
        <rect x="${left}" y="${top}" width="${w * CELL}" height="${h * CELL}" rx="8" fill="${g.valid ? 'rgba(52,211,153,0.5)' : 'rgba(251,113,133,0.55)'}" stroke="${g.valid ? '#059669' : '#BE123C'}" stroke-width="2.4" stroke-dasharray="6 4"/>
        <g transform="${fx}" opacity="0.72">${body}</g>
      </g>`;
  }

  const grid =
    opts.mode === 'arrange'
      ? `<g class="room-grid">${Array.from({ length: COLS + 1 }, (_, i) => `<line x1="${i * CELL}" y1="0" x2="${i * CELL}" y2="${ROOM_H}"/>`).join('')}${Array.from({ length: WALL_ROWS + FLOOR_ROWS + 1 }, (_, i) => `<line x1="0" y1="${i * CELL}" x2="${ROOM_W}" y2="${i * CELL}"/>`).join('')}</g>`
      : '';

  const floorStart = WALL_ROWS * CELL;
  const planks = Array.from({ length: FLOOR_ROWS }, (_, r) => `<rect x="0" y="${floorStart + r * CELL + CELL - 3}" width="${ROOM_W}" height="3" fill="${theme.floorLine}" opacity="0.7"/>`).join('');
  const joints = Array.from({ length: FLOOR_ROWS }, (_, r) =>
    Array.from({ length: COLS / 2 }, (_, c) => `<rect x="${(c * 2 + (r % 2)) * CELL}" y="${floorStart + r * CELL}" width="3" height="${CELL}" fill="${theme.floorLine}" opacity="0.5"/>`).join(''),
  ).join('');

  return `<svg viewBox="0 0 400 ${ROOM_H}" class="room-svg room-${theme.id} is-${room.ambience.time}${room.ambience.weather === 'rainy' ? ' is-rainy' : ''}${room.ambience.weather === 'snowy' ? ' is-snowy' : ''}" xmlns="http://www.w3.org/2000/svg" role="group" aria-label="房间" style="color:${theme.curtain}">
    <defs>${wallPattern(theme, tag)}</defs>
    <rect width="${ROOM_W}" height="${floorStart}" fill="url(#wallpat_${tag})"/>
    <rect y="${floorStart}" width="${ROOM_W}" height="${FLOOR_ROWS * CELL}" fill="${theme.floor}"/>
    ${planks}${joints}
    <rect y="${floorStart - 6}" width="${ROOM_W}" height="6" fill="#FFFFFF" opacity="0.75"/>
    ${windowSVG(room, tag)}
    ${wallItems.map((p) => furnitureGroup(defs.get(p.furnitureId)!, p, theme, opts.selectedId === p.instanceId, arrange)).join('')}
    ${petEarly}
    ${floorItems.map((p) => furnitureGroup(defs.get(p.furnitureId)!, p, theme, opts.selectedId === p.instanceId, arrange)).join('')}
    ${petLate}
    ${characterMarkup}
    ${nightMarkup}
    ${grid}${ghostMarkup}
    ${(opts.discoveries ?? [])
      .map(
        (d) =>
          `<g class="discovery" data-find="${d.id}" transform="translate(${d.x} ${d.y})"><circle r="15" fill="transparent"/><path d="${starD(0, 0, 7)}" fill="#FDE047" stroke="#FFFFFF" stroke-width="1.4" opacity="0.8"/></g>`,
      )
      .join('')}
  </svg>`;
}
