import Phaser from 'phaser';

/** 横屏逻辑尺寸（docs/9 §11.2）。竖屏预设 640×960，由 P0-R 的 scale.resize + 布局重算实现。 */
export const GAME_WIDTH = 960;
export const GAME_HEIGHT = 640;

export type RendererPreference = 'auto' | 'webgl' | 'canvas';

/** 地址栏 `?renderer=canvas` 强制 Canvas 回退，`?renderer=webgl` 强制 WebGL；其余自动选择。 */
export function resolveRenderer(param: string | null): RendererPreference {
  if (param === 'canvas' || param === 'webgl') return param;
  return 'auto';
}

function renderType(renderer: RendererPreference): number {
  if (renderer === 'canvas') return Phaser.CANVAS;
  if (renderer === 'webgl') return Phaser.WEBGL;
  return Phaser.AUTO;
}

/** 创建 Phaser.Game 的配置（示意写法来自 docs/9 §11.2）。整个页面只创建一个 Game。 */
export function createGameConfig(
  parent: HTMLElement,
  scenes: Phaser.Types.Scenes.SceneType[],
  renderer: RendererPreference,
): Phaser.Types.Core.GameConfig {
  return {
    type: renderType(renderer),
    parent,
    width: GAME_WIDTH,
    height: GAME_HEIGHT,
    backgroundColor: '#f8e8f4',
    scale: { mode: Phaser.Scale.FIT, autoCenter: Phaser.Scale.CENTER_BOTH },
    render: { antialias: true, pixelArt: false },
    fps: { target: 60 },
    scene: scenes,
  };
}
