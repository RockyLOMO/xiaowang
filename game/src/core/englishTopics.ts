/**
 * 星光英语屋的题目：每组 3–4 张不同卡片。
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
  picture?: 'fruit' | 'kitchen' | 'pet' | 'position' | 'weather' | 'quantity';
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
  { id: 'fruit', title: '水果篮', icon: '🍓', instruction: '听一听，从果篮里选出这种水果。', cards: [
    { word: 'strawberry', picture: 'fruit', line: 'Here is a strawberry.', zh: '这是一颗草莓。' },
    { word: 'blueberry', picture: 'fruit', line: 'I found some blueberries.', zh: '我找到几颗蓝莓。' },
    { word: 'peach', picture: 'fruit', line: 'Pick a peach for the picnic.', zh: '选一个桃子带去野餐。' },
    { word: 'cherry', picture: 'fruit', line: 'Put some cherries on the cake.', zh: '在蛋糕上放几颗樱桃。' },
  ] },
  { id: 'kitchen', title: '厨房工具', icon: '🥣', instruction: '听一听，要用哪件厨房工具？', cards: [
    { word: 'bowl', picture: 'kitchen', line: 'Mix the eggs in the bowl.', zh: '在碗里搅拌鸡蛋。' },
    { word: 'spoon', picture: 'kitchen', line: 'Stir with a spoon.', zh: '用勺子搅一搅。' },
    { word: 'cup', picture: 'kitchen', line: 'Pour some milk into the cup.', zh: '把一点牛奶倒进杯子。' },
    { word: 'plate', picture: 'kitchen', line: 'Put the cake on a plate.', zh: '把蛋糕放在盘子上。' },
  ] },
  { id: 'petActions', title: '照顾小伙伴', icon: '🐾', instruction: '听听小伙伴在做什么。', cards: [
    { word: 'eat', picture: 'pet', line: 'The rabbit is eating.', zh: '兔子在吃东西。' },
    { word: 'sleep', picture: 'pet', line: 'The rabbit is sleeping.', zh: '兔子在睡觉。' },
    { word: 'wash', picture: 'pet', line: 'Let’s wash the rabbit.', zh: '我们给兔子洗个澡吧。' },
    { word: 'play', picture: 'pet', line: 'The rabbit is playing with a ball.', zh: '兔子在玩球。' },
  ] },
  { id: 'position', title: '球在哪里', icon: '🧺', instruction: '听一听，小球在哪里？', cards: [
    { word: 'left', picture: 'position', line: 'The ball is to the left of the basket.', zh: '小球在篮子左边。' },
    { word: 'right', picture: 'position', line: 'The ball is to the right of the basket.', zh: '小球在篮子右边。' },
    { word: 'in', picture: 'position', line: 'The ball is in the basket.', zh: '小球在篮子里面。' },
    { word: 'under', picture: 'position', line: 'The ball is under the basket.', zh: '小球在篮子下面。' },
  ] },
  { id: 'weather', title: '小镇天气', icon: '☀️', instruction: '听听小镇今天的天气。', cards: [
    { word: 'sunny', picture: 'weather', line: 'It is sunny today.', zh: '今天是晴天。' },
    { word: 'cloudy', picture: 'weather', line: 'It is cloudy this morning.', zh: '今天早上多云。' },
    { word: 'rainy', picture: 'weather', line: 'It is rainy. Take your umbrella.', zh: '下雨了，带上伞。' },
    { word: 'snowy', picture: 'weather', line: 'It is snowy. Look at the snowflakes!', zh: '下雪啦，看看雪花！' },
  ] },
  { id: 'quantity', title: '数星星', icon: '⭐', instruction: '听到几颗星星就选哪张图。', cards: [
    { word: 'one', picture: 'quantity', line: 'I see one star.', zh: '我看见一颗星星。' },
    { word: 'two', picture: 'quantity', line: 'I see two stars.', zh: '我看见两颗星星。' },
    { word: 'three', picture: 'quantity', line: 'I see three stars.', zh: '我看见三颗星星。' },
    { word: 'four', picture: 'quantity', line: 'I see four stars.', zh: '我看见四颗星星。' },
  ] },
];

export const englishTopic = (id: string): EnglishTopic | undefined => ENGLISH_TOPICS.find((t) => t.id === id);
