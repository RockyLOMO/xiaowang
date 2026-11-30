import { Rng } from '../core/rng';
import type { Game } from '../game';
import { artNode } from '../ui/art';
import { h, mount } from '../ui/dom';
import { candyBtn } from '../ui/feedback';
import type { Scene } from '../ui/shell';

interface Card {
  word: string;
  icon: string;
  line: string;
  zh: string;
  asset?: string;
}

interface Topic {
  title: string;
  icon: string;
  instruction: string;
  dialogue?: boolean;
  cards: Card[];
}

const TOPICS: Topic[] = [
  { title: '甜品点餐', icon: '🍰', instruction: '把客人点的东西递给她。', cards: [
    { word: 'cake', icon: '🍰', line: 'Can I have some cake, please?', zh: '请给我一些蛋糕，好吗？' },
    { word: 'cookie', icon: '🍪', line: 'Can I have a cookie, please?', zh: '请给我一块饼干，好吗？' },
    { word: 'milk', icon: '🥛', line: 'I would like some milk, please.', zh: '我想要一些牛奶。' },
    { word: 'juice', icon: '🧃', line: 'I would like some juice, please.', zh: '我想要一些果汁。' },
  ] },
  { title: '五官认读', icon: '👀', instruction: '找出英语说的是哪个部位。', cards: [
    { word: 'eye', icon: '👁️', line: 'Point to one eye.', zh: '指一指一只眼睛。' },
    { word: 'nose', icon: '👃', line: 'Touch your nose.', zh: '摸摸你的鼻子。' },
    { word: 'mouth', icon: '👄', line: 'Point to your mouth.', zh: '指一指你的嘴巴。' },
    { word: 'ear', icon: '👂', line: 'Touch one ear.', zh: '摸摸你的一只耳朵。' },
  ] },
  { title: '动物朋友', icon: '🐾', instruction: '找出朋友说到的小动物。', cards: [
    { word: 'cat', icon: '🐱', asset: 'pet.cat', line: 'Can you find the cat?', zh: '你能找到小猫吗？' },
    { word: 'dog', icon: '🐶', asset: 'pet.dog', line: 'Can you find the dog?', zh: '你能找到小狗吗？' },
    { word: 'rabbit', icon: '🐰', asset: 'pet.rabbit', line: 'Look at the rabbit!', zh: '看看那只兔子！' },
  ] },
  { title: '礼貌对话', icon: '💬', instruction: '选一句合适的英文回答。', dialogue: true, cards: [
    { word: 'hello', icon: '👋', line: 'Hello, friend!', zh: '你好，朋友！' },
    { word: 'thank you', icon: '🎁', line: 'Here is a gift for you.', zh: '这是送给你的礼物。' },
    { word: "you're welcome", icon: '💛', line: 'Thank you for the cake!', zh: '谢谢你的蛋糕！' },
    { word: 'goodbye', icon: '🌙', line: 'See you tomorrow!', zh: '明天见！' },
  ] },
];

export function englishScene(game: Game): Scene {
  const rng = new Rng(Date.now());
  let root: HTMLElement | null = null;
  let topic = TOPICS[0];
  let deck: Card[] = [];
  let index = 0;
  let choices: Card[] = [];
  let inSentences = game.s.settings.curriculum === 'g2';
  let showEnglish = false;
  let showChinese = false;
  let listened = false;
  let wrong = new Set<Card>();
  let done = false;
  let saving = false;
  let feedback = '';

  const word = (card: Card) => game.content.word(card.word)!;

  function startQuestion(): void {
    const card = deck[index];
    choices = rng.shuffle([card, ...rng.shuffle(topic.cards.filter((choice) => choice !== card)).slice(0, 2)]);
    showEnglish = showChinese = listened = done = false;
    wrong = new Set();
    feedback = topic.instruction;
    draw();
  }

  function startTopic(selected: Topic): void {
    game.voice.stop();
    topic = selected;
    deck = rng.shuffle(topic.cards);
    index = 0;
    startQuestion();
  }

  async function answer(choice: Card, canListen: boolean): Promise<void> {
    if (done || saving || wrong.has(choice)) return;
    if (canListen && !listened && !showEnglish && !showChinese) {
      feedback = '先听题目，或点「看英文」。';
      draw();
      root?.querySelector<HTMLButtonElement>('.english-listen')?.focus();
      return;
    }
    if (choice !== deck[index]) {
      wrong.add(choice);
      feedback = '再试一次吧。可以重听，也可以看提示。';
      game.audio.gentle();
      draw();
      root?.querySelector<HTMLButtonElement>('.english-option:not(:disabled)')?.focus();
      return;
    }
    saving = true;
    draw();
    const saved = await game.do({
      type: 'learning', skillIds: [`en.word.${choice.word}`],
      outcome: wrong.size || showChinese || showEnglish ? 'hinted' : 'independent',
      label: `英语屋 · ${topic.title}`,
    });
    saving = false;
    if (!root) return;
    if (saved) {
      done = true;
      feedback = index === deck.length - 1 ? '这一组完成啦！' : '选对啦！跟着示范读一句。';
      game.audio.sparkle();
      game.speakEn(topic.dialogue ? word(choice).en : choice.line);
    } else {
      feedback = '这次进度没能保存，点选项再试一次。';
    }
    draw();
    root.querySelector<HTMLButtonElement>(saved ? '.english-next' : '.english-option:not(:disabled)')?.focus();
  }

  function draw(): void {
    if (!root) return;
    const card = deck[index];
    const fullLine = inSentences || topic.dialogue;
    const prompt = fullLine ? card.line : word(card).en;
    const example = topic.dialogue ? word(card).en : card.line;
    const settings = game.s.settings;
    const systemVoice = typeof speechSynthesis !== 'undefined' && typeof SpeechSynthesisUtterance !== 'undefined';
    const canListen = settings.voice && (systemVoice || (!fullLine && settings.voiceEn !== 'system'));
    const reveal = showEnglish || !canListen || done;
    mount(root, h('div', { class: 'english-room' },
      h('aside', { class: 'english-sidebar' },
        h('h1', null, '星光英语屋'),
        h('p', null, '听一听，选一选。选对后再跟读一句。'),
        h('div', { class: 'english-topics', role: 'group', 'aria-label': '英语主题' },
          TOPICS.map((entry) => h('button', {
            type: 'button', 'aria-pressed': String(topic === entry), disabled: saving || null,
            onclick: () => {
              startTopic(entry);
              root?.querySelector<HTMLButtonElement>('.english-topics [aria-pressed="true"]')?.focus();
            },
          }, `${entry.icon} ${entry.title}`)),
        ),
      ),
      h('section', { class: 'glass-card english-board', 'aria-label': '英语练习' },
        h('div', { class: 'row wrap english-board-top' },
          h('h2', { class: 'section-title' }, topic.title),
          h('span', { class: 'english-progress' }, `${index + 1} / ${deck.length}`),
        ),
        !topic.dialogue && settings.curriculum === 'both' ? h('div', { class: 'row wrap', role: 'group', 'aria-label': '练习难度' },
          [false, true].map((sentences) => h('button', {
            type: 'button', class: `mini-chip${inSentences === sentences ? ' active' : ''}`,
            'aria-pressed': String(inSentences === sentences), disabled: saving || null,
            onclick: () => {
              if (inSentences === sentences) return;
              inSentences = sentences;
              startTopic(topic);
              root?.querySelector<HTMLButtonElement>('.mini-chip.active')?.focus();
            },
          }, sentences ? '短句' : '单词')),
        ) : null,
        h('div', { class: 'english-question' },
          h('p', { lang: reveal ? 'en' : 'zh-CN' }, done ? example : reveal ? prompt : '听完再选一选'),
          done ? h('span', null, topic.dialogue ? word(card).zh : card.zh) :
            showChinese ? h('span', null, fullLine ? card.zh : word(card).zh) : null,
        ),
        h('div', { class: 'row wrap english-tools' },
          settings.voice && (canListen || done) ? candyBtn(done ? '🔊 听示范' : '🔊 听题目', 'purple', () => {
            listened = true;
            game.speakEn(done ? example : prompt);
          }, { class: 'english-listen', disabled: saving || null }) : null,
          !reveal ? candyBtn('看英文', 'cream', () => {
            showEnglish = true;
            draw();
            root?.querySelector<HTMLButtonElement>('.english-option:not(:disabled)')?.focus();
          }, { disabled: saving || null }) : null,
          !done && !showChinese ? candyBtn('中文提示', 'cream', () => {
            showChinese = true;
            draw();
            root?.querySelector<HTMLButtonElement>('.english-option:not(:disabled)')?.focus();
          }, { disabled: saving || null }) : null,
        ),
        h('div', { class: 'english-options' }, choices.map((choice) => h('button', {
          type: 'button', class: `english-option${done && choice === card ? ' correct' : wrong.has(choice) ? ' retry' : ''}`,
          'aria-label': topic.dialogue ? word(choice).en : word(choice).zh,
          disabled: (done || saving || wrong.has(choice)) || null,
          onclick: () => void answer(choice, canListen),
        }, choice.asset ? artNode(game.content, choice.asset, { size: 66 }) : h('span', { class: 'english-picture', 'aria-hidden': 'true' }, choice.icon),
        topic.dialogue ? h('span', { lang: 'en' }, word(choice).en) : null))),
        h('p', { class: 'english-feedback', role: 'status' }, feedback),
        done ? candyBtn(index === deck.length - 1 ? '再练一组' : '下一题', 'mint', () => {
          game.voice.stop();
          if (++index === deck.length) startTopic(topic);
          else startQuestion();
          root?.querySelector<HTMLButtonElement>('.english-listen, .english-option')?.focus();
        }, { class: 'english-next' }) : null,
      ),
    ));
  }

  return {
    mount(view) {
      root = view;
      startTopic(topic);
    },
    unmount() {
      root = null;
      game.voice.stop();
    },
  };
}
