/**
 * 小屋的房间网格逻辑：固定逻辑坐标，屏幕大小变化不影响已保存的家具位置。
 * 墙面占用上方 WALL_ROWS 行（y 为负数），地板占下方 FLOOR_ROWS 行（y 从 0 开始）。
 */
import type { FurnitureDef, PlacedFurniture } from './types';

export const CELL = 40;
export const COLS = 10;
export const WALL_ROWS = 3;
export const FLOOR_ROWS = 6;
export const ROOM_W = COLS * CELL;
export const ROOM_H = (WALL_ROWS + FLOOR_ROWS) * CELL;

/** 固定的窗户位置（墙面逻辑格），挂画等墙面物品不能盖住它 */
export const WINDOW_X = 4;
export const WINDOW_W = 2;
export const WINDOW_Y = -WALL_ROWS + 1;
export const WINDOW_H = 2;

export interface Size {
  w: number;
  h: number;
}

/** 地毯是俯视图形，可以四向旋转（宽高互换）；其它家具 0 = 正向，2 = 左右镜像 */
export function normalizeRotation(def: FurnitureDef, rotation: number): number {
  if (def.layer === 'rug') return ((Math.round(rotation) % 4) + 4) % 4;
  // 普通家具只有「正面 0 / 镜像 2」两种朝向。存下来的 2 就是镜像，必须原样保留；
  // 否则镜像状态存不进去（2 被当成偶数归零），翻转就永远不生效
  const r = Math.abs(Math.round(rotation));
  return r === 2 || r % 2 === 1 ? 2 : 0;
}

export function sizeOf(def: FurnitureDef, rotation: number): Size {
  return def.layer === 'rug' && rotation % 2 === 1 ? { w: def.h, h: def.w } : { w: def.w, h: def.h };
}

export function cellsOf(def: FurnitureDef, x: number, y: number, rotation: number): string[] {
  const { w, h } = sizeOf(def, rotation);
  const out: string[] = [];
  for (let r = 0; r < h; r++) for (let c = 0; c < w; c++) out.push(`${x + c},${y + r}`);
  return out;
}

export function inBounds(def: FurnitureDef, x: number, y: number, rotation: number): boolean {
  const { w, h } = sizeOf(def, rotation);
  if (!Number.isInteger(x) || !Number.isInteger(y) || x < 0 || x + w > COLS) return false;
  return def.wall ? y >= -WALL_ROWS && y + h <= 0 : y >= 0 && y + h <= FLOOR_ROWS;
}

function isWindowCell(cell: string): boolean {
  const [cx, cy] = cell.split(',').map(Number);
  return (
    cx >= WINDOW_X && cx < WINDOW_X + WINDOW_W && cy >= WINDOW_Y && cy < WINDOW_Y + WINDOW_H && cy < 0
  );
}

/** 能否把 def 放在 (x, y)：不出界、不压窗户、不与其它家具占用的格子重叠（地毯与普通家具可以叠放） */
export function canPlace(
  defs: Map<string, FurnitureDef>,
  placed: readonly PlacedFurniture[],
  def: FurnitureDef,
  x: number,
  y: number,
  rotation: number,
  ignoreId?: string,
): boolean {
  const rot = normalizeRotation(def, rotation);
  if (!inBounds(def, x, y, rot)) return false;
  const mine = new Set(cellsOf(def, x, y, rot));
  if (def.wall) {
    for (const c of mine) if (isWindowCell(c)) return false;
  }
  for (const p of placed) {
    if (p.instanceId === ignoreId) continue;
    const other = defs.get(p.furnitureId);
    if (!other) continue;
    if (!!other.wall !== !!def.wall) continue;
    if ((other.layer === 'rug') !== (def.layer === 'rug')) continue;
    for (const c of cellsOf(other, p.x, p.y, p.rotation)) if (mine.has(c)) return false;
  }
  return true;
}

/** 从左上角开始找一个能放下的位置（新买入的家具自动落地时用） */
export function findFreeSpot(
  defs: Map<string, FurnitureDef>,
  placed: readonly PlacedFurniture[],
  def: FurnitureDef,
  rotation = 0,
): { x: number; y: number } | null {
  const { w, h } = sizeOf(def, rotation);
  const y0 = def.wall ? -WALL_ROWS : 0;
  const yMax = def.wall ? 0 : FLOOR_ROWS;
  for (let y = yMax - h; y >= y0; y--) {
    for (let x = 0; x + w <= COLS; x++) {
      if (canPlace(defs, placed, def, x, y, rotation)) return { x, y };
    }
  }
  return null;
}

/** 绘制顺序：墙面 → 地毯 → 按脚底行号（越靠下越靠前）→ 手动层级 → 摆放先后 */
export function sortForRender(defs: Map<string, FurnitureDef>, placed: readonly PlacedFurniture[]): PlacedFurniture[] {
  const rank = (p: PlacedFurniture): number[] => {
    const d = defs.get(p.furnitureId);
    if (!d) return [9, 9, 999, 0, 0];
    return [
      d.wall ? 0 : 1,
      d.layer === 'rug' ? 0 : 1,
      p.y + sizeOf(d, p.rotation).h,
      p.z,
      p.placedAt,
    ];
  };
  return placed
    .map((p) => ({ p, k: rank(p) }))
    .sort((a, b) => {
      for (let i = 0; i < a.k.length; i++) if (a.k[i] !== b.k[i]) return a.k[i] - b.k[i];
      return 0;
    })
    .map((x) => x.p);
}

/** 家具在房间 SVG 坐标里的绘制位置：底边中心对齐占地底边中心 */
export function artTransform(def: FurnitureDef, p: PlacedFurniture): { x: number; y: number; flip: boolean } {
  const { w, h } = sizeOf(def, p.rotation);
  const cx = p.x * CELL + (w * CELL) / 2;
  const bottom = (p.y + WALL_ROWS + h) * CELL;
  return { x: cx - def.artW / 2, y: bottom - def.artH, flip: p.rotation === 2 };
}

/** 宠物待在家具上 / 下时的落点（房间 SVG 坐标） */
export function petAnchor(defs: Map<string, FurnitureDef>, p: PlacedFurniture): { x: number; y: number } {
  const def = defs.get(p.furnitureId);
  if (!def) return { x: ROOM_W / 2, y: ROOM_H - 30 };
  const { w, h } = sizeOf(def, p.rotation);
  const cx = p.x * CELL + (w * CELL) / 2;
  const bottom = (p.y + WALL_ROWS + h) * CELL;
  const cellH = h * CELL;
  const lift = def.layer === 'rug' ? cellH * 0.5 : def.id === 'bed' ? cellH * 0.68 : Math.min(cellH * 0.6, 30);
  return { x: cx, y: bottom - lift };
}

export function roomKey(characterId: string, room: string): string {
  return `${characterId}:${room}`;
}
