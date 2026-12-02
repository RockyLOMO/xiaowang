// 场景里用到的几个界面小图标：声音、撤销、对勾、星星、爱心。
// 画在 48×48 的逻辑画布上（显示尺寸 20–30px，输出 2 倍像素，即 96×96）。
// 小图标的线不能按大图的描边比例来（会细成发丝），所以这里按显示效果单独定线宽。
// 迁自 prototypes/art-src/working/subjects-ui.mjs（E1 小样），只留场景用得上的五个，并且只画 S1。
import { ellipse, star } from './svgkit.mjs';

const heart = 'M24 41C12 32 6 25 6 17.5C6 11.5 10.6 7 16.2 7C19.4 7 22.3 8.6 24 11.2C25.7 8.6 28.6 7 31.8 7C37.4 7 42 11.5 42 17.5C42 25 36 32 24 41Z';

export const UI = {
  sound: {
    label: '声音',
    purpose: '「听客人点单」按钮上的小喇叭',
    draw(p, s) {
      return [p.shape('M8 18H15L24 10V38L15 30H8Z', { base: s.palette.paper, light: '#FFFFFF', dark: s.palette.inkSoft }, { c: [16, 24], unit: 0.24, ow: 3.4 }), p.line('M30 17Q36 24 30 31M35.5 12.5Q45 24 35.5 35.5', { ow: 3.4 })].join('');
    },
  },
  undo: {
    label: '撤销',
    purpose: '「拿回」按钮上的小箭头',
    draw(p, s) {
      return p.line('M14 20H29A8.5 8.5 0 0 1 29 37H20M14 20L21 12.5M14 20L21 27.5', { ow: 4 });
    },
  },
  check: {
    label: '对勾',
    purpose: '「已经放够了」的小对勾',
    draw(p, s) {
      return p.line('M11 25L20 34L38 13', { ow: 5.4, color: '#2F9E6E' });
    },
  },
  star: {
    label: '星星',
    purpose: '难度星级',
    draw(p, s) {
      return p.shape(star(24, 25, 19, 9), { base: s.palette.accent.butter, light: '#FFF6CC', dark: '#D99A1E' }, { c: [24, 24], unit: 0.24, ow: 2.6 });
    },
  },
  heart: {
    label: '爱心',
    purpose: '顾客道谢时飘出来的爱心',
    draw(p, s) {
      return p.shape(heart, { base: s.palette.accent.berry, light: '#FFA3B8', dark: '#B8324F' }, { c: [24, 23], unit: 0.24, ow: 2.6 });
    },
  },
};

export const UI_IDS = Object.keys(UI);
