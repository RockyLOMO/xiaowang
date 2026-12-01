/**
 * 素材显示的小工具：按 assetId 取帧；帧还没做出来（或者所在包没加载）时画一个明确标注的占位块。
 * 场景代码只跟 assetId 打交道，不关心帧在哪个包、有没有裁切。
 */
import Phaser from 'phaser';
import type { AssetRegistry } from './AssetRegistry';

export type Art = Phaser.GameObjects.Image | Phaser.GameObjects.Container;

/** 占位块：按 ID 的散列取一种柔和的颜色，写上 assetId，一眼看得出是占位 */
const PLACEHOLDER_COLORS = [0xf9a8d4, 0xc4b5fd, 0x93c5fd, 0x6ee7b7, 0xfde68a, 0xfdba74, 0xfda4af];

function hashOf(text: string): number {
  let hash = 2166136261;
  for (let index = 0; index < text.length; index++) hash = Math.imul(hash ^ text.charCodeAt(index), 16777619);
  return hash >>> 0;
}

/**
 * 往场景里放一个素材，原点在中心。
 * 有帧时是 Image（未缩放尺寸 = 帧的 sourceSize）；没有帧时是写着 assetId 的占位块。
 */
export function addArt(scene: Phaser.Scene, assets: AssetRegistry, assetId: string, x = 0, y = 0, placeholderWidth = 96, placeholderHeight = 96): Art {
  const frame = assets.frame(assetId);
  if (frame) return scene.add.image(x, y, frame.key, frame.frame);
  const color = PLACEHOLDER_COLORS[hashOf(assetId) % PLACEHOLDER_COLORS.length]!;
  const block = scene.add.container(x, y);
  const body = scene.add.rectangle(0, 0, placeholderWidth, placeholderHeight, color, 0.85).setStrokeStyle(2, 0xffffff, 0.9);
  const label = scene.add
    .text(0, 0, assetId.replace(/\./g, '.\n'), { fontFamily: '"Microsoft YaHei", "PingFang SC", "Noto Sans SC", sans-serif', fontSize: '11px', color: '#4a1d42', align: 'center' })
    .setOrigin(0.5);
  block.add([body, label]);
  block.setSize(placeholderWidth, placeholderHeight);
  return block;
}

/** 未缩放的尺寸（逻辑像素） */
export function artSize(art: Art): { width: number; height: number } {
  return { width: art.width, height: art.height };
}

/** 等比缩放到恰好放进 maxWidth×maxHeight 的框里（contain）或恰好盖住它（cover） */
export function fitArt(art: Art, maxWidth: number, maxHeight: number, mode: 'contain' | 'cover' = 'contain'): void {
  const { width, height } = artSize(art);
  if (width <= 0 || height <= 0) return;
  const contain = Math.min(maxWidth / width, maxHeight / height);
  const scale = mode === 'cover' ? Math.max(maxWidth / width, maxHeight / height) : contain;
  art.setScale(scale);
}

/** 缩放到指定的高度（宽度跟着等比） */
export function fitArtHeight(art: Art, height: number): void {
  if (art.height <= 0) return;
  art.setScale(height / art.height);
}
