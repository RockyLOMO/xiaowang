/**
 * 房间网格的纯规则（docs/9 §11.3「房间」）。
 */
import { describe, expect, it } from 'vitest';
import type { FurnitureDef } from '../../src/domain/content/types';
import { createCharacterState } from '../../src/domain/model/defaults';
import type { PlacedFurniture } from '../../src/domain/model/state';
import { ROOM, canPlace, cellsOf, findFreeSpot, footY, normalizeRotation, petCanMove, sortForRender } from '../../src/domain/room/rules';
import { loadCatalog } from './helpers';

async function defs() {
  const catalog = await loadCatalog();
  return { catalog, furniture: catalog.furniture };
}

const placed = (furnitureId: string, x: number, y: number, rotation = 0): PlacedFurniture => ({ instanceId: `f_${furnitureId}`, furnitureId, x, y, rotation: rotation as PlacedFurniture['rotation'] });

describe('房间蓝图', () => {
  it('12 列 8 行，上面 2 行是墙', () => {
    expect(ROOM.cols).toBe(12);
    expect(ROOM.rows).toBe(8);
    expect(ROOM.wallRows).toBe(2);
  });

  it('占地：旋转 90° 或 270° 时宽高互换', () => {
    const bed: Pick<FurnitureDef, 'w' | 'h'> = { w: 2, h: 3 };
    expect(cellsOf(bed, 0, 0, 0)).toHaveLength(6);
    expect(cellsOf(bed, 0, 0, 0)[0]).toEqual({ x: 0, y: 0 });
    expect(cellsOf(bed, 0, 0, 0)[5]).toEqual({ x: 1, y: 2 });
    expect(cellsOf({ w: 3, h: 2 }, 4, 2, 1).map((cell) => `${cell.x},${cell.y}`)).toEqual(['4,2', '5,2', '4,3', '5,3', '4,4', '5,4']);
  });

  it('旋转：所有家具都能正面或镜像，只有地毯能转 90°', async () => {
    const { furniture } = await defs();
    expect(normalizeRotation(furniture.get('bed')!, 1)).toBe(0);
    expect(normalizeRotation(furniture.get('bed')!, 2)).toBe(2);
    expect(normalizeRotation(furniture.get('bed')!, 3)).toBe(0);
    expect(normalizeRotation(furniture.get('rug')!, 1)).toBe(1);
    expect(normalizeRotation(furniture.get('rug')!, 3)).toBe(3);
    expect(normalizeRotation(furniture.get('rug')!, -1)).toBe(3);
  });
});

describe('能不能放下', () => {
  it('新家自带的家具摆位都是合法的', async () => {
    const { catalog, furniture } = await defs();
    const state = createCharacterState({ id: 'c', nickname: '', look: null, pet: { kind: 'cat', name: '' } }, catalog, 0);
    expect(state.room.furniture.map((item) => item.furnitureId).sort()).toEqual(['bed', 'lamp', 'rug', 'table']);
    for (const item of state.room.furniture) {
      expect(canPlace(furniture, state.room.furniture, furniture.get(item.furnitureId)!, item.x, item.y, item.rotation, item.instanceId), item.furnitureId).toBe(true);
    }
  });

  it('坐标必须是整数，格子不能出界，地板上的家具不能占到墙上', async () => {
    const { furniture } = await defs();
    const bed = furniture.get('bed')!;
    expect(canPlace(furniture, [], bed, 0, 2, 0)).toBe(true);
    expect(canPlace(furniture, [], bed, 0.5, 2, 0)).toBe(false);
    expect(canPlace(furniture, [], bed, 11, 2, 0), '宽 2 的床放不进最后一列').toBe(false);
    expect(canPlace(furniture, [], bed, 0, 6, 0), '高 3 的床放不进最后三行以外').toBe(false);
    expect(canPlace(furniture, [], bed, 0, 1, 0), '床不能靠着墙的那一格').toBe(false);
    expect(canPlace(furniture, [], bed, 10, 5, 0), '最后一列底部是门口').toBe(false);
    expect(canPlace(furniture, [], bed, 9, 5, 0)).toBe(true);
  });

  it('挂墙的东西必须整件在墙上，并且不能挡住窗户', async () => {
    const { furniture } = await defs();
    const painting = furniture.get('painting')!;
    expect(canPlace(furniture, [], painting, 0, 0, 0)).toBe(true);
    expect(canPlace(furniture, [], painting, 7, 1, 0)).toBe(true);
    expect(canPlace(furniture, [], painting, 0, 2, 0), '挂画不能放在地板上').toBe(false);
    expect(canPlace(furniture, [], painting, 5, 0, 0), '窗户的位置').toBe(false);
    expect(canPlace(furniture, [], painting, 4, 0, 0), '压到窗户一半').toBe(false);
  });

  it('门口那一格不能放家具', async () => {
    const { furniture } = await defs();
    const lamp = furniture.get('lamp')!;
    expect(canPlace(furniture, [], lamp, ROOM.door.x, ROOM.door.y, 0)).toBe(false);
    expect(canPlace(furniture, [], lamp, ROOM.door.x - 1, ROOM.door.y, 0)).toBe(true);
  });

  it('家具之间不能重叠；地毯可以垫在家具下面，两块地毯不能叠', async () => {
    const { furniture } = await defs();
    const bed = placed('bed', 0, 2);
    expect(canPlace(furniture, [bed], furniture.get('table')!, 1, 4, 0), '桌子压到床').toBe(false);
    expect(canPlace(furniture, [bed], furniture.get('table')!, 2, 4, 0)).toBe(true);
    expect(canPlace(furniture, [bed], furniture.get('rug')!, 0, 3, 0), '地毯垫在床下面').toBe(true);
    expect(canPlace(furniture, [placed('rug', 0, 3)], furniture.get('bed')!, 0, 2, 0), '床放在地毯上面').toBe(true);
    expect(canPlace(furniture, [placed('rug', 0, 3)], furniture.get('rug')!, 1, 3, 0), '两块地毯').toBe(false);
    expect(canPlace(furniture, [placed('rug', 0, 3)], furniture.get('rug')!, 0, 5, 1), '转 90° 的地毯').toBe(true);
  });

  it('挪动自己时不和自己碰撞', async () => {
    const { furniture } = await defs();
    const bed = placed('bed', 0, 2);
    expect(canPlace(furniture, [bed], furniture.get('bed')!, 0, 2, 0, bed.instanceId)).toBe(true);
    expect(canPlace(furniture, [bed], furniture.get('bed')!, 3, 2, 0, bed.instanceId)).toBe(true);
  });

  it('自动找空位：返回的位置一定放得下', async () => {
    const { furniture } = await defs();
    const sofa = furniture.get('sofa')!;
    const spot = findFreeSpot(furniture, [placed('bed', 0, 2), placed('table', 2, 4)], sofa);
    expect(spot).not.toBeNull();
    expect(canPlace(furniture, [placed('bed', 0, 2), placed('table', 2, 4)], sofa, spot!.x, spot!.y, spot!.rotation)).toBe(true);
  });
});

describe('绘制顺序和伙伴的活动空间', () => {
  it('墙上的最先画，然后是地毯，最后按脚点所在的行从前到后', async () => {
    const { furniture } = await defs();
    const list = [placed('bed', 0, 2), placed('painting', 0, 0), placed('table', 4, 4), placed('rug', 3, 3), placed('lamp', 9, 6)];
    expect(sortForRender(furniture, list).map((item) => item.furnitureId)).toEqual(['painting', 'rug', 'bed', 'table', 'lamp']);
    expect(footY(furniture, placed('bed', 0, 2))).toBe(4);
    expect(list[0]!.furnitureId, '不改动传入的数组').toBe('bed');
  });

  it('伙伴待的地方：自己站的格子空着，或者四邻有一格空着', async () => {
    const { furniture } = await defs();
    const spot = { x: 5, y: 5 };
    expect(petCanMove(furniture, [], spot)).toBe(true);
    const around = [placed('lamp', 4, 5), placed('lamp', 6, 5), placed('lamp', 5, 4), placed('lamp', 5, 6)];
    // 四邻都堵死，但自己站的格子空着：仍然可以待着
    expect(petCanMove(furniture, around, spot)).toBe(true);
    // 自己站的格子也被占了，四邻又都堵死：不行
    expect(petCanMove(furniture, [...around, placed('lamp', 5, 5)], spot)).toBe(false);
    // 四邻只要有一格空着就行
    expect(petCanMove(furniture, [placed('lamp', 5, 5)], spot)).toBe(true);
    // 地毯和墙上的东西不占地方
    expect(petCanMove(furniture, [...around.slice(0, 3), placed('rug', 4, 4), placed('painting', 0, 0), placed('lamp', 5, 5)], spot)).toBe(true);
  });
});
