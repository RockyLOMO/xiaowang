/**
 * 房间在画面上的几何（docs/9 §11.3「房间」）：把领域层的格子规则（domain/room/rules.ts 的蓝图）
 * 摆到世界区域里。格子 → 逻辑坐标、逻辑坐标 → 格子的换算只有这一份。
 */
import { ROOM } from '../../domain/room/rules';
import type { FurnitureDef } from '../../domain/content/types';
import { footprint } from '../../domain/room/rules';

export interface RoomGeometry {
  /** 一格有多少逻辑像素 */
  tile: number;
  originX: number;
  originY: number;
  cols: number;
  rows: number;
  wallRows: number;
}

export interface WorldRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface Cell {
  x: number;
  y: number;
}

/** 旧工程家具图的格子是 40 像素：家具图按 tile / 40 缩放 */
export const ART_CELL = 40;

/** 把 12×8 的房间等比放进世界区域，居中 */
export function roomGeometry(world: WorldRect): RoomGeometry {
  const tile = Math.min(world.width / ROOM.cols, world.height / ROOM.rows);
  const width = tile * ROOM.cols;
  const height = tile * ROOM.rows;
  return {
    tile,
    originX: world.x + (world.width - width) / 2,
    originY: world.y + (world.height - height) / 2,
    cols: ROOM.cols,
    rows: ROOM.rows,
    wallRows: ROOM.wallRows,
  };
}

/** 一件家具摆放后占的矩形（逻辑坐标） */
export function footprintRect(geo: RoomGeometry, def: FurnitureDef, x: number, y: number, rotation: number): WorldRect {
  const size = footprint(def, rotation);
  return { x: geo.originX + x * geo.tile, y: geo.originY + y * geo.tile, width: size.w * geo.tile, height: size.h * geo.tile };
}

/** 家具图的摆放位置：占地的底边中点（家具图的原点在底边中点） */
export function furnitureAnchor(geo: RoomGeometry, def: FurnitureDef, x: number, y: number, rotation: number): { x: number; y: number } {
  const rect = footprintRect(geo, def, x, y, rotation);
  return { x: rect.x + rect.width / 2, y: rect.y + rect.height };
}

/** 逻辑坐标落在哪个格子；不在房间里时返回 null */
export function pointToCell(geo: RoomGeometry, x: number, y: number): Cell | null {
  const cx = Math.floor((x - geo.originX) / geo.tile);
  const cy = Math.floor((y - geo.originY) / geo.tile);
  if (cx < 0 || cy < 0 || cx >= geo.cols || cy >= geo.rows) return null;
  return { x: cx, y: cy };
}

/** 拖动时家具左上角应该落到哪个格子：按指针推着的位置吸附，并夹在房间允许的范围内 */
export function dragTargetCell(geo: RoomGeometry, def: FurnitureDef, x: number, y: number, rotation: number): Cell {
  const size = footprint(def, rotation);
  const minRow = def.wall ? 0 : geo.wallRows;
  const cx = Math.round((x - geo.originX) / geo.tile - size.w / 2);
  const cy = Math.round((y - geo.originY) / geo.tile - size.h);
  return {
    x: Math.max(0, Math.min(geo.cols - size.w, cx)),
    y: Math.max(minRow, Math.min(geo.rows - size.h, cy)),
  };
}
