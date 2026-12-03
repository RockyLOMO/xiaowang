import { expect, it } from 'vitest';
import { WELCOME_FURNITURE_FLAG, homeStarterFurniture } from '../../src/core/default';
import { findFreeSpot } from '../../src/core/room';
import { apply, freshSave, loadContent, reload } from '../helpers';

const content = loadContent();

it('旧角色的家具礼包只补缺失类型，同一种类保留原实例', () => {
  const save = freshSave(content);
  delete save.progress.storyFlags[WELCOME_FURNITURE_FLAG];
  save.inventory.furniture = [...homeStarterFurniture(), { instanceId: 'old-chair', furnitureId: 'cloud_chair' }];
  const rooms = JSON.stringify(save.rooms);
  const coins = save.inventory.coins;
  apply(save, { type: 'claimWelcomeFurniture' }, content);
  const restored = reload(save, content);
  apply(restored, { type: 'claimWelcomeFurniture' }, content);
  expect(restored.inventory.furniture).toHaveLength(14);
  expect(restored.inventory.furniture.filter((f) => f.furnitureId === 'cloud_chair')).toEqual([{ instanceId: 'old-chair', furnitureId: 'cloud_chair' }]);
  expect(restored.inventory.coins).toBe(coins);
  expect(JSON.stringify(restored.rooms)).toBe(rooms);
  expect(restored.progress.metrics.bought).toBeUndefined();
});

it('通用家具必须收纳后转移，原房间方案不能复制该实例', () => {
  const save = freshSave(content);
  const def = content.furniture.get('shell_lamp')!;
  apply(save, { type: 'buy', id: def.id, kind: 'furniture' }, content);
  const instanceId = save.inventory.furniture.find((f) => f.furnitureId === def.id)!.instanceId;
  const home = save.rooms[0];
  const spot = findFreeSpot(content.furniture, home.furniture, def)!;
  apply(save, { type: 'place', room: 'home', instanceId, ...spot, rotation: 0, z: 0 }, content);
  apply(save, { type: 'saveLayout', room: 'home', name: '灯' }, content);
  const bakeryPlacement = { type: 'place', room: 'bakery', instanceId, x: 1, y: 0, rotation: 0, z: 0 } as const;
  expect(() => apply(save, bakeryPlacement, content)).toThrow();
  apply(save, { type: 'storeFurniture', room: 'home', instanceId }, content);
  apply(save, bakeryPlacement, content);
  expect(() => apply(save, { type: 'applyLayout', room: 'home', layoutId: home.layouts[0].id }, content)).toThrow();
  expect(save.rooms.filter((r) => r.furniture.some((f) => f.instanceId === instanceId))).toHaveLength(1);
});
