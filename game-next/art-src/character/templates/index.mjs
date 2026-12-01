// 纸娃娃的全部渲染函数。rig.json 里的 template 字段对应这里的键。
// 每个函数收一组变量，返回一张独立 SVG 的字符串（画布 1024×1536）。
import * as body from './body.mjs';
import * as dress from './dress.mjs';
import * as face from './face.mjs';
import * as hair from './hair.mjs';
import * as makeup from './makeup.mjs';
import * as wear from './wear.mjs';

export const TEMPLATES = {
  shadow: () => body.shadow(),
  'body.back': body.back,
  'body.front': body.front,
  'eyes.open': face.open,
  'eyes.closed': () => face.closed(),
  mouth: () => face.mouth(),
  'hair.back': hair.back,
  'hair.front': hair.front,
  dress: dress.dress,
  shoes: wear.shoes,
  'crown.gold': () => wear.crownGold(),
  'crown.pearl': () => wear.crownPearl(),
  'crown.bow': () => wear.crownBow(),
  'crown.flower': () => wear.crownFlower(),
  'bag.heart': () => wear.bagHeart(),
  'bag.star': () => wear.bagStar(),
  'wand.star': () => wear.wandStar(),
  'wand.heart': () => wear.wandHeart(),
  'wand.rainbow': () => wear.wandRainbow(),
  wings: makeup.wings,
  lips: makeup.lips,
  blush: makeup.blush,
  eyeshadow: makeup.eyeshadow,
};
