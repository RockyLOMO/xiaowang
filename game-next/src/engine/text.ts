/**
 * 画布里的文字样式。DOM 界面走 CSS；这里是 Phaser 文本统一用的字体和描边。
 */
import type Phaser from 'phaser';

export const FONT_FAMILY = '"Microsoft YaHei", "PingFang SC", "Noto Sans SC", "Segoe UI", sans-serif';
export const INK = '#4A1D42';
export const INK_SOFT = '#9B6A8C';

/** 小镇里建筑名、标签这类文字：白底描边，压在任何背景上都看得清 */
export function labelStyle(size: number, color = INK): Phaser.Types.GameObjects.Text.TextStyle {
  return {
    fontFamily: FONT_FAMILY,
    fontSize: `${size}px`,
    color,
    stroke: '#FFFFFF',
    strokeThickness: Math.max(4, Math.round(size * 0.28)),
    align: 'center',
  };
}

/** 标题：不描边 */
export function titleStyle(size: number, color = INK): Phaser.Types.GameObjects.Text.TextStyle {
  return { fontFamily: FONT_FAMILY, fontSize: `${size}px`, color, align: 'center', fontStyle: 'bold' };
}
