/**
 * 很小的表现效果：飘起来的小圆点、彩纸。只是好看，不参与任何判定，也不发奖励。
 * 数量有上限、用完即毁；开了「减少动态效果」时调用方不要调用。
 */
import Phaser from 'phaser';
import type { SceneScope } from '../SceneScope';

/** 同时存在的效果圆点上限（docs/9 §11.2：粒子池按数量限制） */
const MAX_DOTS = 40;
const live = new WeakMap<Phaser.GameObjects.Container, number>();

function canSpend(layer: Phaser.GameObjects.Container, count: number): boolean {
  const used = live.get(layer) ?? 0;
  return used + count <= MAX_DOTS;
}

/**
 * 一小簇亮点从 (x, y) 飘起来。
 * @param layer 放进哪一层（场景重画时整层销毁）
 */
export function sparkle(scene: Phaser.Scene, scope: SceneScope, layer: Phaser.GameObjects.Container, x: number, y: number, color = 0xfb7185, count = 8): void {
  if (!canSpend(layer, count)) return;
  live.set(layer, (live.get(layer) ?? 0) + count);
  for (let index = 0; index < count; index++) {
    const dot = scene.add.circle(x + (index - (count - 1) / 2) * 10, y, 5 + (index % 3) * 2, color, 0.95);
    layer.add(dot);
    const release = (): void => {
      dot.destroy();
      live.set(layer, Math.max(0, (live.get(layer) ?? 1) - 1));
    };
    scope.tween({ targets: dot, y: y - 48 - (index % 2) * 18, x: dot.x + (index % 2 ? 8 : -8), alpha: 0, duration: 640, delay: index * 45, ease: 'Sine.Out', onComplete: release });
  }
}

/** 一片彩纸从上方撒下来（结算、升级的时候用） */
export function confetti(scene: Phaser.Scene, scope: SceneScope, layer: Phaser.GameObjects.Container, x: number, y: number, width: number): void {
  const colors = [0xf9a8d4, 0xc4b5fd, 0x93c5fd, 0x6ee7b7, 0xfde68a];
  const count = 24;
  if (!canSpend(layer, count)) return;
  live.set(layer, (live.get(layer) ?? 0) + count);
  for (let index = 0; index < count; index++) {
    const piece = scene.add.rectangle(x + ((index * 7919) % 1000 / 1000 - 0.5) * width, y - 12, 8, 5, colors[index % colors.length]);
    piece.setAngle(index * 37);
    layer.add(piece);
    const release = (): void => {
      piece.destroy();
      live.set(layer, Math.max(0, (live.get(layer) ?? 1) - 1));
    };
    scope.tween({ targets: piece, y: y + 150 + (index % 5) * 22, angle: piece.angle + 180, alpha: 0, duration: 1200 + (index % 6) * 120, delay: index * 28, ease: 'Quad.In', onComplete: release });
  }
}
