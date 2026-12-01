# 《苏小莓的梦幻小镇》P1 玩法扩容与界面美化升级方案

> 本文档严格对齐当前 `projs/xiaowang/game` 的 `types.ts`、`content.ts` 校验规则与 SVG 坐标系，可直接作为本地 AI 编程工具的分阶段迭代开发 Spec。

---

## 一、完整 P1 迭代开发方案

### 1. 现存代码 2 处小 Bug 修复（美化前优先处理）

在 `src/renderers/character.ts` 中存在两处细节问题：

1. **角色默认不眨眼**：`renderCharacterSVG` 调用 `faceSVG` 时传的是 `opts.still !== false`。当不传 `still`（即 `undefined`）时判断为 `true`，导致主舞台角色默认关闭了 `.blink` 眨眼动画。应改为 `Boolean(opts.still)`。
2. **金色星星魔法棒误用极光色**：`handheldSVG` 里 `const rainbow = wand.variant !== 'heart'`，由于 `wand_star` 没有 `variant` 字段，导致它和 `wand_rainbow` 一样渲染成极光渐变。应改为 `wand.id === 'wand_rainbow'`。

### 2. 核心玩法闭环升级：「难度星级 + 学科全渗透 + 奖励驱动消费」

保留原有底线——**自由装扮、自由厨房、小屋布置永不强制答题**；在此基础上，给所有营业和心愿增加 **3 档难度星级**，让“挑战更难题目 → 赚更多星星币 → 买高级礼服/整套家具”形成强正反馈：

| 难度星级 | 触发场景与题型 | 英语融合 | 数学融合（苏教版 1–2 年级） | 星星币 / 星星奖励 |
| :--- | :--- | :--- | :--- | :--- |
| **★ 轻松单** | 基础散客 / 入门心愿 | 1 个目标词（颜色+衣物/妆容/食物），配音频+图 | 20 以内数一数、简单凑十加、10 元内找零 | `5–8` 币 / `1` 星 |
| **★★ 进阶单** | 舞会穿搭 / 双份甜品 / 花束订单 | 2 个目标槽位短句（`I want a ... and a ...`）+ 方位介词 `in/on/under` | 20 元/50 元找零、百以内加法、表内乘法（2–6） | `10–14` 币 / `2` 星 |
| **★★★ 派对大单** | 主题全套造型 / 派对大订单 / 跨场景故事 | 3 槽位完整句型 + 礼貌对话 + 听音辨词（关闭中文提示独立答对额外奖） | 乘法大单（2–9）、平均分分组、新增图形分类与厘米测量 | `16–22` 币 / `3` 星 |

* **补齐「星光英语屋」经济闭环**：当前 `src/scenes/english.ts` 完成答题只写 `learning` 记录，不发星星币。改为**每独立完成一组（3–4 题）奖励 6 币（进阶句子模式 10 币）**，事件 ID 按 `en-set:<topic>:<round>` 做幂等控制，同时将主题从 4 组扩充到 8 组（新增颜色、衣物、家具、花园植物）。
* **新增数学模板（P1 扩展）**：在 `src/core/mathgen.ts` 预留 2 个新模板接入点，对口 `docs/7.md` 二年级课标：
  * `shape`（图形宝石镶嵌 / 分类收纳：长方形、正方形、三角形、圆形）
  * `measure`（丝带/花茎厘米测量：用虚拟直尺量出 6–18 cm）

### 3. 分阶段改动文件清单与验证门禁

| 阶段 | 目标 | 涉及文件 |
| :--- | :--- | :--- |
| **Phase 1：界面美化与微动效** | 绘本级渐变质感、修复眨眼、按钮果冻反馈、地图/房间光影 | `src/styles/base.css`、`src/styles/scenes.css`、`src/renderers/character.ts`、`src/renderers/roomScene.ts`、`src/renderers/buildings.ts`、`src/ui/feedback.ts` |
| **Phase 2：内容扩容与分级奖励** | 词库/服装/家具/食谱/任务翻倍、难度星级发币、英语屋发币 | `public/content/skills.json`、`items.json`、`recipes.json`、`quests.json`、`economy.json`、`scenes.json`；`src/core/rules.ts`、`src/scenes/bakery.ts`、`src/scenes/salon.ts`、`src/scenes/english.ts`；`src/renderers/food.ts`、`src/renderers/furniture.ts` |
| **Phase 3：P1 新场景「魔法花园」** | 开放地图上的魔法花园，打通“种花 → 凑花束（数学+英语）→ 给甜品屋供料” | `src/core/types.ts`、`src/core/default.ts`、`src/core/rules.ts`、`src/scenes/garden.ts`、`src/main.ts`、`src/scenes/town.ts`、`public/content/scenes.json` |

**每次改完必须跑的验证门禁（在 `game/` 目录执行）**：

```bash
npm run manifest   # 改了 public/content/*.json 后必须执行，否则单测会报 manifest 不一致
npm run voice      # 新增了英文词或物品/家具英文名后执行（只跑离线一套可加 -- cori）
npm run typecheck  # TypeScript 严格检查
npm test           # Vitest 单元测试（会校验引用一致性、1000 种子任务可解性、Emoji 彩色标记 U+FE0F）
npm run test:e2e   # Playwright 端到端测试
```

---

## 二、界面美化专项（CSS + SVG 升级）

### 1. 基础视觉与动效升级（追加至 `src/styles/base.css` 末尾）

在保留马卡龙护眼色板与 `:root[data-motion='off']` 兼容的前提下，增强玻璃纸绘本质感、果冻弹跳、扫光高光、HUD 金币跳动与角色/宠物呼吸动效：

```css
/* =========================================================
   P1 绘本级视觉美化与轻动效增强补丁（追加至 base.css 末尾）
   ========================================================= */
:root {
  --storybook-cream: #fffdf8;
  --storybook-border: rgba(255, 204, 227, 0.95);
  --shadow-storybook: 0 12px 28px rgba(219, 39, 119, 0.13), 0 3px 0 rgba(251, 207, 232, 0.85);
  --shadow-hover: 0 16px 32px rgba(168, 85, 247, 0.18), 0 4px 0 rgba(233, 213, 255, 0.9);
  --spring: cubic-bezier(0.34, 1.56, 0.64, 1);
}

/* 1. 绘本卡片双层描边 + 柔和高光 */
.glass-card {
  background: linear-gradient(180deg, rgba(255, 255, 255, 0.94) 0%, rgba(255, 247, 252, 0.88) 100%);
  border: 2.5px solid var(--storybook-border);
  box-shadow: var(--shadow-storybook), inset 0 2px 0 rgba(255, 255, 255, 0.98);
  transition: box-shadow 0.22s ease, transform 0.22s var(--spring);
}

/* 2. 糖果按钮：果冻回弹 + 柔光扫过 */
.candy-btn {
  transition: transform 0.18s var(--spring), box-shadow 0.16s ease, filter 0.16s ease;
}
.candy-btn:hover:not(:disabled) {
  transform: translateY(-2px) scale(1.02);
  filter: brightness(1.04);
}
.candy-btn:active:not(:disabled) {
  transform: translateY(3px) scale(0.95);
}
.candy-btn::after {
  content: '';
  position: absolute;
  inset: 0;
  background: linear-gradient(115deg, transparent 30%, rgba(255, 255, 255, 0.36) 48%, transparent 64%);
  transform: translateX(-130%);
  transition: transform 0.55s ease;
  pointer-events: none;
}
.candy-btn:hover:not(:disabled)::after {
  transform: translateX(130%);
}

/* 3. 难度星级徽章（用于美妆间/甜品屋/花园订单卡片） */
.tier-badge {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 4px 10px;
  border-radius: 999px;
  font-size: 12.5px;
  font-weight: 900;
  border: 2px solid transparent;
}
.tier-badge.tier-1 { background: #ecfdf5; border-color: #6ee7b7; color: #047857; }
.tier-badge.tier-2 { background: #fef3c7; border-color: #fcd34d; color: #b45309; }
.tier-badge.tier-3 {
  background: linear-gradient(90deg, #fce7f3, #f3e8ff, #fef3c7);
  border-color: #f472b6;
  color: #9d174d;
  box-shadow: 0 2px 8px rgba(236, 72, 153, 0.22);
}

/* 4. 顶部 HUD 数值变动弹跳 */
.stat-badge.is-bump {
  animation: hudBump 0.45s var(--spring);
}
@keyframes hudBump {
  0% { transform: scale(1); }
  40% { transform: scale(1.18) rotate(-3deg); }
  100% { transform: scale(1); }
}

/* 5. 角色呼吸、开心转圈、宠物待机弹跳 */
.character-svg.is-alive {
  animation: charBreathe 3.8s ease-in-out infinite;
  transform-origin: center bottom;
}
.character-svg.is-celebrate {
  animation: charCelebrate 0.72s var(--spring);
}
.pet-alive {
  animation: petIdle 2.8s ease-in-out infinite;
  transform-origin: center bottom;
}
@keyframes charBreathe {
  0%, 100% { transform: translateY(0) scaleY(1); }
  50% { transform: translateY(-3px) scaleY(1.012); }
}
@keyframes charCelebrate {
  0% { transform: translateY(0) scale(1); }
  35% { transform: translateY(-16px) scale(1.06) rotate(-4deg); }
  70% { transform: translateY(-6px) scale(1.03) rotate(4deg); }
  100% { transform: translateY(0) scale(1); }
}
@keyframes petIdle {
  0%, 100% { transform: translateY(0) scale(1, 1); }
  50% { transform: translateY(-3px) scale(1.03, 0.97); }
}

/* 6. 小镇建筑悬浮微抬升 & 引导呼吸光圈 */
.town-canvas [data-scene] {
  cursor: pointer;
  transform-box: fill-box;
  transform-origin: center bottom;
  transition: transform 0.22s var(--spring), filter 0.22s ease;
}
.town-canvas [data-scene]:hover,
.town-canvas [data-scene]:focus-visible {
  transform: translateY(-4px) scale(1.04);
  filter: drop-shadow(0 8px 12px rgba(219, 39, 119, 0.22));
}
.pulse-guide {
  animation: guideRing 1.8s ease-in-out infinite;
}
@keyframes guideRing {
  0%, 100% { box-shadow: 0 0 0 0 rgba(236, 72, 153, 0.45); }
  60% { box-shadow: 0 0 0 10px rgba(236, 72, 153, 0); }
}

/* 7. 飞向顶部 HUD 的金币粒子 */
.fx-coin-fly {
  position: fixed;
  width: 24px;
  height: 24px;
  pointer-events: none;
  z-index: 210;
  animation: coinFly 0.78s cubic-bezier(0.22, 1, 0.36, 1) forwards;
}
@keyframes coinFly {
  0% { transform: translate(0, 0) scale(0.7); opacity: 1; }
  50% { transform: translate(calc(var(--tx) * 0.55), calc(var(--ty) * 0.55 - 42px)) scale(1.15); opacity: 1; }
  100% { transform: translate(var(--tx), var(--ty)) scale(0.55); opacity: 0.2; }
}
```

### 2. 角色与场景 SVG 质感精修要点（`src/renderers/`）

#### (1) `src/renderers/character.ts` 核心升级点
* **修复眨眼与魔法棒**：
  * `faceSVG` 传参把 `opts.still !== false` 改为 `Boolean(opts.still)`。
  * `handheldSVG` 把 `const rainbow = wand.variant !== 'heart'` 改为 `const rainbow = wand.id === 'wand_rainbow'`。
* **水彩柔光腮红 + 星芒眼眸**：在 `<defs>` 增加径向腮红渐变和柔光阴影，替换原本生硬的纯色腮红椭圆，并给眼睛加下眼睑月牙反光：

```ts
// 1) 在 renderCharacterSVG 的 <defs> 内新增：
`<radialGradient id="blushGrad_${uid}" cx="50%" cy="50%" r="50%">
  <stop offset="0%" stop-color="${blushItem?.color ?? '#FF7EB6'}" stop-opacity="0.62"/>
  <stop offset="68%" stop-color="${blushItem?.color ?? '#FF7EB6'}" stop-opacity="0.22"/>
  <stop offset="100%" stop-color="${blushItem?.color ?? '#FF7EB6'}" stop-opacity="0"/>
</radialGradient>
<linearGradient id="hairSheen_${uid}" x1="0" y1="0" x2="0" y2="1">
  <stop offset="0%" stop-color="#FFFFFF" stop-opacity="0.35"/>
  <stop offset="45%" stop-color="${hairColor?.color ?? '#FCD34D'}" stop-opacity="0"/>
  <stop offset="100%" stop-color="${hairColor?.shade ?? '#D97706'}" stop-opacity="0.28"/>
</linearGradient>`

// 2) 在 faceSVG 里替换 blush：
const blush = blushColor
  ? `<ellipse cx="120" cy="162" rx="16" ry="10" fill="url(#blushGrad_${uid})"/>
     <ellipse cx="200" cy="162" rx="16" ry="10" fill="url(#blushGrad_${uid})"/>
     <circle cx="117" cy="160" r="1.4" fill="#FFFFFF" opacity="0.7"/>
     <circle cx="203" cy="160" r="1.4" fill="#FFFFFF" opacity="0.7"/>`
  : '';

// 3) 在 faceSVG 的 openEye 内追加星光下反光：
`<path d="M${cx - 5.5} ${cy + 7.5} Q${cx} ${cy + 10.5} ${cx + 5.5} ${cy + 7.5}"
       fill="none" stroke="rgba(255,255,255,0.68)" stroke-width="2" stroke-linecap="round"/>`
```

#### (2) `src/renderers/roomScene.ts` 光影氛围升级
* **晴天窗外斜射日光**：在 `windowSVG` 返回值末尾，当 `time === 'day' && weather === 'sunny'` 时叠加一层极低透明度的暖白斜光束（`polygon` + `linearGradient` 透明度 `0.24 → 0`），立马拉出绘本空间感。
* **夜晚暖色台灯光晕**：当 `room.ambience.time === 'night'` 时，在所有 `state.light === true` 的家具（如 `lamp`、`nightlight`）背后叠加一层径向暖黄光晕（`#FEF08A` 透明度 `0.42 → 0`），孩子点一下开灯，整个黑夜房间会瞬间亮起温暖光圈。

#### (3) `src/ui/feedback.ts` 增加“金币飞入 HUD”函数

```ts
/** 奖励发放时，从触发位置飞出 4–6 枚星星币落入顶部 HUD，并让金币徽章弹跳 */
export function flyCoinsToHud(originX: number, originY: number, count = 5): void {
  if (document.documentElement.dataset.motion === 'off') return;
  const target = document.querySelector<HTMLElement>('[data-hud="coins"]')?.closest<HTMLElement>('.stat-badge');
  const fx = document.getElementById('fx-layer');
  if (!target || !fx) return;
  const rect = target.getBoundingClientRect();
  const txBase = rect.left + rect.width / 2;
  const tyBase = rect.top + rect.height / 2;
  for (let i = 0; i < Math.min(count, 7); i++) {
    const coin = document.createElement('span');
    coin.className = 'fx-coin-fly';
    const sx = originX + (Math.random() - 0.5) * 44;
    const sy = originY + (Math.random() - 0.5) * 28;
    coin.style.left = `${sx}px`;
    coin.style.top = `${sy}px`;
    coin.style.setProperty('--tx', `${txBase - sx}px`);
    coin.style.setProperty('--ty', `${tyBase - sy}px`);
    coin.style.animationDelay = `${i * 55}ms`;
    coin.textContent = '🪙';
    fx.appendChild(coin);
    window.setTimeout(() => coin.remove(), 900 + i * 55);
  }
  window.setTimeout(() => {
    target.classList.remove('is-bump');
    void target.offsetWidth;
    target.classList.add('is-bump');
  }, 560);
}
```

---

## 三、内容与玩法扩容专项（JSON 增量包 + P1 首个新场景「魔法花园」）

> 以下 JSON 字段与所有跨文件引用（`words`、`ingredients`、`toppings`、`assetId`）均已核对现有 `content.ts` 校验逻辑。合入后需补充 `src/renderers/food.ts`（4 款新甜品 SVG）与 `src/renderers/furniture.ts`（4 件新家具 SVG），并执行 `npm run manifest`。

### 1. `public/content/skills.json` 增量词表与高阶句型

```json
{
  "words_append": [
    { "id": "rose", "en": "rose", "zh": "玫瑰", "theme": "garden", "gradeHint": "grade1_down" },
    { "id": "tulip", "en": "tulip", "zh": "郁金香", "theme": "garden", "gradeHint": "grade2_up" },
    { "id": "sunflower", "en": "sunflower", "zh": "向日葵", "theme": "garden", "gradeHint": "grade2_up" },
    { "id": "lily", "en": "lily", "zh": "百合花", "theme": "garden", "gradeHint": "grade2_down" },
    { "id": "seed", "en": "seed", "zh": "种子", "theme": "garden", "gradeHint": "grade1_down" },
    { "id": "water", "en": "water", "zh": "浇水/水", "theme": "garden", "gradeHint": "grade1_up" },
    { "id": "basket", "en": "basket", "zh": "花篮", "theme": "garden", "gradeHint": "grade2_up" },
    { "id": "donut", "en": "donut", "zh": "甜甜圈", "theme": "food", "gradeHint": "grade1_down" },
    { "id": "honey", "en": "honey", "zh": "蜂蜜", "theme": "food", "gradeHint": "grade2_up" },
    { "id": "waffle", "en": "waffle", "zh": "华夫饼", "theme": "food", "gradeHint": "grade2_down" },
    { "id": "jelly", "en": "jelly", "zh": "果冻", "theme": "food", "gradeHint": "grade1_down" },
    { "id": "smoothie", "en": "smoothie", "zh": "奶昔", "theme": "food", "gradeHint": "grade2_down" },
    { "id": "star", "en": "star", "zh": "星星", "theme": "shape", "gradeHint": "grade1_up" },
    { "id": "circle", "en": "circle", "zh": "圆形", "theme": "shape", "gradeHint": "grade1_down" },
    { "id": "square", "en": "square", "zh": "正方形", "theme": "shape", "gradeHint": "grade1_down" },
    { "id": "triangle", "en": "triangle", "zh": "三角形", "theme": "shape", "gradeHint": "grade1_down" },
    { "id": "tent", "en": "tent", "zh": "小帐篷", "theme": "home", "gradeHint": "grade2_up" },
    { "id": "tub", "en": "bathtub", "zh": "浴盆", "theme": "home", "gradeHint": "grade2_down" }
  ],
  "patterns_append": [
    { "id": "garden_pick", "en": "Pick {a} and {b} for my basket!", "zh": "帮我摘 {a} 和 {b} 放进花篮吧！", "slots": 2, "kinds": ["garden"] },
    { "id": "dress_party", "en": "I want {art} {a}, {art} {b} for the garden party!", "zh": "花园派对要开始啦，我想要 {a} 和 {b}！", "slots": 2 }
  ]
}
```

### 2. `public/content/items.json` 增量高阶装扮、交互家具与房间主题

价格覆盖 16–68 币，给孩子提供清晰的“攒币目标”：

```json
{
  "items_append": [
    { "id": "dress_fairy_forest", "slot": "dress", "en": "green dress", "zh": "森精灵花瓣裙", "price": 36, "color": "#34D399", "accent": "#ECFDF5", "trim": "lace", "words": ["green", "dress", "flower"], "tags": ["green", "flower"], "assetId": "item.dress_fairy_forest" },
    { "id": "dress_mermaid", "slot": "dress", "en": "blue dress", "zh": "人鱼星海礼服", "price": 48, "color": "#38BDF8", "accent": "#E0F2FE", "trim": "starry", "words": ["blue", "dress", "star"], "tags": ["blue", "ocean", "star"], "assetId": "item.dress_mermaid" },
    { "id": "dress_strawberry_cake", "slot": "dress", "en": "pink dress", "zh": "草莓蛋糕蓬蓬裙", "price": 56, "color": "#F472B6", "accent": "#FFF1F2", "trim": "hearts", "words": ["pink", "dress", "strawberry"], "tags": ["pink", "red", "birthday"], "assetId": "item.dress_strawberry_cake" },
    { "id": "dress_cloud_rainbow", "slot": "dress", "en": "rainbow dress", "zh": "云端彩虹礼裙", "price": 68, "color": "#C084FC", "accent": "#FEF08A", "trim": "ruffle", "gradient": "aurora", "words": ["rainbow", "dress"], "tags": ["rainbow", "white", "star", "ocean"], "assetId": "item.dress_cloud_rainbow" },
    { "id": "bag_basket", "slot": "bag", "en": "flower basket", "zh": "鲜花小提篮", "price": 18, "color": "#F59E0B", "words": ["flower", "basket"], "tags": ["flower", "yellow", "brown"], "assetId": "item.bag_basket" },
    { "id": "crown_star_moon", "slot": "crown", "en": "star crown", "zh": "星月水晶冠", "price": 32, "color": "#A78BFA", "words": ["star", "crown"], "tags": ["purple", "star", "gold", "night"], "assetId": "item.crown_star_moon" },
    { "id": "wings_butterfly", "slot": "wings", "en": "rainbow wings", "zh": "梦幻蝶翼", "price": 42, "color": "#F472B6", "variant": "sakura", "words": ["rainbow", "wings"], "tags": ["rainbow", "flower", "pink"], "assetId": "item.wings_butterfly" },
    { "id": "shoes_ribbon", "slot": "shoes", "en": "pink shoes", "zh": "蝴蝶结芭蕾鞋", "price": 16, "color": "#F472B6", "words": ["pink", "shoes", "bow"], "tags": ["pink", "birthday"], "assetId": "item.shoes_ribbon" }
  ],
  "furniture_append": [
    { "id": "flower_stand", "name": "落地鲜花架", "en": "flower shelf", "zh": "鲜花架", "w": 2, "h": 1, "artW": 80, "artH": 106, "price": 22, "rooms": ["home", "bakery"], "interactive": ["bloom"], "words": ["flower"], "assetId": "furn.flower_stand" },
    { "id": "star_tent", "name": "星星小帐篷", "en": "tent", "zh": "小帐篷", "w": 2, "h": 2, "artW": 84, "artH": 96, "price": 35, "rooms": ["home"], "interactive": ["light", "sit"], "canHoldPet": true, "words": ["star", "tent"], "assetId": "furn.star_tent" },
    { "id": "pet_tub", "name": "泡泡宠物浴盆", "en": "bathtub", "zh": "宠物浴盆", "w": 2, "h": 1, "artW": 80, "artH": 56, "price": 24, "rooms": ["home"], "interactive": ["bubbles"], "canHoldPet": true, "words": ["tub"], "assetId": "furn.pet_tub" },
    { "id": "dessert_case", "name": "玻璃甜品柜", "en": "cake cabinet", "zh": "甜品柜", "w": 3, "h": 1, "artW": 120, "artH": 88, "price": 32, "rooms": ["bakery"], "interactive": ["light"], "words": ["cake"], "assetId": "furn.dessert_case" }
  ],
  "roomThemes_append": [
    { "id": "ocean", "name": "人鱼海洋屋", "price": 55, "wall": "#DFF6FF", "wallPattern": "#93C5FD", "floor": "#FDE6C4", "floorLine": "#F3CFA0", "curtain": "#38BDF8", "accent": "#38BDF8", "assetId": "theme.ocean" },
    { "id": "patisserie", "name": "奶油甜点屋", "price": 55, "wall": "#FFF3E0", "wallPattern": "#FBCFE8", "floor": "#F5D0A9", "floorLine": "#E6B88A", "curtain": "#F472B6", "accent": "#FB7185", "assetId": "theme.patisserie" }
  ]
}
```

### 3. `public/content/recipes.json` 与 `economy.json` 增量包

新增 2 种花园联动配料/顶料（`rose_petal`、`honey`）和 4 款新甜品：

```json
{
  "ingredients_append": [
    { "id": "rose_petal", "en": "rose", "zh": "玫瑰花瓣", "color": "#FB7185", "icon": "flower" },
    { "id": "honey", "en": "honey", "zh": "蜂蜜", "color": "#FBBF24", "icon": "jar" }
  ],
  "toppings_append": ["rose_petal", "honey"],
  "recipes_append": [
    { "id": "donut", "name": "草莓甜甜圈", "en": "donut", "price": 5, "vessel": "plate", "process": ["stir", "bake"], "toppings": ["strawberry", "sprinkle"], "known": false, "ingredients": [{ "id": "flour", "count": 2 }, { "id": "sugar", "count": 1 }, { "id": "egg", "count": 1 }], "assetId": "food.donut" },
    { "id": "waffle", "name": "蜂蜜华夫饼", "en": "waffle", "price": 7, "vessel": "plate", "process": ["stir", "bake"], "toppings": ["honey", "strawberry"], "known": false, "ingredients": [{ "id": "flour", "count": 2 }, { "id": "milk", "count": 1 }, { "id": "honey", "count": 1 }], "assetId": "food.waffle" },
    { "id": "smoothie", "name": "蓝莓泡泡奶昔", "en": "smoothie", "price": 6, "vessel": "glass", "process": ["stir"], "toppings": ["blueberry", "cream"], "known": false, "ingredients": [{ "id": "milk", "count": 2 }, { "id": "blueberry", "count": 2 }], "assetId": "food.smoothie" },
    { "id": "jelly", "name": "玫瑰鲜花果冻", "en": "jelly", "price": 6, "vessel": "cup", "process": ["stir"], "toppings": ["rose_petal", "mint"], "known": false, "ingredients": [{ "id": "sugar", "count": 1 }, { "id": "rose_petal", "count": 2 }, { "id": "peach", "count": 1 }], "assetId": "food.jelly" }
  ]
}
```

`public/content/economy.json` 建议新增分级奖励配置：

```json
{
  "tierRewards": {
    "1": { "coins": [5, 8], "stars": 1 },
    "2": { "coins": [10, 14], "stars": 2 },
    "3": { "coins": [16, 22], "stars": 3 }
  },
  "englishRound": {
    "word": { "coins": [6, 6], "stars": 1 },
    "sentence": { "coins": [10, 10], "stars": 2 }
  },
  "gardenBouquet": {
    "tier1": { "coins": [6, 9], "stars": 1 },
    "tier2": { "coins": [12, 16], "stars": 2 }
  }
}
```

### 4. `public/content/quests.json` 新增跨场景主线故事与高阶心愿

```json
{
  "templates_append": [
    {
      "id": "story_garden_tea", "kind": "story", "scene": "garden", "npc": "fox",
      "title": "魔法花园下午茶", "summary": "在花园种出玫瑰、做成鲜花果冻，再换上森林礼裙拍合照。",
      "prereq": { "allStories": ["story_first_decor"] }, "repeat": "once", "autoStart": false,
      "steps": [
        { "type": "talk", "npc": "fox" },
        { "type": "visit", "scene": "garden" },
        { "type": "cook", "recipe": "jelly", "toppings": ["rose_petal"] },
        { "type": "catwalk", "theme": "forest" },
        { "type": "photo", "background": "garden" }
      ],
      "stepTexts": [
        "桔桔狐：魔法花园开张啦！我想办一场鲜花下午茶，能帮我吗？",
        "去魔法花园种一朵玫瑰花并采摘下来吧！",
        "带着玫瑰花瓣去甜品魔法屋，做一份玫瑰鲜花果冻！",
        "去美妆间的「时装秀」，搭一套森林花园造型吧～",
        "在「秘密花园」背景前拍一张下午茶纪念照！"
      ],
      "reward": { "coins": [35, 35], "stars": 3, "sticker": "st_garden_tea" }
    },
    {
      "id": "wish_bakery_party_big", "kind": "wish", "scene": "bakery", "npcPool": ["princess", "bear", "kitty"],
      "title": "★★★ {npc}的派对大单", "repeat": "refill",
      "params": [
        { "name": "npc", "pick": { "pool": "npc" } },
        { "name": "recipe", "pick": { "pool": "recipe", "known": true } },
        { "name": "recipe2", "pick": { "pool": "recipe", "known": true, "distinct": ["$recipe"] } }
      ],
      "steps": [
        { "type": "talk", "npc": "$npc" },
        { "type": "cook", "recipe": "$recipe" },
        { "type": "cook", "recipe": "$recipe2" },
        { "type": "pay", "templates": ["add100", "change", "mul"] }
      ],
      "stepTexts": [
        "今天有好多小伙伴来做客，需要一份{recipeName}和一份{recipe2Name}！",
        "先做一份{recipeName}吧！",
        "再做一份{recipe2Name}！",
        "这是派对大单，算对账单就能拿超多星星币哦～"
      ],
      "reward": { "coins": [16, 22], "stars": 3 },
      "learning": { "subject": "math" }
    }
  ]
}
```

---

## 四、首个 P1 新场景落地：`src/scenes/garden.ts`（魔法花园）

### 1. 接入点清单
1. **`public/content/scenes.json`**：把 `garden` 从 `comingSoon` 移入 `scenes`（`{ "id": "garden", "name": "魔法花园", "icon": "🌻", "unlock": "garden", "unlockHint": "去过美妆间和甜品魔法屋后开放" }`），并追加新贴纸 `st_garden_tea`。
2. **`src/core/types.ts`**：
   * `SceneId` 追加 `'garden'`；`SCENE_IDS` 追加 `'garden'`。
   * `SaveData` 新增可选字段 `garden?: GardenRecord`（旧存档读不到时在 `rules.ts` 自动补默认 4 块花圃，**无需升级 `SCHEMA_VERSION` 破坏旧档**）。
   * `Action` 追加 `gardenPlant` / `gardenCare` / `gardenHarvest` / `gardenBouquet` 4 个动作。
3. **`src/core/rules.ts`**：在 `applyEvent` 中检测到 `(visited.salon ?? 0) > 0 && (visited.bakery ?? 0) > 0` 时，自动向 `save.progress.unlocks` 写入 `'garden'` 并推送 `unlock` 日志；实现上述 4 个花园动作的事务逻辑。
4. **`src/main.ts` & `src/scenes/town.ts`**：在 `SCENES` 映射表注册 `garden: gardenScene`，在 `QUICK` 快捷栏加入花园入口。

### 2. `src/scenes/garden.ts` 完整实现蓝图

```ts
/**
 * 魔法花园（P1 新场景）：
 * - 苗圃模式：播种 → 浇水 → 晒太阳 → 采摘（每次点击即时推进阶段，无现实倒计时），全程英文点读花名与颜色；
 * - 花束订单模式：居民提出带颜色与数量的花束心愿（如 3 朵红玫瑰 + 5 朵黄向日葵，自然练英文词 + 20 以内加减/乘法），
 *   完成后按难度星级发星星币，并支持“免费自由插花”。
 */
import type { Game } from '../game';
import type { Scene } from '../ui/shell';
import { Rng, makeId } from '../core/rng';
import { h, mount } from '../ui/dom';
import { burst, candyBtn, celebrate, flyCoinsToHud, toast } from '../ui/feedback';
import { npcAvatar, sceneHint, tabBar } from '../ui/kit';

type Tab = 'beds' | 'bouquet';
type FlowerId = 'rose' | 'tulip' | 'sunflower' | 'lily';

interface FlowerSpec {
  id: FlowerId;
  zh: string;
  en: string;
  colorEn: string;
  petal: string;
  center: string;
}

const FLOWERS: FlowerSpec[] = [
  { id: 'rose', zh: '红玫瑰', en: 'red rose', colorEn: 'red', petal: '#FB7185', center: '#FFE4E6' },
  { id: 'tulip', zh: '粉郁金香', en: 'pink tulip', colorEn: 'pink', petal: '#F472B6', center: '#FDF2F8' },
  { id: 'sunflower', zh: '黄向日葵', en: 'yellow sunflower', colorEn: 'yellow', petal: '#FBBF24', center: '#92400E' },
  { id: 'lily', zh: '白百合', en: 'white lily', colorEn: 'white', petal: '#FFFFFF', center: '#FDE047' },
];

/** 4 阶段矢量花苗 SVG：0=空土 1=种子 2=发芽 3=盛开可采摘 */
function plotSVG(flower: FlowerSpec | null, stage: number): string {
  const soil = `<ellipse cx="60" cy="86" rx="46" ry="12" fill="#D6A276" stroke="#B47252" stroke-width="2"/>`;
  if (!flower || stage === 0) {
    return `<svg viewBox="0 0 120 104" width="120" height="104" aria-hidden="true">${soil}<text x="60" y="54" text-anchor="middle" font-size="14" font-weight="800" fill="#8A5B75">点我种花</text></svg>`;
  }
  if (stage === 1) {
    return `<svg viewBox="0 0 120 104" width="120" height="104" aria-hidden="true">${soil}<ellipse cx="60" cy="78" rx="9" ry="6" fill="#92400E"/><circle cx="57" cy="76" r="2" fill="#FDE68A"/></svg>`;
  }
  if (stage === 2) {
    return `<svg viewBox="0 0 120 104" width="120" height="104" aria-hidden="true">${soil}
      <path d="M60 82 Q60 62 60 50" stroke="#10B981" stroke-width="4" stroke-linecap="round"/>
      <ellipse cx="48" cy="60" rx="12" ry="6" transform="rotate(-24 48 60)" fill="#34D399"/>
      <ellipse cx="72" cy="58" rx="12" ry="6" transform="rotate(24 72 58)" fill="#34D399"/>
    </svg>`;
  }
  const petals = [0, 60, 120, 180, 240, 300]
    .map((deg) => `<circle cx="${60 + 13 * Math.cos((deg * Math.PI) / 180)}" cy="${34 + 13 * Math.sin((deg * Math.PI) / 180)}" r="10" fill="${flower.petal}" stroke="#F9A8D4" stroke-width="1.4"/>`)
    .join('');
  return `<svg viewBox="0 0 120 104" width="120" height="104" aria-hidden="true">${soil}
    <path d="M60 82 Q60 58 60 40" stroke="#10B981" stroke-width="4.5" stroke-linecap="round"/>
    <ellipse cx="46" cy="64" rx="12" ry="5.5" transform="rotate(-25 46 64)" fill="#34D399"/>
    <ellipse cx="74" cy="62" rx="12" ry="5.5" transform="rotate(25 74 62)" fill="#34D399"/>
    ${petals}<circle cx="60" cy="34" r="8.5" fill="${flower.center}"/>
  </svg>`;
}

interface BouquetOrder {
  id: string;
  npc: string;
  tier: 1 | 2;
  targetA: { flower: FlowerSpec; count: number };
  targetB?: { flower: FlowerSpec; count: number };
  totalNeed: number;
}

export function gardenScene(game: Game): Scene {
  let root: HTMLElement | null = null;
  let tab: Tab = 'beds';
  let pickedSeed: FlowerId = 'rose';
  let basket: Record<FlowerId, number> = { rose: 0, tulip: 0, sunflower: 0, lily: 0 };
  let order: BouquetOrder | null = null;
  const off = game.subscribe(() => draw());

  const plots = () =>
    game.s.garden?.plots ?? [
      { id: 0, flower: null, stage: 0 },
      { id: 1, flower: null, stage: 0 },
      { id: 2, flower: null, stage: 0 },
      { id: 3, flower: null, stage: 0 },
    ];
  const bagCount = (id: FlowerId): number => game.s.garden?.flowers?.[id] ?? 0;

  const makeOrder = (tier: 1 | 2): BouquetOrder => {
    const rng = new Rng(makeId('garden'));
    const npc = rng.pick(['fox', 'kitty', 'princess', 'sheep']);
    const [f1, f2] = rng.shuffle(FLOWERS);
    const c1 = rng.int(2, tier === 1 ? 4 : 6);
    const c2 = tier === 2 ? rng.int(2, 5) : 0;
    basket = { rose: 0, tulip: 0, sunflower: 0, lily: 0 };
    return {
      id: makeId('gb'),
      npc,
      tier,
      targetA: { flower: f1, count: c1 },
      targetB: tier === 2 ? { flower: f2, count: c2 } : undefined,
      totalNeed: c1 + c2,
    };
  };

  const tapPlot = async (index: number, ev: MouseEvent): Promise<void> => {
    const p = plots()[index];
    if (!p || p.stage === 0) {
      game.audio.pop();
      const spec = FLOWERS.find((f) => f.id === pickedSeed)!;
      game.speakEn(spec.en);
      await game.do({ type: 'gardenPlant', plot: index, flower: pickedSeed });
      return;
    }
    if (p.stage < 3) {
      game.audio.sparkle();
      game.speakEn(p.stage === 1 ? 'water' : 'sun');
      burst(ev.clientX, ev.clientY, p.stage === 1 ? ['💧', '✨'] : ['☀️', '✨']);
      await game.do({ type: 'gardenCare', plot: index });
      return;
    }
    const spec = FLOWERS.find((f) => f.id === p.flower);
    game.audio.fanfare();
    if (spec) game.speakEn(spec.en);
    burst(ev.clientX, ev.clientY, ['🌸', '✨', '⭐️']);
    await game.do({ type: 'gardenHarvest', plot: index });
    toast(`摘到了 2 朵${spec?.zh ?? '鲜花'}！`, 'success');
  };

  const submitBouquet = async (ev: MouseEvent): Promise<void> => {
    if (!order) return;
    const okA = basket[order.targetA.flower.id] === order.targetA.count;
    const okB = !order.targetB || basket[order.targetB.flower.id] === order.targetB.count;
    if (!okA || !okB) {
      game.audio.gentle();
      toast('再数一数花篮里的花朵颜色和数量吧～', 'gentle');
      return;
    }
    game.audio.fanfare();
    celebrate();
    flyCoinsToHud(ev.clientX, ev.clientY, order.tier === 2 ? 6 : 4);
    await game.do({
      type: 'gardenBouquet',
      orderId: order.id,
      tier: order.tier,
      used: { ...basket },
      skillIds: [
        `en.word.${order.targetA.flower.id}`,
        `en.word.${order.targetA.flower.colorEn}`,
        ...(order.targetB ? [`en.word.${order.targetB.flower.id}`, `en.word.${order.targetB.flower.colorEn}`] : []),
        'math.count',
      ],
    });
    order = null;
    draw();
  };

  const bedsTab = (): HTMLElement =>
    h(
      'div',
      { class: 'garden-beds glass-card' },
      h('h3', { class: 'section-title' }, '🌱 选择种子，点花圃：播种 → 浇水 → 晒太阳 → 采摘'),
      h(
        'div',
        { class: 'row wrap' },
        FLOWERS.map((f) =>
          h(
            'button',
            {
              type: 'button',
              class: `mini-chip${pickedSeed === f.id ? ' active' : ''}`,
              onclick: () => {
                pickedSeed = f.id;
                game.audio.click();
                game.speakEn(f.en);
                draw();
              },
            },
            `${f.zh} (${f.en}) · 篮中 ${bagCount(f.id)}`,
          ),
        ),
      ),
      h(
        'div',
        { class: 'opt-grid' },
        plots().map((p, idx) => {
          const spec = FLOWERS.find((f) => f.id === p.flower) ?? null;
          const label = p.stage === 0 ? '点我种花' : p.stage === 1 ? '💧 浇水' : p.stage === 2 ? '☀️ 晒太阳' : '🌸 采摘';
          return h(
            'button',
            { type: 'button', class: 'opt-tile', onclick: (e: MouseEvent) => void tapPlot(idx, e) },
            h('span', { html: plotSVG(spec, p.stage) }),
            h('span', { class: 'opt-name' }, spec ? `${spec.zh} · ${label}` : label),
          );
        }),
      ),
    );

  const bouquetTab = (): HTMLElement => {
    if (!order) {
      return h(
        'div',
        { class: 'glass-card column' },
        h('h3', { class: 'section-title' }, '💐 花束包装台（英语听色 + 数学计数）'),
        h('p', { class: 'muted' }, '选一个难度的花束心愿，难度越高星星币越多哦！'),
        h(
          'div',
          { class: 'row wrap' },
          candyBtn('★ 轻松花束（6–9 币）', 'mint', () => { order = makeOrder(1); draw(); }),
          candyBtn('★★ 双色大花束（12–16 币）', 'pink', () => { order = makeOrder(2); draw(); }),
        ),
      );
    }
    const o = order;
    const totalPicked = Object.values(basket).reduce((a, b) => a + b, 0);
    const enLine = o.targetB
      ? `I want ${o.targetA.count} ${o.targetA.flower.en} and ${o.targetB.count} ${o.targetB.flower.en}!`
      : `I want ${o.targetA.count} ${o.targetA.flower.en}, please!`;
    return h(
      'div',
      { class: 'glass-card column' },
      h(
        'div',
        { class: 'row between wrap' },
        h('div', { class: 'row' }, npcAvatar(game, o.npc, 58, true), h('strong', null, enLine)),
        h('span', { class: `tier-badge tier-${o.tier}` }, o.tier === 2 ? '★★ 进阶双色单' : '★ 轻松单'),
      ),
      h(
        'div',
        { class: 'row wrap' },
        candyBtn('🔊 再听一遍英文', 'purple', () => game.speakEn(enLine), { class: 'btn-sm' }),
        h('span', { class: 'chip' }, `中文提示：${o.targetA.count} 朵${o.targetA.flower.zh}${o.targetB ? ` + ${o.targetB.count} 朵${o.targetB.flower.zh}` : ''}（共 ${o.totalNeed} 朵）`),
      ),
      h(
        'div',
        { class: 'row wrap' },
        FLOWERS.map((f) =>
          h(
            'div',
            { class: 'chip' },
            `${f.zh}：${basket[f.id]} 朵`,
            candyBtn('−', 'cream', () => { if (basket[f.id] > 0) { basket[f.id]--; draw(); } }, { class: 'btn-sm' }),
            candyBtn('+', 'pink', () => { basket[f.id]++; game.audio.pop(); game.speakEn(f.en); draw(); }, { class: 'btn-sm' }),
          ),
        ),
      ),
      h(
        'div',
        { class: 'row wrap' },
        h('span', { class: 'chip' }, `花篮里现在一共 ${totalPicked} 朵`),
        candyBtn('🎁 包装送给客人', 'gold', (e: MouseEvent) => void submitBouquet(e)),
        candyBtn('换一单', 'cream', () => { order = null; draw(); }),
      ),
    );
  };

  const draw = (): void => {
    if (!root) return;
    mount(
      root,
      h(
        'div',
        { class: 'sub-header-row' },
        tabBar(
          [
            { id: 'beds', label: '🌱 种花苗圃' },
            { id: 'bouquet', label: '💐 花束包装台' },
          ],
          tab,
          (next) => { tab = next; draw(); },
          game,
        ),
        sceneHint('种花没有等待时间，采摘的玫瑰还能带回甜品魔法屋做果冻哦～'),
      ),
      tab === 'beds' ? bedsTab() : bouquetTab(),
    );
  };

  return {
    mount(view) { root = view; draw(); },
    unmount() { off(); root = null; },
  };
}
```

---

## 五、本地落地建议执行顺序

1. **Commit 1（界面美化与 Bug 修复）**：合入「二、界面美化专项」并修掉 `character.ts` 的 2 个小 Bug，跑 `npm test`。
2. **Commit 2（内容扩容与分级经济）**：合入「三、1–4」的 JSON 扩容包 + `food.ts` / `furniture.ts` 新 SVG + 难度星级发币 + `english.ts` 发币，跑 `npm run manifest && npm run voice -- cori && npm test`。
3. **Commit 3（P1 新场景「魔法花园」）**：新增 `src/scenes/garden.ts` 并接通 `types.ts` / `rules.ts` / `main.ts` / `scenes.json`，最后跑 `npm run test:all` 全量验收。