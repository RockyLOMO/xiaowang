#!/usr/bin/env node
// E0 基线采集（只读）：把三个已有版本在同样的视口里各跑一遍，截首屏、美妆、甜品、奖励反馈，
// 顺手量几项观察指标（docs/13 §5.1）。产物：review/baseline/*.png + review/baseline/metrics.json。
//
//   node scripts/capture-baseline.mjs                        # 三个版本 × 三个视口
//   node scripts/capture-baseline.mjs --viewports=desktop    # 只跑某几个视口 / 版本
//   node scripts/capture-baseline.mjs --versions=orig,next --skip-build
//
// 不改三个已有工程：
//   - 原始 HTML 从历史提交导出到系统临时目录，不 checkout；
//   - game/、game-next/ 用各自现成的 node_modules 构建到系统临时目录（没装依赖就跳过并写明原因，不代装）；
//   - 临时静态服务只绑 127.0.0.1 的 4181–4184，端口被占就直接报错退出，不接管；
//   - 浏览器是本机 Chrome（无头），每个「版本 × 视口」一个全新的隔离上下文，不碰真实浏览器数据；
//   - 截图里只有测试角色和默认数据。
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..'); // prototypes/
const REPO = path.resolve(ROOT, '..');
const OUT = path.join(ROOT, 'review', 'baseline');
const HIST_COMMIT = '17ddd169b'; // 历史提交「new begin」，最早的单文件原型
const HIST_FILE = 'starlight_princess_dreamhouse.html';
const PORTS = { orig: 4181, game: 4182, next: 4183, nextTest: 4184 };
const VIEWPORTS = { desktop: { width: 1280, height: 800 }, phone: { width: 390, height: 844 }, small: { width: 360, height: 740 } };

// ───────────────────── 参数 ─────────────────────
const argv = process.argv.slice(2);
const opt = (name, fallback) => {
  const hit = argv.find((a) => a.startsWith(`--${name}=`));
  return hit ? hit.slice(name.length + 3).split(',').map((s) => s.trim()).filter(Boolean) : fallback;
};
const viewports = opt('viewports', Object.keys(VIEWPORTS));
const versions = opt('versions', ['orig', 'game', 'next']);
const skipBuild = argv.includes('--skip-build');
for (const v of viewports) if (!VIEWPORTS[v]) throw new Error(`未知视口 ${v}，可选：${Object.keys(VIEWPORTS).join(' / ')}`);

// 本机地址不走系统代理
for (const key of ['NO_PROXY', 'no_proxy']) {
  const cur = process.env[key];
  if (!cur?.split(',').includes('127.0.0.1')) process.env[key] = cur ? `${cur},127.0.0.1,localhost` : '127.0.0.1,localhost';
}

const now = new Date();
const ymd = [now.getFullYear(), String(now.getMonth() + 1).padStart(2, '0'), String(now.getDate()).padStart(2, '0')].join('');
const TMP = path.join(os.tmpdir(), 'ai', ymd, 'xw-baseline');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const git = (...args) => {
  const r = spawnSync('git', args, { cwd: REPO });
  if (r.status !== 0) throw new Error(`git ${args.join(' ')} 失败：${r.stderr.toString()}`);
  return r.stdout;
};
const round = (n) => Math.round(n * 10) / 10;

// ───────────────────── 准备三份构建 ─────────────────────
function buildProject(name, outName, extra = []) {
  const dir = path.join(REPO, name);
  const vite = path.join(dir, 'node_modules', 'vite', 'bin', 'vite.js');
  if (!fs.existsSync(vite)) return { ok: false, reason: `${name}/node_modules 里没有 vite（依赖未安装）` };
  const outDir = path.join(TMP, outName);
  const r = spawnSync(process.execPath, [vite, 'build', '--outDir', outDir, '--emptyOutDir', ...extra], { cwd: dir, encoding: 'utf8' });
  if (r.status !== 0) return { ok: false, reason: `构建失败：${(r.stderr || r.stdout || '').trim().slice(-500)}` };
  return { ok: true, dir: outDir };
}

function prepare() {
  fs.mkdirSync(TMP, { recursive: true });
  const info = {
    head: git('rev-parse', 'HEAD').toString().trim(),
    branch: git('branch', '--show-current').toString().trim(),
    worktree: git('status', '--short').toString().trim().split('\n').filter(Boolean),
    histCommit: git('rev-parse', HIST_COMMIT).toString().trim(),
    histBlob: git('rev-parse', `${HIST_COMMIT}:${HIST_FILE}`).toString().trim(),
    headRootHtmlBlob: git('rev-parse', `HEAD:${HIST_FILE}`).toString().trim(),
    tempDir: TMP,
  };
  // 原始 HTML：按原始字节导出，不做换行转换
  const origDir = path.join(TMP, 'orig');
  if (!skipBuild || !fs.existsSync(path.join(origDir, 'index.html'))) {
    fs.mkdirSync(origDir, { recursive: true });
    fs.writeFileSync(path.join(origDir, 'index.html'), git('show', `${HIST_COMMIT}:${HIST_FILE}`));
  }
  const built = { orig: { ok: true, dir: origDir } };
  if (versions.includes('game')) built.game = skipBuild && fs.existsSync(path.join(TMP, 'build-game', 'index.html')) ? { ok: true, dir: path.join(TMP, 'build-game') } : buildProject('game', 'build-game');
  if (versions.includes('next')) {
    built.next = skipBuild && fs.existsSync(path.join(TMP, 'build-next', 'index.html')) ? { ok: true, dir: path.join(TMP, 'build-next') } : buildProject('game-next', 'build-next');
    // 只读调试快照的测试构建：仅用来读「建筑在画面上的位置」，截图和计时都走正式构建
    built.nextTest = skipBuild && fs.existsSync(path.join(TMP, 'build-next-test', 'index.html')) ? { ok: true, dir: path.join(TMP, 'build-next-test') } : buildProject('game-next', 'build-next-test', ['--mode', 'test']);
  }
  return { info, built };
}

// ───────────────────── 临时静态服务（只绑 127.0.0.1） ─────────────────────
const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.webmanifest': 'application/manifest+json',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.gif': 'image/gif', '.ico': 'image/x-icon',
  '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.ogg': 'audio/ogg', '.woff': 'font/woff', '.woff2': 'font/woff2', '.ttf': 'font/ttf',
};

function serve(root, port) {
  const rootAbs = path.resolve(root);
  const server = http.createServer((req, res) => {
    try {
      let file = path.normalize(path.join(rootAbs, decodeURIComponent(new URL(req.url, 'http://x').pathname)));
      if (!file.startsWith(rootAbs)) { res.writeHead(403); res.end(); return; }
      if (fs.existsSync(file) && fs.statSync(file).isDirectory()) file = path.join(file, 'index.html');
      if (!fs.existsSync(file)) { res.writeHead(404); res.end('not found'); return; }
      res.writeHead(200, { 'Content-Type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream', 'Cache-Control': 'no-store' });
      fs.createReadStream(file).pipe(res);
    } catch (e) { res.writeHead(500); res.end(String(e)); }
  });
  return new Promise((resolve, reject) => {
    server.once('error', (e) => reject(new Error(`端口 ${port} 用不了（${e.code}）。不去接管别人的服务，换个时间再试。`)));
    server.listen(port, '127.0.0.1', () => resolve(server));
  });
}

// ───────────────────── 页面小工具 ─────────────────────
async function openPage(browser, vpName, errors = []) {
  const vp = VIEWPORTS[vpName];
  const phone = vpName !== 'desktop';
  const ctx = await browser.newContext({ viewport: vp, deviceScaleFactor: 1, locale: 'zh-CN', ...(phone ? { isMobile: true, hasTouch: true } : {}) });
  const page = await ctx.newPage();
  page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text().slice(0, 160)); });
  page.on('pageerror', (e) => errors.push('pageerror: ' + String(e).slice(0, 160)));
  page.on('requestfailed', (r) => { if (r.failure()?.errorText !== 'net::ERR_ABORTED') errors.push('requestfailed: ' + r.url().slice(-80)); });
  page.on('response', (r) => { if (r.status() >= 400) errors.push(`http ${r.status()}: ${r.url().slice(-80)}`); });
  return { ctx, page };
}

// 首屏里看得见、点得着的东西
const visibleActions = (page) => page.evaluate(() => {
  const vis = (el) => { const r = el.getBoundingClientRect(); const s = getComputedStyle(el); return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none' && Number(s.opacity) > 0.05; };
  const out = [];
  for (const el of document.querySelectorAll('button, a[href], [role="button"], [onclick], input, select')) {
    if (!vis(el)) continue;
    const r = el.getBoundingClientRect();
    const inView = r.bottom > 0 && r.top < innerHeight && r.right > 0 && r.left < innerWidth;
    const text = (el.innerText || el.getAttribute('aria-label') || el.getAttribute('title') || el.getAttribute('placeholder') || '').replace(/\s+/g, ' ').trim().slice(0, 24);
    out.push({ text, inView, w: Math.round(r.width), h: Math.round(r.height) });
  }
  return out;
});

const rectOf = (page, selector) => page.evaluate((sel) => {
  const el = [...document.querySelectorAll(sel)].find((n) => { const r = n.getBoundingClientRect(); return r.width > 0 && r.height > 0; });
  if (!el) return null;
  const r = el.getBoundingClientRect();
  return { w: Math.round(r.width), h: Math.round(r.height), x: Math.round(r.x), y: Math.round(r.y) };
}, selector);

const docSize = (page) => page.evaluate(() => ({ docHeight: document.documentElement.scrollHeight, viewport: `${innerWidth}x${innerHeight}` }));

// 首屏面积怎么分：「世界」= 画场景的容器，「界面」= 面板/顶栏/按钮容器；按 4px 网格采样，重叠处算界面
async function coverage(page, stageSel, uiSel) {
  return page.evaluate(([stageSel, uiSel]) => {
    const rects = (sel) => (sel ? [...document.querySelectorAll(sel)] : []).map((el) => el.getBoundingClientRect()).filter((r) => r.width > 0 && r.height > 0).map((r) => [r.left, r.top, r.right, r.bottom]);
    const S = rects(stageSel), U = rects(uiSel);
    const inside = (R, x, y) => R.some((r) => x >= r[0] && x < r[2] && y >= r[1] && y < r[3]);
    let s = 0, u = 0, n = 0;
    for (let y = 2; y < innerHeight; y += 4) for (let x = 2; x < innerWidth; x += 4) { n++; if (inside(U, x, y)) u++; else if (inside(S, x, y)) s++; }
    const pct = (k) => Math.round((k / n) * 1000) / 10;
    return { worldPct: pct(s), uiPct: pct(u), freePct: pct(n - s - u), stage: stageSel || null, ui: uiSel || null };
  }, [stageSel, uiSel]);
}

// 点击并计时：从点下去到页面文字第一次变化（纯画面变化量不到，记 null）
function makeClicker(page, record) {
  const text = () => page.evaluate(() => document.body.innerText);
  return async (target, label) => {
    const before = await text();
    const t = performance.now();
    if (typeof target === 'string') await page.locator(target).first().click({ timeout: 8000 }); // 选择器
    else if (typeof target.click === 'function') await target.click({ timeout: 8000 }); // 定位器
    else await page.mouse.click(target.x, target.y); // 页面坐标（画布里的东西只能按位置点）
    const ms = await page.waitForFunction((b) => document.body.innerText !== b, before, { timeout: 8000 }).then(() => Math.round(performance.now() - t)).catch(() => null);
    record.steps.push({ n: record.steps.length + 1, label, ms });
    return ms;
  };
}

const stats = (list) => {
  const v = list.filter((x) => typeof x === 'number' && x >= 0).sort((a, b) => a - b);
  if (!v.length) return null;
  return { count: v.length, min: v[0], median: v[Math.floor(v.length / 2)], max: v[v.length - 1] };
};

// ───────────────────── 原始单文件 HTML ─────────────────────
async function runOrig(browser, vpName, built, shot) {
  const m = { screens: {} };
  const { ctx, page } = await openPage(browser, vpName, (m.errors = []));
  const record = { steps: [] };
  const click = makeClicker(page, record);
  try {
    const t0 = performance.now();
    await page.goto(`http://127.0.0.1:${PORTS.orig}/index.html`, { waitUntil: 'load' });
    await page.waitForSelector('.portal-bakery .candy-btn', { timeout: 15000 });
    m.firstInteractiveMs = Math.round(performance.now() - t0);
    await sleep(500);
    await shot(page, '01-home', { fullPage: vpName !== 'desktop' });
    m.home = { ...(await docSize(page)), ...(await coverage(page, '.castle-showcase', '.top-hud, .portal-card, .wardrobe-bar-card')), princess: await rectOf(page, '#home-princess-preview'), entries: (await visibleActions(page)).filter((e) => e.inView) };

    await click('.portal-dressup .candy-btn', '进入（美妆）');
    await sleep(700);
    await shot(page, '02-dressup', { fullPage: vpName !== 'desktop' });
    m.dressup = { ...(await docSize(page)), ...(await coverage(page, '.princess-stage-card', '.top-hud, .sub-tabs, .magic-order-card, .salon-panel-card')), princess: await rectOf(page, '#stage-princess-container'), itemTile: await rectOf(page, '.items-grid .item-tile') };

    await click('#btn-back-home', '回首页');
    await sleep(300);
    await click('.portal-bakery .candy-btn', '开店（甜品）');
    await sleep(700);
    await shot(page, '03-bakery', { fullPage: vpName !== 'desktop' });
    m.bakery = { ...(await docSize(page)), ...(await coverage(page, '.bakery-stage-card', '.top-hud, .bakery-work-card')), customer: await rectOf(page, '.customer-avatar-wrap'), dessertCard: await rectOf(page, '.dessert-card') };

    // 像孩子一样照着订单拿甜品
    for (let i = 0; i < 8; i++) {
      if (await page.locator('button:visible', { hasText: '确认结账' }).count()) break;
      const chips = await page.evaluate(() => [...document.querySelectorAll('#customer-order-chips > *')].map((e) => e.innerText.replace(/\s+/g, ' ').trim()));
      const want = chips.find((c) => /\(0\/\d+\)/.test(c));
      if (!want) { await sleep(700); continue; }
      await click(page.locator('.dessert-card', { hasText: want.replace(/\s*×.*$/, '').trim() }).first(), `拿「${want.replace(/\s*×.*$/, '').trim()}」`);
      await sleep(450);
    }
    await page.locator('button:visible', { hasText: '确认结账' }).first().waitFor({ timeout: 8000 });
    await sleep(400);
    await shot(page, '05-cashier');
    m.bakery.cashierUiPct = (await coverage(page, '.bakery-stage-card', '.top-hud, .bakery-work-card')).uiPct;
    m.bakery.question = (await page.locator('#math-question-text').innerText()).trim();
    const nums = (m.bakery.question.match(/\d+/g) || []).map(Number);
    const isChange = /找零/.test(m.bakery.question);
    const answer = isChange ? nums[1] - nums[0] : nums[0] + nums[1];
    const picks = [];
    for (const d of [20, 10, 5, 1]) while (answer - picks.reduce((a, b) => a + b, 0) >= d) picks.push(d);
    m.bakery.answer = nums.length >= 2 ? String(answer) : '?';
    for (const d of picks) await click(page.locator('.money-btn', { hasText: `+ ${d}元` }), `${d} 元`);
    const coinsBefore = (await page.locator('#badge-coins').innerText()).replace(/\s+/g, ' ').trim();
    await click(page.locator('button', { hasText: '确认结账' }), '确认结账');
    await sleep(250);
    await shot(page, '06-reward-a');
    await sleep(900);
    await shot(page, '06-reward-b');
    // 一单的点击数从「开店」那一下算起
    const steps = record.steps.slice(record.steps.findIndex((s) => s.label === '开店（甜品）'));
    m.order = { clicksTotal: steps.length, clicks: steps.map((s) => s.label), question: m.bakery.question, answer: m.bakery.answer, coinsBefore, coinsAfter: (await page.locator('#badge-coins').innerText()).replace(/\s+/g, ' ').trim() };
    m.feedbackMs = stats(record.steps.map((s) => s.ms));
    m.stepsBeforeFirstPlay = { dressup: 1, bakery: 1 };
  } catch (e) {
    m.error = String(e.message || e).split('\n')[0];
  } finally {
    await ctx.close();
  }
  return m;
}

// ───────────────────── game/（P1） ─────────────────────
async function runGame(browser, vpName, built, shot) {
  const m = { screens: {} };
  const { ctx, page } = await openPage(browser, vpName, (m.errors = []));
  const record = { steps: [] };
  const click = makeClicker(page, record);
  const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  try {
    const t0 = performance.now();
    await page.goto(`http://127.0.0.1:${PORTS.game}/`, { waitUntil: 'load' });
    await page.waitForSelector('.profiles', { timeout: 20000 });
    m.firstInteractiveMs = Math.round(performance.now() - t0);
    await sleep(600);
    await shot(page, '01-profiles', { fullPage: vpName !== 'desktop' });
    m.home = { ...(await docSize(page)), ...(await coverage(page, '', '.profiles-hero, .profile-card')), entries: (await visibleActions(page)).filter((e) => e.inView) };

    // 第一次玩：创建角色向导
    await click(page.getByRole('button', { name: /开始创建我的角色|新建角色/ }).first(), '开始创建我的角色');
    await page.waitForSelector('.create-layout');
    await sleep(400);
    await shot(page, '02-create-step1');
    for (let i = 0; i < 10; i++) {
      if (await page.getByRole('button', { name: /拿到钥匙/ }).count()) break;
      await click(page.getByRole('button', { name: '下一步 →' }), '下一步');
      await sleep(150);
    }
    await click(page.getByRole('button', { name: /拿到钥匙/ }), '拿到钥匙');
    m.creationClicks = record.steps.length;
    await page.waitForSelector('.room-editor', { timeout: 15000 });
    await page.waitForSelector('.modal-guide', { timeout: 6000 });
    await sleep(500);
    await shot(page, '03-room-guide');
    await page.keyboard.press('Escape');
    await page.waitForSelector('.modal-guide', { state: 'hidden' });
    await sleep(400);
    await shot(page, '03-room', { fullPage: vpName !== 'desktop' });
    m.room = await docSize(page);

    await page.evaluate(() => { window.location.hash = '/salon'; });
    await page.waitForSelector('.salon-stage', { timeout: 10000 });
    await sleep(900);
    await shot(page, '04-salon', { fullPage: vpName !== 'desktop' });
    m.dressup = { ...(await docSize(page)), ...(await coverage(page, '.salon-stage', '.top-hud, .tab-bar, .subject-chips, .wardrobe, .salon-actions .candy-btn')), princess: await rectOf(page, '.salon-stage .stage-box'), itemTile: await rectOf(page, '.items-grid .item-tile') };

    await page.evaluate(() => { window.location.hash = '/bakery'; });
    await page.waitForSelector('.kitchen', { timeout: 10000 });
    await sleep(900);
    await shot(page, '05-bakery', { fullPage: vpName !== 'desktop' });
    m.bakery = { ...(await docSize(page)), ...(await coverage(page, '.bakery-stage', '.top-hud, .tab-bar, .bakery-work')), customer: await rectOf(page, '.customer-avatar-wrap'), ingredientTile: await rectOf(page, '.ingredients-grid button, .ingredients-grid .ing-tile') };
    const serveChoiceY = await page.evaluate(() => Math.round(document.querySelector('.kitchen')?.getBoundingClientRect().bottom ?? -1));
    m.bakery.kitchenBottomY = serveChoiceY;

    // 第一单：像孩子一样做完（可能要不止一份），再去收银
    const kitchen = page.locator('.kitchen');
    const recipeNeeds = () => kitchen.locator('.recipe-ingredients li').evaluateAll((lis) => lis.map((li) => {
      const [have, count] = ((li.querySelector('b')?.textContent) ?? '0/0').split('/').map(Number);
      return { zh: li.querySelector('.ingredient-name')?.textContent?.trim() ?? '', have, count };
    }));
    const blocking = [];
    const tOrder = performance.now();
    for (let dish = 0; dish < 4; dish++) {
      await click(kitchen.getByRole('button', { name: /拿一个/ }), '拿一个盘子');
      for (let guard = 0; guard < 60; guard++) {
        const need = (await recipeNeeds()).find((x) => x.have < x.count);
        if (!need) break;
        await click(kitchen.getByRole('button', { name: new RegExp(`^加入${esc(need.zh)}（`) }), `加入${need.zh}`);
      }
      await sleep(300);
      if (dish === 0) await shot(page, '05-bakery-making');
      const stir = kitchen.getByRole('button', { name: /搅拌均匀/ });
      if (await stir.count()) {
        const t = performance.now();
        await click(stir, '搅拌均匀');
        await kitchen.locator('.kitchen-stage.busy-stir').waitFor({ state: 'hidden', timeout: 15000 });
        blocking.push({ step: '搅拌', blockedMs: Math.round(performance.now() - t) });
      }
      const bake = kitchen.getByRole('button', { name: /放进烤箱/ });
      if (await bake.count()) {
        const t = performance.now();
        await click(bake, '放进烤箱');
        await kitchen.locator('.kitchen-stage.busy-bake').waitFor({ state: 'hidden', timeout: 15000 });
        blocking.push({ step: '烘烤', blockedMs: Math.round(performance.now() - t) });
      }
      for (let guard = 0; guard < 12; guard++) {
        const missing = kitchen.locator('.toppings-grid .ing-tile.is-required:not(.selected)').first();
        if (!(await missing.count())) break;
        await click(missing, '客人要的顶料');
      }
      await click(kitchen.getByRole('button', { name: /做好啦，端出去/ }), '做好啦，端出去');
      await page.waitForSelector('.kitchen, .serve-choice', { timeout: 8000 });
      await sleep(400);
      if (await page.locator('.serve-choice').count()) break;
    }
    await page.waitForSelector('.serve-choice', { timeout: 8000 });
    await sleep(300);
    await shot(page, '06-serve-choice');
    const makeClicks = record.steps.length - record.steps.findIndex((s) => s.label.startsWith('拿一个'));
    await click(page.locator('.serve-choice button', { hasText: /算/ }).first(), '算一算账');
    const cashier = page.locator('.cashier');
    await cashier.waitFor({ timeout: 8000 });
    await sleep(300);
    await shot(page, '07-cashier');
    m.bakery.question = (await cashier.locator('.math-eq').innerText()).trim();
    const q = m.bakery.question;
    const nums = (t) => (t.match(/\d+/g) || []).map(Number);
    let answer;
    if (q.includes('客人付了')) { const [items, paid] = q.split('客人付了'); const prices = (items.match(/(\d+)\s*元/g) || []).map((x) => Number(x.replace(/\D/g, ''))); answer = nums(paid)[0] - prices.reduce((a, b) => a + b, 0); }
    else { const n = nums(q); answer = q.includes('每份') ? n[0] * n[1] : q.includes('平均分给') ? n[0] / n[1] : q.includes('已经有') ? n[1] - n[0] : n.reduce((a, b) => a + b, 0); }
    m.bakery.answer = String(answer);
    const keypad = cashier.locator('.input-mode-btn', { hasText: '数字键盘' });
    if (await keypad.count()) await click(keypad, '切到数字键盘');
    const clear = cashier.locator('.keypad .key-btn', { hasText: /^清空$/ });
    if (await clear.count()) await click(clear, '清空');
    for (const d of String(answer)) await click(cashier.locator('.keypad .key-btn', { hasText: new RegExp(`^${d}$`) }), `数字 ${d}`);
    const coinsBefore = (await page.locator('[data-hud="coins"]').innerText()).trim();
    await click(cashier.locator('.cashier-confirm'), '确认');
    await sleep(250);
    await shot(page, '08-reward-a');
    await page.waitForSelector('.modal-reward', { timeout: 8000 });
    await sleep(700);
    await shot(page, '08-reward-b');
    // 一单的点击数：从「拿一个盘子」到收银「确认」（进店前的赶路不算）
    const orderSteps = record.steps.slice(record.steps.findIndex((s) => s.label.startsWith('拿一个')));
    m.order = { clicksTotal: orderSteps.length, clicksMake: makeClicks, clicks: orderSteps.map((s) => s.label), question: q, answer: String(answer), coinsBefore, coinsAfter: (await page.locator('[data-hud="coins"]').innerText()).trim(), elapsedSec: Math.round((performance.now() - tOrder) / 100) / 10, rewardText: (await page.locator('.modal-reward').innerText()).replace(/\s+/g, ' ').slice(0, 120) };
    m.feedbackMs = stats(record.steps.map((s) => s.ms));
    m.blocking = blocking;
    // 首次有效操作前：建号 7 下 + 关掉新手引导 1 下 + 从小屋点「小镇」再点「魔法屋」2 下（后两下走的是界面，脚本里用 hash 跳转）
    m.stepsBeforeFirstPlay = { dressup: m.creationClicks + 1 + 2, bakeryBeforeFirstIngredient: m.creationClicks + 1 + 2 + 1 };
  } catch (e) {
    m.error = String(e.message || e).split('\n')[0];
  } finally {
    await ctx.close();
  }
  return m;
}

// ───────────────────── game-next/ ─────────────────────
// 建筑在画面上的位置：只读调试快照（测试构建）里量一次，再去正式构建里点
async function locateBuildings(browser, vpName, built) {
  const { ctx, page } = await openPage(browser, vpName);
  try {
    await page.goto(`http://127.0.0.1:${PORTS.nextTest}/`, { waitUntil: 'load' });
    await page.waitForSelector('[data-testid="wizard-nickname"]', { timeout: 30000 });
    for (let i = 0; i < 6; i++) await page.getByTestId('wizard-next').click();
    await page.getByTestId('wizard-done').click();
    await page.waitForFunction(() => window.__xiaowangDebug?.hitAreas?.['building:bakery'] && window.__xiaowangDebug?.hitAreas?.['building:salon'], null, { timeout: 20000 });
    const info = await page.evaluate(() => {
      const d = window.__xiaowangDebug;
      const r = document.querySelector('#game-root canvas').getBoundingClientRect();
      return { w: d.width, h: d.height, box: { x: r.x, y: r.y, width: r.width, height: r.height }, bakery: d.hitAreas['building:bakery'], salon: d.hitAreas['building:salon'] };
    });
    const toPage = (p) => ({ x: info.box.x + (p.x / info.w) * info.box.width, y: info.box.y + (p.y / info.h) * info.box.height });
    return { bakery: toPage(info.bakery), salon: toPage(info.salon), logical: info.w + 'x' + info.h };
  } finally {
    await ctx.close();
  }
}

async function runNext(browser, vpName, built, shot, where) {
  const m = { screens: {} };
  const { ctx, page } = await openPage(browser, vpName, (m.errors = []));
  const record = { steps: [] };
  const click = makeClicker(page, record);
  const canvas = () => page.evaluate(() => { const r = document.querySelector('#game-root canvas').getBoundingClientRect(); return { w: Math.round(r.width), h: Math.round(r.height), x: Math.round(r.x), y: Math.round(r.y) }; });
  const UI = '.xw-hud, .xw-dock, .xw-story-pill';
  try {
    const t0 = performance.now();
    await page.goto(`http://127.0.0.1:${PORTS.next}/`, { waitUntil: 'load' });
    await page.waitForSelector('[data-testid="wizard-nickname"]', { timeout: 30000 });
    m.firstInteractiveMs = Math.round(performance.now() - t0);
    await sleep(600);
    await shot(page, '01-first-wizard');
    m.firstScreen = { title: '创建角色向导 第 1 步', entries: (await visibleActions(page)).filter((e) => e.inView) };

    for (let i = 0; i < 6; i++) { await click(page.getByTestId('wizard-next'), '下一步'); await sleep(150); }
    await click(page.getByTestId('wizard-done'), '完成创建');
    m.creationClicks = record.steps.length;
    await page.waitForSelector('[data-testid="town-dock"]', { timeout: 20000 });
    await sleep(1500);
    await shot(page, '02-town');
    m.home = { ...(await docSize(page)), ...(await coverage(page, '#game-root canvas', UI)), canvas: await canvas(), entries: (await visibleActions(page)).filter((e) => e.inView) };

    // 甜品屋
    await click(where.bakery, '点小镇上的甜品屋');
    await page.waitForSelector('[data-testid="bakery-dock"]', { timeout: 20000 });
    await sleep(1200);
    await shot(page, '03-bakery');
    m.bakery = { canvas: await canvas() };
    await click(page.getByTestId('bakery-offers'), '接委托');
    await sleep(400);
    await shot(page, '04-offers');
    m.bakery.offersModalPct = (await coverage(page, '#game-root canvas', `${UI}, .xw-modal-card`)).uiPct;
    await click(page.getByTestId('offer-accept').first(), '接单');
    await page.waitForSelector('[data-testid="task-board"]', { timeout: 10000 });
    await sleep(1600); // 等任务板的入场动画走完
    await shot(page, '05-taskboard');
    Object.assign(m.bakery, await coverage(page, '#game-root canvas', `${UI}, .xw-panel-task`), { taskBoard: await rectOf(page, '[data-testid="task-board"]') });
    const prompt = ((await page.locator('.xw-prompt').first().innerText().catch(() => '')) || '').replace(/\s+/g, ' ');
    m.bakery.prompt = prompt;
    // 读任务板每一行，按题干里的数量点「多放一个」
    for (let round = 0; round < 4; round++) {
      const rows = await page.getByTestId('task-plus').evaluateAll((els) => els.map((el) => {
        let row = el.parentElement;
        while (row && !(row.querySelector('[data-testid="task-minus"]') && row.querySelector('[data-testid="task-plus"]'))) row = row.parentElement;
        return (row?.innerText ?? '').replace(/\s+/g, ' ');
      }));
      const text = ((await page.locator('.xw-prompt').first().innerText().catch(() => '')) || '').replace(/\s+/g, ' ');
      for (let i = 0; i < rows.length; i++) {
        const name = (rows[i].split('−')[0] ?? '').trim().split(' ').pop() ?? '';
        const hit = text.match(new RegExp(`(\\d+)\\s*(?:个|颗|块|杯|份)?\\s*${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`));
        const target = hit ? Number(hit[1]) : -1;
        if (target > 0) for (let k = 0; k < target; k++) await click(page.getByTestId('task-plus').nth(i), `「${name}」多放一个`);
      }
      await sleep(300);
      if (round === 0) await shot(page, '05-taskboard-filled');
      if (!(await page.getByTestId('task-submit').count())) break;
      await click(page.getByTestId('task-submit'), '做好了');
      await sleep(1300);
      if (await page.getByTestId('task-deliver').count()) break;
    }
    await shot(page, '06-after-submit');
    const playClicks = record.steps.length;
    const coinsBefore = (await page.getByTestId('coins').innerText()).trim();
    await click(page.getByTestId('task-deliver'), '交给客人');
    await page.waitForSelector('[data-testid="settle-gains"]', { timeout: 10000 });
    await sleep(600);
    await shot(page, '07-reward');
    m.rewardModalPct = (await coverage(page, '#game-root canvas', `${UI}, .xw-modal-card`)).uiPct;
    const orderSteps = record.steps.slice(record.steps.findIndex((s) => s.label === '点小镇上的甜品屋'));
    m.order = { clicksTotal: orderSteps.length, clicks: orderSteps.map((s) => s.label), playClicks, prompt, coinsBefore, coinsAfter: (await page.getByTestId('coins').innerText()).trim(), rewardText: (await page.locator('.xw-modal-body').innerText()).replace(/\s+/g, ' ').slice(0, 120) };
    await click(page.getByTestId('settle-stay'), '留在这里');

    // 衣帽间
    await click(page.getByTestId('hud-town'), '回小镇');
    await page.waitForSelector('[data-testid="town-dock"]', { timeout: 20000 });
    await sleep(1500);
    await click(where.salon, '点小镇上的衣帽间');
    await page.waitForSelector('[data-testid="salon-dock"]', { timeout: 20000 });
    await sleep(1200);
    await shot(page, '08-salon');
    m.dressup = { ...(await docSize(page)), ...(await coverage(page, '#game-root canvas', UI)), canvas: await canvas() };
    await click(page.getByTestId('salon-offers'), '接委托');
    await sleep(400);
    await shot(page, '09-salon-offers');
    await click(page.getByTestId('offer-accept').first(), '接单');
    await page.waitForSelector('[data-testid="task-board"]', { timeout: 10000 });
    await sleep(2500);
    await shot(page, '09-salon-taskboard');
    m.dressup.uiPctTask = (await coverage(page, '#game-root canvas', `${UI}, .xw-panel-task`)).uiPct;
    m.dressup.candidate = await rectOf(page, '[data-testid="task-candidate"]');

    // 再打开一次：首屏变成「选角色」
    await page.reload({ waitUntil: 'load' });
    await page.waitForSelector('[data-testid="character-pick"]', { timeout: 30000 });
    await sleep(800);
    await shot(page, '10-reopen');
    m.reopen = { title: '选角色', entries: (await visibleActions(page)).filter((e) => e.inView) };

    m.feedbackMs = stats(record.steps.map((s) => s.ms));
    // 首次有效操作前：建号 7 下 + 点建筑 + 接委托 + 接单
    m.stepsBeforeFirstPlay = { newCharacter: m.creationClicks + 3, returningCharacter: 4 };
  } catch (e) {
    m.error = String(e.message || e).split('\n')[0];
    await shot(page, '99-error').catch(() => {});
  } finally {
    await ctx.close();
  }
  return m;
}

// ───────────────────── 主流程 ─────────────────────
const RUNNERS = { orig: runOrig, game: runGame, next: runNext };
const LABEL = { orig: '原始单文件 HTML', game: 'game/（P1）', next: 'game-next/' };

// 360×740 在计划里是「另查看」：这个视口只留关键画面
const KEY_SCREENS = new Set(['01-home', '01-profiles', '01-first-wizard', '02-town', '02-dressup', '04-salon', '08-salon', '03-bakery', '05-bakery', '05-taskboard', '07-reward', '06-reward-b', '08-reward-b']);
// 和别的图重复的过程图，不进精选目录（跑的过程照常走，只是不存）
const DROP = new Set(['game:03-room', 'game:08-reward-a', 'next:05-taskboard-filled', 'next:09-salon-offers']);

// 截图瘦身：转成 256 色 PNG（界面截图看不出差别，体积大约减半）。本机没有 ImageMagick 就原样保留
function shrinkPng(file) {
  const tmp = `${file}.tmp.png`;
  const r = spawnSync('magick', [file, '-strip', '-dither', 'FloydSteinberg', '-colors', '256', `PNG8:${tmp}`], { encoding: 'utf8' });
  if (r.error || r.status !== 0 || !fs.existsSync(tmp)) { fs.rmSync(tmp, { force: true }); return false; }
  if (fs.statSync(tmp).size < fs.statSync(file).size) fs.renameSync(tmp, file); else fs.rmSync(tmp);
  return true;
}

async function main() {
  fs.mkdirSync(OUT, { recursive: true });
  if (argv.includes('--clean')) for (const f of fs.readdirSync(OUT)) if (/\.(png|jpg)$/.test(f)) fs.unlinkSync(path.join(OUT, f)); // 只清本脚本自己产出的截图
  console.log(`临时目录：${TMP}`);
  const { info, built } = prepare();
  const servers = {};
  // 只跑一部分时，保留上次跑过的其它「版本 × 视口」的结果
  const metricsFile = path.join(OUT, 'metrics.json');
  const previous = fs.existsSync(metricsFile) ? JSON.parse(fs.readFileSync(metricsFile, 'utf8')) : { versions: {} };
  const metrics = {
    generatedAt: now.toISOString(), repo: { ...info, worktree: undefined }, worktree: info.worktree, tempDir: TMP,
    viewports: { ...(previous.viewports ?? {}), ...Object.fromEntries(viewports.map((v) => [v, VIEWPORTS[v]])) }, versions: previous.versions ?? {},
    method: {
      browser: '本机 Chrome 无头，Playwright 驱动；每个「版本 × 视口」一个全新的隔离上下文（手机视口带触摸模拟，deviceScaleFactor=1）',
      coverage: '首屏面积按 4px 网格采样：world=画场景的容器，ui=面板/顶栏/按钮容器（重叠处算 ui），free=其余背景；各版本用的选择器见 baseline.md',
      feedback: '从点下去到 document.body.innerText 第一次变化的毫秒数；纯画面变化量不到',
      order: '完成订单的点击数：原始 HTML 从「开店」算起，game/ 从「拿一个盘子」算起，game-next/ 从「点甜品屋」算起，都到奖励出现为止',
    },
  };
  for (const v of versions) {
    const b = built[v];
    if (!b?.ok) { metrics.versions[v] = { skipped: b?.reason ?? '未运行' }; console.log(`[${LABEL[v]}] 跳过：${b?.reason}`); continue; }
    servers[v] = await serve(b.dir, PORTS[v]);
  }
  if (built.next?.ok && built.nextTest?.ok) servers.nextTest = await serve(built.nextTest.dir, PORTS.nextTest);
  else if (built.next?.ok) metrics.versions.next = { error: '测试构建没成功，读不到建筑位置' };

  const written = [];
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  try {
    for (const vpName of viewports) {
      for (const v of versions) {
        if (!servers[v] || metrics.versions[v]?.error || metrics.versions[v]?.skipped) continue;
        metrics.versions[v] ??= { label: LABEL[v], viewports: {} };
        metrics.versions[v].label = LABEL[v];
        delete metrics.versions[v].skipped;
        const prefix = `${v}-${vpName}-`;
        // 先存首屏截图；标了 fullPage 且页面确实比首屏长时，再补一张整页图（-full.jpg，只是用来看「要滚多远」）。
        // 整页截图偶发失败（原始 HTML 的固定背景动画）：失败只记一笔，不让整轮中断
        const shot = async (page, name, opts = {}) => {
          if (DROP.has(`${v}:${name}`) || (vpName === 'small' && !KEY_SCREENS.has(name))) return;
          try { await page.screenshot({ path: path.join(OUT, `${prefix}${name}.png`), animations: 'allow', timeout: 15000 }); written.push(path.join(OUT, `${prefix}${name}.png`)); }
          catch (e) { shotFailures.push(`${prefix}${name}: ${String(e.message || e).split('\n')[0]}`); return; }
          if (!opts.fullPage) return;
          if (!(await page.evaluate(() => document.documentElement.scrollHeight > innerHeight + 20))) return;
          const full = path.join(OUT, `${prefix}${name}-full.jpg`);
          await page.screenshot({ path: full, fullPage: true, type: 'jpeg', quality: 85, timeout: 15000 }).then(() => written.push(full)).catch(() => shotFailures.push(`${prefix}${name}-full（整页）`));
        };
        const shotFailures = [];
        console.log(`\n== ${LABEL[v]} @ ${vpName} ${VIEWPORTS[vpName].width}x${VIEWPORTS[vpName].height} ==`);
        const t = performance.now();
        let where = null;
        if (v === 'next') where = await locateBuildings(browser, vpName, built);
        const m = await RUNNERS[v](browser, vpName, built, shot, where);
        m.elapsedSec = Math.round((performance.now() - t) / 100) / 10;
        if (shotFailures.length) m.shotFailures = shotFailures;
        metrics.versions[v].viewports[vpName] = m;
        const one = (x) => (x && typeof x === 'object' ? `${x.w}x${x.h}` : '—');
        console.log(`  首屏可交互 ${m.firstInteractiveMs}ms | 建号点击 ${m.creationClicks ?? 0} | 首页世界/界面 ${m.home?.worldPct ?? '—'}% / ${m.home?.uiPct ?? '—'}% | 美妆世界/界面 ${m.dressup?.worldPct ?? '—'}% / ${m.dressup?.uiPct ?? '—'}% | 甜品世界/界面 ${m.bakery?.worldPct ?? '—'}% / ${m.bakery?.uiPct ?? '—'}%`);
        console.log(`  人物 ${one(m.dressup?.princess)} | 顾客 ${one(m.bakery?.customer)} | 反馈中位 ${m.feedbackMs?.median ?? '—'}ms | 一单 ${m.order?.clicksTotal ?? '—'} 下${m.error ? ` | 出错：${m.error}` : ''} | 用时 ${m.elapsedSec}s`);
        if (shotFailures.length) console.log(`  截图失败：${shotFailures.join('；')}`);
      }
    }
  } finally {
    await browser.close();
    for (const s of Object.values(servers)) s.close();
  }
  const pngs = written.filter((f) => f.endsWith('.png'));
  const shrunk = pngs.filter(shrinkPng).length;
  if (pngs.length && !shrunk) console.log('\n本机没找到 ImageMagick（magick），截图没有瘦身，体积会大一些');
  fs.writeFileSync(metricsFile, JSON.stringify(metrics, null, 1) + '\n');
  console.log(`\n${written.length} 张截图和指标已写到 ${path.relative(REPO, OUT)}`);
}

main().catch((e) => { console.error(e.message || e); process.exit(1); });
