/**
 * 星光英语屋的题目：8 个主题，每个 3–4 张卡片。
 * 放在规则核心里（不碰 DOM），奖励规则和单元测试都按这里的主题 id 来核对。
 * 卡片的画面有四种画法：icon 是一个表情符号；asset 是素材清单里的 assetId；
 * color 是一团颜料（颜色主题）；flower 是魔法花园里的一种花。
 */
import type { FlowerId } from './types';

export interface EnglishCard {
  /** skills.json 里的单词 id */
  word: string;
  icon?: string;
  asset?: string;
  color?: string;
  flower?: FlowerId;
  /** 客人说的句子（短句模式念整句） */
  line: string;
  zh: string;
}

export interface EnglishTopic {
  id: string;
  title: string;
  icon: string;
  instruction: string;
  /** 对话类主题：念的是别人对你说的话，要选出合适的回答 */
  dialogue?: boolean;
  cards: EnglishCard[];
}

export const ENGLISH_TOPICS: readonly EnglishTopic[] = [
  { id: 'food', title: '甜品点餐', icon: '🍰', instruction: '把客人点的东西递给她。', cards: [
    { word: 'cake', icon: '🍰', line: 'Can I have some cake, please?', zh: '请给我一些蛋糕，好吗？' },
    { word: 'cookie', icon: '🍪', line: 'Can I have a cookie, please?', zh: '请给我一块饼干，好吗？' },
    { word: 'milk', icon: '🥛', line: 'I would like some milk, please.', zh: '我想要一些牛奶。' },
    { word: 'juice', icon: '🧃', line: 'I would like some juice, please.', zh: '我想要一些果汁。' },
  ] },
  { id: 'body', title: '五官认读', icon: '👀', instruction: '找出英语说的是哪个部位。', cards: [
    { word: 'eye', icon: '👁️', line: 'Point to one eye.', zh: '指一指一只眼睛。' },
    { word: 'nose', icon: '👃', line: 'Touch your nose.', zh: '摸摸你的鼻子。' },
    { word: 'mouth', icon: '👄', line: 'Point to your mouth.', zh: '指一指你的嘴巴。' },
    { word: 'ear', icon: '👂', line: 'Touch one ear.', zh: '摸一摸你的一只耳朵。' },
  ] },
  { id: 'animals', title: '动物朋友', icon: '🐾', instruction: '找出朋友说到的小动物。', cards: [
    { word: 'cat', icon: '🐱', asset: 'pet.cat', line: 'Can you find the cat?', zh: '你能找到小猫吗？' },
    { word: 'dog', icon: '🐶', asset: 'pet.dog', line: 'Can you find the dog?', zh: '你能找到小狗吗？' },
    { word: 'rabbit', icon: '🐰', asset: 'pet.rabbit', line: 'Look at the rabbit!', zh: '看看那只兔子！' },
  ] },
  { id: 'colors', title: '五颜六色', icon: '🎨', instruction: '听一听，找出这个颜色。', cards: [
    { word: 'red', color: '#EF4444', line: 'The apple is red.', zh: '苹果是红色的。' },
    { word: 'blue', color: '#3B82F6', line: 'The sky is blue.', zh: '天空是蓝色的。' },
    { word: 'yellow', color: '#FACC15', line: 'The star is yellow.', zh: '星星是黄色的。' },
    { word: 'pink', color: '#F472B6', line: 'My dress is pink.', zh: '我的裙子是粉色的。' },
  ] },
  { id: 'clothes', title: '我的衣物', icon: '👗', instruction: '找出客人说的衣物。', cards: [
    { word: 'dress', asset: 'item.dress_pink', line: 'I want a pink dress.', zh: '我想要一条粉色裙子。' },
    { word: 'shoes', asset: 'item.shoes_pink', line: 'Put on your shoes.', zh: '穿上你的鞋子。' },
    { word: 'crown', asset: 'item.crown_gold', line: 'The crown is gold.', zh: '皇冠是金色的。' },
    { word: 'bag', asset: 'item.bag_heart', line: 'This is my bag.', zh: '这是我的包包。' },
  ] },
  { id: 'furniture', title: '家里家具', icon: '🛋️', instruction: '找出这个家具。', cards: [
    { word: 'bed', asset: 'furn.bed', line: 'The cat is on the bed.', zh: '小猫在床上。' },
    { word: 'table', asset: 'furn.table', line: 'The cup is on the table.', zh: '杯子在桌子上。' },
    { word: 'sofa', asset: 'furn.sofa', line: 'Sit on the sofa.', zh: '坐在沙发上。' },
    { word: 'lamp', asset: 'furn.lamp', line: 'Turn on the lamp.', zh: '打开台灯。' },
  ] },
  { id: 'garden', title: '花园植物', icon: '🌻', instruction: '听听花园里开了什么花。', cards: [
    { word: 'rose', flower: 'rose', line: 'The rose is red.', zh: '玫瑰是红色的。' },
    { word: 'tulip', flower: 'tulip', line: 'The tulip is pink.', zh: '郁金香是粉色的。' },
    { word: 'sunflower', flower: 'sunflower', line: 'The sunflower is yellow.', zh: '向日葵是黄色的。' },
    { word: 'lily', flower: 'lily', line: 'The lily is white.', zh: '百合花是白色的。' },
  ] },
  { id: 'manners', title: '礼貌对话', icon: '💬', instruction: '选一句合适的英文回答。', dialogue: true, cards: [
    { word: 'hello', icon: '👋', line: 'Hello, friend!', zh: '你好，朋友！' },
    { word: 'thank you', icon: '🎁', line: 'Here is a gift for you.', zh: '这是送给你的礼物。' },
    { word: "you're welcome", icon: '💛', line: 'Thank you for the cake!', zh: '谢谢你的蛋糕！' },
    { word: 'goodbye', icon: '🌙', line: 'See you tomorrow!', zh: '明天见！' },
  ] },
];

export const englishTopic = (id: string): EnglishTopic | undefined => ENGLISH_TOPICS.find((t) => t.id === id);
