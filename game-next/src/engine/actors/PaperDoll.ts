/**
 * 纸娃娃角色（docs/9 §11.3「纸娃娃系统」）。
 *
 * - 一个 Container，里面按固定的层序从后到前叠放图层；层序来自 characters.json 的 layers，不由数据随意重排。
 * - 所有部件都画在同一张模板画布上（1024×1536 的模板，按素材流水线的比例栅格化），
 *   所以每个图层都放在容器的 (0,0)、原点在左上角：图集裁掉了多少透明边都不影响对齐。
 * - 存档里只有 ItemId 和颜色（Look）；这里只负责把 Look 变成图层，不保存任何纹理信息。
 * - 没有做出来的帧画成带 assetId 的占位块，一眼看得出缺了什么。
 */
import Phaser from 'phaser';
import type { ContentCatalog } from '../../domain/content/catalog';
import type { RigPart } from '../../domain/content/types';
import type { Look, Slot } from '../../domain/model/look';
import type { AssetRegistry } from '../AssetRegistry';
import { addArt } from '../art';
import type { SceneScope } from '../SceneScope';

/** 模板画布默认的栅格化比例（每个 SVG 像素生成多少纹理像素），和素材流水线 rig.json 里的 scale 一致 */
const DEFAULT_RASTER_SCALE = 0.5;

type FrameRef = { key: string; frame?: string };

export class PaperDoll extends Phaser.GameObjects.Container {
  /** 模板画布栅格化后的高度（纹理像素）。容器的缩放 = 想要的显示高度 ÷ 它 */
  readonly templateHeight: number;
  private look: Look;
  private readonly partsByItem: ReadonlyMap<string, RigPart>;
  private eyeObject: Phaser.GameObjects.Image | null = null;
  private eyeOpenFrame: FrameRef | null = null;
  private eyeClosedFrame: FrameRef | null = null;

  constructor(
    scene: Phaser.Scene,
    look: Look,
    private catalog: ContentCatalog,
    private assets: AssetRegistry,
    options: { height?: number } = {},
  ) {
    super(scene, 0, 0);
    this.look = look;
    const rig = catalog.characters;
    this.partsByItem = new Map(rig.parts.map((part) => [part.itemId, part]));
    // 模板画布栅格化后的实际高度以身体图层为准；素材还没做出来时按默认比例估算
    const body = rig.bodies.find((entry) => entry.skin === look.appearance.skin);
    const measured = this.sourceHeightOf(body?.front ?? '');
    this.templateHeight = measured > 0 ? measured : Math.round(rig.rig.templateHeight * DEFAULT_RASTER_SCALE);
    this.setSize((this.templateHeight * rig.rig.templateWidth) / rig.rig.templateHeight, this.templateHeight);
    this.rebuild();
    if (options.height) this.setScale(options.height / this.templateHeight);
  }

  get currentLook(): Look {
    return this.look;
  }

  /** 换造型：整份重画（最多十几个图层，开销很小） */
  setLook(look: Look): void {
    this.look = look;
    this.rebuild();
  }

  /** 只换一个槽位 */
  setSlot(slot: Slot, itemId: string): void {
    this.setLook({ ...this.look, outfit: { ...this.look.outfit, [slot]: itemId } });
  }

  /** 模板上的锚点（headTop、neck、waist、handL、handR、feet）在容器坐标里的位置 */
  anchor(name: string): { x: number; y: number } {
    const rig = this.catalog.characters.rig;
    const point = rig.anchors[name] ?? [0, 0];
    const unit = this.templateHeight / rig.templateHeight;
    return { x: point[0] * unit, y: point[1] * unit };
  }

  /** 让角色的脚底中心落在场景坐标 (x, y)。容器的原点在左上角，所以要减掉半个身位 */
  placeFeetAt(x: number, y: number): this {
    const halfWidth = (this.templateHeight * 0.5 * this.scaleX) / 2;
    this.setPosition(x - halfWidth, y - this.templateHeight * this.scaleY);
    return this;
  }

  /** 眨眼：睁眼帧换成闭眼帧再换回来。间隔固定，不用随机数；开了「减少动态效果」时不要调用 */
  startBlinking(scope: SceneScope, intervalMs = 4200): void {
    scope.every(intervalMs, () => {
      this.setBlink(true);
      scope.after(130, () => this.setBlink(false));
    });
  }

  setBlink(closed: boolean): void {
    if (!this.eyeObject) return;
    const frame = closed ? this.eyeClosedFrame : this.eyeOpenFrame;
    if (frame) this.eyeObject.setTexture(frame.key, frame.frame);
  }

  /** 呼吸：整个人轻轻地一起一伏。只是表现，不影响任何判定 */
  startBreathing(scope: SceneScope): void {
    scope.tween({ targets: this, y: this.y - 3, duration: 1500, yoyo: true, repeat: -1, ease: 'Sine.InOut' });
  }

  /** 这个帧裁透明边之前的画布高度（= 模板高度 × 它自己的栅格化比例） */
  private sourceHeightOf(assetId: string): number {
    const frame = this.assets.frame(assetId);
    if (!frame) return 0;
    const source = this.scene.textures.get(frame.key).get(frame.frame ?? '__BASE');
    // Phaser 里 width / height 是裁掉透明边之后的大小，realHeight 才是裁切前的画布高度
    return source?.realHeight ?? 0;
  }

  private rebuild(): void {
    const placed: Array<{ order: number; serial: number; object: Phaser.GameObjects.GameObject }> = [];
    this.eyeObject = null;
    this.removeAll(true);
    const rig = this.catalog.characters;
    const orderOf = (key: string): number => rig.layers.find((layer) => layer.key === key)?.order ?? 0;
    let serial = 0;

    /** 放一个图层。素材不存在时跳过；存在但还没加载（或还没做出来）时画占位块 */
    const place = (order: number, assetId: string): void => {
      if (!assetId || !this.assets.has(assetId)) return;
      const object = addArt(this.scene, this.assets, assetId, 0, 0, this.templateHeight * 0.5, this.templateHeight * 0.5);
      if (object instanceof Phaser.GameObjects.Image) {
        object.setOrigin(0, 0);
        // 各个部件栅格化的比例不一样（头发比脸低一档，省显存）：按各自的画布高度归一化到同一个模板尺寸
        const sourceHeight = this.sourceHeightOf(assetId);
        if (sourceHeight > 0) object.setScale(this.templateHeight / sourceHeight);
      } else object.setPosition(this.templateHeight * 0.25, this.templateHeight * 0.25);
      placed.push({ order, serial: serial++, object });
      this.add(object);
    };

    const wearable = (slot: Slot): void => {
      const item = this.catalog.items.get(this.look.outfit[slot]);
      const part = item ? this.partsByItem.get(item.id) : undefined;
      // 「不戴」这类空槽位物品没有任何图层
      if (!item || !part || part.none) return;
      const frames = this.frameIdsOf(part);
      part.layers.forEach((layer, index) => place(orderOf(layer), frames[index] ?? ''));
    };

    const hair = (layerKey: string): void => {
      const part = this.partsByItem.get(this.look.outfit.hairStyle);
      if (!part) return;
      const index = part.layers.indexOf(layerKey);
      if (index >= 0) place(orderOf(layerKey), this.frameIdsOf(part)[index] ?? '');
    };

    // 影子 → 翅膀 → 后发 → 身体 → 鞋 → 裙子 → 手臂和头 → 眼睛和嘴 → 妆容 → 前发 → 头饰 → 手持物
    place(orderOf('shadow'), rig.shadow);
    wearable('wings');
    hair('backHair');
    const body = rig.bodies.find((entry) => entry.skin === this.look.appearance.skin);
    if (body) place(orderOf('body'), body.back);
    wearable('shoes');
    wearable('dress');
    if (body) place(orderOf('arms'), body.front);
    const eyes = rig.eyes.find((entry) => entry.eyes === this.look.appearance.eyes);
    if (eyes) {
      this.eyeOpenFrame = this.assets.frame(eyes.open);
      this.eyeClosedFrame = this.assets.frame(rig.eyesClosed);
      const before = placed.length;
      place(orderOf('face'), eyes.open);
      const eyeLayer = placed[before]?.object;
      if (eyeLayer instanceof Phaser.GameObjects.Image) this.eyeObject = eyeLayer;
    }
    place(orderOf('face'), rig.mouthDefault);
    for (const slot of ['eyeshadow', 'blush', 'lips'] as const) {
      const item = this.catalog.items.get(this.look.outfit[slot]);
      if (item && !item.none) place(orderOf('makeup'), `char.makeup.${item.id}`);
    }
    hair('frontHair');
    for (const slot of ['crown', 'bag', 'wand'] as const) wearable(slot);

    // 按层序排好显示顺序（同一层里按加入的先后）
    placed
      .sort((a, b) => a.order - b.order || a.serial - b.serial)
      .forEach((entry) => this.bringToTop(entry.object));
  }

  /** 发型部件的帧名带 {style} {color} 占位：换成当前发型和发色 */
  private frameIdsOf(part: RigPart): string[] {
    const style = part.styleKey ?? this.catalog.items.get(this.look.outfit.hairStyle)?.hairStyle ?? 'long';
    const color = this.catalog.characters.hairColors.find((entry) => entry.itemId === this.look.outfit.hairColor)?.key ?? 'yellow';
    return part.assetIds.map((assetId) => assetId.replace('{style}', style).replace('{color}', color));
  }
}
