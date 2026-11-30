---
name: paper-doll-system
description: Build or change the xiaowang game-next paper-doll character system (纸娃娃) - character manifest with rig, anchor points, slots, layers and coverTags, fixed layer order, atlas trim and anchor handling, try-on versus committed outfit, and combination screenshot checks, per docs/9 §6.1, §10.3 and §11.3. Use for 角色, 换装, 衣服/发型/表情, paper doll, PaperDoll, rig, layer, coverTags, 锚点, 试穿.
---

# 纸娃娃系统（game-next）

规则来自 docs/9 §6.1、§10.3、§11.3；有冲突以 docs/9 为准。

## 现状

`src/engine/actors/PaperDoll.ts`、角色 manifest 和纸娃娃素材都尚未实现（P0-R 第 3–4 项）。本文件目前只有规则。

## 数据

角色是统一模板：正面、1024×1536、透明背景、固定锚点和轮廓。manifest 里每个部件记录：

| 字段 | 含义 |
|---|---|
| `id`、`kind`、`slot` | 稳定 ID；类别（clothing、hair、accessory…）；槽位 |
| `rig` | 骨架版本，例如 `girl.v1` |
| `anchor` | 挂靠的锚点：`headTop`、`neck`、`waist`、`handL`、`handR`、`feet` |
| `layer`、`offset` | 层级序号；相对锚点的偏移 |
| `coverTags` | 这个部件遮住哪些部位 |
| `compatibleBodyIds` | 兼容的身体 |
| `assetId`、`price`、`words`、`themeTags` | 资源 ID、价格、点读单词、主题标签 |

docs/9 里的示例：

```json
{"id":"dress.starry.01","kind":"clothing","slot":"dress","price":30,"assetId":"wear.starry.01","rig":"girl.v1","layer":40,"anchor":"waist","offset":[0,0],"coverTags":["upperLeg"],"words":["dress","star","purple"],"themeTags":["starry"]}
```

## 规则

- **叠放顺序固定**（从后到前）：影子 → 后发 / 后翅 → 身体 → 腿鞋 → 服装 → 五官妆容 → 前发 → 帽饰 → 手持物 → 前景特效。层级是稳定的枚举加覆盖规则，不由数据任意重排。
- **遮挡**用 `coverTags` 控制，例如长裙遮腿、帽子遮住部分头发。
- **图集**打包时保留 `sourceSize` 和 trim 信息；不能拿裁剪后图块的中心当人物坐标。
- **存档**只存真实的 ItemId、颜色和 bodyId，不存纹理实例。肤色、发色先用人工确认的变体，少量 tint；不做每帧重新栅格化 SVG。
- **试穿**状态单独 clone，确认后才发 `SetOutfit`；预览不写库。未购买的商品可以预览，不能永久穿戴。
- **复用**：同一身体兼容所有服装，表情和配色独立出图层；新增衣服优先复用图层、配色参数、锚点和纹理图集，不每件新画一套完整人物。
- **委托**：给 NPC 用的玩家衣服不会被消耗；找不到不同槽位的目标时降低组合复杂度，不生成无解委托；试用件只在订单内有效，不进入仓库。
- **动作**（呼吸、眨眼、招手、转圈）用 Tween 和 Sprite 帧完成；表现回调不发奖励。

## 验收

- 同一个 seed 下截图比较所有已支持的部件组合：锚点、裁边、遮挡、边缘都正确。
- 横屏和竖屏各看一次，WebGL 和 Canvas 各一次。
- 刷新后已确认的装扮保持；没确认的预览在刷新后消失。
- 发型、裙装、饰品是用图层和配色组合出来的，数量达标不靠逐件出图（目标量见 docs/9 §6.1、§10.2）。
