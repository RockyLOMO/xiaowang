import { describe, expect, it } from 'vitest';
import { addIngredient, evaluate, newSession, stageOf, undoIngredient } from '../../src/core/cooking';
import { FLOWERS, makeBouquetOrder } from '../../src/core/garden';
import { fashionReachable } from '../../src/core/progress';
import { CELL, canPlace, findFreeSpot } from '../../src/core/room';
import { Rng } from '../../src/core/rng';
import { TOWN_H, TOWN_W } from '../../src/renderers/buildings';
import { dessertBodySVG, renderIngredientSVG } from '../../src/renderers/food';
import { P2_DESSERTS, P2_INGREDIENTS } from '../../src/renderers/foodExpansion';
import { P2_FURNITURE_ART } from '../../src/renderers/furnitureExpansion';
import { renderFurnitureSVG } from '../../src/renderers/furniture';
import { artSvg } from '../../src/renderers/registry';
import { apply, freshSave, loadContent, reload } from '../helpers';

const content = loadContent();

describe('P2-A 实物目录', () => {
  it('新增货品具备可购买、可渲染和合法摆放条件', () => {
    const { items, furniture, roomThemes } = content.raw.items;
    expect([items.length, furniture.length, roomThemes.length]).toEqual([125, 64, 9]);
    const save = freshSave(content);
    save.inventory.coins = 10_000;
    for (const item of items.slice(69)) {
      expect(item.price).toBeGreaterThan(0);
      apply(save, { type: 'buy', kind: 'item', id: item.id }, content);
      expect(save.inventory.ownedItems).toContain(item.id);
      expect(artSvg(content, item.assetId)).toMatch(/<(path|ellipse|rect|circle)/);
    }
    const furnitureArt = new Set();
    for (const def of furniture.slice(32)) {
      if (def.wall) {
        expect(def.artW).toBeLessThanOrEqual(def.w * CELL);
        expect(def.artH).toBeLessThanOrEqual(def.h * CELL);
      }
      expect(P2_FURNITURE_ART[def.id]).toBeTypeOf('function');
      const svg = renderFurnitureSVG(def).replace(/aria-label="[^"]*"/, '');
      furnitureArt.add(svg);
      if (!save.inventory.furniture.some((f) => f.furnitureId === def.id)) {
        apply(save, { type: 'buy', kind: 'furniture', id: def.id }, content);
      }
      expect(save.inventory.furniture.some((f) => f.furnitureId === def.id)).toBe(true);
      const spot = findFreeSpot(content.furniture, [], def);
      expect(spot).toBeTruthy();
      expect(canPlace(content.furniture, [], def, spot!.x, spot!.y, 0)).toBe(true);
      expect(canPlace(content.furniture, [], def, spot!.x, def.wall ? 0 : -1, 0)).toBe(false);
    }
    expect(furnitureArt.size).toBe(32);
    for (const theme of roomThemes.slice(5)) {
      apply(save, { type: 'buy', kind: 'theme', id: theme.id }, content);
      apply(save, { type: 'setRoomTheme', room: 'home', themeId: theme.id }, content);
      expect(reload(save, content).rooms[0].themeId).toBe(theme.id);
    }
    for (const theme of content.raw.scenes.fashionThemes) {
      expect(fashionReachable(theme, freshSave(content), content), theme.id).toBe(true);
    }
  });

  it('16 份新食谱实际需要正确份量和工序，顶料与食材都能渲染', () => {
    const { recipes, ingredients, toppings } = content.raw.recipes;
    expect([recipes.length, ingredients.length, toppings.length]).toEqual([28, 29, 20]);
    expect(new Set(Object.values(P2_DESSERTS)).size).toBe(16);
    for (const recipe of recipes.slice(12)) {
      expect(dessertBodySVG(recipe.id)).toBe(P2_DESSERTS[recipe.id]);
      const session = newSession(recipe.id);
      const order = { recipe: recipe.id, toppings: recipe.toppings };
      expect(evaluate(session, recipe, order).ok).toBe(false);
      session.plate = true;
      for (const { id, count } of recipe.ingredients) {
        for (let n = 0; n < count; n++) expect(addIngredient(session, recipe, id)).toBe(true);
        expect(addIngredient(session, recipe, id)).toBe(false);
        expect(undoIngredient(session, id)).toBe(true);
        expect(addIngredient(session, recipe, id)).toBe(true);
      }
      expect(stageOf(session, recipe)).toBe(recipe.process.length ? 'process' : 'decorate');
      for (const step of recipe.process) {
        expect(stageOf(session, recipe)).toBe('process');
        if (step === 'stir') session.stirred = true;
        if (step === 'bake') session.baked = true;
      }
      expect(stageOf(session, recipe)).toBe('decorate');
      expect(evaluate(session, recipe, order).ok).toBe(false);
      session.toppings.push(...order.toppings);
      expect(evaluate(session, recipe, order).ok).toBe(true);
    }
    for (const i of ingredients.slice(16)) {
      expect(P2_INGREDIENTS[i.id]).toBeTruthy();
      expect(renderIngredientSVG(i.id, i.en, i.zh)).toContain(P2_INGREDIENTS[i.id]);
    }
  });

  it('四种新花进入原版单色与双色订单，发现点在可点视区内', () => {
    expect(FLOWERS).toHaveLength(8);
    for (const flower of FLOWERS.slice(4)) {
      expect(content.word(flower.id)?.en).toBe(flower.en);
      expect(content.word(flower.colorEn)).toBeTruthy();
      const order = makeBouquetOrder(new Rng(flower.id), 2, { [flower.id]: 6 });
      expect(order.lines[0].flower.id).toBe(flower.id);
      expect(order.lines[1].flower.id).not.toBe(flower.id);
    }
    const { photoBackgrounds, fashionThemes, discoveries } = content.raw.scenes;
    expect([photoBackgrounds.length, fashionThemes.length, discoveries.length]).toEqual([12, 10, 20]);
    for (const d of discoveries.slice(10)) {
      expect(d.x).toBeGreaterThan(0);
      expect(d.x).toBeLessThan(d.scene === 'town' ? TOWN_W : 400);
      expect(d.y).toBeGreaterThan(0);
      expect(d.y).toBeLessThan(d.scene === 'town' ? TOWN_H : 360);
    }
  });
});
