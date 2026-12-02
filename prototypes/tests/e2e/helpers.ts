/**
 * 端到端测试共用的小工具：错误收集、打开画面、读状态、鼠标 / 触摸指针、量尺寸。
 * 全部走真实界面：不读页面里的内部对象，只看页面上看得见的东西（文字、类名、位置）。
 */
import { expect, test as base, type BrowserContext, type Frame, type Locator, type Page } from '@playwright/test';
import type { StyleId } from '../../src/shared/palette';
import type { ViewName } from '../../src/shared/layout';
import { FOODS } from '../../src/shared/prototypeState';
import type { Rgb } from '../contrast';

export { expect };

/** 静态服务器把同一份构建同时挂在根路径和子路径下（docs/13 §5.3：构建产物用相对路径，放哪都能开） */
export const ROOT = '/';
export const SUB = '/sub/';

// ───────────────────── 页面错误收集 ─────────────────────

/**
 * 把页面的脚本错误、失败的网络请求、4xx/5xx 响应和对本机以外的请求都记到 issues 里。
 * origin 是这次测试自己的静态服务器；别的 http(s) 地址一律算「外部请求」——
 * 运行时不许用在线 AI、CDN 或后端（docs/13 §5.3）。页面自带的小图标是 data: 地址，不算。
 */
export function trackInto(issues: string[], page: Page, origin: string): void {
  page.on('console', (message) => {
    if (message.type() === 'error') issues.push(`console.error: ${message.text()}`);
  });
  page.on('pageerror', (error) => issues.push(`pageerror: ${error.message}`));
  page.on('requestfailed', (request) => {
    // 页面跳转 / 关闭时被浏览器主动取消的请求不算故障
    if (request.failure()?.errorText !== 'net::ERR_ABORTED') issues.push(`requestfailed: ${request.url()} ${request.failure()?.errorText}`);
  });
  page.on('response', (response) => {
    if (response.status() >= 400) issues.push(`http ${response.status()}: ${response.url()}`);
  });
  page.on('request', (request) => {
    const url = new URL(request.url());
    if ((url.protocol === 'http:' || url.protocol === 'https:') && url.origin !== origin) issues.push(`外部请求: ${request.url()}`);
  });
}

/**
 * 每个用例自带一个 `issues` 数组；用例结束时它必须是空的——
 * 整个过程中页面没有脚本错误，没有加载失败的资源，也没有访问本机以外的地址。
 */
export const test = base.extend<{ issues: string[] }>({
  issues: [
    async ({ page, baseURL }, use) => {
      const issues: string[] = [];
      trackInto(issues, page, new URL(baseURL ?? 'http://127.0.0.1/').origin);
      await use(issues);
      expect(issues, '页面不应有脚本错误、失败的请求、4xx/5xx 响应或外部请求').toEqual([]);
    },
    { auto: true },
  ],
});

// ───────────────────── 打开画面 ─────────────────────

/** 等画面把素材都加载、解码完（scene.ts 打的 ready 标记）；素材读不出来时它会变成 error 并在画面里写出原因 */
export async function waitReady(page: Page, scope: Page | Frame = page): Promise<void> {
  await scope.locator('.stage[data-ready="true"], .stage[data-ready="error"]').first().waitFor({ timeout: 20_000 });
  expect(await scope.locator('.stage[data-ready="error"]').count(), '素材没加载全（画面里写着是哪一个）').toBe(0);
}

/** 打开「只有画面」的页面：窗口正好等于评审视口时是 1:1 */
export async function openScene(page: Page, base: string, style: StyleId, view: ViewName): Promise<void> {
  await page.goto(`${base}#/embed/${style}/${view}`);
  await waitReady(page);
  await page.evaluate(() => document.fonts.ready);
}

// ───────────────────── 读状态 ─────────────────────

/** 画面上看得见的状态：金币、碗里几样、提示文字、表情……都用界面上的东西判断 */
export interface SceneState {
  coins: string | null;
  bowl: number;
  hint: string | null;
  title: string | null;
  /** 表情：expectant / happy / confused（从表情那张图的文件名看） */
  face: string | null;
  give: string | null;
  giveDisabled: string | null;
  undoDisabled: boolean | null;
  cakeShown: boolean;
  /** 连续点错后被亮起来提示的那一格食材 */
  hinted: string | null;
  gesture: string | null;
  /** 正在被拖的那一格（托盘里的变淡了） */
  lifted: string | null;
  /** 跟着指针走的副本还在不在 */
  dragging: boolean;
  bowlTarget: boolean;
  /** 被按住的那一格食材 */
  pressed: string | null;
  /** 「送给兔兔」被按住 */
  giveActive: boolean;
  doneRows: number;
  muted: string | null;
}

export const readState = (page: Page): Promise<SceneState> =>
  page.evaluate(() => {
    const stage = document.querySelector('.stage');
    if (!stage) throw new Error('页面上没有画面');
    const text = (selector: string): string | null => stage.querySelector(selector)?.textContent?.replace(/\s+/g, ' ').trim() ?? null;
    const faceFile = stage.querySelector('.customer img:nth-child(3)')?.getAttribute('src')?.split('/').pop() ?? '';
    const dataFood = (selector: string): string | null => stage.querySelector(selector)?.getAttribute('data-food') ?? null;
    return {
      coins: text('.coins-value'),
      bowl: stage.querySelectorAll('.bowl-item').length,
      hint: text('.bubble-hint'),
      title: text('.bubble-title'),
      face: faceFile.replace(/^.*face-/, '').replace(/\.png$/, ''),
      give: text('.action.primary'),
      giveDisabled: stage.querySelector('.action.primary')?.getAttribute('aria-disabled') ?? null,
      undoDisabled: (stage.querySelector('.action.secondary') as HTMLButtonElement | null)?.disabled ?? null,
      cakeShown: !(stage.querySelector('.plate .cake') as HTMLImageElement | null)?.hidden,
      hinted: dataFood('.ingredient.is-hinted'),
      gesture: text('.gesture-hint'),
      lifted: dataFood('.ingredient.is-lifted'),
      dragging: Boolean(document.querySelector('.drag-ghost')),
      bowlTarget: stage.querySelector('.bowl')?.classList.contains('is-target') ?? false,
      pressed: dataFood('.ingredient.is-pressed'),
      giveActive: stage.querySelector('.action.primary')?.classList.contains('is-pressed') ?? false,
      doneRows: stage.querySelectorAll('.order-line.is-done').length,
      muted: stage.querySelector('.top.mute')?.getAttribute('aria-pressed') ?? null,
    };
  });

/** 等到界面出现某个状态（每 50 毫秒读一次） */
export async function waitState(page: Page, predicate: (state: SceneState) => boolean, label: string, timeout = 8000): Promise<SceneState> {
  const deadline = Date.now() + timeout;
  for (;;) {
    const state = await readState(page);
    if (predicate(state)) return state;
    if (Date.now() > deadline) throw new Error(`等不到「${label}」；现在画面上是 ${JSON.stringify(state)}`);
    await page.waitForTimeout(50);
  }
}

// ───────────────────── 指针 ─────────────────────

export interface Point {
  x: number;
  y: number;
}

export interface Pointer {
  /** 竖屏走触摸事件，桌面走鼠标 */
  readonly touch: boolean;
  down(point: Point): Promise<void>;
  move(from: Point, to: Point, steps?: number): Promise<void>;
  up(): Promise<void>;
  /** 被系统打断（触摸被取消 / 窗口失焦） */
  cancel(): Promise<void>;
}

/** 桌面用鼠标；竖屏用 CDP 触摸事件——和手机上一样走 Pointer Events 的 touch 分支，按住不动也能观察 */
export async function pointerOf(context: BrowserContext, page: Page, touch: boolean): Promise<Pointer> {
  const cdp = touch ? await context.newCDPSession(page) : null;
  const contact = (point: Point) => ({ x: Math.round(point.x), y: Math.round(point.y), id: 1, radiusX: 12, radiusY: 12, force: 1 });
  return {
    touch,
    async down(point) {
      if (cdp) await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [contact(point)] });
      else {
        await page.mouse.move(point.x, point.y);
        await page.mouse.down();
      }
    },
    async move(from, to, steps = 12) {
      for (let i = 1; i <= steps; i++) {
        const at = { x: from.x + ((to.x - from.x) * i) / steps, y: from.y + ((to.y - from.y) * i) / steps };
        if (cdp) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [contact(at)] });
        else await page.mouse.move(at.x, at.y);
        await page.waitForTimeout(16);
      }
    },
    async up() {
      if (cdp) await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      else await page.mouse.up();
    },
    async cancel() {
      if (cdp) await cdp.send('Input.dispatchTouchEvent', { type: 'touchCancel', touchPoints: [] });
      else {
        // 鼠标没有「系统取消」这回事：窗口失焦就是被打断。之后要把按键放开，否则后面的按下都不算数
        await page.evaluate(() => window.dispatchEvent(new Event('blur')));
        await page.mouse.up();
      }
    },
  };
}

export async function centerOf(locator: Locator): Promise<Point> {
  const box = await locator.boundingBox();
  if (!box) throw new Error(`找不到 ${locator.toString()}，量不到位置`);
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

/** 真实地点一下某个元素：按下、松开 */
export async function tap(page: Page, pointer: Pointer, locator: Locator, holdMs = 40): Promise<void> {
  const point = await centerOf(locator);
  await pointer.down(point);
  await page.waitForTimeout(holdMs);
  await pointer.up();
}

// ───────────────────── 常用选择器 ─────────────────────

export const food = (id: string): string => `.ingredient[data-food="${id}"]`;
export const GIVE = '.action.primary';
export const UNDO = '.action.secondary';
export const FOOD_SELECTORS: ReadonlyArray<readonly [string, string]> = FOODS.map((id) => [`食材-${id}`, food(id)]);

/** 碗口：碗的上半部分。拖到这里松手就算放进碗里 */
export async function bowlMouth(page: Page): Promise<Point> {
  const box = await page.locator('.bowl').boundingBox();
  if (!box) throw new Error('找不到碗');
  return { x: box.x + box.width * 0.42, y: box.y + box.height * 0.34 };
}

// ───────────────────── 静态页面里的图 ─────────────────────

/**
 * 等页面里的图（包括嵌入的画面）都加载、解码完，返回没显示出来的图的地址。
 * 解码也要等：整页截图时首屏以外的图是异步解码的，不等的话截出来会是空白。
 */
export async function settleImages(page: Page): Promise<string[]> {
  return page.evaluate(async () => {
    const frames = [...document.querySelectorAll('iframe')];
    await Promise.all(
      frames.map((frame) => {
        if (frame.contentDocument?.readyState === 'complete') return Promise.resolve();
        return new Promise<void>((done) => frame.addEventListener('load', () => done(), { once: true }));
      }),
    );
    const docs = [document, ...frames.map((frame) => frame.contentDocument).filter((doc): doc is Document => Boolean(doc))];
    const images = docs.flatMap((doc) => [...doc.images]);
    await Promise.all(
      images.map((img) => {
        if (img.complete) return Promise.resolve();
        return new Promise<void>((done) => {
          img.addEventListener('load', () => done(), { once: true });
          img.addEventListener('error', () => done(), { once: true });
          setTimeout(done, 15_000);
        });
      }),
    );
    await Promise.all(images.map((img) => (img.naturalWidth ? img.decode().catch(() => undefined) : Promise.resolve())));
    return images.filter((img) => !img.complete || !img.naturalWidth).map((img) => img.currentSrc || img.src);
  });
}

// ───────────────────── 颜色 ─────────────────────

export interface ResolvedPair {
  label: string;
  /** [r, g, b]；页面上找不到这对元素时是 null */
  text: Rgb | null;
  background: Rgb | null;
  /** 文字和底色各自的不透明度（0–255）。半透明的字要先和再下一层混合才量得准，所以测试里要求都是实色 */
  textAlpha: number;
  backgroundAlpha: number;
}

/**
 * 读页面上真实的「文字颜色 + 它压着的底色」：把浏览器算出来的 CSS 颜色（包括 color-mix 这种写法）
 * 画到 1×1 的画布上再读回来，拿到准确的 sRGB。选择器都相对画面（.stage）。
 */
export async function resolvedColors(page: Page, pairs: ReadonlyArray<readonly [string, string, string]>): Promise<ResolvedPair[]> {
  return page.evaluate((list) => {
    const stage = document.querySelector('.stage');
    if (!stage) throw new Error('页面上没有画面');
    const canvas = document.createElement('canvas');
    canvas.width = 1;
    canvas.height = 1;
    const context = canvas.getContext('2d', { willReadFrequently: true });
    if (!context) throw new Error('浏览器不支持 2D 画布');
    const resolve = (css: string): number[] => {
      context.clearRect(0, 0, 1, 1);
      context.fillStyle = css;
      context.fillRect(0, 0, 1, 1);
      return [...context.getImageData(0, 0, 1, 1).data];
    };
    return list.map(([label, textSelector, backgroundSelector]) => {
      const text = stage.querySelector(textSelector);
      const background = stage.querySelector(backgroundSelector);
      if (!text || !background) return { label, text: null, background: null, textAlpha: 0, backgroundAlpha: 0 };
      const t = resolve(getComputedStyle(text).color);
      const b = resolve(getComputedStyle(background).backgroundColor);
      return { label, text: [t[0], t[1], t[2]], background: [b[0], b[1], b[2]], textAlpha: t[3], backgroundAlpha: b[3] };
    });
  }, pairs as Array<[string, string, string]>);
}
