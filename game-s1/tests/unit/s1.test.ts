import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  BOARD_H,
  BUBBLE_GAP,
  CHAR_ASPECT,
  NARROW_CUSTOMER_SHARE,
  NARROW_MAX,
  SHELF_MIN_WALL,
  TILE,
  TOOLS_ON_COUNTER_MIN,
  TOOLS_W,
  WIDE_CUSTOMER_SHARE,
  bubbleBox,
  buntingFlags,
  customerHeight,
  customerLeft,
  fitsStage,
  isNarrow,
  overhang,
  shelfBox,
  tileOrder,
  tileWidth,
  tilesFit,
  toolsOnCounter,
  wallMinHeight,
  windowBox,
} from '../../src/scenes/bakeryS1/layout';
import { S1_LIST, s1RecipeArt, s1VesselLayers } from '../../src/renderers/s1/assets';
import { s1CharacterFor } from '../../src/renderers/s1/character';
import { renderFoodSVG } from '../../src/renderers/food';
import { fileExistsCaseSensitive, loadContent, PUBLIC } from '../helpers';

const content = loadContent();
const assets = S1_LIST.assets;
const byId = new Map(assets.map((a) => [a.id, a]));
/** 和素材清单（scripts/gen-manifest.mjs / core/content.ts 的 checkManifest）同一个 id 规则 */
const ASSET_ID = /^[a-z0-9]+(\.[a-z0-9_-]+)+$/;

/** 读 PNG 的文件头：第 16–23 字节是宽高 */
function pngOf(file: string) {
  const buf = readFileSync(`${PUBLIC}${file}`);
  expect(buf.subarray(1, 4).toString('latin1'), file).toBe('PNG');
  return { buf, width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
}

describe('S1 素材清单（R1 美术重制的图片）', () => {
  it('每个素材：文件真实存在（含大小写），像素尺寸是设计尺寸的 2 倍，哈希和字节数对得上，许可和来源写明了', () => {
    expect(assets.length).toBeGreaterThan(60);
    expect(new Set(assets.map((a) => a.id)).size, '素材 id 不能重复').toBe(assets.length);
    expect(S1_LIST.scale).toBe(2);
    for (const a of assets) {
      expect(a.id, a.id).toMatch(ASSET_ID);
      expect(fileExistsCaseSensitive(a.file), `${a.id} 的文件 ${a.file}`).toBe(true);
      const { buf, width, height } = pngOf(a.file);
      expect(width, `${a.id} 的像素宽`).toBe(a.width);
      expect(height, `${a.id} 的像素高`).toBe(a.height);
      expect([a.width, a.height], `${a.id} 应该是设计尺寸的 ${S1_LIST.scale} 倍`).toEqual(a.logical.map((n) => n * S1_LIST.scale));
      expect(createHash('sha256').update(buf).digest('hex'), `${a.id} 的 sha256`).toBe(a.sha256);
      expect(buf.length, `${a.id} 的字节数`).toBe(a.bytes);
      // 本项目原创、程序绘制的图：不是 AI 生成图，也不是第三方素材（docs/14 第 6.1 节）
      expect(a.license, a.id).toBe('original');
      expect(a.source, a.id).toBe('original-vector-program');
      expect(a.anchor.length, a.id).toBe(2);
      for (const n of a.anchor) expect(n, `${a.id} 的锚点`).toBeGreaterThanOrEqual(0);
      for (const n of a.anchor) expect(n, `${a.id} 的锚点`).toBeLessThanOrEqual(1);
    }
    expect(S1_LIST.license).toBe('original');
  });

  it('public/assets/manifest.json 里的 s1.* 条目和 S1 清单一一对应：只有一份权威清单，不各写一套', () => {
    const listed = content.manifest.assets.filter((a) => a.assetId.startsWith('s1.'));
    // 两边的排序不一样（manifest 按字母序），所以比的是排序后的名单
    expect(listed.map((a) => a.assetId).sort()).toEqual(assets.map((a) => a.id).sort());
    for (const entry of listed) {
      const a = byId.get(entry.assetId)!;
      expect(entry, entry.assetId).toMatchObject({
        type: 'image',
        status: 'ready',
        path: a.file,
        width: a.width,
        height: a.height,
        sha256: a.sha256,
        anchor: a.anchor.join(','),
        license: a.license,
        source: a.source,
      });
    }
    expect((content.manifest as { s1?: { count: number } }).s1?.count).toBe(assets.length);
    // 清单改了没有重新生成：上面那一条就会不对。这里是生成它的脚本和素材清单对得上
    const manifestText = readFileSync(`${PUBLIC}assets/manifest.json`, 'utf8');
    expect(manifestText).toContain(`"count": ${assets.length}`);
  });

  it('代码里写死的素材 id 都是清单里有的（写错了页面上会是一张空图）', () => {
    // 把 src/ 下所有 TS 源码里 s1.a.b.c 形式、写全了的 id 都找出来，每一个都要在清单里。
    // 只写到前两段的（s1.ing.${id}、s1.ui.${icon}）是拼出来的，上面别的用例已经按内容核对过。
    const files = (dir: string): string[] =>
      readdirSync(dir).flatMap((name) => (statSync(`${dir}/${name}`).isDirectory() ? files(`${dir}/${name}`) : name.endsWith('.ts') ? [`${dir}/${name}`] : []));
    const found = new Set<string>();
    for (const file of files(fileURLToPath(new URL('../../src/', import.meta.url)).replace(/[\\/]+$/, ''))) {
      for (const m of readFileSync(file, 'utf8').matchAll(/s1\.[a-z0-9_-]+(?:\.[a-z0-9_-]+)+/g)) found.add(m[0]);
    }
    expect(found.size, '源码里写死的 S1 素材 id 数量').toBeGreaterThan(12);
    for (const id of found) expect(byId.has(id), id).toBe(true);
    expect([...found]).toEqual(expect.arrayContaining(['s1.tile.wall', 's1.decor.window', 's1.kitchen.tool.oven-hot', 's1.ui.sound']));
  });
});

describe('S1 的资源覆盖：以 recipes.json / npcs.json 为准', () => {
  it('每样食材、每样顶料都有 S1 的图（名单从内容里读，不手抄）', () => {
    const { ingredients, toppings } = content.raw.recipes;
    expect(ingredients.length).toBeGreaterThanOrEqual(16);
    expect(toppings.length).toBeGreaterThanOrEqual(12);
    for (const ing of ingredients) expect(byId.has(`s1.ing.${ing.id}`), `食材 ${ing.id}`).toBe(true);
    for (const id of toppings) expect(byId.has(`s1.top.${id}`), `顶料 ${id}`).toBe(true);
    // 没有多出来的：清单里的食材 / 顶料图，内容里都得有对应的东西
    for (const a of assets) {
      const m = /^s1\.(ing|top)\.(.+)$/.exec(a.id);
      if (!m) continue;
      const known = m[1] === 'ing' ? ingredients.some((i) => i.id === m[2]) : toppings.includes(m[2]);
      expect(known, `${a.id} 在内容里没有对应的东西`).toBe(true);
    }
  });

  it('三种容器都有 S1 的图层，有 S1 图层的甜品用的正是它那种容器', () => {
    for (const vessel of ['plate', 'cup', 'glass'] as const) {
      const layers = s1VesselLayers(vessel);
      expect(layers.length, vessel).toBeGreaterThan(0);
      for (const id of layers) expect(byId.has(id), id).toBe(true);
      // 前层 / 后层成对：杯子和玻璃杯是后层 → 内容 → 前层
      if (vessel !== 'plate') expect(layers.some((id) => id.endsWith('-back')), vessel).toBe(true);
      if (vessel !== 'plate') expect(layers.some((id) => id.endsWith('-front')), vessel).toBe(true);
    }
    for (const [recipeId, art] of Object.entries(S1_LIST.recipes)) {
      const def = content.recipes.get(recipeId);
      expect(def, `清单里的甜品 ${recipeId} 在食谱表里`).toBeDefined();
      expect(art.vessel, recipeId).toEqual(s1VesselLayers(def!.vessel));
      for (const id of [art.stages.batter, art.stages.base]) expect(byId.has(id), id).toBe(true);
      // 每种顶料都能放上去（位置共用，显示比例各自定）
      for (const t of content.raw.recipes.toppings) expect(art.toppings[t]?.asset, `${recipeId} 上的 ${t}`).toBe(`s1.top.${t}`);
      expect(art.toppingSpots.length).toBeGreaterThanOrEqual(6);
      expect(art.pileSpots.length).toBeGreaterThanOrEqual(6);
    }
  });

  it('每种食谱要么有 S1 的图层，要么原版的成品图照常画得出来（不因为没画新图就少一种）', () => {
    const recipes = content.raw.recipes.recipes;
    expect(recipes.length).toBe(12);
    const withArt = recipes.filter((r) => s1RecipeArt(r.id));
    // R1-A 只画了草莓蛋糕这一种代表（docs/14 第 6.4 节）；确认后再按覆盖表补
    expect(withArt.map((r) => r.id)).toEqual(['cake']);
    for (const r of recipes) {
      if (s1RecipeArt(r.id)) continue;
      const svg = renderFoodSVG(content.recipes.get(r.id)!, ['strawberry', 'candle'], 64);
      expect(svg.startsWith('<svg'), r.id).toBe(true);
      expect(svg).toContain('</svg>');
    }
  });

  it('居民按物种对应 S1 的角色：兔兔、小熊三个表情的图层齐全；别的物种走原版头像，不硬改成兔兔', () => {
    const { species, ids, expressions } = S1_LIST.characters;
    expect(Object.values(species).sort()).toEqual(['bear', 'bunny']);
    expect([...expressions].sort()).toEqual(['confused', 'expectant', 'happy']);
    for (const [animal, who] of Object.entries(species)) {
      expect(s1CharacterFor(animal), animal).toBe(who);
      for (const mood of expressions) for (const layer of ['ears', 'face', 'arms']) expect(byId.has(`s1.char.${who}.${layer}.${mood}`), `${who} ${layer}.${mood}`).toBe(true);
      expect(byId.has(`s1.char.${who}.body`), `${who} body`).toBe(true);
      // 清单里登记的 id 和实际画出来的一致
      expect(new Set(ids[who]).size, `${who} 的图层（身体 + 耳朵 / 脸 / 胳膊 × 3 种表情）`).toBe(10);
      for (const id of ids[who]) expect(byId.has(id), id).toBe(true);
    }
    // 游戏里的居民：guide 米米兔是 rabbit，蜂蜜小熊是 bear → 有 S1 角色；别的都是原版头像
    const covered = content.raw.npcs.npcs.filter((n) => s1CharacterFor(n.species)).map((n) => n.id);
    expect(covered).toContain(content.guide().id);
    expect(covered.length).toBe(2);
    for (const name of ['fox', 'kitty', 'sheep', 'princess']) expect(s1CharacterFor(name), name).toBeUndefined();
    expect(s1CharacterFor('unknown-species')).toBeUndefined();
  });
});

describe('S1 甜品店的版式（layout.ts，纯函数）', () => {
  // 真机和常见窗口的大致范围：小屏手机 320/360、手机 390/414、大手机 480、小平板 600、平板竖屏 720–820、横屏 1024（舞台 990 多）、桌面 1152–1600
  const WIDTHS = [320, 360, 390, 414, 480, 600, 719, 720, 748, 820, 940, 959, 960, 984, 1152, 1280, 1600];
  const WALLS = [160, 200, 260, 322, 400, 520, 700];

  it('窄屏的分界：宽度到 719 为止是窄屏（手机竖屏）', () => {
    expect(isNarrow(NARROW_MAX)).toBe(true);
    expect(isNarrow(NARROW_MAX + 1)).toBe(false);
    for (const w of WIDTHS) expect(isNarrow(w)).toBe(w <= 719);
  });

  it('勺子和烤箱在台面上还是在柜身里：舞台 960 宽起在台面上（1024 宽的平板横屏去掉外框是 990 多，算这一档）', () => {
    expect(toolsOnCounter(TOOLS_ON_COUNTER_MIN - 1)).toBe(false);
    expect(toolsOnCounter(TOOLS_ON_COUNTER_MIN)).toBe(true);
    expect(TOOLS_ON_COUNTER_MIN).toBe(960);
    // 气泡让开的宽度不小于工具实际的宽度（勺子 118 + 间隔 8 + 烤箱 118）
    expect(TOOLS_W).toBeGreaterThanOrEqual(118 + 8 + 118);
  });

  it('顾客跟着墙的高度长，但不越过按宽度算的上限：手机和中等宽度不超过 45%，桌面不超过 30%（给订单气泡留地方）', () => {
    for (const width of WIDTHS) {
      const narrow = isNarrow(width);
      // 台面上有工具的宽屏顾客占得更窄；窄屏和中等宽度（工具在柜身里）可以占到 45%
      const share = narrow || width < TOOLS_ON_COUNTER_MIN ? NARROW_CUSTOMER_SHARE : WIDE_CUSTOMER_SHARE;
      for (const wallH of WALLS) {
        const h = customerHeight(wallH, narrow, width);
        expect(h, `${width}×${wallH}`).toBeGreaterThanOrEqual(narrow ? 150 : 240);
        expect(h, `${width}×${wallH}`).toBeLessThanOrEqual(narrow ? 440 : 760);
        expect(Math.round(h * CHAR_ASPECT), `${width}×${wallH} 的顾客宽度`).toBeLessThanOrEqual(share * width + 1);
      }
      // 墙越高顾客越大（到上限为止）
      const small = customerHeight(220, narrow, width);
      const big = customerHeight(700, narrow, width);
      expect(big, `${width}`).toBeGreaterThanOrEqual(small);
    }
    // 不给宽度（单测、老调用）：只按高度算
    expect(customerHeight(322, false)).toBe(Math.round((322 - 48) / (585 / 600 - 0.26 - 9 / 600)));
  });

  it('订单气泡：永远从顾客头的外沿开始，不压脸；在舞台里放得下；台面上有工具的时候不伸到工具上头', () => {
    for (const width of WIDTHS) {
      const narrow = isNarrow(width);
      for (const wallH of WALLS) {
        const custH = customerHeight(wallH, narrow, width);
        const custX = customerLeft(width, custH, narrow);
        const bubble = bubbleBox(width, custX, custH, narrow);
        expect(bubble.left, `${width}×${wallH}`).toBeGreaterThanOrEqual(custX + custH * CHAR_ASPECT * BUBBLE_GAP - 1);
        expect(bubble.maxWidth, `${width}×${wallH}`).toBeGreaterThanOrEqual(narrow ? 140 : 200);
        expect(custX, `${width} 顾客不出左边界`).toBeGreaterThanOrEqual(0);
        // 气泡的右边不出舞台；台面右端站着工具的宽度，也不伸到工具上头
        const reserve = toolsOnCounter(width) ? TOOLS_W : 0;
        expect(bubble.left + bubble.maxWidth, `${width}×${wallH} 气泡的右边`).toBeLessThanOrEqual(width - 12 - reserve);
        expect(toolsOnCounter(width), `${width}`).toBe(width >= TOOLS_ON_COUNTER_MIN);
      }
    }
    // 桌面 1280 宽（舞台 1152）、墙 322 高：和实际截图里量到的一样（气泡最宽到工具前面：1152 − 367 − 12 − 250）
    const custH = customerHeight(322, false, 1152);
    expect([customerLeft(1152, custH, false), custH, bubbleBox(1152, 138, custH, false)]).toEqual([138, 391, { left: 367, top: 44, maxWidth: 523 }]);
  });

  it('橱窗、置物架不压住顾客的脸，也不被台面上的东西挡住；墙太矮的时候不摆', () => {
    for (const width of WIDTHS) {
      const narrow = isNarrow(width);
      for (const wallH of WALLS) {
        const custH = customerHeight(wallH, narrow, width);
        const custX = customerLeft(width, custH, narrow);
        const win = windowBox(width, custX, custH, wallH, narrow);
        if (win) {
          if (narrow) {
            // 窄屏的橱窗挂在顾客身后：右边藏在顾客的脑袋后面，伸出左边界的不超过一半
            expect(win.left + win.width, `${width}×${wallH}`).toBeLessThanOrEqual(custX + custH * CHAR_ASPECT * 0.5 + 1);
            expect(win.left, `${width}×${wallH}`).toBeGreaterThanOrEqual(-win.width / 2);
          } else {
            expect(win.left, `${width}×${wallH}`).toBeGreaterThanOrEqual(0);
            // 顾客站在橱窗前面，最多挡住它右边四分之一
            expect(win.left + win.width, `${width}×${wallH}`).toBeLessThanOrEqual(custX + custH * CHAR_ASPECT * 0.25 + 1);
          }
          // 下沿：窄屏一直落到柜台线（它在顾客身后，是背景）；宽屏要让开台面上的东西
          expect(win.top + win.height, `${width}×${wallH} 橱窗的下沿`).toBeLessThanOrEqual(narrow ? wallH + 1 : wallH - overhang(false) + 1);
          expect(win.top, `${width}×${wallH} 橱窗在吊旗下面`).toBeGreaterThanOrEqual(40);
        } else if (!narrow) expect(wallH, `${width}×${wallH} 这种情况不摆橱窗，只可能是墙太矮`).toBeLessThan(282);
        if (!narrow && wallH >= 300) expect(win, `${width}×${wallH} 墙够高就有橱窗`).not.toBeNull();
        const shelf = shelfBox(width, wallH, narrow);
        if (shelf) {
          expect(toolsOnCounter(width), `${width} 台面上有工具才放置物架`).toBe(true);
          expect(wallH, `${width}×${wallH}`).toBeGreaterThanOrEqual(SHELF_MIN_WALL);
          expect(shelf.left, `${width}×${wallH}`).toBeGreaterThanOrEqual(width - 12 - TOOLS_W + 1);
          expect(shelf.left + shelf.width, `${width}×${wallH}`).toBeLessThanOrEqual(width);
          expect(shelf.top + shelf.height, `${width}×${wallH} 置物架的下沿`).toBeLessThanOrEqual(wallH - overhang(false) + 1);
        }
      }
    }
    // 墙够高够宽的时候一定有橱窗和置物架（桌面截图里都有）
    expect(windowBox(1152, 138, customerHeight(322, false, 1152), 322, false)).not.toBeNull();
    expect(shelfBox(1152, 322, false)).not.toBeNull();
    expect(shelfBox(1152, SHELF_MIN_WALL - 1, false), '墙矮 1 像素就放不下置物架').toBeNull();
    expect(shelfBox(1152, SHELF_MIN_WALL, false)).not.toBeNull();
    // 置物架的下沿在台面上的工具头顶上面：工具连名字牌一共 123 高（图 97 + 名字牌 24 + 空隙 2），整个站在台面板上，不伸到置物架里
    const shelf = shelfBox(1152, 400, false)!;
    expect(shelf.top + shelf.height).toBeLessThanOrEqual(400 - (97 + 24 + 2));
    // 差 1 像素不到 960：工具在柜身里，台面右端空着，也不放置物架
    expect(shelfBox(959, 400, false), '台面上没有工具就不放置物架').toBeNull();
    expect(shelfBox(960, 400, false)).not.toBeNull();
    // 平板竖屏（舞台 728 宽、墙 450 高）：顾客可以长到 45% 宽，气泡在它右边还有三百多像素
    const tall = customerHeight(450, false, 728);
    expect(Math.round(tall * CHAR_ASPECT)).toBe(328);
    expect(bubbleBox(728, customerLeft(728, tall, false), tall, false).maxWidth).toBe(367);
  });

  it('食材格：窄屏固定 72 宽（配方要用的最多 4 样在一排里都看得见）；宽屏排得下就正好排满一排，排不下就 84 宽横向滚动', () => {
    // 桌面 1280（舞台 1152，食材托盘去掉边框和内边距里面 1108 宽）：16 样食材正好一排，不用滚动
    // （隔 6 排不下：1108 之外每格只有 63.6；排满一排时隔 4，每格 65）
    expect(tilesFit(1108, 16, false)).toBe(true);
    expect(tileWidth(1108, 16, false)).toBe(65);
    expect(65 * 16 + TILE.fitGap * 15).toBeLessThanOrEqual(1108);
    expect(65 * 16 + TILE.gap * 15).toBeGreaterThan(1108);
    // 顶料只有 12 样：最宽 84，也放得下
    expect(tileWidth(1108, 12, false)).toBe(84);
    expect(TILE.max * 12 + TILE.fitGap * 11).toBeLessThanOrEqual(1108);
    // 平板横屏（舞台 990 多，还要去掉翻页按钮）、平板竖屏（700）：排不下 → 84 宽，横向滚动
    expect(tilesFit(900, 16, false)).toBe(false);
    expect(tileWidth(900, 16, false)).toBe(84);
    expect(tileWidth(700, 12, false)).toBe(84);
    // 刚好排得下 / 差 1 像素排不下；往下取整，算出来带小数也一定排得下
    const just = TILE.min * 16 + TILE.fitGap * 15;
    expect(tileWidth(just, 16, false)).toBe(64);
    expect(tileWidth(just - 1, 16, false)).toBe(84);
    expect(tileWidth(just + 0.6, 16, false)).toBe(64);
    // 排得下的时候，这一排的总宽永远不超过托盘
    for (let count = 1; count <= 20; count++) {
      for (const row of [just, 700, 900, 1108, 1500]) {
        const tile = tileWidth(row, count, false);
        if (tilesFit(row, count, false)) expect(tile * count + TILE.fitGap * (count - 1), `${row} / ${count}`).toBeLessThanOrEqual(row);
        else expect(tile, `${row} / ${count}`).toBe(TILE.max);
      }
    }
    // 窄屏永远是滚动的一排，格子不缩小；没有格子的时候不算「排得下」
    expect(tileWidth(352, 16, true)).toBe(72);
    expect(tilesFit(1108, 16, true)).toBe(false);
    expect(tilesFit(1108, 0, false)).toBe(false);
    expect(tileWidth(0, 0, false)).toBe(84);
    // 配方里最多用 4 样（recipes.json）：小屏手机 360 宽（托盘里面 322）一排里 4 格都看得见
    const most = Math.max(...[...content.recipes.values()].map((r) => r.ingredients.length));
    expect(most).toBe(4);
    expect(TILE.narrow * most + TILE.gap * (most - 1)).toBeLessThanOrEqual(322);
  });

  it('墙至少要多高、一屏放不放得下：两句话说的是同一件事', () => {
    for (const narrow of [false, true]) {
      for (const bubbleH of [0, 80, 132, 190, 260]) {
        const min = wallMinHeight(bubbleH, narrow);
        expect(min).toBe(40 + 4 + bubbleH + overhang(narrow) + 6);
        for (const benchH of [200, 260, 310]) {
          const stageH = min + BOARD_H + benchH;
          expect(fitsStage(stageH, bubbleH, benchH, narrow), '刚好放得下').toBe(true);
          expect(fitsStage(stageH - 1, bubbleH, benchH, narrow), '差 1 像素就放不下').toBe(false);
          expect(fitsStage(stageH + 40, bubbleH, benchH, narrow)).toBe(true);
        }
      }
      expect(wallMinHeight(0, narrow)).toBeLessThan(wallMinHeight(100, narrow));
    }
    // 手机 390×844 的实际情况：气泡 185 高 → 墙至少 295
    expect(wallMinHeight(185, true)).toBe(295);
    // 同样高的气泡：平板竖屏（工具不在台面上）95，桌面（台面上有工具）100
    expect(wallMinHeight(185, false, 728)).toBe(330);
    expect(wallMinHeight(185, false, 1152)).toBe(335);
  });

  it('食材格的顺序：这一份要用的排在最前面（按配方里的顺序），其余照原来的顺序，不少不重', () => {
    const all = ['flour', 'egg', 'milk', 'sugar', 'strawberry', 'blueberry'];
    expect(tileOrder(all, ['milk', 'flour'])).toEqual(['milk', 'flour', 'egg', 'sugar', 'strawberry', 'blueberry']);
    // 配方里的东西重复、或者不在食材表里：只排存在的，各一次
    expect(tileOrder(all, ['sugar', 'sugar', 'peach'])).toEqual(['sugar', 'flour', 'egg', 'milk', 'strawberry', 'blueberry']);
    expect(tileOrder(all, [])).toEqual(all);
    // 用真实内容：草莓蛋糕（面粉 2、鸡蛋 1、牛奶 1、糖 1）→ 这四样在前
    const cake = content.recipes.get('cake')!;
    const ids = content.raw.recipes.ingredients.map((i) => i.id);
    expect(tileOrder(ids, cake.ingredients.map((i) => i.id)).slice(0, 4)).toEqual(['flour', 'egg', 'milk', 'sugar']);
    expect([...tileOrder(ids, cake.ingredients.map((i) => i.id))].sort()).toEqual([...ids].sort());
  });

  it('吊旗：至少 4 面，旗子 22–38 宽，铺满整面墙', () => {
    for (const width of WIDTHS) {
      const { count, flag } = buntingFlags(width);
      expect(count, `${width}`).toBeGreaterThanOrEqual(4);
      expect(flag, `${width}`).toBeGreaterThanOrEqual(22);
      expect(flag, `${width}`).toBeLessThanOrEqual(38);
      // 旗子和旗子之间留得出空
      expect(count * flag * 2.3, `${width}`).toBeGreaterThanOrEqual(width * 0.85);
      expect(count * flag * 2.3, `${width}`).toBeLessThanOrEqual(width * 1.15);
    }
    expect(buntingFlags(1280)).toEqual({ count: 15, flag: 38 });
  });
});
