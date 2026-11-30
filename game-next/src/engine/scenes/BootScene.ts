import Phaser from 'phaser';
import { DEBUG_BRIDGE_ENABLED, publishDebugSnapshot } from '../../app/debugSnapshot';
import { GAME_HEIGHT, GAME_WIDTH } from '../config';

const FONT = '"Microsoft YaHei", "PingFang SC", "Noto Sans SC", sans-serif';
const PINK = 0xd48fc4;

/**
 * 环境自检用的占位场景：证明锁定的工具链能在真实浏览器里跑起来（WebGL / Canvas、指针坐标）。
 * P0-R 实现 Boot → Profile → Preload → Town 流程、SceneScope 之后，这个文件会被整体替换。
 */
export class BootScene extends Phaser.Scene {
  private pointer: { x: number; y: number } | null = null;

  constructor() {
    super('Boot');
  }

  create(): void {
    const cx = GAME_WIDTH / 2;
    const cy = GAME_HEIGHT / 2;
    this.add.text(cx, cy - 70, '苏小莓的梦幻小镇', { fontFamily: FONT, fontSize: '48px', color: '#7a3b6e' }).setOrigin(0.5);
    this.add
      .text(cx, cy - 14, `环境自检 · Phaser ${Phaser.VERSION} 占位场景`, { fontFamily: FONT, fontSize: '22px', color: '#9c6a90' })
      .setOrigin(0.5);
    this.add.circle(cx, cy + 110, 56, PINK).setInteractive({ useHandCursor: true });

    this.input.on(Phaser.Input.Events.POINTER_DOWN, (p: Phaser.Input.Pointer) => {
      this.pointer = { x: Math.round(p.worldX), y: Math.round(p.worldY) };
      this.add.circle(p.worldX, p.worldY, 14, PINK);
      this.publish();
    });
    // Phaser 在 create() 返回之后才把场景标记为激活，所以第一份快照等这次启动流程走完再发布，
    // 否则快照里的 scenes 会是空的。
    queueMicrotask(() => this.publish());
  }

  private publish(): void {
    if (!DEBUG_BRIDGE_ENABLED) return;
    publishDebugSnapshot({
      phaser: Phaser.VERSION,
      renderer: this.game.renderer.type === Phaser.WEBGL ? 'webgl' : 'canvas',
      scenes: this.game.scene.getScenes(true).map((scene) => scene.scene.key),
      width: this.scale.width,
      height: this.scale.height,
      pointer: this.pointer,
    });
  }
}
