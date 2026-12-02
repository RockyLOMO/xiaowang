/**
 * 「关闭动效」（docs/13 §6.3 可访问性）：系统要求减少动效时，整条流程照常走得通，
 * 但画面里没有任何动画在跑——没有等待，金币立刻到账。一个触摸画面、一个鼠标画面各验一遍。
 */
import type { Page } from '@playwright/test';
import { expect, test } from './helpers';
import { GIVE, ROOT, food, openScene, pointerOf, readState, tap, waitState } from './helpers';
import { SERVE_REWARD } from '../../src/shared/prototypeState';
import { VIEWPORTS, type ViewName } from '../../src/shared/layout';
import type { StyleId } from '../../src/shared/palette';

/** 第一份演示订单「莓莓小蛋糕」 */
const FIRST_ORDER: readonly string[] = ['strawberry', 'strawberry', 'blueberry', 'cream'];

/** 正在跑的动画（CSS 动画、过渡和脚本起的动画都算），写成「名字 @ 在哪个元素上」 */
const runningAnimations = (page: Page): Promise<string[]> =>
  page.evaluate(() =>
    document.getAnimations().map((animation) => {
      const target = animation.effect && 'target' in animation.effect ? (animation.effect.target as Element | null) : null;
      const name =
        animation instanceof CSSAnimation
          ? animation.animationName
          : animation instanceof CSSTransition
            ? `过渡 ${animation.transitionProperty}`
            : animation.id || '(脚本动画)';
      return `${name}${target ? ` @ ${(target as HTMLElement).className || target.tagName}` : ''}`;
    }),
  );

for (const [style, view] of [
  ['s1', 'phone'],
  ['s2', 'desktop'],
] as const satisfies Array<readonly [StyleId, ViewName]>) {
  const touch = view !== 'desktop';

  test.describe(`系统要求减少动效：${style.toUpperCase()} / ${view}`, () => {
    test.use({ viewport: VIEWPORTS[view], hasTouch: touch, reducedMotion: 'reduce' });

    test('整条流程照常走完，金币立刻到账，没有任何动画在跑', async ({ page, context }) => {
      await openScene(page, ROOT, style, view);
      const pointer = await pointerOf(context, page, touch);
      expect(await runningAnimations(page), '刚进店：顾客不再一上一下地呼吸').toEqual([]);

      for (const [index, id] of FIRST_ORDER.entries()) {
        await tap(page, pointer, page.locator(food(id)));
        // 不用等动画（平时要等 0.2 秒让副本飞进碗）：东西立刻出现在碗里
        const at = await waitState(page, (s) => s.bowl === index + 1, `${id} 立刻进碗`, 1500);
        expect(at).toMatchObject({ dragging: false, gesture: null });
      }
      expect(await readState(page)).toMatchObject({ cakeShown: true, giveDisabled: 'false', face: 'happy', doneRows: 3, hint: '做好啦！送给我吧' });
      expect(await runningAnimations(page)).toEqual([]);

      // 送出去：金币、道谢、「再做一份」都在下一步之前就位
      await tap(page, pointer, page.locator(GIVE));
      const served = await waitState(page, (s) => s.coins === String(SERVE_REWARD), '金币立刻到账', 2000);
      expect(served).toMatchObject({ give: '再做一份', hint: '谢谢！好香呀', cakeShown: false });
      await page.waitForTimeout(300);
      expect(await runningAnimations(page)).toEqual([]);
      expect(await page.locator('.float-icon, .float-text, .fly-layer .ghost').count(), '没有飘着的爱心和「+3」').toBe(0);
      expect(await readState(page)).toMatchObject({ coins: String(SERVE_REWARD) });

      // 再做一份
      await tap(page, pointer, page.locator(GIVE));
      await waitState(page, (s) => s.bowl === 0 && s.title !== null && s.title.includes('蓝莓旋风'), '下一份订单', 2000);
      expect(await runningAnimations(page)).toEqual([]);
    });
  });
}
