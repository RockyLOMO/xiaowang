#!/usr/bin/env node
// E1 评审截图：先把 prototypes 构建成纯静态的 dist/，用只听 127.0.0.1 的临时服务打开，
// 在真实浏览器里（本机 Chrome，无头，每个画面一个全新的隔离配置）按真实流程操作——点、按住、拖、送——
// 每一步截一张，连同量到的状态写进 review/e1/。
//
//   node scripts/capture-review.mjs                          # 构建 → 截关键画面 → 再构建一次（把刚截的新画面带进对照页）→ 截其它页面
//   node scripts/capture-review.mjs --styles=s1 --views=desktop,phone
//   node scripts/capture-review.mjs --skip-scenes              # 只截角色、图标、对照这些页面
//   node scripts/capture-review.mjs --url=http://127.0.0.1:4180 --out=<临时目录>
//                                                             # 对着已经在跑的服务截（调试用）
//
// 说明：
//   - 默认截的是构建产物（和 `npm run build && npm run preview` 看到的一样），不是开发服务器。
//   - 完整跑一遍（不带参数）之前会先清掉 review/e1 里上一次的截图；只截一部分（--styles / --views / --skip-*）时不清，覆盖同名文件。
//   - 对着开发服务器截的时候一定要换 --out：对照页会引用 review/e1 里的奖励截图，往那里写文件会让页面热更新、状态归零。
//   - 竖屏用触摸事件（和手机上一样），所以拖动截图里副本抬在手指上方；圆圈是脚本画上去的「手指位置」示意，不是游戏画面的一部分。
//   - 每一步都顺手读一遍界面上的状态（金币、碗里几样、提示文字），和预期对不上就以非 0 退出，截图不算数。
//   - 不碰真实浏览器：无头、临时 profile、用完即弃；画面里只有固定的演示订单。
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..'); // prototypes/
const VIEWPORTS = { desktop: { width: 1280, height: 800 }, phone: { width: 390, height: 844 }, small: { width: 360, height: 740 } };
const STYLE_NAMES = { s1: 'S1 精致柔和绘本', s2: 'S2 卡通玩具盒' };

// ───────────────────── 参数 ─────────────────────
const argv = process.argv.slice(2);
const flag = (name) => argv.includes(`--${name}`);
const value = (name, fallback) => {
  const hit = argv.find((a) => a.startsWith(`--${name}=`));
  return hit ? hit.slice(name.length + 3).trim() : fallback;
};
const list = (name, fallback) => {
  const hit = argv.find((a) => a.startsWith(`--${name}=`));
  return hit ? hit.slice(name.length + 3).split(',').map((s) => s.trim()).filter(Boolean) : fallback;
};
const styles = list('styles', ['s1', 's2']);
const views = list('views', Object.keys(VIEWPORTS));
for (const s of styles) if (!STYLE_NAMES[s]) throw new Error(`未知风格 ${s}，可选：s1 / s2`);
for (const v of views) if (!VIEWPORTS[v]) throw new Error(`未知画面 ${v}，可选：${Object.keys(VIEWPORTS).join(' / ')}`);
const skipScenes = flag('skip-scenes');
const skipPages = flag('skip-pages');
const externalUrl = value('url', '');
const OUT = path.resolve(ROOT, value('out', path.join('review', 'e1')));
if (externalUrl && OUT === path.join(ROOT, 'review', 'e1') && !argv.some((a) => a.startsWith('--out='))) {
  throw new Error('对着现成的服务截图时请加 --out=<别的目录>：往 review/e1 里写文件会让开发服务器热更新，页面状态会归零。');
}
const port = Number(value('port', '4189'));
/** 完整跑一遍：两套风格、三个视口、关键画面和其它页面都要，并且写回 review/e1 */
const fullRun = !externalUrl && !skipScenes && !skipPages && styles.length === Object.keys(STYLE_NAMES).length && views.length === Object.keys(VIEWPORTS).length;
/** 这个脚本自己的输出文件（子目录里的东西不归它管，不会动） */
const OWN_FILE = /^(scene-s[12]-.*|entry|frame-.*|characters.*|icons.*|compare-.*)\.png$|^capture\.json$/;

/** 完整跑之前把上一次的截图清掉：不然改了名字或数量的截图会和新的一起留在目录里，分不清哪些是这次的 */
function cleanOut() {
  const stale = fs.readdirSync(OUT).filter((f) => OWN_FILE.test(f));
  for (const f of stale) fs.unlinkSync(path.join(OUT, f));
  if (stale.length) process.stdout.write(`清掉上一次的 ${stale.length} 个输出文件（${path.relative(process.cwd(), OUT) || '.'}）\n`);
}

// 本机地址不走系统代理
for (const key of ['NO_PROXY', 'no_proxy']) {
  const cur = process.env[key];
  if (!cur?.split(',').includes('127.0.0.1')) process.env[key] = cur ? `${cur},127.0.0.1,localhost` : '127.0.0.1,localhost';
}

const SHOT_LABEL = {
  '': '刚进店：订单、操作台、食材都在首屏',
  '-hint': '连点两次不需要的食材：兔兔露出困惑，要的那一格亮起来并出现手势提示',
  '-pressed': '按在草莓上（按下状态）',
  '-progress': '放进 3 样：订单行打勾，碗里看得见，提示变成「再放 1 个奶油」',
  '-drag': '拖着奶油：碗亮起来表示放这里；副本抬在指针上方（竖屏那张的圆圈是脚本画的手指位置示意，手指不挡住奶油）',
  '-ready': '齐了：蛋糕端上盘子，提示「做好啦！送给我吧」',
  '-give-pressed': '按住「送给兔兔」',
  '-reward': '点下去之后：蛋糕从盘子飞向兔兔',
  '-thanks': '兔兔接过蛋糕：气泡换成道谢，爱心飘起，一枚金币从兔兔手里飞向金币栏',
  '-coins': '金币落进金币栏：数字变成 3，下面冒出「+3」',
  '-served': '一切落定：金币 3，按钮变成「再做一份」',
};

// ───────────────────── 构建 + 临时静态服务（只绑 127.0.0.1） ─────────────────────
const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.woff2': 'font/woff2',
};

function build() {
  const vite = path.join(ROOT, 'node_modules', 'vite', 'bin', 'vite.js');
  const r = spawnSync(process.execPath, [vite, 'build', '--logLevel', 'error'], { cwd: ROOT, encoding: 'utf8' });
  if (r.status !== 0) throw new Error(`构建失败：\n${(r.stderr || r.stdout || '').trim().slice(-800)}`);
}

function serve(root, servePort) {
  const server = http.createServer((req, res) => {
    try {
      let file = path.normalize(path.join(root, decodeURIComponent(new URL(req.url, 'http://x').pathname)));
      if (!file.startsWith(root)) { res.writeHead(403); res.end(); return; }
      if (fs.existsSync(file) && fs.statSync(file).isDirectory()) file = path.join(file, 'index.html');
      if (!fs.existsSync(file)) file = path.join(root, 'index.html'); // 单页应用：#/... 的路径都回到 index.html
      res.writeHead(200, { 'Content-Type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream', 'Cache-Control': 'no-store' });
      fs.createReadStream(file).pipe(res);
    } catch (e) { res.writeHead(500); res.end(String(e)); }
  });
  return new Promise((resolve, reject) => {
    server.once('error', (e) => reject(new Error(`端口 ${servePort} 用不了（${e.code}）。不去接管别人的服务，用 --port= 换一个。`)));
    server.listen(servePort, '127.0.0.1', () => resolve(server));
  });
}

// ───────────────────── 浏览器 ─────────────────────
async function launch() {
  try {
    const browser = await chromium.launch({ channel: 'chrome', headless: true });
    return { browser, channel: '本机 Chrome' };
  } catch (error) {
    // 没装 Chrome 就退回 Playwright 自带的 Chromium，并在记录里写明
    const browser = await chromium.launch({ headless: true });
    return { browser, channel: 'Playwright 自带 Chromium（本机没找到 Chrome）', missing: String(error).slice(0, 200) };
  }
}

function watch(page, errors, tag) {
  page.on('console', (m) => { if (m.type() === 'error') errors.push(`${tag} console: ${m.text().slice(0, 200)}`); });
  page.on('pageerror', (e) => errors.push(`${tag} pageerror: ${String(e).slice(0, 200)}`));
  page.on('requestfailed', (r) => { if (r.failure()?.errorText !== 'net::ERR_ABORTED') errors.push(`${tag} requestfailed: ${r.url().slice(-100)}`); });
  page.on('response', (r) => { if (r.status() >= 400) errors.push(`${tag} http ${r.status()}: ${r.url().slice(-100)}`); });
}

// 竖屏只开触摸事件，不开 Chrome 的「移动端」模拟：那会把小字自动放大（文字自动调整），
// 截出来的字号就不是规范里写的 16–18px 了。视口按 CSS 像素给，像素密度用 deviceScaleFactor 表示。
const newContext = (browser, view, { dpr = 1, touch = view !== 'desktop', width, height } = {}) =>
  browser.newContext({
    viewport: { width: width ?? VIEWPORTS[view].width, height: height ?? VIEWPORTS[view].height },
    deviceScaleFactor: dpr,
    locale: 'zh-CN',
    ...(touch ? { hasTouch: true } : {}),
  });

// ───────────────────── 关键画面：按流程操作 ─────────────────────
const center = async (locator) => {
  const box = await locator.boundingBox();
  if (!box) throw new Error('找不到元素，量不到位置');
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
};

/** 读一遍画面上的状态：都用界面上看得见的东西，不读内部对象 */
const readState = (page) =>
  page.evaluate(() => {
    const stage = document.querySelector('.stage');
    const text = (sel) => stage.querySelector(sel)?.textContent.replace(/\s+/g, ' ').trim() ?? null;
    const faceFile = stage.querySelector('.customer img:nth-child(3)')?.getAttribute('src').split('/').pop() ?? '';
    return {
      coins: text('.coins-value'),
      bowl: stage.querySelectorAll('.bowl-item').length,
      hint: text('.bubble-hint'),
      title: text('.bubble-title'),
      face: faceFile.replace(/^.*face-/, '').replace(/\.png$/, ''),
      give: text('.action.primary'),
      giveDisabled: stage.querySelector('.action.primary')?.getAttribute('aria-disabled'),
      undoDisabled: stage.querySelector('.action.secondary')?.disabled,
      cakeShown: !stage.querySelector('.plate .cake')?.hidden,
      hinted: stage.querySelector('.ingredient.is-hinted')?.dataset.food ?? null,
      gesture: text('.gesture-hint'),
      lifted: stage.querySelector('.ingredient.is-lifted')?.dataset.food ?? null,
      dragging: Boolean(stage.ownerDocument.querySelector('.drag-ghost')),
      bowlTarget: stage.querySelector('.bowl')?.classList.contains('is-target') ?? false,
      pressed: stage.querySelector('.ingredient.is-pressed')?.dataset.food ?? null,
      doneRows: stage.querySelectorAll('.order-line.is-done').length,
      giveActive: stage.querySelector('.action.primary')?.classList.contains('is-pressed') ?? false,
    };
  });

async function runScene(browser, base, style, view, { dpr = 1, full = true }, errors) {
  const touch = view !== 'desktop';
  const ctx = await newContext(browser, view, { dpr, touch });
  const page = await ctx.newPage();
  const tag = `${style}/${view}${dpr > 1 ? `@${dpr}x` : ''}`;
  watch(page, errors, tag);
  await page.goto(`${base}#/embed/${style}/${view}`);
  await page.locator('.stage[data-ready="true"]').waitFor({ timeout: 20000 });
  await page.evaluate(() => document.fonts.ready);

  const shots = [];
  const checks = [];
  const name = `scene-${style}-${view}${dpr > 1 ? `@${dpr}x` : ''}`;
  const shot = async (suffix, expected) => {
    const state = await readState(page);
    for (const [key, want] of Object.entries(expected)) {
      if (state[key] !== want) {
        checks.push({ shot: suffix || '(首屏)', key, expected: want, actual: state[key] });
        errors.push(`${tag} ${suffix || '(首屏)'}：${key} 应该是 ${JSON.stringify(want)}，实际 ${JSON.stringify(state[key])}`);
      }
    }
    const file = `${name}${suffix}.png`;
    await page.screenshot({ path: path.join(OUT, file), animations: 'allow', caret: 'hide' });
    shots.push({ file, label: SHOT_LABEL[suffix], state });
  };

  // 指针：桌面是鼠标，竖屏是触摸（CDP 触摸事件，按住不动也能截图）
  const cdp = touch ? await ctx.newCDPSession(page) : null;
  const contact = (p) => ({ x: Math.round(p.x), y: Math.round(p.y), id: 1, radiusX: 12, radiusY: 12, force: 1 });
  const pointer = {
    async down(p) {
      if (cdp) await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [contact(p)] });
      else await page.mouse.move(p.x, p.y).then(() => page.mouse.down());
    },
    async move(from, to, steps = 14) {
      for (let i = 1; i <= steps; i++) {
        const p = { x: from.x + ((to.x - from.x) * i) / steps, y: from.y + ((to.y - from.y) * i) / steps };
        if (cdp) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [contact(p)] });
        else await page.mouse.move(p.x, p.y);
        await page.waitForTimeout(12);
      }
      return to;
    },
    async up() {
      if (cdp) await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      else await page.mouse.up();
    },
  };
  const tap = async (selector) => {
    const p = await center(page.locator(selector));
    await pointer.down(p);
    await page.waitForTimeout(40);
    await pointer.up();
  };
  /** 等界面自己出现某个状态（比定时等稳：截图会让页面里的计时变慢） */
  const until = (predicate, what) =>
    page.waitForFunction(predicate, null, { timeout: 6000 }).catch(() => {
      errors.push(`${tag}：等不到「${what}」`);
    });
  /** 手指位置示意：只在触摸的画面上画（圆圈不是游戏画面的一部分） */
  const drawFinger = (p) =>
    page.evaluate((at) => {
      const mark = document.createElement('div');
      mark.id = 'capture-finger';
      mark.style.cssText = `position:fixed;left:${at.x - 22}px;top:${at.y - 22}px;width:44px;height:44px;border-radius:50%;border:3px solid rgba(40,30,26,0.78);background:rgba(40,30,26,0.2);pointer-events:none;z-index:2147483647;box-sizing:border-box`;
      document.body.appendChild(mark);
    }, p);
  const removeFinger = () => page.evaluate(() => document.getElementById('capture-finger')?.remove());

  const STRAW = '.ingredient[data-food="strawberry"]';
  const BLUE = '.ingredient[data-food="blueberry"]';
  const CREAM = '.ingredient[data-food="cream"]';
  const GIVE = '.action.primary';

  await page.waitForTimeout(350);
  await shot('', { coins: '0', bowl: 0, face: 'expectant', give: '送给兔兔', giveDisabled: 'true', undoDisabled: true, cakeShown: false, doneRows: 0 });

  // 把一份订单做齐：草莓 ×2、蓝莓 ×1，最后一样奶油用拖的
  const fill = async () => {
    await tap(STRAW);
    await page.waitForTimeout(420);
    await tap(STRAW);
    await page.waitForTimeout(420);
    await tap(BLUE);
    await page.waitForTimeout(460);
  };
  // 碗口：拖到这里松手就算放进碗里
  const bowlMouthPoint = async () => {
    const box = await page.locator('.bowl').boundingBox();
    return { x: box.x + box.width * 0.42, y: box.y + box.height * 0.34 };
  };

  if (!full) {
    // 只截三张关键的高像素密度画面：拖着走（看手指挡不挡）、做好啦、道谢
    await fill();
    const from = await center(page.locator(`${CREAM} img`));
    const mouth = await bowlMouthPoint();
    await pointer.down(from);
    const held = await pointer.move(from, mouth, 16);
    await page.waitForTimeout(220);
    await drawFinger(held);
    await shot('-drag', { dragging: true, bowlTarget: true, lifted: 'cream', bowl: 3, face: 'expectant' });
    await removeFinger();
    await pointer.move(held, mouth, 2);
    await pointer.up();
    await page.waitForTimeout(520);
    await shot('-ready', { bowl: 4, cakeShown: true, giveDisabled: 'false', face: 'happy', doneRows: 3 });
    await tap(GIVE);
    await until(() => document.querySelectorAll('.float-icon').length > 0, '爱心出现');
    await page.waitForTimeout(200);
    await shot('-thanks', { bowl: 4, hint: '谢谢！好香呀', coins: '0' });
    await ctx.close();
    return { style, view, dpr, touch, shots, checks };
  }

  // 连续点错两次：困惑 + 手势提示
  await tap('.ingredient[data-food="egg"]');
  await page.waitForTimeout(160);
  await tap('.ingredient[data-food="dough"]');
  await page.waitForTimeout(200);
  await shot('-hint', { bowl: 0, face: 'confused', hinted: 'strawberry', gesture: '点草莓放进碗里', coins: '0' });
  await page.locator('.gesture-hint').waitFor({ state: 'detached', timeout: 8000 }); // 等 5 秒提示自己收掉，后面的截图里不再有它

  // 按住不放：按下状态
  const straw = await center(page.locator(STRAW));
  await pointer.down(straw);
  await page.waitForTimeout(200);
  await shot('-pressed', { pressed: 'strawberry', bowl: 0 });
  await pointer.up();
  await page.waitForTimeout(420);
  await tap(STRAW);
  await page.waitForTimeout(420);
  await tap(BLUE);
  await page.waitForTimeout(460);
  await shot('-progress', { bowl: 3, doneRows: 2, hint: '再放 1 个奶油', undoDisabled: false, giveDisabled: 'true', cakeShown: false, lifted: null });

  // 拖奶油：鼠标走到一半停住截图；手指是移到碗口上停住（副本抬在手指上方，正好悬在碗口）——然后松手放进碗里
  const creamArt = await center(page.locator(`${CREAM} img`));
  const bowlMouth = await bowlMouthPoint();
  const midway = { x: creamArt.x + (bowlMouth.x - creamArt.x) * 0.6, y: creamArt.y + (bowlMouth.y - creamArt.y) * 0.5 };
  await pointer.down(creamArt);
  let held = await pointer.move(creamArt, touch ? bowlMouth : midway);
  await page.waitForTimeout(220);
  if (touch) await drawFinger(held);
  await shot('-drag', { dragging: true, bowlTarget: true, lifted: 'cream', bowl: 3, face: 'expectant' });
  await removeFinger();
  held = await pointer.move(held, bowlMouth, 12);
  await pointer.up();
  await page.waitForTimeout(520);
  await shot('-ready', { bowl: 4, cakeShown: true, giveDisabled: 'false', give: '送给兔兔', face: 'happy', doneRows: 3, hint: '做好啦！送给我吧', lifted: null });

  // 按住「送给兔兔」，松手：蛋糕飞向兔兔 → 兔兔道谢、爱心 → 金币 → 「+3」
  const give = await center(page.locator(GIVE));
  await pointer.down(give);
  await page.waitForTimeout(160);
  await shot('-give-pressed', { giveActive: true, coins: '0', bowl: 4 });
  await pointer.up();
  await until(() => document.querySelector('.plate .cake')?.hidden === true, '蛋糕离开盘子');
  await page.waitForTimeout(150); // 飞到一半
  await shot('-reward', { cakeShown: false, bowl: 4, give: '再做一份', hint: '做好啦！送给我吧', coins: '0' });
  // 蛋糕落到兔兔手里之后：气泡换成道谢、爱心往上飘、金币往金币栏飞（都在同一屏，不切页面）
  await until(() => document.querySelectorAll('.float-icon').length > 0, '爱心出现');
  await page.waitForTimeout(200);
  await shot('-thanks', { bowl: 4, hint: '谢谢！好香呀', face: 'happy', coins: '0' });
  await until(() => document.querySelector('.coins-value')?.textContent === '3', '金币变成 3');
  await page.waitForTimeout(120);
  await shot('-coins', { coins: '3', bowl: 4, give: '再做一份', hint: '谢谢！好香呀' });
  await page.waitForTimeout(1300); // 等「+3」、爱心都落定
  await shot('-served', { coins: '3', bowl: 4, give: '再做一份', giveDisabled: 'false', cakeShown: false, hint: '谢谢！好香呀', lifted: null });

  await ctx.close();
  return { style, view, dpr, touch, shots, checks };
}

// ───────────────────── 其它页面 ─────────────────────
/**
 * 等页面和里面的 iframe 把图都加载、解码完，再回报哪些图没显示出来、页面上有没有报错文字。
 * （不等的话，刚打开页面时图还在路上，会被当成「没显示出来」。）
 *
 * 解码也要等：整页截图时，首屏以外的图 Chrome 是边截边异步解码的，截快了那一块就是空白
 * （页面上滚过去其实看得到）。实测不加这一步，对照页最底下那张图 18 次里有 8 次截成空白。
 */
const settleImages = (page) =>
  page.evaluate(async () => {
    const frames = [...document.querySelectorAll('iframe')];
    await Promise.all(frames.map((f) => (f.contentDocument?.readyState === 'complete' ? Promise.resolve() : new Promise((r) => f.addEventListener('load', r, { once: true })))));
    const docs = [document, ...frames.map((f) => f.contentDocument).filter(Boolean)];
    // iframe 里的画面是异步渲染的：等它打上 ready 标记（或者报错），最多 15 秒
    await Promise.all(
      docs.map((d) =>
        d.querySelector('.stage:not([data-ready])')
          ? new Promise((r) => {
              const till = Date.now() + 15000;
              const poll = () => (d.querySelector('.stage:not([data-ready])') && Date.now() < till ? setTimeout(poll, 50) : r());
              poll();
            })
          : Promise.resolve(),
      ),
    );
    const images = docs.flatMap((d) => [...d.images]);
    await Promise.all(
      images.map((img) =>
        img.complete
          ? Promise.resolve()
          : new Promise((r) => {
              img.addEventListener('load', r, { once: true });
              img.addEventListener('error', r, { once: true });
              setTimeout(r, 15000);
            }),
      ),
    );
    const name = (img) => (img.currentSrc || img.src || '(空地址)').split('/').pop().slice(0, 80);
    const undecoded = [];
    await Promise.all(images.map((img) => (img.complete && img.naturalWidth ? img.decode().catch(() => void undecoded.push(name(img))) : Promise.resolve())));
    return {
      broken: images.filter((img) => !img.complete || img.naturalWidth === 0).map(name),
      undecoded,
      notices: docs.flatMap((d) => [...d.querySelectorAll('.error-box, .notice-error')].map((n) => n.textContent.replace(/\s+/g, ' ').trim().slice(0, 140))),
    };
  });

async function shotPage(browser, base, route, file, errors, { width = 1280, height = 800 } = {}) {
  const ctx = await newContext(browser, 'desktop', { width, height });
  const page = await ctx.newPage();
  watch(page, errors, file);
  await page.goto(`${base}${route}`);
  await page.evaluate(() => document.fonts.ready);
  const { broken, undecoded, notices } = await settleImages(page);
  for (const src of broken) errors.push(`${file}：图片没显示出来 ${src}`);
  for (const src of undecoded) errors.push(`${file}：图片没能解码（整页截图里会是空白） ${src}`);
  for (const text of notices) errors.push(`${file}：页面上有报错文字「${text}」`);
  await page.waitForTimeout(600);
  await page.screenshot({ path: path.join(OUT, file), fullPage: true, animations: 'disabled', caret: 'hide' });
  await ctx.close();
  return file;
}

// ───────────────────── 主流程 ─────────────────────
async function main() {
  fs.mkdirSync(OUT, { recursive: true });
  if (fullRun) cleanOut();
  let server = null;
  let base = externalUrl.replace(/\/?$/, '/');
  if (!externalUrl) {
    build();
    const dist = path.join(ROOT, 'dist');
    server = await serve(dist, port);
    base = `http://127.0.0.1:${port}/`;
  }
  const { browser, channel, missing } = await launch();
  const browserVersion = browser.version();
  const errors = [];
  const scenes = [];
  const pages = [];
  const startedAt = new Date();
  try {
    if (!skipScenes) {
      for (const style of styles) {
        for (const view of views) {
          process.stdout.write(`关键画面 ${STYLE_NAMES[style]} / ${view} …\n`);
          scenes.push(await runScene(browser, base, style, view, {}, errors));
          // 手机按真实像素密度再截一套（390 CSS px 宽的屏通常是 2–3 倍屏；这里取 2 倍）：首屏、拖着走、做好啦、道谢
          if (view === 'phone') {
            process.stdout.write(`关键画面 ${STYLE_NAMES[style]} / phone@2x …\n`);
            scenes.push(await runScene(browser, base, style, view, { dpr: 2, full: false }, errors));
          }
        }
      }
    }
    if (!skipPages) {
      if (!externalUrl) {
        // 对照页会把 review/e1 里的新画面截图打包进来：刚才重新截过，再构建一次才是最新的
        await new Promise((resolve) => server.close(resolve));
        build();
        server = await serve(path.join(ROOT, 'dist'), port);
      }
      process.stdout.write('入口、关键画面页、角色、图标、对照页面 …\n');
      pages.push(await shotPage(browser, base, '#/', 'entry.png', errors, { height: 900 }));
      pages.push(await shotPage(browser, base, '#/scene/s1/desktop', 'frame-s1-desktop.png', errors));
      pages.push(await shotPage(browser, base, '#/scene/s2/phone', 'frame-s2-phone.png', errors));
      // 角色页、图标页本身就是两套风格并排的，各截一张
      pages.push(await shotPage(browser, base, '#/characters', 'characters.png', errors));
      pages.push(await shotPage(browser, base, '#/icons', 'icons.png', errors));
      for (const view of views) pages.push(await shotPage(browser, base, `#/compare/${view}`, `compare-${view}.png`, errors));
    }
  } finally {
    await browser.close();
    if (server) await new Promise((resolve) => server.close(resolve));
  }

  // 汇总写进 capture.json（只列这次实际截到的文件）
  const files = fs.readdirSync(OUT).filter((f) => f.endsWith('.png')).sort();
  const bytes = files.reduce((sum, f) => sum + fs.statSync(path.join(OUT, f)).size, 0);
  const record = {
    capturedAt: startedAt.toISOString(),
    source: externalUrl ? `已经在跑的服务 ${base}（不是构建产物）` : `构建产物 dist/，临时静态服务 ${base}`,
    browser: `${channel}${browserVersion ? ` ${browserVersion}` : ''}`,
    headless: true,
    profile: 'isolated（每个画面一个全新的临时配置，不碰真实浏览器）',
    ...(missing ? { chromeMissing: missing } : {}),
    note: '竖屏走触摸事件，桌面走鼠标；视口按 CSS 像素给（不开移动端文字自动放大）；拖动截图里的圆圈是脚本画的手指位置示意。',
    scenes: scenes.map((s) => ({ style: STYLE_NAMES[s.style], styleId: s.style, view: s.view, deviceScaleFactor: s.dpr, pointer: s.touch ? 'touch' : 'mouse', shots: s.shots.map(({ file, label }) => ({ file, label })) })),
    pages,
    checksFailed: scenes.flatMap((s) => s.checks),
    errors,
    files: files.length,
    totalBytes: bytes,
  };
  fs.writeFileSync(path.join(OUT, 'capture.json'), `${JSON.stringify(record, null, 2)}\n`);
  process.stdout.write(`截图 ${files.length} 张（${(bytes / 1024).toFixed(0)} KB）→ ${path.relative(process.cwd(), OUT) || '.'}\n`);
  if (record.checksFailed.length) process.stdout.write(`状态和预期不一致 ${record.checksFailed.length} 处\n`);
  if (errors.length) {
    process.stdout.write(`有问题 ${errors.length} 条：\n${[...new Set(errors)].map((e) => `  - ${e}`).join('\n')}\n`);
    process.exitCode = 1;
  }
}

main().catch((error) => {
  process.stderr.write(`${error?.stack || error}\n`);
  process.exitCode = 1;
});
