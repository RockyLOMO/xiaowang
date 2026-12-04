import { expect, test } from '@playwright/test';
import { withLoopbackNoProxy } from './no-proxy.mjs';
import { resolveChannel, reuseExistingServer } from './shared-config';
import { DESKTOP_VIEWPORTS, TOUCH_VIEWPORTS, useOptions } from './viewports';

test('公共设备表：视口、像素比和触摸模拟与表格一致', async ({ browser }) => {
  for (const spec of [...DESKTOP_VIEWPORTS, ...TOUCH_VIEWPORTS]) {
    const context = await browser.newContext(useOptions(spec));
    const page = await context.newPage();
    // 模拟移动设备时，页面没有 viewport meta 就会按 980px 的默认布局宽度排版，所以这里要带上
    await page.setContent('<meta name="viewport" content="width=device-width, initial-scale=1"><button id="b">点我</button>');
    const actual = await page.evaluate(() => ({
      width: innerWidth,
      height: innerHeight,
      dpr: devicePixelRatio,
      touchPoints: navigator.maxTouchPoints,
      coarse: matchMedia('(pointer: coarse)').matches,
    }));
    expect(actual.width, spec.id).toBe(spec.viewport.width);
    expect(actual.height, spec.id).toBe(spec.viewport.height);
    expect(actual.dpr, spec.id).toBe(spec.deviceScaleFactor);
    expect(actual.touchPoints > 0, `${spec.id} 触摸点`).toBe(spec.hasTouch);
    expect(actual.coarse, `${spec.id} 粗指针`).toBe(spec.hasTouch);
    await context.close();
  }
});

test('本机回环地址写进 NO_PROXY 和 no_proxy，原有配置保留', () => {
  const env: NodeJS.ProcessEnv = { NO_PROXY: 'example.com, 127.0.0.1', no_proxy: 'internal.test' };
  withLoopbackNoProxy(env);
  expect(env.NO_PROXY).toBe('example.com,127.0.0.1,internal.test,localhost');
  expect(env.no_proxy).toBe(env.NO_PROXY);

  const empty: NodeJS.ProcessEnv = {};
  withLoopbackNoProxy(empty);
  expect(empty.NO_PROXY).toBe('127.0.0.1,localhost');
  expect(empty.no_proxy).toBe('127.0.0.1,localhost');
});

test('默认浏览器是系统 Chrome；bundled 和其他浏览器只能显式指定', () => {
  expect(resolveChannel({})).toBe('chrome');
  expect(resolveChannel({ E2E_CHANNEL: 'bundled' })).toBeUndefined();
  expect(resolveChannel({ E2E_CHANNEL: ' msedge ' })).toBe('msedge');
  // 端口上已有服务时默认不复用，必须显式同意
  expect(reuseExistingServer({})).toBe(false);
  expect(reuseExistingServer({ E2E_REUSE_SERVER: '1' })).toBe(true);
});
