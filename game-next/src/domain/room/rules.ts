/**
 * 房间网格的纯规则（docs/9 §11.3「房间」）。
 * 不涉及任何绘制：占地、碰撞、挂墙、旋转、深度排序都在这里算，可以在 Node 里直接单测。
 */
import type { FurnitureDef } from '../content/types';
import type { PlacedFurniture, Rotation } from '../model/state';

/**
 * 房间蓝图。12 列 × 8 行，最上面两行是墙（挂画、挂钟只能挂在这里），其余 6 行是地板。
 * 窗户占掉的墙格不能挂东西；门口那一格不能放家具，保证伙伴总有路可走。
 */
export const ROOM = {
  cols: 12,
  rows: 8,
  wallRows: 2,
  windowArea: { x: 5, y: 0, w: 2, h: 2 },
  door: { x: 11, y: 7 },
} as const;

export interface Cell {
  x: number;
  y: number;
}

/** 旋转后的占地大小：转 90° 或 270° 时宽高互换 */
export function footprint(def: Pick<FurnitureDef, 'w' | 'h'>, rotation: number): { w: number; h: number } {
  return rotation % 2 === 1 ? { w: def.h, h: def.w } : { w: def.w, h: def.h };
}

/** 0 和 2（正面、镜像）所有家具都可以；只有标注了 rotatable 的才能转 90°、270° */
export function normalizeRotation(def: Pick<FurnitureDef, 'rotatable'>, rotation: number): Rotation {
  const turns = ((Math.trunc(rotation) % 4) + 4) % 4;
  if (turns % 2 === 1 && !def.rotatable) return 0;
  return turns as Rotation;
}

export function isWallItem(def: Pick<FurnitureDef, 'wall'>): boolean {
  return def.wall === true;
}

export function isRug(def: Pick<FurnitureDef, 'layer'>): boolean {
  return def.layer === 'rug';
}

export function cellsOf(def: Pick<FurnitureDef, 'w' | 'h'>, x: number, y: number, rotation: number): Cell[] {
  const size = footprint(def, rotation);
  const cells: Cell[] = [];
  for (let dy = 0; dy < size.h; dy++) {
    for (let dx = 0; dx < size.w; dx++) cells.push({ x: x + dx, y: y + dy });
  }
  return cells;
}

function inRect(cell: Cell, rect: { x: number; y: number; w: number; h: number }): boolean {
  return cell.x >= rect.x && cell.y >= rect.y && cell.x < rect.x + rect.w && cell.y < rect.y + rect.h;
}

/**
 * 这件家具能不能放在这里。检查：坐标是整数、全部格子都在房间内、在墙上还是在地板上要和家具相符、
 * 不压窗户和门口、不和别的家具重叠（地毯可以垫在家具下面）。
 */
export function canPlace(
  defs: ReadonlyMap<string, FurnitureDef>,
  placed: readonly PlacedFurniture[],
  def: FurnitureDef,
  x: number,
  y: number,
  rotation: number,
  ignoreInstanceId?: string,
): boolean {
  if (!Number.isInteger(x) || !Number.isInteger(y)) return false;
  const cells = cellsOf(def, x, y, normalizeRotation(def, rotation));
  if (cells.length === 0) return false;
  for (const cell of cells) {
    if (cell.x < 0 || cell.y < 0 || cell.x >= ROOM.cols || cell.y >= ROOM.rows) return false;
    if (isWallItem(def)) {
      // 挂墙的东西必须整件在墙上，并且不能挡住窗户
      if (cell.y >= ROOM.wallRows || inRect(cell, ROOM.windowArea)) return false;
    } else {
      if (cell.y < ROOM.wallRows) return false;
      if (cell.x === ROOM.door.x && cell.y === ROOM.door.y) return false;
    }
  }
  const rug = isRug(def);
  for (const other of placed) {
    if (other.instanceId === ignoreInstanceId) continue;
    const otherDef = defs.get(other.furnitureId);
    if (!otherDef) continue;
    // 地毯垫在家具下面；两块地毯之间、家具和家具之间不能重叠
    if (rug && !isRug(otherDef)) continue;
    if (!rug && isRug(otherDef)) continue;
    const occupied = new Set(cellsOf(otherDef, other.x, other.y, other.rotation).map((cell) => `${cell.x},${cell.y}`));
    if (cells.some((cell) => occupied.has(`${cell.x},${cell.y}`))) return false;
  }
  return true;
}

/** 找一个能放下的位置：从后往前、从左往右找第一个合法格；找不到返回 null */
export function findFreeSpot(
  defs: ReadonlyMap<string, FurnitureDef>,
  placed: readonly PlacedFurniture[],
  def: FurnitureDef,
): { x: number; y: number; rotation: Rotation } | null {
  for (let y = 0; y < ROOM.rows; y++) {
    for (let x = 0; x < ROOM.cols; x++) {
      if (canPlace(defs, placed, def, x, y, 0)) return { x, y, rotation: 0 };
    }
  }
  return null;
}

/** 伙伴站的格子周围还有没有空位（至少自己站的格子空着，或者四邻有一格空着） */
export function petCanMove(defs: ReadonlyMap<string, FurnitureDef>, placed: readonly PlacedFurniture[], spot: Cell): boolean {
  const blocked = new Set<string>();
  for (const item of placed) {
    const def = defs.get(item.furnitureId);
    if (!def || isRug(def) || isWallItem(def)) continue;
    for (const cell of cellsOf(def, item.x, item.y, item.rotation)) blocked.add(`${cell.x},${cell.y}`);
  }
  const free = (x: number, y: number): boolean => x >= 0 && y >= ROOM.wallRows && x < ROOM.cols && y < ROOM.rows && !blocked.has(`${x},${y}`);
  return free(spot.x, spot.y) || free(spot.x - 1, spot.y) || free(spot.x + 1, spot.y) || free(spot.x, spot.y - 1) || free(spot.x, spot.y + 1);
}

/** 伙伴默认待的位置：门口旁边那一格 */
export const PET_HOME: Cell = { x: 10, y: 7 };

/**
 * 绘制顺序：墙上的东西最先，然后是地毯，最后是地板上的家具——脚点 y 越小（越靠后）越先画。
 * 返回的是新数组，不改动传入的摆放列表。
 */
export function sortForRender(defs: ReadonlyMap<string, FurnitureDef>, placed: readonly PlacedFurniture[]): PlacedFurniture[] {
  const rank = (item: PlacedFurniture): number => {
    const def = defs.get(item.furnitureId);
    if (!def) return 9;
    if (isWallItem(def)) return 0;
    if (isRug(def)) return 1;
    return 2;
  };
  return placed
    .map((item, index) => ({ item, index }))
    .sort((a, b) => rank(a.item) - rank(b.item) || footY(defs, a.item) - footY(defs, b.item) || a.index - b.index)
    .map((entry) => entry.item);
}

/** 家具脚点所在的行：占地最下面一行 */
export function footY(defs: ReadonlyMap<string, FurnitureDef>, item: PlacedFurniture): number {
  const def = defs.get(item.furnitureId);
  if (!def) return item.y;
  return item.y + footprint(def, item.rotation).h - 1;
}
