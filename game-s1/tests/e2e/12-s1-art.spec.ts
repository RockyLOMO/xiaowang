import { createCharacter, dismissGuide, expect, gotoScene, openApp, playIntroStory, recipeNeeds, ROOT, takePlate, test } from './helpers';

test('正式子路径厨房按制作进度显示 S1 图层，损坏的食材图回退为原 SVG', async ({ page }) => {
  // 同源请求成功但内容无法解码，验证实际图片 error 路径。
  await page.route('**/assets/s1/ing/flour.png', (route) =>
    route.fulfill({ contentType: 'image/png', body: 'invalid PNG' }),
  );
  await openApp(page);
  await createCharacter(page, { nickname: '小莓' });
  await dismissGuide(page);
  await gotoScene(page, 'bakery');
  await page.getByRole('tab', { name: /自由厨房/ }).click();
  await page.getByRole('button', { name: /草莓蛋糕/ }).click();

  const kitchen = page.locator('.kitchen');
  const stage = kitchen.locator('.kitchen-stage');
  const flour = kitchen.getByRole('button', { name: /^加入面粉/ });
  await expect(flour).toBeDisabled();
  await expect(flour.locator('svg')).toBeVisible();
  const milk = kitchen.getByRole('button', { name: /^加入牛奶/ });
  await expect(milk.locator('img')).toHaveAttribute('src', /\/xiaowang\/assets\/s1\//);
  await takePlate(page);
  await expect(flour).toBeEnabled();
  await milk.click();
  await expect(stage.locator('[data-ingredient="milk"]')).toBeVisible();
  await kitchen.getByRole('button', { name: /拿回一颗牛奶/ }).click();
  await expect(stage.locator('[data-ingredient="milk"]')).toHaveCount(0);

  for (const { zh, count } of await recipeNeeds(page)) {
    for (let n = 0; n < count; n++) await kitchen.getByRole('button', { name: new RegExp(`^加入${zh}（`) }).click();
  }
  await kitchen.getByRole('button', { name: /搅拌均匀/ }).click();
  await expect(stage.locator('img[src$="dish-cake-batter.png"]')).toBeVisible();
  await kitchen.getByRole('button', { name: /放进烤箱/ }).click();
  await expect(stage.locator('img[src$="dish-cake-base.png"]')).toBeVisible();
  const strawberry = stage.locator('[data-topping="strawberry"]');
  await expect(strawberry).toHaveCount(0);
  await kitchen.getByRole('button', { name: /^加一点草莓/ }).click();
  await expect(strawberry).toBeVisible();
  await kitchen.getByRole('button', { name: '拿走草莓' }).click();
  await expect(strawberry).toHaveCount(0);
});

test('正式根路径中，角色或蛋糕图层损坏时只回退该组件', async ({ page }) => {
  await page.route('**/assets/s1/char/bunny-body.png', (route) =>
    route.fulfill({ contentType: 'image/png', body: 'invalid PNG' }),
  );
  await page.route('**/assets/s1/kitchen/vessel-plate.png', (route) =>
    route.fulfill({ contentType: 'image/png', body: 'invalid PNG' }),
  );
  await openApp(page, ROOT);
  await createCharacter(page, { nickname: '小莓' });
  await playIntroStory(page, 'cook');
  await expect(page.locator('.customer-avatar-wrap .avatar svg')).toBeVisible();
  await page.getByRole('tab', { name: /自由厨房/ }).click();
  await page.getByRole('button', { name: /草莓蛋糕/ }).click();
  await takePlate(page);
  await expect(page.locator('.kitchen-stage .vessel > svg')).toBeVisible();
  await expect(page.locator('.ingredients-grid .ing-tile img').first()).toHaveAttribute('src', /127\.0\.0\.1:\d+\/assets\/s1\//);
});
