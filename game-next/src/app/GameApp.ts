import Phaser from 'phaser';
import { createGameConfig, resolveRenderer } from '../engine/config';
import { BootScene } from '../engine/scenes/BootScene';

/** 整个页面唯一的 Phaser.Game 持有者（docs/9 §11.2：不为每个活动各建一个 Game）。 */
export class GameApp {
  private constructor(readonly game: Phaser.Game) {}

  static mount(parent: HTMLElement): GameApp {
    const renderer = resolveRenderer(new URLSearchParams(window.location.search).get('renderer'));
    return new GameApp(new Phaser.Game(createGameConfig(parent, [BootScene], renderer)));
  }

  destroy(): void {
    this.game.destroy(true);
  }
}
