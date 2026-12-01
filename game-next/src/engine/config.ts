import Phaser from 'phaser';

/**
 * 逻辑尺寸（docs/9 §11.2）：横屏 960×640，竖屏 640×960。
 * 竖屏不是把画布用 CSS 拉长，而是 scale.resize 换预设并让每个场景重新布局（见 layout.ts）。
 */
export const LANDSCAPE = { width: 960, height: 640 } as const;
export const PORTRAIT = { width: 640, height: 960 } as const;
export const GAME_WIDTH = LANDSCAPE.width;
export const GAME_HEIGHT = LANDSCAPE.height;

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

/** 创建 Phaser.Game 的配置。整个页面只创建一个 Game（GameApp.mount）。 */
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
    // 等比缩放到父容器内，居中；画布之外的留白由界面层使用
    scale: { mode: Phaser.Scale.FIT, autoCenter: Phaser.Scale.CENTER_BOTH, resizeInterval: 200 },
    render: { antialias: true, pixelArt: false, roundPixels: false },
    fps: { target: 60 },
    disableContextMenu: true,
    banner: false,
    scene: scenes,
  };
}
