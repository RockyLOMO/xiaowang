<!-- 由 scripts/s1-coverage.mjs 生成，不要手改：npm run s1:coverage -- --out=<这个文件> -->
<!-- 依据 recipes.json / npcs.json（版本 1.0.0）和 src/renderers/s1/s1-assets.json（73 个素材，4553317 字节） -->

## 食材（recipes.json 的 ingredients）

| ID | 中文名 | S1 食材图 | 用在哪些食谱里 |
| --- | --- | --- | --- |
| `flour` | 面粉 | ✅ 有 | 草莓蛋糕、彩虹纸杯蛋糕、星星饼干、草莓甜甜圈、蜂蜜华夫饼 |
| `egg` | 鸡蛋 | ✅ 有 | 草莓蛋糕、彩虹纸杯蛋糕、粉红马卡龙、焦糖布丁、星星饼干、草莓甜甜圈 |
| `milk` | 牛奶 | ✅ 有 | 草莓蛋糕、彩虹纸杯蛋糕、珍珠奶茶、焦糖布丁、莓果圣代、蜂蜜华夫饼、蓝莓泡泡奶昔 |
| `sugar` | 糖 | ✅ 有 | 草莓蛋糕、粉红马卡龙、珍珠奶茶、焦糖布丁、莓果圣代、星星饼干、草莓甜甜圈、玫瑰鲜花果冻 |
| `strawberry` | 草莓 | ✅ 有 | （只作装饰） |
| `blueberry` | 蓝莓 | ✅ 有 | 蓝莓泡泡奶昔 |
| `peach` | 桃子 | ✅ 有 | 蜜桃果汁、玫瑰鲜花果冻 |
| `cherry` | 樱桃 | ✅ 有 | （只作装饰） |
| `cream` | 奶油 | ✅ 有 | 莓果圣代 |
| `choco` | 巧克力酱 | ✅ 有 | （只作装饰） |
| `sprinkle` | 彩针 | ✅ 有 | （只作装饰） |
| `pearl` | 珍珠 | ✅ 有 | 珍珠奶茶 |
| `mint` | 薄荷叶 | ✅ 有 | 蜜桃果汁 |
| `candle` | 蜡烛 | ✅ 有 | （只作装饰） |
| `rose_petal` | 玫瑰花瓣 | ✅ 有 | 玫瑰鲜花果冻 |
| `honey` | 蜂蜜 | ✅ 有 | 蜂蜜华夫饼 |

## 顶料（recipes.json 的 toppings）

| ID | 中文名 | S1 顶料图 | 在 S1 蛋糕上的合成位置 |
| --- | --- | --- | --- |
| `strawberry` | 草莓 | ✅ 有 | 有（按加的先后排 8 个位置） |
| `blueberry` | 蓝莓 | ✅ 有 | 有（按加的先后排 8 个位置） |
| `peach` | 桃子 | ✅ 有 | 有（按加的先后排 8 个位置） |
| `cherry` | 樱桃 | ✅ 有 | 有（按加的先后排 8 个位置） |
| `cream` | 奶油 | ✅ 有 | 有（按加的先后排 8 个位置） |
| `choco` | 巧克力酱 | ✅ 有 | 有（按加的先后排 8 个位置） |
| `sprinkle` | 彩针 | ✅ 有 | 有（按加的先后排 8 个位置） |
| `pearl` | 珍珠 | ✅ 有 | 有（按加的先后排 8 个位置） |
| `mint` | 薄荷叶 | ✅ 有 | 有（按加的先后排 8 个位置） |
| `candle` | 蜡烛 | ✅ 有 | 有（按加的先后排 8 个位置） |
| `rose_petal` | 玫瑰花瓣 | ✅ 有 | 有（按加的先后排 8 个位置） |
| `honey` | 蜂蜜 | ✅ 有 | 有（按加的先后排 8 个位置） |

## 食谱（recipes.json 的 recipes）

| ID | 中文名 | 容器 | 工序 | S1 合成图层 | 做这一份时的画面 |
| --- | --- | --- | --- | --- | --- |
| `cake` | 草莓蛋糕 | plate | stir → bake | 面糊 `s1.kitchen.dish.cake.batter`<br>蛋糕胚 `s1.kitchen.dish.cake.base`<br>顶料 12 种 | **S1 厨房画面** |
| `cupcake` | 彩虹纸杯蛋糕 | plate | stir → bake | —（缺：基底 / 面糊 / 顶料位置） | 原版兜底：原版厨房（Kitchen）原样挂在柜身里；成品用原版 renderFoodSVG |
| `macaron` | 粉红马卡龙 | plate | stir → bake | —（缺：基底 / 面糊 / 顶料位置） | 原版兜底：原版厨房（Kitchen）原样挂在柜身里；成品用原版 renderFoodSVG |
| `milktea` | 珍珠奶茶 | cup | stir | —（缺：基底 / 面糊 / 顶料位置） | 原版兜底：原版厨房（Kitchen）原样挂在柜身里；成品用原版 renderFoodSVG |
| `pudding` | 焦糖布丁 | plate | stir | —（缺：基底 / 面糊 / 顶料位置） | 原版兜底：原版厨房（Kitchen）原样挂在柜身里；成品用原版 renderFoodSVG |
| `sundae` | 莓果圣代 | plate | stir | —（缺：基底 / 面糊 / 顶料位置） | 原版兜底：原版厨房（Kitchen）原样挂在柜身里；成品用原版 renderFoodSVG |
| `juice` | 蜜桃果汁 | glass | stir | —（缺：基底 / 面糊 / 顶料位置） | 原版兜底：原版厨房（Kitchen）原样挂在柜身里；成品用原版 renderFoodSVG |
| `cookie` | 星星饼干 | plate | stir → bake | —（缺：基底 / 面糊 / 顶料位置） | 原版兜底：原版厨房（Kitchen）原样挂在柜身里；成品用原版 renderFoodSVG |
| `donut` | 草莓甜甜圈 | plate | stir → bake | —（缺：基底 / 面糊 / 顶料位置） | 原版兜底：原版厨房（Kitchen）原样挂在柜身里；成品用原版 renderFoodSVG |
| `waffle` | 蜂蜜华夫饼 | plate | stir → bake | —（缺：基底 / 面糊 / 顶料位置） | 原版兜底：原版厨房（Kitchen）原样挂在柜身里；成品用原版 renderFoodSVG |
| `smoothie` | 蓝莓泡泡奶昔 | glass | stir | —（缺：基底 / 面糊 / 顶料位置） | 原版兜底：原版厨房（Kitchen）原样挂在柜身里；成品用原版 renderFoodSVG |
| `jelly` | 玫瑰鲜花果冻 | cup | stir | —（缺：基底 / 面糊 / 顶料位置） | 原版兜底：原版厨房（Kitchen）原样挂在柜身里；成品用原版 renderFoodSVG |

## 容器、工具（按 recipes.json 里实际用到的）

| 类别 | 用到的地方 | S1 图 |
| --- | --- | --- |
| 容器 `plate` | 草莓蛋糕、彩虹纸杯蛋糕、粉红马卡龙、焦糖布丁、莓果圣代、星星饼干、草莓甜甜圈、蜂蜜华夫饼 | ✅ 有<br><span style="font-size:12px">`s1.kitchen.vessel.plate`</span> |
| 容器 `cup` | 珍珠奶茶、玫瑰鲜花果冻 | ✅ 有<br><span style="font-size:12px">`s1.kitchen.vessel.cup-back`<br>`s1.kitchen.vessel.cup-front`</span><br><span style="font-size:12px">⚠ 只有容器图层，没有这种容器的甜品合成 → 走原版</span> |
| 容器 `glass` | 蜜桃果汁、蓝莓泡泡奶昔 | ✅ 有<br><span style="font-size:12px">`s1.kitchen.vessel.glass-back`<br>`s1.kitchen.vessel.glass-front`</span><br><span style="font-size:12px">⚠ 只有容器图层，没有这种容器的甜品合成 → 走原版</span> |
| 工序 `stir` | 草莓蛋糕、彩虹纸杯蛋糕、粉红马卡龙、珍珠奶茶、焦糖布丁、莓果圣代、蜜桃果汁、星星饼干、草莓甜甜圈、蜂蜜华夫饼、蓝莓泡泡奶昔、玫瑰鲜花果冻 | ✅ 有<br><span style="font-size:12px">`s1.kitchen.tool.spoon`</span> |
| 工序 `bake` | 草莓蛋糕、彩虹纸杯蛋糕、粉红马卡龙、星星饼干、草莓甜甜圈、蜂蜜华夫饼 | ✅ 有<br><span style="font-size:12px">`s1.kitchen.tool.oven`<br>`s1.kitchen.tool.oven-hot`<br>`s1.kitchen.tool.oven-done`</span> |

## 居民（npcs.json）

| ID | 名字 | 物种 | S1 角色 | 没有时的兜底 |
| --- | --- | --- | --- | --- |
| `mimi` | 米米兔 | `rabbit` | ✅ 有<br><span style="font-size:12px">bunny：身体 + 耳朵 / 脸 / 胳膊 × 3 种表情（10 张）</span> |  |
| `princess` | 白雪小公主 | `princess` | — | 原版头像（renderers/npcs.ts）放在顾客的位置 |
| `bear` | 蜂蜜小熊 | `bear` | ✅ 有<br><span style="font-size:12px">bear：身体 + 耳朵 / 脸 / 胳膊 × 3 种表情（10 张）</span> |  |
| `kitty` | 星星小猫咪 | `kitty` | — | 原版头像（renderers/npcs.ts）放在顾客的位置 |
| `fox` | 桔桔狐 | `fox` | — | 原版头像（renderers/npcs.ts）放在顾客的位置 |
| `sheep` | 云朵羊 | `sheep` | — | 原版头像（renderers/npcs.ts）放在顾客的位置 |

## 场景与界面

| 部分 | S1 图 |
| --- | --- |
| 墙纸、护墙板、腰线 | ✅ 有<br><span style="font-size:12px">`s1.tile.wall`<br>`s1.tile.beadboard`<br>`s1.tile.rail`</span> |
| 台面板、垂幔、柜身面板、格子（食材格 / 托盘） | ✅ 有<br><span style="font-size:12px">`s1.tile.counter`<br>`s1.tile.valance`<br>`s1.tile.panel`<br>`s1.tile.pit`</span> |
| 橱窗、置物架 | ✅ 有<br><span style="font-size:12px">`s1.decor.window`<br>`s1.decor.shelf`</span> |
| 界面小图：声音、拿回、勾、星星、爱心 | ✅ 有<br><span style="font-size:12px">`s1.ui.sound`<br>`s1.ui.undo`<br>`s1.ui.check`<br>`s1.ui.star`<br>`s1.ui.heart`</span> |

## 没有画、走原版的部分（R1-A 的范围外，按计划在后面的轮次里做）

| 部分 | 现在怎么做 | 计划在哪一轮 |
| --- | --- | --- |
| 11 / 12 种食谱的 S1 合成（彩虹纸杯蛋糕、粉红马卡龙、珍珠奶茶、焦糖布丁、莓果圣代、蜜桃果汁、星星饼干、草莓甜甜圈、蜂蜜华夫饼、蓝莓泡泡奶昔、玫瑰鲜花果冻） | 原版厨房（Kitchen）原样挂在柜身里；成品用原版 renderFoodSVG | V1 确认后按覆盖表补 |
| 4 / 6 位居民的 S1 角色（白雪小公主、星星小猫咪、桔桔狐、云朵羊） | 原版头像 | V1 确认后逐个补（不改名字、性格、故事、物种） |
| 收银台（趣味小收银） | 原版 Cashier 挂在 S1 的柜身里 | R1-C |
| 店铺布置（房间编辑器） | 原版 RoomEditor 原样挂进来 | 不在 R1 范围（R1 只做甜品店营业画面） |
| 顶栏、页签以外的全局外壳（向导、弹窗、设置） | 原版 | 不在 R1 范围 |
| 照片、图鉴、任务卡里的甜品小图 | 原版 renderFoodSVG | 随 R1-B 逐处替换（只替换画面，顶料必须和实际制作一致） |
| 把食材拖进容器 | 只做点选 | R1-D（可选增强，点选始终保留） |

合计：S1 素材 73 个，4447 KB；食材 16 / 16，顶料 12 / 12，食谱 1 / 12，居民 2 / 6。
