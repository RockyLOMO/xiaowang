#!/usr/bin/env node
// 资源覆盖表：以 recipes.json / npcs.json 为准，逐个列出 S1（精致柔和绘本）有没有画、没有的走什么兜底。
//
//   npm run s1:coverage                 打印 Markdown 表格
//   npm run s1:coverage -- --out=<文件>  另存一份（docs/15 … 里引用的就是它）
//
// 不手写食谱、顶料和居民：全部从 game-s1/ 的真实内容（public/content/recipes.json、npcs.json）里读，和 art-src/s1/build.mjs 生成的清单（src/renderers/s1/s1-assets.json）对照。
// 单测（tests/unit/s1.test.ts）用同样的规则守住「有图的都对得上、没图的都有兜底」；这里只是把它印出来给人看。
import fs from 'node:fs';
import path from 'node:path';

const read = (file) => JSON.parse(fs.readFileSync(new URL(`../${file}`, import.meta.url), 'utf8'));
const recipes = read('public/content/recipes.json');
const npcs = read('public/content/npcs.json');
const s1 = read('src/renderers/s1/s1-assets.json');

const has = (id) => s1.assets.some((a) => a.id === id);
const yes = '✅ 有';
const cell = (ok, note = '') => (ok ? `${yes}${note ? `<br><span style="font-size:12px">${note}</span>` : ''}` : '—');
const out = process.argv.find((a) => a.startsWith('--out='))?.slice(6) ?? '';
const lines = [];
const p = (text = '') => lines.push(text);

const fallbackKitchen = '原版厨房（Kitchen）原样挂在柜身里；成品用原版 renderFoodSVG';
p('<!-- 由 scripts/s1-coverage.mjs 生成，不要手改：npm run s1:coverage -- --out=<这个文件> -->');
p(`<!-- 依据 recipes.json / npcs.json（版本 ${recipes.version ?? '?'}）和 src/renderers/s1/s1-assets.json（${s1.assets.length} 个素材，${s1.assets.reduce((n, a) => n + a.bytes, 0)} 字节） -->`);
p();
p('## 食材（recipes.json 的 ingredients）');
p();
p('| ID | 中文名 | S1 食材图 | 用在哪些食谱里 |');
p('| --- | --- | --- | --- |');
const usedIn = (id) => recipes.recipes.filter((r) => r.ingredients.some((i) => i.id === id)).map((r) => r.name).join('、');
for (const i of recipes.ingredients) p(`| \`${i.id}\` | ${i.zh} | ${cell(has(`s1.ing.${i.id}`))} | ${usedIn(i.id) || '（只作装饰）'} |`);
p();
p('## 顶料（recipes.json 的 toppings）');
p();
p('| ID | 中文名 | S1 顶料图 | 在 S1 蛋糕上的合成位置 |');
p('| --- | --- | --- | --- |');
const cake = s1.recipes.cake;
for (const t of recipes.toppings) {
  const ing = recipes.ingredients.find((i) => i.id === t);
  p(`| \`${t}\` | ${ing?.zh ?? t} | ${cell(has(`s1.top.${t}`))} | ${cake?.toppings?.[t] ? '有（按加的先后排 8 个位置）' : '—'} |`);
}
p();
p('## 食谱（recipes.json 的 recipes）');
p();
p('| ID | 中文名 | 容器 | 工序 | S1 合成图层 | 做这一份时的画面 |');
p('| --- | --- | --- | --- | --- | --- |');
const dish = [];
for (const r of recipes.recipes) {
  const art = s1.recipes[r.id];
  const stages = art ? [`面糊 \`${art.stages.batter}\``, `蛋糕胚 \`${art.stages.base}\``, `顶料 ${Object.keys(art.toppings).length} 种`] : [];
  dish.push({ id: r.id, name: r.name, vessel: r.vessel, process: r.process, s1: !!art });
  p(`| \`${r.id}\` | ${r.name} | ${r.vessel} | ${r.process.join(' → ')} | ${art ? stages.join('<br>') : '—（缺：基底 / 面糊 / 顶料位置）'} | ${art ? '**S1 厨房画面**' : `原版兜底：${fallbackKitchen}`} |`);
}
p();
p('## 容器、工具（按 recipes.json 里实际用到的）');
p();
p('| 类别 | 用到的地方 | S1 图 |');
p('| --- | --- | --- |');
const vessels = [...new Set(recipes.recipes.map((r) => r.vessel))];
for (const v of vessels) {
  const layers = s1.vessels[v] ?? [];
  const used = recipes.recipes.filter((r) => r.vessel === v).map((r) => r.name).join('、');
  const composed = Object.values(s1.recipes).some((a) => JSON.stringify(a.vessel) === JSON.stringify(layers));
  p(`| 容器 \`${v}\` | ${used} | ${cell(layers.length > 0 && layers.every(has), layers.map((l) => `\`${l}\``).join('<br>'))}${composed ? '' : '<br><span style="font-size:12px">⚠ 只有容器图层，没有这种容器的甜品合成 → 走原版</span>'} |`);
}
const PROCESS = { stir: ['s1.kitchen.tool.spoon'], bake: ['s1.kitchen.tool.oven', 's1.kitchen.tool.oven-hot', 's1.kitchen.tool.oven-done'] };
for (const step of [...new Set(recipes.recipes.flatMap((r) => r.process))]) {
  const used = recipes.recipes.filter((r) => r.process.includes(step)).map((r) => r.name).join('、');
  p(`| 工序 \`${step}\` | ${used} | ${cell((PROCESS[step] ?? []).every(has), (PROCESS[step] ?? []).map((l) => `\`${l}\``).join('<br>'))} |`);
}
p();
p('## 居民（npcs.json）');
p();
p('| ID | 名字 | 物种 | S1 角色 | 没有时的兜底 |');
p('| --- | --- | --- | --- | --- |');
const chars = [];
for (const n of npcs.npcs) {
  const who = s1.characters.species?.[n.species];
  const ids = who ? s1.characters.ids[who] : [];
  const ok = ids.length > 0 && ids.every(has);
  chars.push({ id: n.id, species: n.species, s1: ok });
  p(`| \`${n.id}\` | ${n.name} | \`${n.species}\` | ${who ? cell(ok, `${who}：身体 + 耳朵 / 脸 / 胳膊 × ${s1.characters.expressions.length} 种表情（${ids.length} 张）`) : '—'} | ${ok ? '' : '原版头像（renderers/npcs.ts）放在顾客的位置'} |`);
}
p();
p('## 场景与界面');
p();
p('| 部分 | S1 图 |');
p('| --- | --- |');
const SCENE = [
  ['墙纸、护墙板、腰线', ['s1.tile.wall', 's1.tile.beadboard', 's1.tile.rail']],
  ['台面板、垂幔、柜身面板、格子（食材格 / 托盘）', ['s1.tile.counter', 's1.tile.valance', 's1.tile.panel', 's1.tile.pit']],
  ['橱窗、置物架', ['s1.decor.window', 's1.decor.shelf']],
  ['界面小图：声音、拿回、勾、星星、爱心', ['s1.ui.sound', 's1.ui.undo', 's1.ui.check', 's1.ui.star', 's1.ui.heart']],
];
for (const [name, ids] of SCENE) p(`| ${name} | ${cell(ids.every(has), ids.map((l) => `\`${l}\``).join('<br>'))} |`);
p();
p('## 没有画、走原版的部分（R1-A 的范围外，按计划在后面的轮次里做）');
p();
p('| 部分 | 现在怎么做 | 计划在哪一轮 |');
p('| --- | --- | --- |');
p(`| ${dish.filter((d) => !d.s1).length} / ${dish.length} 种食谱的 S1 合成（${dish.filter((d) => !d.s1).map((d) => d.name).join('、')}） | ${fallbackKitchen} | V1 确认后按覆盖表补 |`);
p(`| ${chars.filter((c) => !c.s1).length} / ${chars.length} 位居民的 S1 角色（${npcs.npcs.filter((n) => !s1.characters.species?.[n.species]).map((n) => n.name).join('、')}） | 原版头像 | V1 确认后逐个补（不改名字、性格、故事、物种） |`);
p('| 收银台（趣味小收银） | 原版 Cashier 挂在 S1 的柜身里 | R1-C |');
p('| 店铺布置（房间编辑器） | 原版 RoomEditor 原样挂进来 | 不在 R1 范围（R1 只做甜品店营业画面） |');
p('| 顶栏、页签以外的全局外壳（向导、弹窗、设置） | 原版 | 不在 R1 范围 |');
p('| 照片、图鉴、任务卡里的甜品小图 | 原版 renderFoodSVG | 随 R1-B 逐处替换（只替换画面，顶料必须和实际制作一致） |');
p('| 把食材拖进容器 | 只做点选 | R1-D（可选增强，点选始终保留） |');
p();
p(`合计：S1 素材 ${s1.assets.length} 个，${(s1.assets.reduce((n, a) => n + a.bytes, 0) / 1024).toFixed(0)} KB；食材 ${recipes.ingredients.filter((i) => has(`s1.ing.${i.id}`)).length} / ${recipes.ingredients.length}，顶料 ${recipes.toppings.filter((t) => has(`s1.top.${t}`)).length} / ${recipes.toppings.length}，食谱 ${dish.filter((d) => d.s1).length} / ${dish.length}，居民 ${chars.filter((c) => c.s1).length} / ${chars.length}。`);

const text = `${lines.join('\n')}\n`;
process.stdout.write(text);
if (out) {
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, text, 'utf8');
  console.log(`\n已存到 ${out}`);
}
