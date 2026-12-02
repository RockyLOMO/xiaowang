// 界面图标：返回、声音开 / 关、金币、撤销、对勾、星星、爱心。
// 画在 48×48 的逻辑画布上（显示尺寸 20–30px，输出 2 倍像素，即 96×96）。
// 小图标的线不能按大图的描边比例来（会细成发丝），所以这里按显示效果单独定线宽。
import { ellipse, star } from './svgkit.mjs';

const heart = 'M24 41C12 32 6 25 6 17.5C6 11.5 10.6 7 16.2 7C19.4 7 22.3 8.6 24 11.2C25.7 8.6 28.6 7 31.8 7C37.4 7 42 11.5 42 17.5C42 25 36 32 24 41Z';

export const UI = {
  back: {
    label: '返回',
    draw(p, s) {
      return p.line('M27 10L13 24L27 38M13 24H36', { ow: s.shading === 'soft' ? 4.4 : 5.4 });
    },
  },
  sound: {
    label: '声音开',
    draw(p, s) {
      const ow = s.shading === 'soft' ? 3.4 : 4.4;
      return [p.shape('M8 18H15L24 10V38L15 30H8Z', { base: s.palette.paper, light: '#FFFFFF', dark: s.palette.inkSoft }, { c: [16, 24], unit: 0.24, ow }), p.line('M30 17Q36 24 30 31M35.5 12.5Q45 24 35.5 35.5', { ow })].join('');
    },
  },
  muted: {
    label: '声音关',
    draw(p, s) {
      const ow = s.shading === 'soft' ? 3.4 : 4.4;
      return [p.shape('M8 18H15L24 10V38L15 30H8Z', { base: s.palette.paper, light: '#FFFFFF', dark: s.palette.inkSoft }, { c: [16, 24], unit: 0.24, ow }), p.line('M31 18L42 30M42 18L31 30', { ow })].join('');
    },
  },
  coin: {
    label: '金币',
    draw(p, s) {
      const a = s.palette.accent;
      const ow = s.shading === 'soft' ? 2.6 : 3.6;
      return [
        p.shape(ellipse(24, 24, 19, 19), { base: a.butter, light: '#FFF6CC', dark: '#D99A1E' }, { c: [24, 24], unit: 0.24, ow }),
        `<path d="${ellipse(24, 24, 13.5, 13.5)}" fill="none" stroke="#D99A1E" stroke-width="${s.shading === 'soft' ? 1.6 : 2.4}"/>`,
        `<path d="${star(24, 24.5, 9, 4.2)}" fill="${s.shading === 'soft' ? '#E8A62A' : '#FFFFFF'}"/>`,
      ].join('');
    },
  },
  undo: {
    label: '撤销',
    draw(p, s) {
      return p.line('M14 20H29A8.5 8.5 0 0 1 29 37H20M14 20L21 12.5M14 20L21 27.5', { ow: s.shading === 'soft' ? 4 : 5 });
    },
  },
  check: {
    label: '对勾',
    draw(p, s) {
      return p.line('M11 25L20 34L38 13', { ow: s.shading === 'soft' ? 5.4 : 6.4, color: s.shading === 'soft' ? '#2F9E6E' : '#1E9B57' });
    },
  },
  star: {
    label: '星星',
    draw(p, s) {
      return p.shape(star(24, 25, 19, 9), { base: s.palette.accent.butter, light: '#FFF6CC', dark: '#D99A1E' }, { c: [24, 24], unit: 0.24, ow: s.shading === 'soft' ? 2.6 : 3.6 });
    },
  },
  heart: {
    label: '爱心',
    draw(p, s) {
      return p.shape(heart, { base: s.palette.accent.berry, light: '#FFA3B8', dark: '#B8324F' }, { c: [24, 23], unit: 0.24, ow: s.shading === 'soft' ? 2.6 : 3.6 });
    },
  },
};

export const UI_IDS = Object.keys(UI);
