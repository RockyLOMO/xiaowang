/**
 * 关键画面里真实能操作的区域（docs/13 §6.2 第 1 条、§7.1）：两套风格 × 三个评审视口。
 * 竖屏走触摸事件，桌面走鼠标。只看页面上看得见的结果：碗里的东西、订单行的勾、金币数字、提示文字。
 * 这只是「让区域真的能点」的一小段逻辑，不是玩法原型；E2 的 A/B/C 还没开始（停在 G1）。
 */
import type { Locator, Page } from '@playwright/test';
import { expect, test } from './helpers';
import { GIVE, ROOT, UNDO, bowlMouth, centerOf, food, openScene, pointerOf, readState, tap, waitState, type Pointer, type Point } from './helpers';
import { SERVE_REWARD } from '../../src/shared/prototypeState';
import { VIEWPORTS, VIEW_NAMES } from '../../src/shared/layout';
import { STYLE_IDS } from '../../src/shared/palette';

/** 手指接触点大致有这么大的半径：触摸时拖着的东西要整个让到它上面 */
const TOUCH_FINGER_RADIUS = 22;

/** 元素现在的样子（按下前后要不一样） */
const lookOf = (locator: Locator): Promise<string> =>
  locator.evaluate((node) => {
    const style = getComputedStyle(node);
    return `${style.translate} | ${style.scale} | ${style.filter} | ${style.boxShadow}`;
  });

/** 哪些按钮的中心点被别的东西盖住了 */
const coveredTargets = (page: Page): Promise<string[]> =>
  page.evaluate(() => {
    const stage = document.querySelector('.stage');
    if (!stage) throw new Error('页面上没有画面');
    return [...stage.querySelectorAll('button')]
      .filter((button) => {
        const rect = button.getBoundingClientRect();
        const hit = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
        return !(hit && (hit === button || button.contains(hit)));
      })
      .map((button) => button.getAttribute('aria-label') ?? button.textContent ?? '');
  });

/** 现在焦点在哪一格食材上 */
const focusedFood = (page: Page): Promise<string | null> => page.evaluate(() => document.activeElement?.getAttribute('data-food') ?? null);

for (const style of STYLE_IDS) {
  for (const view of VIEW_NAMES) {
    const touch = view !== 'desktop';

    test.describe(`${style.toUpperCase()} / ${view}（${touch ? '触摸' : '鼠标'}）`, () => {
      test.use({ viewport: VIEWPORTS[view], hasTouch: touch });

      /** 依次点几样食材，每样等它落进碗里 */
      const feed = async (page: Page, pointer: Pointer, ids: readonly string[]): Promise<void> => {
        for (const id of ids) {
          await tap(page, pointer, page.locator(food(id)));
          await page.waitForTimeout(300);
        }
      };

      test('点一下就有反应：放对进碗、放错有提示、能撤销、齐了才能送、送一次发一次金币、再做一份', async ({ page, context }) => {
        await openScene(page, ROOT, style, view);
        const pointer = await pointerOf(context, page, touch);
        const strawberry = page.locator(food('strawberry'));
        const blueberry = page.locator(food('blueberry'));

        // 刚进店
        const start = await readState(page);
        expect(start).toMatchObject({ coins: '0', bowl: 0, face: 'expectant', give: '送给兔兔', giveDisabled: 'true', undoDisabled: true, cakeShown: false, doneRows: 0 });
        expect(start.hint).toMatch(/放进碗里/);
        expect(await coveredTargets(page)).toEqual([]);

        // 连续点错两次不需要的：兔兔困惑，真正要的那一格亮起来，还有手势和文字提示
        await tap(page, pointer, page.locator(food('egg')));
        await page.waitForTimeout(160);
        await tap(page, pointer, page.locator(food('dough')));
        const hinted = await waitState(page, (s) => s.hinted === 'strawberry' && s.gesture !== null, '点错两次后出现手势提示');
        expect(hinted).toMatchObject({ bowl: 0, face: 'confused', gesture: '点草莓放进碗里', coins: '0' });
        const hintBox = await page.locator('.gesture-hint').boundingBox();
        if (!hintBox) throw new Error('找不到手势提示');
        expect(hintBox.x).toBeGreaterThanOrEqual(0);
        expect(hintBox.x + hintBox.width).toBeLessThanOrEqual(VIEWPORTS[view].width);
        expect(hintBox.y).toBeGreaterThanOrEqual(0);
        // 提示不靠颜色：除了文字，那一格自己还有会动的圈和箭头
        expect(await page.locator('.ingredient.is-hinted').evaluate((node) => [getComputedStyle(node, '::before').animationName, getComputedStyle(node, '::after').animationName])).toEqual(['hint-pulse', 'hint-bounce']);

        // 放对了：提示收掉，兔兔不困惑了，碗里有东西
        await tap(page, pointer, strawberry);
        await waitState(page, (s) => s.bowl === 1 && s.face === 'expectant', '草莓进碗');
        await expect(page.locator('.gesture-hint')).toHaveCount(0);
        await expect(page.locator('.ingredient.is-hinted')).toHaveCount(0);

        // 再放一个草莓、一个蓝莓：两行打勾，提示说还差奶油
        await feed(page, pointer, ['strawberry', 'blueberry']);
        expect(await readState(page)).toMatchObject({ bowl: 3, doneRows: 2, hint: '再放 1 个奶油', undoDisabled: false, giveDisabled: 'true', cakeShown: false, face: 'expectant' });

        // 撤销：拿走最后放的那个蓝莓；再放回去
        await tap(page, pointer, page.locator(UNDO));
        await waitState(page, (s) => s.bowl === 2, '撤销一个');
        expect(await readState(page)).toMatchObject({ doneRows: 1, hint: '再放 1 个蓝莓', undoDisabled: false });
        await tap(page, pointer, blueberry);
        await waitState(page, (s) => s.bowl === 3, '蓝莓放回去');

        // 还没做好就点「送给兔兔」：不发金币，告诉还差什么
        await tap(page, pointer, page.locator(GIVE));
        await waitState(page, (s) => s.gesture === '点奶油放进碗里', '提醒还差奶油');
        expect(await readState(page)).toMatchObject({ coins: '0', bowl: 3, face: 'confused' });

        // 最后一样放进去：蛋糕端上盘子，兔兔开心，可以送了
        await tap(page, pointer, page.locator(food('cream')));
        const ready = await waitState(page, (s) => s.bowl === 4 && s.cakeShown, '做好啦');
        expect(ready).toMatchObject({ giveDisabled: 'false', give: '送给兔兔', face: 'happy', doneRows: 3, hint: '做好啦！送给我吧', gesture: null, hinted: null });
        expect(await coveredTargets(page)).toEqual([]);

        // 做好了以后再点食材：用不上，只晃一下。孩子并没有点错，兔兔不会困惑，也不会冒出「放进碗里」的提示
        await tap(page, pointer, page.locator(food('egg')));
        await page.waitForTimeout(200);
        expect(await readState(page)).toMatchObject({ bowl: 4, face: 'happy', gesture: null, hinted: null, cakeShown: true, doneRows: 3 });

        // 连点两下「送给兔兔」：只送一次，金币只发一次，也不会直接跳到下一份
        const give = await centerOf(page.locator(GIVE));
        await pointer.down(give);
        await pointer.up();
        await pointer.down(give);
        await pointer.up();
        await waitState(page, (s) => s.coins === String(SERVE_REWARD) && s.give === '再做一份', '金币到账');
        await page.waitForTimeout(1500);
        const served = await readState(page);
        expect(served).toMatchObject({ coins: String(SERVE_REWARD), bowl: 4, give: '再做一份', giveDisabled: 'false', cakeShown: false, hint: '谢谢！好香呀', face: 'happy' });
        expect(served.title).toContain('莓莓小蛋糕');
        // 爱心和「+3」飘一会儿自己消失，不留在外面
        await expect(page.locator('.float-icon, .float-text, .fly-layer .ghost')).toHaveCount(0, { timeout: 6000 });

        // 送出去之后（按钮是「再做一份」）再点食材：同样只晃一下，金币和碗都不变
        await tap(page, pointer, page.locator(food('egg')));
        await page.waitForTimeout(200);
        expect(await readState(page)).toMatchObject({ bowl: 4, coins: String(SERVE_REWARD), face: 'happy', gesture: null, give: '再做一份' });

        // 再做一份：碗清空，金币留着，订单换成下一份
        await tap(page, pointer, page.locator(GIVE));
        const next = await waitState(page, (s) => s.bowl === 0 && s.title !== null && s.title.includes('蓝莓旋风'), '下一份订单');
        expect(next).toMatchObject({ coins: String(SERVE_REWARD), give: '送给兔兔', giveDisabled: 'true', undoDisabled: true, cakeShown: false, face: 'expectant', doneRows: 0 });

        // 静音开关是真的
        const mute = page.locator('.top.mute');
        await tap(page, pointer, mute);
        await waitState(page, (s) => s.muted === 'true', '静音');
        await expect(mute).toHaveAttribute('aria-label', '打开声音');
        await tap(page, pointer, mute);
        await waitState(page, (s) => s.muted === 'false', '打开声音');

        // 键盘也能操作：Tab 走到食材上（焦点看得出来），Enter / 空格放进去
        const dough = page.locator(food('dough'));
        for (let tries = 0; tries < 16 && (await focusedFood(page)) !== 'dough'; tries++) await page.keyboard.press('Tab');
        expect(await focusedFood(page), 'Tab 能走到面团上').toBe('dough');
        expect(await dough.evaluate((node) => getComputedStyle(node).outlineStyle), '键盘焦点有轮廓').not.toBe('none');
        await page.keyboard.press('Enter');
        await waitState(page, (s) => s.bowl === 1, '键盘放面团');
        await page.keyboard.press('Tab');
        expect(await focusedFood(page), 'Tab 走到下一格').toBe('egg');
        await blueberry.focus();
        await page.keyboard.press('Space');
        await waitState(page, (s) => s.bowl === 2, '空格放蓝莓');

        // 返回：回到入口，画面收干净
        await tap(page, pointer, page.locator('.top.back'));
        await expect(page).toHaveURL(/#\/$/);
        await expect(page.locator('.gate-list li')).toHaveCount(6);
        await expect(page.locator('.stage, .fly-layer')).toHaveCount(0);
      });

      test('拖着放：放进碗里算数；没放到碗上就弹回、东西不丢；被打断也回到原处；按住有按下的样子', async ({ page, context }) => {
        await openScene(page, ROOT, style, view);
        const pointer = await pointerOf(context, page, touch);
        const strawberryArt = (): Locator => page.locator(`${food('strawberry')} img`);
        const from = await centerOf(strawberryArt());

        /** 松手以后：副本收掉、托盘那格恢复、碗不亮，碗里的东西没变 */
        const expectSettled = async (bowl: number): Promise<void> => {
          await expect(page.locator('.drag-ghost')).toHaveCount(0, { timeout: 4000 });
          expect(await readState(page)).toMatchObject({ bowl, lifted: null, dragging: false, bowlTarget: false, pressed: null });
          await expect(strawberryArt()).toHaveCSS('opacity', '1');
        };
        /** 拖动中的样子：副本跟着指针、整个在指针上方；托盘里那格变淡；碗亮起来 */
        const expectDragging = async (tip: Point): Promise<void> => {
          expect(await readState(page)).toMatchObject({ dragging: true, lifted: 'strawberry', bowlTarget: true });
          const ghost = await page.locator('.drag-ghost').boundingBox();
          const home = await strawberryArt().boundingBox();
          if (!ghost || !home) throw new Error('找不到跟着指针走的副本');
          expect(Math.abs(ghost.x + ghost.width / 2 - tip.x), '副本横向跟着指针').toBeLessThanOrEqual(2);
          const bottom = ghost.y + ghost.height;
          expect(bottom, '副本整个在指针上方').toBeLessThanOrEqual(tip.y + 1);
          if (touch) expect(tip.y - bottom, `手指接触点按半径 ${TOUCH_FINGER_RADIUS} 像素算，副本要让到手指上面`).toBeGreaterThanOrEqual(TOUCH_FINGER_RADIUS);
          expect(ghost.width, '副本比托盘里的大').toBeGreaterThan(home.width * 1.15);
          // 浅色的东西（奶油、鸡蛋）从浅色背景上经过也要看得出是个东西：副本带着影子
          expect(await page.locator('.drag-ghost').evaluate((node) => getComputedStyle(node).filter), '副本有投影').toContain('drop-shadow');
          await expect(strawberryArt()).toHaveCSS('opacity', '0.25');
        };

        // 拖到盘子上（不是碗）松手：弹回托盘
        const plate = await centerOf(page.locator('.plate'));
        await pointer.down(from);
        await pointer.move(from, plate);
        await expectDragging(plate);
        await pointer.up();
        await expectSettled(0);

        // 拖到一半被打断（触摸被系统取消 / 窗口失焦）：东西回到原处
        const midway = { x: from.x + (plate.x - from.x) * 0.5, y: from.y + (plate.y - from.y) * 0.5 };
        await pointer.down(from);
        await pointer.move(from, midway, 8);
        await expectDragging(midway);
        await pointer.cancel();
        await expectSettled(0);

        // 拖到碗口松手：进碗
        const mouth = await bowlMouth(page);
        await pointer.down(from);
        await pointer.move(from, mouth, 14);
        await expectDragging(mouth);
        await pointer.up();
        await expectSettled(1);

        // 按住不放：食材是按下的样子（缩小）；松手时没移动，算点一下
        const blueberryArt = page.locator(`${food('blueberry')} img`);
        await pointer.down(await centerOf(blueberryArt));
        await waitState(page, (s) => s.pressed === 'blueberry', '蓝莓被按住');
        // 按下的样子有个 0.12 秒的过渡：等它缩到位
        await expect
          .poll(() => blueberryArt.evaluate((node) => parseFloat(getComputedStyle(node).scale)), { message: '按住时食材缩小', timeout: 2000 })
          .toBeLessThan(0.9);
        await pointer.up();
        await waitState(page, (s) => s.bowl === 2 && s.pressed === null, '松手算点一下');

        // 剩下的两样点进去，做好；按住「送给兔兔」时按钮的样子会变，松手弹回来
        await feed(page, pointer, ['strawberry', 'cream']);
        await waitState(page, (s) => s.bowl === 4 && s.cakeShown, '做好啦');
        const give = page.locator(GIVE);
        const resting = await lookOf(give);
        await pointer.down(await centerOf(give));
        await waitState(page, (s) => s.giveActive, '按钮被按住');
        expect(await lookOf(give), '按下的样子和正常不一样').not.toBe(resting);
        await pointer.up();
        await waitState(page, (s) => s.coins === String(SERVE_REWARD), '金币到账');
        await waitState(page, (s) => !s.giveActive && s.give === '再做一份', '按钮弹回来');
        expect(await lookOf(give)).toBe(resting);
      });
    });
  }
}
