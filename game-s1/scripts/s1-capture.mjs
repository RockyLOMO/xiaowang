#!/usr/bin/env node
// R0 / R1-A 的对照截图（原版这一边）：main 的基线构建在固定随机种子下实际跑出来的画面。
//
//   npm run s1:capture -- original [--seed-story=18] [--seed-walkin=5] [--views=desktop,phone,small,tablet,tablet-landscape] [--dist=<基线构建>] [--port=4191] [--states=…] [--no-sync]
//   npm run s1:capture -- original --find --scenario=story|walkin [--npc=bear] [--from=1] [--count=30]
//   npm run s1:capture -- s1 [--url=http://127.0.0.1:4192/preview/] [--views=…] [--out=<目录>] [--fixtures=<fixtures.json>] [--states=…]
//     （开发服务器（npm run s1:preview）没在跑的话脚本自己起一个，只听 127.0.0.1，拍完关掉；已经在跑的就借用，不动它）
//   npm run s1:capture -- sheets [--out=<目录>] [--views=…] [--states=…]   （把两边同一个视口、同一步的图左右拼起来）
//
// 做什么：
//   · 起一个只听 127.0.0.1 的静态服务，指到原版的构建（默认 .cache/s1-baseline-dist：原版 game/（main @ 406c019）npm run build 的那一份；
//     这个目录不入库，要重做就在 game/ 里构建，把 dist/ 整个复制过来）；
//   · 在无头 Chrome 的临时 profile 里用测试角色建号，按 tests/e2e/helpers.ts 里孩子实际会走的操作下单、做甜品、上菜、算账；
//   · 每一步截一张首屏图（1 像素 = 1 CSS 像素）和一张整页图，记下首屏里能看到什么（页面多高、按钮在不在首屏）；
//   · 把看到的订单（客人、甜品、数量、星级、奖励、题型）记下来，写成 fixtures.json：给 S1 预览当「同一订单」的示例数据。
//     这份文件同时抄进 src/preview/fixtures.json（预览页读的就是它，跟着代码一起走）；加 --no-sync 就只写在产物目录里。
//
// 两种子的来路（scripts/s1-capture.mjs original --find …）：story 18 = 米米兔的第一份草莓蛋糕；walkin 5 = 蜂蜜小熊的一份草莓蛋糕。
// 散客特意挑了小熊：R1-A 只给兔兔和小熊画了 S1 的角色，别的居民先用原版头像顶着。
//
// 种子是固定的：同样的种子、同样的操作，原版给出的订单每次都一样。做法是在测试页面里把 Date.now / Math.random 换成固定序列，
// 只对这次打开的页面生效，游戏代码一行没改。
// 不读、不写任何真实存档：每个视口、每个场景都是全新的浏览器上下文。
//
// 要用 --experimental-transform-types 跑（见 package.json 的 s1:capture）：helpers.ts 会带进 src/ 里的 TS。
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { register } from 'node:module';
import { chromium } from '@playwright/test';

// 复用 tests/e2e/helpers.ts（和孩子实际会走的操作是同一套），不另写一遍。
// 那边的 import 不带扩展名（打包器的写法），Node 自己解析不了：先挂一个只补扩展名的解析钩子，再动态 import。
register(
  `data:text/javascript,${encodeURIComponent(`
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
export async function resolve(specifier, context, next) {
  const parent = context.parentURL ?? '';
  if ((specifier.startsWith('./') || specifier.startsWith('../')) && parent.startsWith('file:') && !/\\.[a-z]+$/i.test(specifier)) {
    for (const ext of ['.ts', '.mts', '.mjs', '.js']) {
      const url = new URL(specifier + ext, parent).href;
      if (existsSync(fileURLToPath(url))) return { url, shortCircuit: true };
    }
  }
  return next(specifier, context);
}
`)}`,
  import.meta.url,
);
const H = await import('../tests/e2e/helpers.ts');

const HERE = path.dirname(fileURLToPath(import.meta.url));
const GAME = path.resolve(HERE, '..');
const argv = process.argv.slice(2);
const arg = (name, fallback) => {
  const hit = argv.find((a) => a.startsWith(`--${name}=`));
  return hit ? hit.slice(name.length + 3) : fallback;
};
for (const key of ['NO_PROXY', 'no_proxy']) {
  const cur = process.env[key];
  if (!cur?.split(',').includes('127.0.0.1')) process.env[key] = cur ? `${cur},127.0.0.1,localhost` : '127.0.0.1,localhost';
}

export const VIEWS = {
  desktop: { width: 1280, height: 800 },
  phone: { width: 390, height: 844, mobile: true },
  small: { width: 360, height: 740, mobile: true },
  tablet: { width: 768, height: 1024, mobile: true },
  'tablet-landscape': { width: 1024, height: 768, mobile: true },
};

const STORY_STATES = 'order,added,stirred,baked,decorated,choose,cashier,done'.split(',');
const WALKIN_STATES = 'order,added,stirred,baked,decorated,choose,done,tiers,tabs'.split(',');
/** 客人指定了顶料的订单（拼的生日订单）：看「客人想要」的记号、还差装饰时的按钮 */
const BIRTHDAY_STATES = 'order,baked,decorated,ready,choose'.split(',');

/** 把页面里的随机数换成固定序列：同样的种子、同样的操作 → 同样的订单 */
export function seedScript({ seed }) {
  let s = seed >>> 0;
  Math.random = () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  let clock = 1800000000000;
  Date.now = () => (clock += 7);
}

const content = H.content;
const recipeByName = new Map(content.raw.recipes.recipes.map((r) => [r.name, r.id]));
const toppingByZh = new Map(content.raw.recipes.toppings.map((t) => [content.ingredients.get(t)?.zh, t]));
const npcByName = new Map([...content.npcs.values()].map((n) => [n.name, n.id]));

/** 原版画面上现在的订单（从气泡的文字里读出来，不碰游戏内部状态） */
export async function readOrder(page) {
  const text = (await page.locator('.order-text').first().innerText()).trim();
  const tag = page.locator('.customer-name-tag').first();
  const tagText = (await tag.innerText()).trim();
  const badge = tag.locator('.tier-badge');
  const tier = Number(((await badge.getAttribute('class')) ?? '').match(/tier-(\d)/)?.[1] ?? 1);
  const reward = (await page.locator('.tier-reward').first().innerText().catch(() => '')) || '';
  const chips = await page.locator('.order-chip').evaluateAll((els) => els.map((e) => ({ text: (e.textContent ?? '').trim(), topping: e.classList.contains('topping'), done: e.classList.contains('fulfilled') })));
  const items = [];
  for (const chip of chips) {
    if (chip.topping) continue;
    const m = chip.text.match(/^(.*?)(?:\s*×(\d+))?$/);
    items.push({ recipe: recipeByName.get(m[1]) ?? m[1], name: m[1], qty: m[2] ? Number(m[2]) : 1 });
  }
  const required = chips.filter((c) => c.topping).map((c) => toppingByZh.get(c.text.replace(/^\+/, '')) ?? c.text);
  const npcName = tagText.split('\n')[0].replace(/★+\s*\S+$/, '').trim();
  return { text, npc: npcByName.get(npcName) ?? npcName, npcName, tier, reward, items, required };
}

/** 题目文字 → 题型 id（和原版 mathgen 的问法一一对应） */
const templateOf = (question = '') =>
  question.includes('客人付了') ? 'change' : question.includes('每份') ? 'mul' : question.includes('平均分给') ? 'share' : question.includes('已经有') ? 'count' : question.includes('图形') || question.includes('饼干') ? 'shape' : question.includes('厘米') || question.includes('丝带') ? 'measure' : question.includes('十位') ? 'add100' : 'add20';

/** 和 bakery.ts 的 itemLine 同一个拼法 */
const itemLine = (it) => `${it.qty > 1 ? `${it.qty} 份` : '一份'}${content.recipes.get(it.recipe)?.name ?? it.recipe}${it.toppings?.length ? `（加${it.toppings.map((t) => content.ingredients.get(t)?.zh ?? '').join('、')}）` : ''}`;

/** 读到的订单 → S1 预览用的示例订单（字段和原版 bakery.ts 的 Order 一致） */
export function toOrder(rec, { key, title, seed, scenario }) {
  const source = scenario === 'story' ? 'quest' : 'walkin';
  // 客人指定的顶料（气泡里「+草莓」那些）：散客订单没有；只有一份甜品的订单才记得准是给哪一份的
  const required = rec.items.length === 1 ? rec.required : [];
  const items = rec.items.map((it) => ({ recipe: it.recipe, toppings: [...required], qty: it.qty }));
  const line = `${items.map(itemLine).join('，还有')}${source === 'walkin' ? '，谢谢！' : '，可以帮我做吗？'}`;
  return {
    key,
    title,
    origin: 'captured',
    seed,
    scenario,
    id: `${key}_seed${seed}`,
    source,
    npc: rec.npc,
    items,
    payOptional: true,
    line,
    tier: rec.tier,
    ...(rec.mathTemplate ? { mathTemplate: rec.mathTemplate } : {}),
  };
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
/** 这个地址有没有人在应答（只走 127.0.0.1，不过代理） */
const alive = (url) => fetch(url, { signal: AbortSignal.timeout(1500) }).then((r) => r.ok, () => false);
/** 预览页的开发服务器没在跑就自己起一个（和 npm run s1:preview 同样的参数：只听 127.0.0.1）。返回起来的进程（拍完要关）；借用人家的就返回 null */
async function ensureDevServer(url) {
  const { hostname, port, origin, pathname } = new URL(url);
  if (hostname !== '127.0.0.1') throw new Error(`预览地址只认 127.0.0.1（现在是 ${hostname}）：不监听全网卡`);
  if (await alive(url)) return null;
  if (!fs.existsSync(path.join(GAME, 'node_modules', 'vite', 'bin', 'vite.js'))) throw new Error(`没有装依赖：先在 game-s1/ 里跑一次 npm ci（本机防火墙是关的，起服务前先确认只听 127.0.0.1）`);
  const child = spawn(process.execPath, [path.join(GAME, 'node_modules', 'vite', 'bin', 'vite.js'), '--host', '127.0.0.1', '--port', String(port), '--strictPort', '--logLevel', 'error'], { cwd: GAME, stdio: 'ignore' });
  for (let i = 0; i < 80; i++) {
    await sleep(250);
    if (await alive(`${origin}${pathname}`)) return child;
    if (child.exitCode !== null) break;
  }
  child.kill();
  throw new Error(`开发服务器没起来：${origin}${pathname}（手动试 npm run s1:preview，看端口 ${port} 是不是被占了）`);
}
const escapeRe = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const shot = async (page, dir, name) => {
  await page.evaluate(() => document.fonts?.ready);
  await page.screenshot({ path: path.join(dir, `${name}.png`), fullPage: false, animations: 'disabled' });
  await page.screenshot({ path: path.join(dir, 'full', `${name}.png`), fullPage: true, animations: 'disabled' });
};
const top = (page) => page.evaluate(() => window.scrollTo(0, 0));
/** 原版页面比一屏高：记下首屏里能不能看到某个东西 */
const where = (page, selector) =>
  page.evaluate((sel) => {
    const vh = window.innerHeight;
    const el = document.querySelector(sel);
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return { top: Math.round(r.top), bottom: Math.round(r.bottom), inFirstScreen: r.top >= 0 && r.bottom <= vh };
  }, selector);
const pageHeight = (page) => page.evaluate(() => document.documentElement.scrollHeight);

/** 走一遍营业流程并截图。scenario = story（新手故事里的第一份甜品）| walkin（直接进店的散客） */
async function runScenario(context, { scenario, seed, view, out, states, port }) {
  const page = await context.newPage();
  const issues = [];
  H.trackInto(issues, page);
  await page.addInitScript(seedScript, { seed });
  const dir = path.join(out, view, scenario);
  fs.mkdirSync(path.join(dir, 'full'), { recursive: true });
  const record = { view, seed, scenario, steps: [], orders: {}, firstScreen: {}, issues: [] };
  const step = async (name, selector) => {
    if (selector) await page.waitForSelector(selector, { timeout: 15000 });
    await sleep(500);
    await top(page);
    await shot(page, dir, name);
    record.steps.push(name);
  };
  try {
    await page.goto(`http://127.0.0.1:${port}/xiaowang/`);
    await page.locator('.profiles').waitFor({ timeout: 20000 });
    await H.createCharacter(page, { nickname: '测试莓' });
    if (scenario === 'story') await H.playIntroStory(page, 'cook');
    else {
      await H.dismissGuide(page);
      await H.gotoScene(page, 'bakery');
    }
    await page.waitForSelector('.kitchen', { timeout: 15000 });
    await sleep(900);
    record.orders.first = await readOrder(page);
    record.firstScreen.atOrder = { pageHeight: await pageHeight(page), ingredients: await where(page, '.ingredients-grid'), actions: await where(page, '.kitchen-actions') };
    if (states.includes('order')) await step('01-order', '.kitchen');
    if (states.includes('added')) {
      await H.takePlate(page);
      // 留一样不加：全加够就进入「搅拌 / 烘烤」阶段了，看不到已加材料和「拿回」
      for (let guard = 0; guard < 60; guard++) {
        const needs = await H.recipeNeeds(page);
        if (needs.reduce((n, x) => n + (x.count - x.have), 0) <= 1) break;
        const need = needs.find((x) => x.have < x.count);
        if (!need) break;
        await page.locator('.kitchen').getByRole('button', { name: new RegExp(`^加入${escapeRe(need.zh)}（`) }).click();
      }
      record.firstScreen.atAdded = { ingredients: await where(page, '.ingredients-grid'), added: await where(page, '.added-list') };
      await step('02-added', '.added-list');
    }
    if (states.includes('stirred')) {
      // 把留下没加的那一样也加进去：材料齐了才能搅拌
      for (let guard = 0; guard < 60; guard++) {
        const need = (await H.recipeNeeds(page)).find((x) => x.have < x.count);
        if (!need) break;
        await page.locator('.kitchen').getByRole('button', { name: new RegExp(`^加入${escapeRe(need.zh)}（`) }).click();
      }
      const stir = page.locator('.kitchen').getByRole('button', { name: /搅拌均匀/ });
      if (await stir.count()) {
        await stir.click();
        await page.waitForSelector('.kitchen-stage.busy-stir', { state: 'detached', timeout: 10000 });
      }
      await step('03-stirred');
    }
    if (states.includes('baked')) {
      const bake = page.locator('.kitchen').getByRole('button', { name: /放进烤箱/ });
      if (await bake.count()) {
        await bake.click();
        await page.waitForSelector('.kitchen-stage.busy-bake', { state: 'detached', timeout: 10000 });
      }
      record.firstScreen.atBaked = { toppings: await where(page, '.toppings-grid'), finish: await where(page, '.kitchen-actions .candy-btn') };
      await step('04-baked', '.toppings-grid');
    }
    if (states.includes('decorated')) {
      const strawberry = page.locator('.toppings-grid .ing-tile', { hasText: '草莓' }).first();
      if (await strawberry.count()) await strawberry.click();
      await step('05-decorated', '.toppings-placed');
    }
    if (states.includes('choose')) {
      // 把这一份端出去；多份的订单接着做下一份，直到出现「直接端给客人 / 算一算账」
      if (await page.locator('.kitchen').getByRole('button', { name: /拿一个/ }).count()) await H.takePlate(page);
      if (await page.locator('.kitchen').count()) await H.finishDish(page);
      for (let dish = 0; dish < 4 && (await page.locator('.kitchen').count()); dish++) await H.cookDish(page);
      record.firstScreen.atChoose = { serve: await where(page, '.serve-choice') };
      await step('06-choose', '.serve-choice');
    }
    if (states.includes('cashier')) {
      await page.getByRole('button', { name: /算一算账/ }).click();
      record.orders.cashierQuestion = (await page.locator('.math-eq').innerText()).trim();
      record.firstScreen.atCashier = { confirm: await where(page, '.cashier-confirm') };
      await step('07-cashier', '.cashier');
    }
    if (states.includes('done')) {
      if (await page.locator('.cashier').count()) await H.answerCashier(page);
      else await page.getByRole('button', { name: /直接端给客人/ }).click();
      await page.waitForSelector('.order-done', { timeout: 15000 });
      await sleep(1100);
      record.orders.doneText = (await page.locator('.order-done').innerText()).trim();
      await top(page);
      await page.screenshot({ path: path.join(dir, '08-done-with-dialog.png'), fullPage: false, animations: 'disabled' });
      await H.closeAllDialogs(page);
      await sleep(400);
      record.firstScreen.atDone = { next: await where(page, '.order-next') };
      await step('08-done', '.order-done');
    }
    if (states.includes('tiers')) {
      for (const [name, file] of [
        ['双份甜品单', '09-tier2-order'],
        ['派对大订单', '10-tier3-order'],
      ]) {
        await H.closeAllDialogs(page);
        await page.getByRole('button', { name, exact: true }).click();
        await page.waitForSelector('.kitchen', { timeout: 15000 });
        await sleep(900);
        record.orders[file] = { ...(await readOrder(page)), mathTemplate: undefined };
        await step(file, '.kitchen');
        await H.cookWholeOrder(page);
        await page.getByRole('button', { name: /算一算账/ }).click();
        if (file.includes('tier2')) {
          await step('09-tier2-cashier', '.cashier');
          record.orders['09-tier2-order'].mathTemplate = templateOf((await page.locator('.math-eq').innerText()).trim());
          await H.answerCashier(page);
        } else {
          record.orders['10-tier3-order'].mathTemplate = templateOf((await page.locator('.math-eq').innerText()).trim());
          await page.locator('.cashier .candy-btn', { hasText: '跳过算账' }).click();
        }
        await page.waitForSelector('.order-done', { timeout: 15000 });
      }
    }
    if (states.includes('tabs')) {
      await H.closeAllDialogs(page);
      await page.getByRole('tab', { name: /自由厨房/ }).click();
      await step('11-free', '.recipe-picker');
      await page.getByRole('tab', { name: /店铺布置/ }).click();
      await step('12-shop', '.room-canvas');
      // 刷新：回到上次的场景（魔法屋），来的是新的一星散客；做完的和没做完的订单都不保留（原版行为）
      await page.reload();
      await page.waitForSelector('.kitchen', { timeout: 20000 });
      await sleep(1000);
      record.orders.afterReload = await readOrder(page);
      await step('13-after-reload', '.kitchen');
      record.firstScreen.pageHeightAtEnd = await pageHeight(page);
    }
  } finally {
    record.issues = issues;
    await context.close();
  }
  return record;
}


// ───────────────────── S1 预览这一边 ─────────────────────

/** 等预览挂好、图都解码完 */
async function previewReady(page) {
  await page.waitForFunction(() => document.documentElement.dataset.s1Preview === 'ready', null, { timeout: 30000 });
  await page.evaluate(() => Promise.all([...document.images].map((i) => i.decode().catch(() => null))));
  await page.evaluate(() => document.fonts?.ready);
}

/** 画面里能点的东西够不够大（主要触控目标 ≥ 48×48）、有没有横向滚动、一屏放不放得下 */
async function checkLayout(page) {
  return page.evaluate(() => {
    const stage = document.querySelector('.s1-stage');
    if (!stage) return { smallTargets: [], horizontalScroll: false, fits: false };
    const box = stage.getBoundingClientRect();
    const vh = window.innerHeight;
    const describe = (el) => {
      const name = (el.getAttribute('aria-label') || el.textContent || '').trim().slice(0, 14);
      return `${el.dataset.s1Tile || el.dataset.s1Tool || el.className.toString().split(' ')[0]}「${name}」${Math.round(el.getBoundingClientRect().width)}×${Math.round(el.getBoundingClientRect().height)}`;
    };
    const visible = (el) => {
      const r = el.getBoundingClientRect();
      const cs = getComputedStyle(el);
      return r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && !el.closest('[hidden]');
    };
    // 主要目标：食材格、工具、容器、主要按钮、页签、托盘以外的所有按钮。「拿回」的小标签是次要目标，单独记
    const main = [...stage.querySelectorAll('button')].filter((el) => visible(el) && !el.classList.contains('s1-chip') && !el.closest('.s1-cashier') && !el.closest('.s1-legacy-kitchen'));
    const chips = [...stage.querySelectorAll('button.s1-chip')].filter(visible);
    const smallTargets = main.filter((el) => {
      const r = el.getBoundingClientRect();
      return Math.min(r.width, r.height) < 48;
    }).map(describe);
    const smallChips = chips.filter((el) => el.getBoundingClientRect().height < 44).map(describe);
    const bench = document.querySelector('.s1-bench');
    const wall = document.querySelector('.s1-wall');
    const counter = document.querySelector('.s1-counter');
    const board = document.querySelector('.s1-board');
    const fits = !!bench && bench.getBoundingClientRect().bottom <= vh + 0.5;
    // 界面占了多少：订单气泡 + 台面以下的部分；其余（墙、顾客、台面上的东西）算游戏画面
    const bubble = document.querySelector('.s1-bubble');
    const ui = (bubble?.getBoundingClientRect().height || 0) * box.width + (counter?.getBoundingClientRect().height || 0) * box.width - (wall?.getBoundingClientRect().height || 0) * 0;
    const world = (wall?.getBoundingClientRect().height || 0) * box.width + (board?.getBoundingClientRect().height || 0) * box.width;
    return {
      smallTargets,
      smallChips,
      horizontalScroll: document.documentElement.scrollWidth > window.innerWidth + 1,
      fits,
      pageHeight: document.documentElement.scrollHeight,
      stageHeight: Math.round(box.height),
      wallHeight: Math.round(wall?.getBoundingClientRect().height ?? 0),
      counterHeight: Math.round(counter?.getBoundingClientRect().height ?? 0),
      benchHeight: Math.round(bench?.getBoundingClientRect().height ?? 0),
      uiShare: Math.round(((ui / (ui + world)) * 100)),
    };
  });
}

/** 配方里还要的材料：从食材格上的「已有 / 需要」读出来 */
const s1Needs = (page) =>
  page.locator('.s1-tile.is-needed .s1-tile-need').evaluateAll((nodes) =>
    nodes.map((n) => {
      const [have, count] = (n.textContent ?? '0/0').split('/').map(Number);
      return { id: n.closest('.s1-tile')?.getAttribute('data-s1-tile'), have, count };
    }),
  );

async function runPreview(context, { url, scenario, view, out, states, fixtures }) {
  const page = await context.newPage();
  const issues = [];
  H.trackInto(issues, page);
  await page.addInitScript((fx) => {
    window.__S1_FIXTURES__ = fx;
  }, fixtures);
  await page.goto(`${url}?bare=1&order=${scenario === 'walkin' ? 'tier1' : scenario}`);
  await previewReady(page);
  const dir = path.join(out, view, scenario);
  fs.mkdirSync(path.join(dir, 'full'), { recursive: true });
  const record = { view, scenario, steps: [], firstScreen: {}, checks: { smallTargets: [], smallChips: [], horizontalScroll: false, fits: false }, issues: [], pageHeights: {} };
  const step = async (name, selector) => {
    if (selector) await page.waitForSelector(selector, { timeout: 15000 });
    await sleep(600);
    await top(page);
    // 这一步页面有多高（和一屏比，就知道主要动作在不在首屏里）
    record.pageHeights[name] = await page.evaluate(() => document.documentElement.scrollHeight);
    await shot(page, dir, name);
    record.steps.push(name);
  };
  const check = async () => {
    const c = await checkLayout(page);
    record.checks = c;
    return c;
  };
  const sleepMs = (ms) => sleep(ms);
  const s1 = {
    takePlate: async () => {
      const button = page.locator('.s1-vessel-take');
      if (await button.count()) {
        await button.click();
        await sleepMs(500);
      }
    },
    add: async (id) => {
      await page.locator(`.s1-tile[data-s1-tile="${id}"][data-s1-mode="base"]`).click();
      await sleepMs(520);
    },
    tool: async (kind) => {
      const tool = page.locator(`.s1-tool[data-s1-tool="${kind}"]`);
      if (!(await tool.count()) || (await tool.getAttribute('aria-disabled')) !== 'false') return false;
      await tool.click();
      await page.waitForSelector(`.s1-tool[data-s1-tool="${kind}"].is-busy`, { state: 'detached', timeout: 8000 });
      await sleepMs(450);
      return true;
    },
    toppings: async (onlyRequired) => {
      for (let guard = 0; guard < 12; guard++) {
        const missing = page.locator('.s1-tile.is-required:not(.is-selected)').first();
        if (!(await missing.count())) break;
        await missing.click();
        await sleepMs(450);
      }
      void onlyRequired;
    },
    finish: async () => {
      await page.locator('.s1-primary-slot .s1-btn').click();
      await sleepMs(600);
    },
    /** 把当前这一份做完（到「端出去」为止） */
    completeDish: async () => {
      await s1.takePlate();
      for (let guard = 0; guard < 60; guard++) {
        const need = (await s1Needs(page)).find((x) => x.have < x.count);
        if (!need) break;
        await s1.add(need.id);
      }
      await s1.tool('stir');
      await s1.tool('bake');
      await s1.toppings(true);
      await s1.finish();
    },
  };
  /** 当前这一份是 S1 画面还是原版厨房 */
  const legacy = () => page.locator('.s1-legacy-kitchen .kitchen').count();
  const wholeOrder = async () => {
    for (let dish = 0; dish < 4 && (await page.locator('.s1-stage').count()); dish++) {
      if (await page.locator('.s1-choices, .s1-cashier, .s1-preview-only').count()) break;
      if (await legacy()) await H.cookDish(page);
      else await s1.completeDish();
      await sleepMs(300);
    }
  };
  try {
    await sleepMs(900);
    record.firstScreen.atOrder = await check();
    if (states.includes('order')) await step('01-order', '.s1-tiles');
    if (states.includes('added')) {
      await s1.takePlate();
      // 和原版那边一样：留一样不加
      for (let guard = 0; guard < 60; guard++) {
        const needs = await s1Needs(page);
        if (needs.reduce((n, x) => n + (x.count - x.have), 0) <= 1) break;
        const need = needs.find((x) => x.have < x.count);
        if (!need) break;
        await s1.add(need.id);
      }
      record.firstScreen.atAdded = await check();
      await step('02-added', '.s1-chip');
    }
    if (states.includes('stirred')) {
      for (const need of await s1Needs(page)) while (need.have < need.count) (await s1.add(need.id), need.have++);
      await s1.tool('stir');
      await step('03-stirred');
    }
    if (states.includes('baked')) {
      // 前面几步没有拍（比如生日订单只看装饰）：先把盘子、材料、搅拌补上，和拍了的那条路走到同一个地方
      if (!states.includes('stirred')) {
        await s1.takePlate();
        for (let guard = 0; guard < 60; guard++) {
          const need = (await s1Needs(page)).find((x) => x.have < x.count);
          if (!need) break;
          await s1.add(need.id);
        }
        await s1.tool('stir');
      }
      await s1.tool('bake');
      record.firstScreen.atBaked = await check();
      await step('04-baked', '.s1-tile[data-s1-mode="toppings"]');
    }
    if (states.includes('decorated')) {
      await page.locator('.s1-tile[data-s1-tile="strawberry"][data-s1-mode="toppings"]').first().click();
      await sleepMs(450);
      await step('05-decorated', '.s1-chip-topping');
    }
    // 客人要的装饰都加好了（按钮可以点的那一下）
    if (states.includes('ready')) {
      await s1.toppings(true);
      record.firstScreen.atReady = await check();
      await step('05b-ready', '.s1-primary-slot .s1-btn:not(.is-blocked)');
    }
    if (states.includes('choose')) {
      await s1.toppings(true);
      await s1.finish();
      await wholeOrder();
      record.firstScreen.atChoose = await check();
      await step('06-choose', '.s1-choices');
    }
    if (states.includes('cashier')) {
      await page.getByRole('button', { name: /算一算账/ }).click();
      record.orders = { ...(record.orders ?? {}), cashierQuestion: (await page.locator('.math-eq').innerText()).trim() };
      record.firstScreen.atCashier = await check();
      await step('07-cashier', '.cashier');
    }
    if (states.includes('done')) {
      if (await page.locator('.cashier').count()) await H.answerCashier(page);
      else await page.getByRole('button', { name: /直接端给客人/ }).click();
      await page.waitForSelector('.s1-preview-only', { timeout: 15000 });
      record.firstScreen.atDone = await check();
      await step('08-done', '.s1-preview-only');
    }
    if (states.includes('tiers')) {
      for (const [tier, file] of [
        [2, '09-tier2-order'],
        [3, '10-tier3-order'],
      ]) {
        await page.locator(`.s1-stage [data-tier="${tier}"]`).click();
        await page.waitForSelector('.s1-tiles, .s1-legacy-kitchen', { timeout: 15000 });
        await sleepMs(900);
        record.orders = { ...(record.orders ?? {}), [file]: JSON.parse(await page.evaluate(() => window.__S1_PREVIEW__?.state?.() ?? '{}')) };
        await step(file, '.s1-stage');
        if (tier === 2) {
          await wholeOrder();
          await page.getByRole('button', { name: /算一算账/ }).click();
          record.orders = { ...(record.orders ?? {}), tier2Question: (await page.locator('.math-eq').innerText()).trim() };
          await step('09-tier2-cashier', '.cashier');
          await H.answerCashier(page);
          await page.waitForSelector('.s1-preview-only', { timeout: 15000 });
        }
      }
    }
    if (states.includes('tabs')) {
      await page.locator('[data-s1-tab="free"]').click();
      await step('11-free', '.s1-recipe');
      await page.locator('.s1-recipe', { hasText: '草莓蛋糕' }).click();
      await step('11b-free-cake', '.s1-tiles');
      await page.locator('[data-s1-tab="shop"]').click();
      await step('12-shop', '.room-canvas');
    }
    record.firstScreen.final = await check();
  } finally {
    record.issues = issues;
    await context.close();
  }
  return record;
}

// ───────────────────── 左右并排的对照图 ─────────────────────

/** 把原版和 S1 同一个视口、同一步的首屏图左右拼起来（上面一行小字说明） */
async function makeSheets({ out, views, states }) {
  const root = path.resolve(GAME, arg('root', path.join(GAME, '.cache', 's1-review')));
  const originalRoot = path.join(root, 'original');
  const s1Root = path.join(root, 's1');
  const names = {
    '01-order': '刚进店：听客人点单',
    '02-added': '拿好盘子、加了几样材料',
    '03-stirred': '搅拌均匀以后',
    '04-baked': '烤好以后：加装饰',
    '05-decorated': '加了一点装饰',
    '05b-ready': '客人要的装饰都加好了',
    '06-choose': '都做好了：端给客人，还是算账',
    '07-cashier': '收银台（R1-A 先挂原版）',
    '08-done': '上菜成功',
    '09-tier2-order': '二星双份订单',
    '09-tier2-cashier': '二星订单的收银台',
    '10-tier3-order': '三星派对大订单',
    '11-free': '自由厨房：选配方',
    '12-shop': '店铺布置（原版房间编辑器）',
  };
  const labels = { story: '新手故事的第一份甜品', walkin: '散客' };
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  const context = await browser.newContext({ viewport: { width: 1400, height: 900 }, deviceScaleFactor: 1 });
  const page = await context.newPage();
  const dir = path.join(root, 'compare');
  fs.mkdirSync(dir, { recursive: true });
  let made = 0;
  try {
    for (const view of views) {
      const v = VIEWS[view];
      for (const [scenario, label] of Object.entries(labels)) {
        for (const [file, title] of Object.entries(names)) {
          if (states && !states.includes(file)) continue;
          const a = path.join(originalRoot, view, scenario, `${file}.png`);
          const b = path.join(s1Root, view, scenario, `${file}.png`);
          if (!fs.existsSync(a) || !fs.existsSync(b)) continue;
          const rel = (p) => `file:///${p.replace(/\\/g, '/')}`;
          // 两边都是首屏图，一样大。手机那种竖图太长的话缩到 760 高
          const scale = Math.min(1, 760 / v.height);
          const w = Math.round(v.width * scale);
          const h = Math.round(v.height * scale);
          const html = `<!doctype html><meta charset="utf-8"><style>
            body{margin:0;padding:18px 20px 20px;background:#FFF7EC;font:15px/1.4 "Microsoft YaHei",system-ui,sans-serif;color:#5D4037}
            h1{font-size:17px;margin:0 0 12px}
            .pair{display:flex;gap:18px;align-items:flex-start}
            figure{margin:0}
            figcaption{font-weight:800;margin-bottom:6px}
            figcaption span{font-weight:600;color:#8D6E63}
            img{display:block;width:${w}px;height:${h}px;border-radius:12px;border:2px solid #EBBE8E;box-sizing:border-box}
          </style>
          <h1>${title} · ${({ desktop: '桌面 1280×800', phone: '手机 390×844', small: '小屏 360×740', tablet: '平板竖屏 768×1024', 'tablet-landscape': '平板横屏 1024×768' })[view]}${scale < 1 ? `（缩小到 ${Math.round(scale * 100)}%）` : ''} · ${label} · 同一份订单、同一步操作</h1>
          <div class="pair">
            <figure><figcaption>原版 <span>main @ 406c019</span></figcaption><img src="${rel(a)}"></figure>
            <figure><figcaption>S1 重制 <span>R1-A 画面小样（未确认）</span></figcaption><img src="${rel(b)}"></figure>
          </div>`;
          const htmlPath = path.join(dir, `${view}-${scenario}-${file}.html`);
          fs.writeFileSync(htmlPath, html, 'utf8');
          await page.goto(`file:///${htmlPath.replace(/\\/g, '/')}`);
          await page.waitForFunction(() => [...document.images].every((i) => i.complete && i.naturalWidth > 0));
          await page.screenshot({ path: htmlPath.replace(/\.html$/, '.png'), fullPage: true });
          fs.unlinkSync(htmlPath);
          made++;
        }
      }
    }
  } finally {
    await browser.close();
  }
  console.log(`对照图 ${made} 张 → ${dir}`);
}

async function findSeeds(browser, port, { scenario, from, count, npc }) {
  for (let s = from; s < from + count; s++) {
    const context = await browser.newContext({ viewport: VIEWS.desktop, locale: 'zh-CN' });
    const page = await context.newPage();
    await page.addInitScript(seedScript, { seed: s });
    try {
      await page.goto(`http://127.0.0.1:${port}/xiaowang/`);
      await page.locator('.profiles').waitFor({ timeout: 20000 });
      await H.createCharacter(page, { nickname: '测试莓' });
      if (scenario === 'story') await H.playIntroStory(page, 'cook');
      else {
        await H.dismissGuide(page);
        await H.gotoScene(page, 'bakery');
      }
      await page.waitForSelector('.kitchen', { timeout: 15000 });
      const order = await readOrder(page);
      const cake = order.items.length === 1 && order.items[0].recipe === 'cake' && order.items[0].qty === 1;
      const who = !npc || order.npc === npc;
      console.log(`seed ${s}: ${order.npcName} · ${order.text}`);
      if (cake && who) {
        console.log(`FOUND seed=${s}`);
        return s;
      }
    } catch (e) {
      console.log(`seed ${s}: 失败 ${e.message.split('\n')[0]}`);
    } finally {
      await context.close();
    }
  }
  return null;
}

async function main() {
  const mode = argv[0] ?? 'original';
  const seedStory = Number(arg('seed-story', '18'));
  const seedWalkin = Number(arg('seed-walkin', '5'));
  // 产物都在 --root 下面：original/（原版）、s1/（S1 预览）、compare/（左右并排的对照图）
  const root = path.resolve(GAME, arg('root', path.join(GAME, '.cache', 's1-review')));
  const out = mode === 's1' ? path.join(root, 's1') : path.join(root, 'original');
  const dist = path.resolve(GAME, arg('dist', '.cache/s1-baseline-dist'));
  const port = Number(arg('port', '4191'));
  const views = (arg('views', mode === 'sheets' ? Object.keys(VIEWS).join(',') : 'desktop') ?? '').split(',').map((s) => s.trim()).filter(Boolean);
  const only = arg('states', '');
  const records = [];
  if (mode === 'sheets') {
    await makeSheets({ out: root, views, states: only ? only.split(',') : null });
    return;
  }
  let server = null;
  let dev = null;
  if (mode === 'original') {
    if (!fs.existsSync(path.join(dist, 'index.html'))) throw new Error(`找不到原版的构建：${dist}（先在没有改动的时候 npm run build，再把 dist 复制到那里）`);
    server = spawn(process.execPath, [path.join(GAME, 'tests', 'e2e', 'static-server.mjs'), String(port), dist, path.resolve(GAME, '..')], { stdio: 'ignore' });
    await sleep(600);
  }
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  try {
    if (mode === 's1') {
      const url = arg('url', 'http://127.0.0.1:4192/preview/');
      dev = await ensureDevServer(url);
      const fixtures = JSON.parse(fs.readFileSync(arg('fixtures', path.join(root, 'original', 'fixtures.json')), 'utf8'));
      // 先空跑一页：开发服务器在文件刚改过之后的第一次加载会自己重载一次（正在取的模块会被中断），不算预览页的问题
      {
        const warm = await browser.newContext({ viewport: VIEWS.desktop, locale: 'zh-CN' });
        const page = await warm.newPage();
        await page.goto(`${url}?bare=1`);
        await previewReady(page).catch(() => null);
        await warm.close();
      }
      for (const view of views) {
        const v = VIEWS[view];
        if (!v) throw new Error(`不认识的视口：${view}`);
        // story / walkin 和原版那边的两轮一一对应；birthday 是拼出来的「客人指定顶料」的订单，只有 S1 这边有
        for (const [scenario, states] of [
          ['story', only ? only.split(',') : STORY_STATES],
          ['walkin', only ? only.split(',') : WALKIN_STATES],
          ['birthday', only ? only.split(',') : BIRTHDAY_STATES],
        ]) {
          const context = await browser.newContext({ viewport: { width: v.width, height: v.height }, deviceScaleFactor: 1, isMobile: !!v.mobile, hasTouch: !!v.mobile, locale: 'zh-CN' });
          const record = await runPreview(context, { url, scenario, view, out, states, fixtures });
          records.push(record);
          const fs0 = record.firstScreen.atOrder;
          const heights = Object.values(record.pageHeights);
          const range = heights.length ? (Math.min(...heights) === Math.max(...heights) ? `${heights[0]}px` : `${Math.min(...heights)}–${Math.max(...heights)}px`) : '?';
          console.log(`${view} / ${scenario}: ${record.steps.length} 张；各步页面高 ${range}（视口 ${v.height}）；首屏放得下=${fs0?.fits}；小于 48 的可点目标 ${record.checks.smallTargets.length} 个；横向滚动=${record.checks.horizontalScroll}；问题 ${record.issues.length} 条`);
        }
      }
      fs.mkdirSync(out, { recursive: true });
      fs.writeFileSync(path.join(out, 'records.json'), JSON.stringify({ capturedAt: new Date().toISOString(), source: 'S1 bakery preview (R1-A)', records }, null, 1) + '\n', 'utf8');
      return;
    }
    if (argv.includes('--find')) {
      const found = await findSeeds(browser, port, { scenario: arg('scenario', 'story'), from: Number(arg('from', '1')), count: Number(arg('count', '30')), npc: arg('npc', '') });
      console.log(found ? `用 --seed-${arg('scenario', 'story')}=${found}` : '没有找到');
      return;
    }
    for (const view of views) {
      const v = VIEWS[view];
      if (!v) throw new Error(`不认识的视口：${view}`);
      for (const [scenario, seed] of [
        ['story', seedStory],
        ['walkin', seedWalkin],
      ]) {
        const states = only ? only.split(',') : scenario === 'story' ? STORY_STATES : WALKIN_STATES;
        const context = await browser.newContext({ viewport: { width: v.width, height: v.height }, deviceScaleFactor: 1, isMobile: !!v.mobile, hasTouch: !!v.mobile, locale: 'zh-CN' });
        const record = await runScenario(context, { scenario, seed, view, out, states, port });
        records.push(record);
        console.log(`${view} / ${scenario}: ${record.steps.length} 张；${record.orders.first?.npcName}「${record.orders.first?.text}」；页面高 ${record.firstScreen.atOrder?.pageHeight}px；问题 ${record.issues.length} 条`);
      }
    }
    // 示例订单：取桌面那一轮记下来的
    const story = records.find((r) => r.view === views[0] && r.scenario === 'story');
    const walkin = records.find((r) => r.view === views[0] && r.scenario === 'walkin');
    const fixtures = { source: `原版 game @ 406c019（main 的基线构建）；scripts/s1-capture.mjs original，story 种子 ${seedStory}、walkin 种子 ${seedWalkin}`, capturedAt: new Date().toISOString(), orders: {} };
    if (story?.orders.first) fixtures.orders.story = toOrder({ ...story.orders.first, mathTemplate: templateOf(story.orders.cashierQuestion) }, { key: 'story', title: '新手故事 · 第一份甜品', seed: seedStory, scenario: 'story' });
    if (walkin?.orders.first) fixtures.orders.tier1 = toOrder(walkin.orders.first, { key: 'tier1', title: '散客 · 一星', seed: seedWalkin, scenario: 'walkin' });
    if (walkin?.orders['09-tier2-order']) fixtures.orders.tier2 = toOrder(walkin.orders['09-tier2-order'], { key: 'tier2', title: '散客 · 二星双份', seed: seedWalkin, scenario: 'walkin' });
    if (walkin?.orders['10-tier3-order']) fixtures.orders.tier3 = toOrder(walkin.orders['10-tier3-order'], { key: 'tier3', title: '散客 · 三星派对', seed: seedWalkin, scenario: 'walkin' });
    fs.mkdirSync(out, { recursive: true });
    fs.writeFileSync(path.join(out, 'fixtures.json'), JSON.stringify(fixtures, null, 1) + '\n', 'utf8');
    fs.writeFileSync(path.join(out, 'records.json'), JSON.stringify({ capturedAt: new Date().toISOString(), source: 'original game @ baseline build (main 406c019)', records }, null, 1) + '\n', 'utf8');
    console.log(`示例订单 ${Object.keys(fixtures.orders).join('、')} → ${path.join(out, 'fixtures.json')}`);
    if (!argv.includes('--no-sync')) {
      const target = path.join(GAME, 'src', 'preview', 'fixtures.json');
      fs.copyFileSync(path.join(out, 'fixtures.json'), target);
      console.log(`已抄进预览页读的那一份 → ${path.relative(GAME, target)}`);
    }
  } finally {
    await browser.close();
    server?.kill();
    // 自己起的开发服务器拍完就关；借用人家的那一个不动
    dev?.kill();
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((e) => {
    console.error(e?.stack || e);
    process.exit(1);
  });
}
