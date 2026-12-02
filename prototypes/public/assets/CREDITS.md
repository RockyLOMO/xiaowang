# 素材来源与许可

`public/assets/` 里的全部图片都是**本项目原创、由程序绘制的矢量图**：源码在 `art-src/working/`（`svgkit.mjs` 是画笔，`subjects-*.mjs`、`scene-background.mjs` 是各个素材的几何），`npm run assets:build` 用本机 Chrome 栅格化成 PNG / WebP，并重写 `manifest.json` 和本文件。

- 没有使用图像生成模型（本机没有可用的图像生成能力），没有使用任何第三方图片、字体或可识别的 IP 形象。
- 许可：随仓库其余自有代码一样，归项目所有（`license: original-vector-sample`）。对外发布前仍需项目所有者确认。
- 这是 G1 之前的小样，只用来比较两套风格；方向选定后再按 `docs/13` §6.4 的清单扩大生产。
- 语音：本阶段没有制作，也没有引用任何已有语音文件。

生成命令：`npm run assets:build`（输出像素是逻辑尺寸的 2 倍）。完整哈希见 `manifest.json`。

## S1 精致柔和绘本

| id | 文件 | 像素 | 用途 | sha256（前 12 位） |
|---|---|---|---|---|
| `food.strawberry` | `s1/food/strawberry.png` | 400×400 | 食材或工具：草莓 | `0c570748d93f` |
| `food.blueberry` | `s1/food/blueberry.png` | 400×400 | 食材或工具：蓝莓 | `b46464a36d41` |
| `food.cream` | `s1/food/cream.png` | 400×400 | 食材或工具：奶油 | `35050d7a65c8` |
| `food.dough` | `s1/food/dough.png` | 400×400 | 食材或工具：面团 | `e119b06410a7` |
| `food.egg` | `s1/food/egg.png` | 400×400 | 食材或工具：鸡蛋 | `e9a6c9add4f7` |
| `food.bowl-back` | `s1/food/bowl-back.png` | 400×400 | 食材或工具：碗（里层） | `50147e5c4bd4` |
| `food.bowl-front` | `s1/food/bowl-front.png` | 400×400 | 食材或工具：碗（外层） | `2a6377cd513b` |
| `food.spoon` | `s1/food/spoon.png` | 400×400 | 食材或工具：勺 | `73d0359af971` |
| `food.cake` | `s1/food/cake.png` | 400×400 | 食材或工具：蛋糕 | `2f313086bc41` |
| `food.plate` | `s1/food/plate.png` | 400×400 | 食材或工具：盘子 | `70f509bc1bce` |
| `ui.back` | `s1/ui/back.png` | 96×96 | 界面图标：返回 | `1401e430e518` |
| `ui.sound` | `s1/ui/sound.png` | 96×96 | 界面图标：声音开 | `a626a85552d5` |
| `ui.muted` | `s1/ui/muted.png` | 96×96 | 界面图标：声音关 | `2ae4d16f6910` |
| `ui.coin` | `s1/ui/coin.png` | 96×96 | 界面图标：金币 | `21d02778a611` |
| `ui.undo` | `s1/ui/undo.png` | 96×96 | 界面图标：撤销 | `f4589c99419f` |
| `ui.check` | `s1/ui/check.png` | 96×96 | 界面图标：对勾 | `f42e29ea91ce` |
| `ui.star` | `s1/ui/star.png` | 96×96 | 界面图标：星星 | `9a806ff46530` |
| `ui.heart` | `s1/ui/heart.png` | 96×96 | 界面图标：爱心 | `e052579809a7` |
| `character.bunny.body` | `s1/character/bunny-body.png` | 880×1200 | 角色图层：兔兔，身体（三种表情共用） | `b7ed46ecdc8c` |
| `character.bunny.ears.happy` | `s1/character/bunny-ears-happy.png` | 880×1200 | 角色图层：兔兔，耳朵·开心 | `3da154a41322` |
| `character.bunny.face.happy` | `s1/character/bunny-face-happy.png` | 880×1200 | 角色图层：兔兔，表情·开心 | `231e1bbc327e` |
| `character.bunny.arms.happy` | `s1/character/bunny-arms-happy.png` | 880×1200 | 角色图层：兔兔，胳膊·开心 | `c77daa087bcf` |
| `character.bunny.ears.expectant` | `s1/character/bunny-ears-expectant.png` | 880×1200 | 角色图层：兔兔，耳朵·期待 | `ff9dba88593a` |
| `character.bunny.face.expectant` | `s1/character/bunny-face-expectant.png` | 880×1200 | 角色图层：兔兔，表情·期待 | `f0e85c5d6f12` |
| `character.bunny.arms.expectant` | `s1/character/bunny-arms-expectant.png` | 880×1200 | 角色图层：兔兔，胳膊·期待 | `a9e9538fb310` |
| `character.bunny.ears.confused` | `s1/character/bunny-ears-confused.png` | 880×1200 | 角色图层：兔兔，耳朵·困惑 | `9d83c09ae619` |
| `character.bunny.face.confused` | `s1/character/bunny-face-confused.png` | 880×1200 | 角色图层：兔兔，表情·困惑 | `2fba87a92158` |
| `character.bunny.arms.confused` | `s1/character/bunny-arms-confused.png` | 880×1200 | 角色图层：兔兔，胳膊·困惑 | `d71b75fb4c2d` |
| `character.bear.body` | `s1/character/bear-body.png` | 880×1200 | 角色图层：小熊，身体（三种表情共用） | `e3240e29d05c` |
| `character.bear.ears.happy` | `s1/character/bear-ears-happy.png` | 880×1200 | 角色图层：小熊，耳朵·开心 | `00f3b494053c` |
| `character.bear.face.happy` | `s1/character/bear-face-happy.png` | 880×1200 | 角色图层：小熊，表情·开心 | `f0b5c2e17a3a` |
| `character.bear.arms.happy` | `s1/character/bear-arms-happy.png` | 880×1200 | 角色图层：小熊，胳膊·开心 | `259cd103c903` |
| `character.bear.ears.expectant` | `s1/character/bear-ears-expectant.png` | 880×1200 | 角色图层：小熊，耳朵·期待 | `9bce32a8fbd7` |
| `character.bear.face.expectant` | `s1/character/bear-face-expectant.png` | 880×1200 | 角色图层：小熊，表情·期待 | `84fb4a9e46dd` |
| `character.bear.arms.expectant` | `s1/character/bear-arms-expectant.png` | 880×1200 | 角色图层：小熊，胳膊·期待 | `12053c3ff67a` |
| `character.bear.ears.confused` | `s1/character/bear-ears-confused.png` | 880×1200 | 角色图层：小熊，耳朵·困惑 | `3d6dede10c24` |
| `character.bear.face.confused` | `s1/character/bear-face-confused.png` | 880×1200 | 角色图层：小熊，表情·困惑 | `2bc2835a36f4` |
| `character.bear.arms.confused` | `s1/character/bear-arms-confused.png` | 880×1200 | 角色图层：小熊，胳膊·困惑 | `de999e7862cc` |
| `scene.back.desktop` | `s1/scene/back-desktop.webp` | 2560×1600 | 甜品店后景：墙、橱窗、吊旗、置物架。desktop 视口 | `6849dc33329c` |
| `scene.counter.desktop` | `s1/scene/counter-desktop.webp` | 2560×1600 | 甜品店前层：柜台台面和食材托盘（上面那个圆口是空的，食材是单独的图）。desktop 视口 | `08f75a34a9c6` |
| `scene.back.phone` | `s1/scene/back-phone.webp` | 780×1688 | 甜品店后景：墙、橱窗、吊旗、置物架。phone 视口 | `524b7ea7c087` |
| `scene.counter.phone` | `s1/scene/counter-phone.webp` | 780×1688 | 甜品店前层：柜台台面和食材托盘（上面那个圆口是空的，食材是单独的图）。phone 视口 | `1b43b66d7dd9` |
| `scene.back.small` | `s1/scene/back-small.webp` | 720×1480 | 甜品店后景：墙、橱窗、吊旗、置物架。small 视口 | `3be53daf04f5` |
| `scene.counter.small` | `s1/scene/counter-small.webp` | 720×1480 | 甜品店前层：柜台台面和食材托盘（上面那个圆口是空的，食材是单独的图）。small 视口 | `8a9f6d8fd021` |

## S2 卡通玩具盒

| id | 文件 | 像素 | 用途 | sha256（前 12 位） |
|---|---|---|---|---|
| `food.strawberry` | `s2/food/strawberry.png` | 400×400 | 食材或工具：草莓 | `edfbd18eb519` |
| `food.blueberry` | `s2/food/blueberry.png` | 400×400 | 食材或工具：蓝莓 | `1a1ff170bd10` |
| `food.cream` | `s2/food/cream.png` | 400×400 | 食材或工具：奶油 | `64eea1bf6973` |
| `food.dough` | `s2/food/dough.png` | 400×400 | 食材或工具：面团 | `8c555bcdb843` |
| `food.egg` | `s2/food/egg.png` | 400×400 | 食材或工具：鸡蛋 | `c13006eb6607` |
| `food.bowl-back` | `s2/food/bowl-back.png` | 400×400 | 食材或工具：碗（里层） | `0b46092c9733` |
| `food.bowl-front` | `s2/food/bowl-front.png` | 400×400 | 食材或工具：碗（外层） | `72974cb7f8ff` |
| `food.spoon` | `s2/food/spoon.png` | 400×400 | 食材或工具：勺 | `ae8696dccf1d` |
| `food.cake` | `s2/food/cake.png` | 400×400 | 食材或工具：蛋糕 | `185708c0baa0` |
| `food.plate` | `s2/food/plate.png` | 400×400 | 食材或工具：盘子 | `f19cead155df` |
| `ui.back` | `s2/ui/back.png` | 96×96 | 界面图标：返回 | `76ff1fed90a2` |
| `ui.sound` | `s2/ui/sound.png` | 96×96 | 界面图标：声音开 | `d233f0faa773` |
| `ui.muted` | `s2/ui/muted.png` | 96×96 | 界面图标：声音关 | `3f2263547647` |
| `ui.coin` | `s2/ui/coin.png` | 96×96 | 界面图标：金币 | `cb4ad12efd2c` |
| `ui.undo` | `s2/ui/undo.png` | 96×96 | 界面图标：撤销 | `ea6ea25a8b6a` |
| `ui.check` | `s2/ui/check.png` | 96×96 | 界面图标：对勾 | `c4288160a2b1` |
| `ui.star` | `s2/ui/star.png` | 96×96 | 界面图标：星星 | `88e06ee42565` |
| `ui.heart` | `s2/ui/heart.png` | 96×96 | 界面图标：爱心 | `bb46fce371f9` |
| `character.bunny.body` | `s2/character/bunny-body.png` | 880×1200 | 角色图层：兔兔，身体（三种表情共用） | `34a8b0702691` |
| `character.bunny.ears.happy` | `s2/character/bunny-ears-happy.png` | 880×1200 | 角色图层：兔兔，耳朵·开心 | `a5e0babdc24f` |
| `character.bunny.face.happy` | `s2/character/bunny-face-happy.png` | 880×1200 | 角色图层：兔兔，表情·开心 | `1f56dca641b2` |
| `character.bunny.arms.happy` | `s2/character/bunny-arms-happy.png` | 880×1200 | 角色图层：兔兔，胳膊·开心 | `0db1112d19cc` |
| `character.bunny.ears.expectant` | `s2/character/bunny-ears-expectant.png` | 880×1200 | 角色图层：兔兔，耳朵·期待 | `0d94353c142d` |
| `character.bunny.face.expectant` | `s2/character/bunny-face-expectant.png` | 880×1200 | 角色图层：兔兔，表情·期待 | `446972f574f8` |
| `character.bunny.arms.expectant` | `s2/character/bunny-arms-expectant.png` | 880×1200 | 角色图层：兔兔，胳膊·期待 | `edab85135204` |
| `character.bunny.ears.confused` | `s2/character/bunny-ears-confused.png` | 880×1200 | 角色图层：兔兔，耳朵·困惑 | `210e83796b9d` |
| `character.bunny.face.confused` | `s2/character/bunny-face-confused.png` | 880×1200 | 角色图层：兔兔，表情·困惑 | `5363ec5616f6` |
| `character.bunny.arms.confused` | `s2/character/bunny-arms-confused.png` | 880×1200 | 角色图层：兔兔，胳膊·困惑 | `eff333c63755` |
| `character.bear.body` | `s2/character/bear-body.png` | 880×1200 | 角色图层：小熊，身体（三种表情共用） | `a4e14a74ba40` |
| `character.bear.ears.happy` | `s2/character/bear-ears-happy.png` | 880×1200 | 角色图层：小熊，耳朵·开心 | `c1c7572d2dbb` |
| `character.bear.face.happy` | `s2/character/bear-face-happy.png` | 880×1200 | 角色图层：小熊，表情·开心 | `64c58d87e0f9` |
| `character.bear.arms.happy` | `s2/character/bear-arms-happy.png` | 880×1200 | 角色图层：小熊，胳膊·开心 | `e0a0dd209485` |
| `character.bear.ears.expectant` | `s2/character/bear-ears-expectant.png` | 880×1200 | 角色图层：小熊，耳朵·期待 | `5e6a93f3a505` |
| `character.bear.face.expectant` | `s2/character/bear-face-expectant.png` | 880×1200 | 角色图层：小熊，表情·期待 | `4074e20e9de9` |
| `character.bear.arms.expectant` | `s2/character/bear-arms-expectant.png` | 880×1200 | 角色图层：小熊，胳膊·期待 | `8e91c3cc6a08` |
| `character.bear.ears.confused` | `s2/character/bear-ears-confused.png` | 880×1200 | 角色图层：小熊，耳朵·困惑 | `8a29d1df15b2` |
| `character.bear.face.confused` | `s2/character/bear-face-confused.png` | 880×1200 | 角色图层：小熊，表情·困惑 | `317220f0b2ef` |
| `character.bear.arms.confused` | `s2/character/bear-arms-confused.png` | 880×1200 | 角色图层：小熊，胳膊·困惑 | `9b1fa8773e57` |
| `scene.back.desktop` | `s2/scene/back-desktop.webp` | 2560×1600 | 甜品店后景：墙、橱窗、吊旗、置物架。desktop 视口 | `02dc1fb8cdfa` |
| `scene.counter.desktop` | `s2/scene/counter-desktop.webp` | 2560×1600 | 甜品店前层：柜台台面和食材托盘（上面那个圆口是空的，食材是单独的图）。desktop 视口 | `5d717627e724` |
| `scene.back.phone` | `s2/scene/back-phone.webp` | 780×1688 | 甜品店后景：墙、橱窗、吊旗、置物架。phone 视口 | `5f01564e3183` |
| `scene.counter.phone` | `s2/scene/counter-phone.webp` | 780×1688 | 甜品店前层：柜台台面和食材托盘（上面那个圆口是空的，食材是单独的图）。phone 视口 | `98172265ee90` |
| `scene.back.small` | `s2/scene/back-small.webp` | 720×1480 | 甜品店后景：墙、橱窗、吊旗、置物架。small 视口 | `55f6b353b881` |
| `scene.counter.small` | `s2/scene/counter-small.webp` | 720×1480 | 甜品店前层：柜台台面和食材托盘（上面那个圆口是空的，食材是单独的图）。small 视口 | `bed334c1cb74` |
