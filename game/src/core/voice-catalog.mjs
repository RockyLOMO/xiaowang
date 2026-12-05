/**
 * 统一语音目录：游戏里孩子能听到的每一段英文 → 一个稳定的片段 id（= 声音包里 mp3 的文件名）。
 *
 * 纯 ESM、零 import：浏览器（运行时按文本查片段）和 Node 脚本（生成 / 清单 / 检查）共用同一份。
 * 所以这里不能 import 任何东西：运行时里写死的表（SORT_THINGS、TOYS、FLOWERS、英语屋卡片、界面文案……）
 * 都抄一份在这里，tests/unit/voiceCatalog.test.ts 会拿真正的运行时生成器逐条核对，抄漏或抄错会红。
 *
 * 规则：
 * - 目录来自 public/content/*.json（raw）+ 运行时写死的表；文本和展示、朗读同源。
 * - 已有 344 段音频的 id 必须原样保留：词表用 word.id，物品 / 家具用英文名，14 句固定短语用小写文本
 *   （和 scripts/spoken-list.mjs、Content.clipKey 同一套规则）；同一段英文只留第一个来源。
 * - 新片段用 clipId(text)；需要显式 id 的（数字、运算词、句框）用 num- / op- / fr- 前缀。
 * - plan(text)：整句优先；否则按锚定的正则拼片段（数字、运算词、句框、多件心愿、点单）；都没有就返回 null，交给系统 TTS。
 * - 拼句片段里不能只有标点：生成脚本会判「太短」失败（scripts/gen-voice.mjs 要求 ≥ 0.25 秒），
 *   所以句尾的 ! / ? 和列表中间的逗号都跟着相邻的那件物品走（fr-wish-a-bang-… / fr-wish-bang-… / fr-wish-ask-… / fr-wish-comma-…）。
 */

/** 展示文本的空白统一成单个空格 */
const WS = /\s+/g;
const ID_RE = /^[a-z0-9_-]+$/;
/** 占位符（{petName}、$param）不能进目录：它们在运行时才填，填完的文本没法穷举 */
const PLACEHOLDER_RE = /[{}]/;
/**
 * 只差结尾标点的两段英文（"Give One" / "Give one."）整理成文件名后是同一个 id，但它们是两句不同的话，
 * 各需要一段音频。冲突时按结尾标点给第二句一个稳定的后缀（-dot / -bang / -ask / -plain）。
 */
const TAIL_SUFFIX = { '.': 'dot', '!': 'bang', '?': 'ask', ',': 'comma', ':': 'colon', ';': 'semi', plain: 'plain' };
const tailSuffix = (text) => TAIL_SUFFIX[text.trim().slice(-1)] ?? TAIL_SUFFIX.plain;

export function normalizeText(text) {
  return String(text ?? '').replace(WS, ' ').trim().toLowerCase();
}

/** 片段 id：和 scripts/spoken-list.mjs、Content.clipKey 一致（"ice cream" → ice-cream） */
export function clipId(text) {
  return normalizeText(text).replace(/[^a-z0-9_-]+/g, '-').replace(/-$/, '');
}

/** 朗读文本的哈希（FNV-1a 32 位，和 core/rng.ts 的 hashSeed 同一算法），用来判断一段音频要不要重做 */
export function textHash(text) {
  const s = normalizeText(text);
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

// ───────────────────────── 数字与片段 ─────────────────────────

const ONES = [
  'zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten',
  'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen',
];
const TENS = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];
/** 0..100 的自然英语读法（twenty-one、one hundred） */
function numberWord(n) {
  if (n < 20) return ONES[n];
  if (n === 100) return 'one hundred';
  const unit = n % 10;
  return unit ? `${TENS[Math.floor(n / 10)]}-${ONES[unit]}` : TENS[Math.floor(n / 10)];
}
/** 片段规则里出现的数字：0..100，不带前导零 */
const NUM = '(0|[1-9]\\d{0,2})';
const inRange = (digits) => {
  const n = Number(digits);
  return n >= 0 && n <= 100 ? n : null;
};

// ───────────────────────── 句型渲染（照抄 core/english.ts） ─────────────────────────

/** 这些名词是不可数或复数，前面不加 a / an */
const NO_ARTICLE = new Set(['wings', 'lips', 'cheeks', 'shoes', 'tails', 'buns', 'hair']);

function articleFor(phrase) {
  const words = phrase.trim().toLowerCase().split(/\s+/);
  if (NO_ARTICLE.has(words[words.length - 1])) return '';
  return /^[aeiou]/.test(words[0] ?? '') ? 'an' : 'a';
}

/** 把句型里的 {a} {b} {c}… {pet} {furniture} {art} {artA} 换成真实内容，返回整句 */
function renderPattern(template, phrases, extra = {}) {
  let out = '';
  let buf = '';
  let slot = 0;
  for (let i = 0; i < template.length; ) {
    if (template[i] === '{') {
      const j = template.indexOf('}', i);
      const tok = template.slice(i + 1, j);
      i = j + 1;
      if (/^[a-h]$/.test(tok) || tok === 'pet' || tok === 'furniture') {
        out += buf;
        buf = '';
        out += phrases[slot] ?? '';
        slot++;
      } else if (tok === 'art' || tok === 'artA') {
        const art = articleFor(phrases[slot] ?? '');
        if (!art) {
          // 没有冠词时连同后面的空格一起省掉
          if (template[i] === ' ') i++;
          continue;
        }
        buf += tok === 'artA' ? art[0].toUpperCase() + art.slice(1) : art;
      } else if (typeof extra[tok] === 'string') {
        buf += extra[tok];
      } else {
        buf += tok;
      }
    } else {
      buf += template[i];
      i++;
    }
  }
  return out + buf;
}

const KIND_OF = {
  dress: 'dress',
  shoes: 'shoes',
  lips: 'makeup',
  blush: 'makeup',
  eyeshadow: 'makeup',
  crown: 'accessory',
  bag: 'accessory',
  wings: 'accessory',
  wand: 'accessory',
  hairStyle: 'hair',
  hairColor: 'hair',
};
const kindOfSlot = (slot) => KIND_OF[slot] ?? 'dress';

/** 「N 朵红玫瑰」的英文说法（core/garden.ts 的 flowerEn） */
const flowerEn = (spec, count) => `${count} ${spec.colorEn} ${count > 1 ? spec.plural : spec.en}`;

// ───────────────────────── 运行时写死的表（抄自 src/，单测会核对） ─────────────────────────

/** core/playActivities.ts 的 SORT_THINGS：整理玩具 / 找物房间里那 9 件东西的英文名（按原样朗读） */
const SORT_THINGS = ['Teddy Bear', 'Toy Phone', 'Toy Kitchen', 'Bookshelf', 'Wall Shelf', 'Desk', 'Flower', 'Plant', 'Bouquet Rack'];
/** activities/petPlay.ts 的 TOYS */
const PET_TOYS = ['Teddy Bear', 'Bow', 'Toy Phone', 'Flower', 'Toy Kitchen', 'Plant'];
/** activities/petPlay.ts 里走路线时读的方向 */
const DIRECTIONS = ['Up', 'Down', 'Left', 'Right', 'Move'];
/** core/garden.ts 的 FLOWERS（英文名、复数、颜色） */
const FLOWERS = [
  { id: 'rose', en: 'rose', plural: 'roses', colorEn: 'red' },
  { id: 'tulip', en: 'tulip', plural: 'tulips', colorEn: 'pink' },
  { id: 'sunflower', en: 'sunflower', plural: 'sunflowers', colorEn: 'yellow' },
  { id: 'lily', en: 'lily', plural: 'lilies', colorEn: 'white' },
  { id: 'daisy', en: 'daisy', plural: 'daisies', colorEn: 'white' },
  { id: 'lavender', en: 'lavender sprig', plural: 'lavender sprigs', colorEn: 'purple' },
  { id: 'carnation', en: 'carnation', plural: 'carnations', colorEn: 'pink' },
  { id: 'bluebell', en: 'bluebell', plural: 'bluebells', colorEn: 'blue' },
];
/** core/types.ts 的 SHAPE_KINDS：收银台图形题读的就是这些 id */
const SHAPES = ['rectangle', 'square', 'triangle', 'circle'];
/** core/types.ts 的容器：厨房第一步读「Take a plate.」 */
const VESSELS = ['plate', 'cup', 'glass'];
/** activities/roomEditor.ts 的 PET_LABELS：按钮上的英文 + 照顾时读的那句 */
const PET_BUTTONS = { feed: 'Feed', pet: 'Pat', play: 'Play', brush: 'Brush', wash: 'Bath', sleep: 'Sleep' };
const PET_ACTION_LINES = {
  feed: 'Feed the pet.', pet: 'Pat the pet.', play: "Let's play ball!", brush: 'Brush its fur.', wash: 'Give it a bath.', sleep: 'Time for bed.',
};
/** activities/roomEditor.ts 里小伙伴的心愿台词 */
const PET_WISH_LINES = {
  feed: 'Feed me, please!', pet: 'Pat me, please!', play: 'Play ball with me!', brush: 'Brush my fur, please!', wash: 'Give me a bath!', sleep: 'Time for bed.',
};
/** ui/kit.ts openDialogue 的 linesEn；清单里没有的居民走「Hello, I am …」 */
const NPC_LINES = {
  mimi: 'Hello! I am Mimi, your town guide. Tap me if you need help.',
  princess: 'Hello! I love dresses and crowns. Shall we dress up?',
  bear: 'Hello! I love cake. Let’s bake something together!',
  kitty: 'Hello! I love pink bows. Would you help me choose a hairstyle?',
  fox: 'Hello! I love orange flowers and peach juice.',
  sheep: 'Hello! I love soft things. Let’s turn on a lamp when it rains.',
};
/** scenes/town.ts 的 RESIDENTS（名字 + 台词），以及米米兔拼好图之后的台词 */
const TOWN_RESIDENTS = [
  { en: 'Mimi', line: 'My magic picture fell apart. Can you help me put it back together?' },
  { en: 'Honey Bear', line: 'Can you help me make and share treats at the bakery?' },
  { en: 'Kitty', line: 'My toys are all mixed up. Can you help me tidy up?' },
  { en: 'Garden Fox', line: 'Can you help me make a flower pattern in the garden?' },
  { en: 'Cloud Sheep', line: 'Your pet wants to play! Can you bring a ball?' },
];
const TOWN_MIMI_DONE = 'Thank you for fixing my picture! Shall we play again?';
/** ui/shell.ts 的 TITLE_EN */
const SCENE_TITLES = ['Dream Town', 'My Secret House', 'Dress-Up Salon', 'Magic Bakery', 'Magic Garden', 'Town Boutique', 'My Album', 'English Room'];
/** scenes/english.ts 的 TOPIC_EN */
const TOPIC_TITLES = [
  'Dessert Orders', 'Face and Ears', 'Animal Friends', 'Colors', 'Clothes', 'Furniture', 'Garden Plants', 'Good Manners',
  'Fruit Basket', 'Kitchen Tools', 'Pet Actions', 'Where Is the Ball?', 'Town Weather', 'Count the Stars',
];
/** ui/bilingual.ts 的 ITEM_CATEGORY_EN */
const ITEM_CATEGORIES = ['Hair', 'Dresses', 'Shoes', 'Accessories', 'Makeup', 'Pet Accessories'];
/** activities/roomEditor.ts 的家具目录分类和筛选 */
const FURNITURE_GROUPS = ['All Types', 'Living', 'Bedroom', 'Pets', 'Toys', 'Bakery', 'Decor'];
const ROOM_FILTERS = ['My Furniture', 'All', 'Shop'];
/**
 * activities/roomEditor.ts 里写死的 TIME_INFO / WEATHER_INFO / CHAR_INFO：切换时段、天气、人物动作时读的那一句。
 * 源码改了文案要同步改这里并补音频（tests/unit/voiceCatalog.test.ts 会读源码逐条核对）。
 */
const ROOM_TIMES = ['Good morning! The sun is rising.', 'It is daytime! Sunny and bright.', 'Good evening! Sunset time.', 'Good night! Time to rest.'];
const ROOM_WEATHER = ['It is sunny today!', 'It is rainy! Listen to the rain.', 'It is snowy! Look at the snow.'];
const ROOM_CHARACTER_LINES = ['I am ready to play!', 'Time for bed. Good night!', "La la la! Let's sing a song!", "Let's dance together!", 'Hello! Nice to see you!', 'Jump, jump, hooray!'];
/**
 * core/englishTopics.ts 的全部卡片：[主题, 单词 id, 句型 id（没有就是卡片自带的 line）, line]
 * 短句模式念的是「句型渲染出来的整句」，没有句型的卡片念 line。
 */
const ENGLISH_CARDS = [
  ['food', 'cake', null, 'Can I have some cake, please?'],
  ['food', 'cookie', null, 'Can I have a cookie, please?'],
  ['food', 'milk', null, 'I would like some milk, please.'],
  ['food', 'juice', null, 'I would like some juice, please.'],
  ['body', 'eye', null, 'Point to one eye.'],
  ['body', 'nose', null, 'Touch your nose.'],
  ['body', 'mouth', null, 'Point to your mouth.'],
  ['body', 'ear', null, 'Touch one ear.'],
  ['body', 'hand', 'room_hand', 'Wave your hand.'],
  ['body', 'foot', 'room_foot', 'Lift one foot.'],
  ['body', 'arm', 'room_arm', 'Bend your arm.'],
  ['body', 'leg', null, 'Stretch one leg.'],
  ['animals', 'cat', null, 'Can you find the cat?'],
  ['animals', 'dog', null, 'Can you find the dog?'],
  ['animals', 'rabbit', null, 'Look at the rabbit!'],
  ['animals', 'fox', 'room_fox', 'A fox is hiding in the garden.'],
  ['animals', 'sheep', 'room_sheep', 'This is a sheep.'],
  ['animals', 'duck', null, 'A duck is swimming.'],
  ['animals', 'owl', null, 'Look up! An owl is in the tree.'],
  ['colors', 'red', null, 'The apple is red.'],
  ['colors', 'blue', null, 'The sky is blue.'],
  ['colors', 'yellow', null, 'The star is yellow.'],
  ['colors', 'pink', null, 'My dress is pink.'],
  ['colors', 'gold', null, 'The crown is gold.'],
  ['colors', 'silver', null, 'The mirror is silver.'],
  ['colors', 'turquoise', null, 'The cup is turquoise.'],
  ['colors', 'gray', null, 'The clouds are gray.'],
  ['clothes', 'dress', null, 'I want a pink dress.'],
  ['clothes', 'shoes', null, 'Put on your shoes.'],
  ['clothes', 'crown', null, 'The crown is gold.'],
  ['clothes', 'bag', null, 'This is my bag.'],
  ['clothes', 'scarf', 'room_scarf', 'Wrap the scarf around your neck.'],
  ['clothes', 'headband', 'room_headband', 'Put on the headband.'],
  ['clothes', 'hair clip', 'room_hair_clip', 'The hair clip holds your hair in place.'],
  ['clothes', 'sandals', null, 'Wear your sandals at the beach.'],
  ['furniture', 'bed', null, 'The cat is on the bed.'],
  ['furniture', 'table', null, 'The cup is on the table.'],
  ['furniture', 'sofa', null, 'Sit on the sofa.'],
  ['furniture', 'lamp', null, 'Turn on the lamp.'],
  ['furniture', 'bookshelf', 'room_bookshelf', 'The books are on the bookshelf.'],
  ['furniture', 'mirror', 'room_mirror', 'Look in the mirror.'],
  ['furniture', 'wardrobe', 'room_wardrobe', 'Put the dress in the wardrobe.'],
  ['furniture', 'chair', null, 'Sit on the chair.'],
  ['garden', 'rose', null, 'The rose is red.'],
  ['garden', 'tulip', null, 'The tulip is pink.'],
  ['garden', 'sunflower', null, 'The sunflower is yellow.'],
  ['garden', 'lily', null, 'The lily is white.'],
  ['garden', 'leaf', 'room_leaf', 'This green part is a leaf.'],
  ['garden', 'stem', 'room_stem', 'The stem holds the flower up.'],
  ['garden', 'soil', null, 'The seed is in the soil.'],
  ['garden', 'petals', null, 'The petals surround the center.'],
  ['manners', 'hello', null, 'Hello, friend!'],
  ['manners', 'thank you', null, 'Here is a gift for you.'],
  ['manners', "you're welcome", null, 'Thank you for the cake!'],
  ['manners', 'goodbye', null, 'See you tomorrow!'],
  ['manners', 'please', null, 'What can you say to ask politely?'],
  ['manners', 'excuse me', null, 'What do you say when you need to get past someone?'],
  ['manners', 'sorry', null, 'You stepped on my foot.'],
  ['manners', 'good night', null, 'Sleep well. See you in the morning.'],
  ['fruit', 'strawberry', null, 'Here is a strawberry.'],
  ['fruit', 'blueberry', null, 'I found some blueberries.'],
  ['fruit', 'peach', null, 'Pick a peach for the picnic.'],
  ['fruit', 'cherry', null, 'Put some cherries on the cake.'],
  ['kitchen', 'bowl', null, 'Mix the eggs in the bowl.'],
  ['kitchen', 'spoon', null, 'Stir with a spoon.'],
  ['kitchen', 'cup', null, 'Pour some milk into the cup.'],
  ['kitchen', 'plate', null, 'Put the cake on a plate.'],
  ['kitchen', 'oven', 'room_oven', 'Bake the cookies in the oven.'],
  ['kitchen', 'whisk', 'room_whisk', 'Beat the eggs with a whisk.'],
  ['kitchen', 'spatula', 'room_spatula', 'Scrape the bowl with a spatula.'],
  ['kitchen', 'tray', null, 'Carry the cups on a tray.'],
  ['petActions', 'eat', null, 'The rabbit is eating.'],
  ['petActions', 'sleep', null, 'The rabbit is sleeping.'],
  ['petActions', 'wash', null, 'Let’s wash the rabbit.'],
  ['petActions', 'play', null, 'The rabbit is playing with a ball.'],
  ['position', 'left', null, 'The ball is to the left of the basket.'],
  ['position', 'right', null, 'The ball is to the right of the basket.'],
  ['position', 'in', null, 'The ball is in the basket.'],
  ['position', 'under', null, 'The ball is under the basket.'],
  ['weather', 'sunny', null, 'It is sunny today.'],
  ['weather', 'cloudy', null, 'It is cloudy this morning.'],
  ['weather', 'rainy', null, 'It is rainy. Take your umbrella.'],
  ['weather', 'snowy', null, 'It is snowy. Look at the snowflakes!'],
  ['quantity', 'one', null, 'I see one star.'],
  ['quantity', 'two', null, 'I see two stars.'],
  ['quantity', 'three', null, 'I see three stars.'],
  ['quantity', 'four', null, 'I see four stars.'],
];

/** 界面里出现的固定英文：按钮、页签、提示、反馈。tier 都是 1。 */
const UI_LITERALS = [
  // 顶部栏 / 外壳
  ['Town', 'ui'],
  // 页签（tabBar 切换时会读英文）
  ['Play', 'tab'], ['Arrange', 'tab'], ['Room', 'tab'],
  ['Care', 'tab'], ['Accessories', 'tab'], ['Location', 'tab'],
  ['Orders', 'tab'], ['Free Kitchen', 'tab'], ['Decorate the Bakery', 'tab'],
  ['Flower Beds', 'tab'], ['Bouquet Stand', 'tab'],
  ['Stickers', 'tab'], ['Photos', 'tab'], ['Recipes', 'tab'], ['Friends', 'tab'], ['Town Guide', 'tab'],
  ['Dress Up', 'tab'], ['Help a Guest', 'tab'], ['Fashion Show', 'tab'], ['Take a Photo', 'tab'],
  ['Furniture', 'tab'], ['Room Themes', 'tab'],
  // 通用按钮
  ['Listen', 'ui'], ['Listen Again', 'ui'], ['Close', 'ui'], ['Play Again', 'ui'], ['Free Play', 'ui'],
  ['Wish Round', 'ui'], ['Check', 'ui'], ['OK', 'ui'], ['Show Words', 'ui'], ['Next', 'ui'],
  ['Goodbye!', 'ui'], ['Later', 'ui'], ['Great!', 'ui'], ['Play Challenges', 'ui'],
  // 小屋
  ['Activities', 'ui'], ['Wake', 'ui'], ['Sleep', 'ui'], ['Night', 'ui'], ['Day', 'ui'], ['Rain', 'ui'], ['Sunny', 'ui'],
  ['Place', 'ui'], ['Buy', 'ui'], ['Cancel', 'ui'], ['Try', 'ui'], ['Preview', 'ui'], ['Previous', 'ui'],
  ['Placed', 'ui'], ['In another room', 'ui'], ['Ready', 'ui'], ['Done', 'ui'], ["Pet's Wish", 'ui'],
  ['My Little Friend', 'ui'], ['Play with Your Pet', 'ui'], ['Claim Welcome Pack', 'ui'],
  ['Tap furniture to try it.', 'tutorial'], ['Choose All to see more furniture.', 'tutorial'],
  ['Your pet looks happy!', 'feedback'],
  // 整理玩具 / 找物
  ['Toy Sorting', 'ui'], ['Find Objects', 'ui'], ['Next Round', 'ui'], ['Put Here', 'ui'],
  ['Toys', 'ui'], ['Reading Corner', 'ui'], ['Plants', 'ui'], ['Tall', 'ui'], ['Short', 'ui'],
  ['Tall Toys', 'ui'], ['Other Tall Objects', 'ui'], ['Short Objects', 'ui'],
  ['Pick a toy, then put it in a box.', 'tutorial'], ['Pick a toy, then tap its box, or drag it.', 'tutorial'],
  ['Listen, then tap the object.', 'tutorial'],
  ['Well Done!', 'feedback'], ['Try Again', 'feedback'], ['You found it!', 'feedback'],
  ['Look again.', 'feedback'], ['One more plant.', 'feedback'],
  ['Try a different place.', 'feedback'], ['All tidy!', 'feedback'],
  ['Some toys need a different place.', 'feedback'], ['Some toys still need a place.', 'feedback'],
  // 魔法拼图
  ['Magic Puzzle', 'ui'], ['Puzzle', 'ui'], ['Treasure Hunt', 'ui'], ['See Picture', 'ui'], ['Hide Picture', 'ui'],
  ['Tap two pieces to swap them.', 'tutorial'],
  ['Swap the pieces.', 'feedback'], ['Try the picture again.', 'feedback'], ['Treasure found!', 'feedback'],
  ['Puzzle complete!', 'feedback'],
  // 茶会时间
  ['Tea Time', 'ui'], ['It is tea time!', 'feedback'], ['Try again.', 'feedback'],
  // 数一数盘子
  ['Count the Plates', 'ui'], ['Compare', 'ui'], ['Take Away', 'ui'], ['Same', 'ui'], ['Split Ten', 'ui'],
  ['Left', 'ui'], ['Right', 'ui'], ['On the tray', 'ui'], ['Shared', 'ui'], ['10 portions', 'ui'],
  ['That is right!', 'feedback'], ['Count again.', 'feedback'],
  // 朋友分餐
  ['Share with Friends', 'ui'], ['Give One', 'ui'],
  ['Share any way you like.', 'tutorial'], ['Give each friend what they ask for.', 'tutorial'],
  ['Give everyone the same amount.', 'tutorial'],
  ['Thank you for sharing!', 'feedback'], ['Count the plates again.', 'feedback'],
  // 彩虹规律花束
  ['Rainbow Bouquet', 'ui'], ['Wrap Bouquet', 'ui'],
  ['Make any bouquet you like.', 'tutorial'], ['Look at the first flowers. Continue the pattern.', 'tutorial'],
  ['Your bouquet is ready!', 'feedback'], ['Look at the pattern again.', 'feedback'],
  // 厨房
  ['Plate', 'ui'], ['Add', 'ui'], ['Mix', 'ui'], ['Bake', 'ui'], ['Decorate', 'ui'], ['Stir', 'ui'],
  ['Add the Decorations', 'ui'], ['Ready to Serve', 'ui'],
  // 收银台
  ['Nearly there. Try again.', 'feedback'],
  // 陪小伙伴玩
  ['Match Pairs', 'ui'], ['Give Toys', 'ui'], ['Follow the Path', 'ui'], ['Turn Back', 'ui'],
  ['Turn over two cards.', 'tutorial'], ['Help your pet reach the toy.', 'tutorial'],
  ['All toys delivered!', 'feedback'], ['Well done!', 'feedback'], ['You got it!', 'feedback'],
  // 搭配记忆
  ['Outfit Memory', 'ui'], ['I Remember', 'ui'], ['See Again', 'ui'], ['Check Outfit', 'ui'], ['Save Outfit', 'ui'],
  ['Remember this outfit.', 'tutorial'], ['Dress your friend.', 'tutorial'],
  ['Choose items you own to save an outfit.', 'tutorial'],
  ['Try another item.', 'feedback'], ['The outfits match!', 'feedback'], ['Outfit saved.', 'feedback'],
  // 甜品屋
  ['Serve', 'ui'], ['Checkout', 'ui'],
  ['Delicious! Thank you!', 'feedback'], ['Delicious! Thank you for the treats.', 'feedback'],
  // 花园
  ['Pick seeds and tap a flower bed.', 'tutorial'],
  // 美妆间
  ['Me', 'ui'], ['Pet', 'ui'], ['Click an item to dress up!', 'ui'], ['Thank you! I love it!', 'feedback'],
  // 精品店
  ['Try On', 'ui'], ['Preview', 'ui'], ['It is yours now!', 'shop'],
  // 贴纸图鉴
  ['Collected', 'ui'], ['All Stickers', 'ui'], ['You can earn stickers by playing.', 'tutorial'],
  // 小镇地图
  ['Continue Puzzle', 'ui'], ['Help Mimi', 'ui'], ['Let’s Play', 'ui'], ['Free Puzzle', 'ui'],
  // 星光英语屋
  ['Phrases', 'ui'], ['Words', 'ui'], ['Show English', 'ui'], ['Chinese Hint', 'ui'],
  ['Listen, choose, and say it with us.', 'tutorial'], ['Listen and choose.', 'tutorial'],
  ['Listen and choose a picture.', 'tutorial'], ['Tap Listen to hear the question.', 'tutorial'],
  ['Listen first, or show the English words.', 'feedback'], ['Try again. You can listen or ask for a hint.', 'feedback'],
  ['Well done! Say it with us.', 'feedback'],
  ['The sound did not play. Read the words and choose.', 'feedback'],
  ['Round complete! Listen without hints next time to earn star coins.', 'feedback'],
  ['Progress could not be saved. Choose again to retry.', 'feedback'],
  // 奖励弹窗（presentJournal）
  ['Task complete!', 'feedback'], ['New milestone!', 'feedback'], ['New sticker!', 'feedback'],
];

/** 奖励弹窗的标题 + 「You earned N coins.」拼成的整句：N 在 0..100 里用片段拼，超出范围走系统 TTS */
const REWARD_PREFIXES = ['Task complete!', 'New milestone!', 'New sticker!'];
const escapeRe = (text) => normalizeText(text).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const REWARD_PREFIX_RE = REWARD_PREFIXES.map(escapeRe).join('|');
/** 一组候选名字拼成正则里的「或」：长的排前面，免得短的名字先匹配上把后面截断 */
const altOf = (texts) => {
  const list = [...new Set(texts.map((text) => normalizeText(text)).filter(Boolean))].sort((a, b) => b.length - a.length);
  return list.map(escapeRe).join('|');
};

// ───────────────────────── 目录构建 ─────────────────────────

const arr = (v) => (Array.isArray(v) ? v : []);
const obj = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? v : {});
const str = (v) => (typeof v === 'string' ? v : '');
/** scripts/spoken-list.mjs / Content.voiceKeyOf 的规则：不是字母数字和 - _ 的连续字符换成 - */
const voiceKeyOf = (id) => id.replace(/[^a-z0-9_-]+/gi, '-');

function build(raw) {
  const source = obj(raw);
  const entries = [];
  const byId = new Map();
  const sentenceByText = new Map();
  const fragmentByText = new Map();

  /** 这段文本用哪个 id：显式给的直接用；否则 clipId，被只差标点的另一句占了就加后缀 */
  const idOf = (clean, opts) => {
    if (opts.id) return opts.id;
    const base = clipId(clean);
    const taken = byId.get(base);
    if (!taken || taken.text.toLowerCase() === clean.toLowerCase()) return base;
    const suffixed = `${base}-${tailSuffix(clean)}`;
    const other = byId.get(suffixed);
    if (other && other.text.toLowerCase() !== clean.toLowerCase()) {
      throw new Error(`voice-catalog: 片段 id 重复：${suffixed}（${other.text} / ${clean}）`);
    }
    return suffixed;
  };

  /**
   * 加一条。同一段英文（同 kind）只留第一个：内容里的重名（词表 / 物品 / 家具 / 食谱）必须这样去重，
   * 否则会生成两份音频、或者把已有 mp3 改掉名字。
   * - 显式 id（已有 344 段、片段）撞上别的文本时直接报错：那些文件名是已经入库的音频，不能改。
   * - 没给 id 的整句用 clipId(text)；撞上只差结尾标点的另一句时加稳定后缀（见 TAIL_SUFFIX），再撞就报错。
   * - 目录里出现占位符、或者同一段英文被安了两个不同的 id，也直接报错。
   */
  const add = (text, category, tier = 1, opts = {}) => {
    const kind = opts.kind === 'fragment' ? 'fragment' : 'sentence';
    const clean = String(text ?? '').replace(WS, ' ').trim();
    const norm = clean.toLowerCase();
    if (!norm) return null;
    if (PLACEHOLDER_RE.test(clean) || clean.includes('$')) {
      throw new Error(`voice-catalog: 占位符不能进目录：${clean}`);
    }
    const textMap = kind === 'sentence' ? sentenceByText : fragmentByText;
    const same = textMap.get(norm);
    if (same) {
      if (same.id !== idOf(clean, opts) && opts.strict) {
        throw new Error(`voice-catalog: 同一段英文有两个 id：${clean}（${same.id}）`);
      }
      return same;
    }
    const id = idOf(clean, opts);
    if (!ID_RE.test(id)) throw new Error(`voice-catalog: 片段 id 不合法：${id}（${clean}）`);
    const clash = byId.get(id);
    if (clash) throw new Error(`voice-catalog: 片段 id 重复：${id}（${clash.text} / ${clean}）`);
    const entry = { id, text: clean, category, tier, kind };
    entries.push(entry);
    byId.set(id, entry);
    textMap.set(norm, entry);
    return entry;
  };
  /** 内容里的名字（词、物品、食谱、居民……）：和已有条目重名时保留已有的 */
  const name = (text, category) => add(text, category, 1, { strict: false });
  /** 运行时拼出来 / 写死的整句：重名但 id 不一样说明目录有歧义，报错 */
  const say = (text, category, tier = 1) => add(text, category, tier, { strict: true });
  /** 片段（数字、运算词、句框） */
  const piece = (id, text, category) => add(text, category, 1, { id, kind: 'fragment', strict: true });
  /** 第二批片段（多件心愿、点单用的句框和「冠词 + 物品名」） */
  const piece2 = (id, text, category) => add(text, category, 2, { id, kind: 'fragment', strict: true });

  const items = arr(obj(source.items).items);
  const furniture = arr(obj(source.items).furniture);
  const words = arr(obj(source.skills).words);
  const patterns = arr(obj(source.skills).patterns);
  const recipes = arr(obj(source.recipes).recipes);
  const ingredients = arr(obj(source.recipes).ingredients);
  const toppingIds = arr(obj(source.recipes).toppings);
  const npcs = arr(obj(source.npcs).npcs);
  const quests = arr(obj(source.quests).templates);
  const scenes = obj(source.scenes);
  const economy = obj(source.economy);

  // ── 1. 已有 344 段：词表、物品、家具、14 句固定短语（id 规则必须和 scripts/spoken-list.mjs 一致） ──
  for (const w of words) add(str(obj(w).en), 'word', 1, { id: voiceKeyOf(str(obj(w).id)), strict: false });
  for (const it of items) {
    const en = str(obj(it).en);
    if (en.trim()) add(en, 'item', 1, { id: voiceKeyOf(en) });
  }
  for (const f of furniture) {
    const en = str(obj(f).en);
    if (en.trim()) add(en, 'furniture', 1, { id: voiceKeyOf(en) });
  }
  for (const phrase of [
    'Feed the pet.', 'Pat the pet.', "Let's play ball!", 'Brush its fur.', 'Give it a bath.', 'Time for bed.',
    'Feed me, please!', 'Pat me, please!', 'Play ball with me!', 'Brush my fur, please!', 'Give me a bath!',
    'Turn on the light.', 'Turn off the light.', 'On the floor',
  ]) {
    say(phrase, 'phrase');
  }

  // ── 2. 内容里的其它名字 ──
  for (const r of recipes) name(str(obj(r).en), 'recipe');
  for (const i of ingredients) name(str(obj(i).en), 'ingredient');
  for (const p of arr(scenes.pets)) name(str(obj(p).en), 'pet');
  for (const a of arr(scenes.petActions)) name(str(obj(a).en), 'pet-action');
  for (const n of npcs) name(str(obj(n).en), 'npc');
  for (const t of SORT_THINGS) name(t, 'find');
  for (const t of PET_TOYS) name(t, 'pet-play');
  for (const d of DIRECTIONS) name(d, 'pet-play');
  // 陪小伙伴玩：它开口要玩具的那句（activities/petPlay.ts 的 give 模式）
  for (const toy of PET_TOYS) say(`Can I have the ${toy.toLowerCase()}?`, 'pet-play');
  for (const f of FLOWERS) name(f.en, 'garden');
  for (const [, label] of Object.entries(PET_BUTTONS)) name(label, 'pet');
  for (const [, line] of Object.entries(PET_ACTION_LINES)) name(line, 'pet');
  for (const [, line] of Object.entries(PET_WISH_LINES)) name(line, 'pet');

  // ── 3. 数字、运算词、句框（片段） ──
  for (let n = 0; n <= 100; n++) {
    piece(`num-${n}`, numberWord(n), 'number');
    piece(`num-${n}-q`, `${numberWord(n)}?`, 'number');
  }
  piece('op-plus', 'plus', 'fragment');
  piece('op-minus', 'minus', 'fragment');
  piece('fr-what-is', 'What is', 'fragment');
  piece('fr-you-earned', 'You earned', 'fragment');
  piece('fr-coins', 'coins.', 'fragment');

  // ── 4. 场景标题、页签、固定界面文案 ──
  for (const t of SCENE_TITLES) say(t, 'scene-title');
  for (const t of TOPIC_TITLES) say(t, 'ui');
  for (const t of ITEM_CATEGORIES) say(t, 'tab');
  for (const t of FURNITURE_GROUPS) say(t, 'ui');
  for (const t of ROOM_FILTERS) say(t, 'ui');
  for (const [text, category] of UI_LITERALS) say(text, category);

  // ── 5. 居民台词、小镇台词、任务步骤的英文半句 ──
  for (const n of npcs) {
    const id = str(obj(n).id);
    say(NPC_LINES[id] ?? `Hello, I am ${str(obj(n).en)}. Nice to meet you!`, 'npc-line');
  }
  for (const r of TOWN_RESIDENTS) {
    name(r.en, 'town');
    say(r.line, 'town');
  }
  say(TOWN_MIMI_DONE, 'town');
  for (const t of quests) {
    for (const text of arr(obj(t).stepTexts)) {
      const cut = str(text).indexOf(' / ');
      if (cut > 0) say(str(text).slice(0, cut), 'quest');
    }
  }

  // ── 6. 星光英语屋：每张卡片的整句（句型渲染或卡片自带的 line） ──
  const wordById = new Map(words.map((w) => [str(obj(w).id), str(obj(w).en)]));
  const patternById = new Map(patterns.map((p) => [str(obj(p).id), obj(p)]));
  for (const [, wordId, patternId, line] of ENGLISH_CARDS) {
    const en = wordById.get(wordId);
    if (en === undefined) continue;
    const pattern = patternId ? patternById.get(patternId) : undefined;
    say(pattern ? renderPattern(str(pattern.en), [en]) : line, 'english-room');
  }
  // 英语屋里的奖励文案：金额来自 economy.json 的 englishRound（单词模式 / 短句模式各一个值）
  for (const mode of ['word', 'sentence']) {
    const coins = obj(obj(economy.englishRound)[mode]).coins;
    const amount = Array.isArray(coins) ? coins[0] : undefined;
    if (typeof amount !== 'number') continue;
    say(`You did it yourself! You earned ${amount} star coins.`, 'feedback');
    say(`Hints used. Earn ${amount} coins next round by listening without hints.`, 'feedback');
    say(`Earn ${amount} star coins by listening without hints.`, 'ui');
  }

  // ── 7. 小屋：家具互动、摆放、小伙伴待的位置 ──
  say('Wake up!', 'room');
  say('Put it away.', 'room');
  say('No accessory', 'room');
  for (const f of furniture) {
    const en = str(obj(f).en);
    if (!en) continue;
    const key = arr(obj(f).interactive)[0];
    if (key === 'open') {
      say(`Open the ${en}`, 'room');
      say(`Close the ${en}`, 'room');
    } else if (key === 'sit') {
      say(`Sit on the ${en}`, 'room');
      say(`Stand up from the ${en}`, 'room');
    }
    say(`Move the ${en}`, 'room');
    say(`Place the ${en}`, 'room');
    if (obj(f).canHoldPet) {
      say(`on the ${en}`, 'room');
      say(`under the ${en}`, 'room');
    }
  }
  for (const line of ROOM_TIMES) say(line, 'room');
  for (const line of ROOM_WEATHER) say(line, 'room');
  for (const line of ROOM_CHARACTER_LINES) say(line, 'room');
  // 切换房间主题的欢迎语：运行时读的是主题 id（只把第一个下划线换成空格），这里照抄，不是主题的英文名
  for (const t of arr(obj(source.items).roomThemes)) {
    const id = str(obj(t).id);
    if (id) say(`Welcome to ${id.replace('_', ' ')} room!`, 'room');
  }
  // 墙上的挂钟（roomEditor.ts 的 activate()）：整点读 o'clock，不到十分钟读 oh 几分，其余直接读几点几分。
  // 用显式 id：按文本生成的 id 会和茶会钟面的「It is 1:10.」撞车（It is 1 10. → it-is-1-10），
  // 目录把先加的当主人、后加的加后缀，已有的片段就被改名了。wall-clock-时-分，00 表示整点。
  for (let hour = 1; hour <= 12; hour++) {
    add(`It is ${hour} o'clock!`, 'clock', 1, { id: `wall-clock-${hour}-00`, strict: true });
    for (let minute = 1; minute <= 59; minute++) {
      add(`It is ${hour} ${minute < 10 ? `oh ${minute}` : minute}.`, 'clock', 1, { id: `wall-clock-${hour}-${String(minute).padStart(2, '0')}`, strict: true });
    }
  }

  // ── 8. 方位小任务（core/english.ts 的 prepositionLine）：Put the cat on the bed! ──
  // 现在还没有场景调用它（wish_pet_preposition 的英文句就是从这里来的），先按它能生成的整句备好。
  for (const pet of arr(scenes.pets)) {
    const petEn = wordById.get(str(obj(pet).id)) ?? str(obj(pet).id);
    for (const f of furniture) {
      const en = str(obj(f).en);
      if (!en || !obj(f).canHoldPet) continue;
      for (const relation of ['on', 'under']) {
        say(renderPattern('Put the {pet} {prep} the {furniture}!', [petEn, en], { prep: relation }), 'pet-play');
      }
    }
  }

  // ── 9. 整理玩具 / 找物 ──
  for (const thing of SORT_THINGS) {
    const lower = thing.toLowerCase();
    say(`Find the ${lower}.`, 'find');
    for (const where of ['on the left', 'in the middle', 'on the right']) say(`Find the ${lower} ${where}.`, 'find');
    say(`You found the ${lower}!`, 'feedback');
    say(`Put the ${lower} here. Well done!`, 'feedback');
  }
  say('Find two plants.', 'find');
  say('You found two plants!', 'feedback');

  // ── 10. 魔法拼图 ──
  for (const f of FLOWERS) say(`Find the ${f.colorEn} ${f.en}.`, 'puzzle');
  for (const row of ['top', 'middle', 'bottom']) {
    for (let piece = 1; piece <= 4; piece++) say(`${row} row, piece ${piece}.`, 'puzzle');
  }
  for (const count of [4, 9, 12]) say(`Puzzle complete! You matched ${count} pieces.`, 'feedback');

  // ── 11. 茶会时间：钟面时间 = 1..12 点 × 0/5/10/…/55 分 ──
  for (let hour = 1; hour <= 12; hour++) {
    for (const minute of [0, 5, 10, 15, 20, 25, 30, 35, 40, 45, 50, 55]) {
      const time = `${hour}:${String(minute).padStart(2, '0')}`;
      say(`Which clock shows ${time}?`, 'clock');
      say(`It is ${time}.`, 'clock');
    }
  }

  // ── 12. 数一数盘子 ──
  say('Which plate has more, or are they the same?', 'plates');
  say('Give away one portion. How many are left?', 'plates');
  for (let n = 2; n <= 99; n++) say(`Give away ${n} portions. How many are left?`, 'plates');
  for (let n = 0; n <= 98; n++) say(`${n} left.`, 'plates');
  say('Give ten.', 'plates');
  say('Give one.', 'plates');
  for (let n = 1; n <= 9; n++) say(`Give ${n}.`, 'plates');

  // ── 13. 朋友分餐 ──
  for (const friend of ['Mimi', 'Bear', 'Kitty']) say(`One for ${friend}.`, 'sharing');
  say('Take one back.', 'sharing');
  for (const want of [2, 3, 4]) say(`I want ${want}.`, 'sharing');
  for (let left = 0; left <= 12; left++) say(`${left} left`, 'sharing');

  // ── 14. 彩虹规律花束 ──
  say('Take out the flower.', 'bouquet');
  for (const f of FLOWERS) say(`Add ${flowerEn(f, 1)}.`, 'bouquet');

  // ── 15. 厨房 ──
  for (const vessel of VESSELS) {
    say(`Take a ${vessel}.`, 'kitchen');
    say(`Take a ${vessel}`, 'ui');
  }
  say('Stir the mixture.', 'kitchen');
  say('Put it in the oven.', 'kitchen');

  // ── 16. 收银台：题干（加法 / 减法用片段拼）+ 结果句 ──
  // 找零：总价 4–9 / 11–18 / 21–45，付的钱由总价决定（10 / 20 / 50）
  for (const [lo, hi] of [[4, 9], [11, 18], [21, 45]]) {
    for (let total = lo; total <= hi; total++) {
      const paid = total <= 9 ? 10 : total <= 19 ? 20 : 50;
      say(`The customer paid ${paid}. The price is ${total}. How much change?`, 'cashier');
    }
  }
  // 平均分：每只分到 1–9 颗、分给 2–6 只
  for (const [kmin, kmax, qmin, qmax] of [[2, 3, 1, 3], [2, 4, 2, 5], [3, 6, 3, 9]]) {
    for (let groups = kmin; groups <= kmax; groups++) {
      for (let each = qmin; each <= qmax; each++) {
        say(`Share ${groups * each} treats among ${groups} friends. How many does each friend get?`, 'cashier');
      }
    }
  }
  // 数一数：盘子里 5–9 颗、需要 11–18 颗
  for (const hi of [12, 15, 18]) {
    for (let have = 5; have <= 9; have++) {
      for (let need = Math.max(have + 3, 11); need <= hi; need++) {
        say(`You have ${have} treats. You need ${need}. How many more?`, 'cashier');
      }
    }
  }
  // 表内乘法：2–9 份 × 2–9 元
  for (let qty = 2; qty <= 9; qty++) {
    for (let unit = 2; unit <= 9; unit++) {
      say(`There are ${qty} treats. Each costs ${unit} coins. How much altogether?`, 'cashier');
    }
  }
  // 图形：数一种，或数两种（两种时顺序也读得出来）
  for (const a of SHAPES) {
    say(`Count the ${a} shapes.`, 'cashier');
    for (const b of SHAPES) if (b !== a) say(`Count the ${a} and ${b} shapes.`, 'cashier');
  }
  say('How many centimeters long is the ribbon?', 'cashier');
  say('Which plate has more treats?', 'cashier');
  say('Look at the flower pattern. What comes next?', 'cashier');
  say('What time is it?', 'cashier');
  // 答对之后读答案：0..98
  for (let answer = 0; answer <= 98; answer++) say(`Well done! The answer is ${answer}.`, 'math-result');

  // ── 17. 魔法花园：单色花束（tier 1）+ 双色花束（tier 2） ──
  const gardenPick = patternById.get('garden_pick');
  for (const f of FLOWERS) {
    for (let count = 2; count <= 4; count++) say(`I want ${flowerEn(f, count)}, please!`, 'garden');
  }
  for (const a of FLOWERS) {
    for (let countA = 2; countA <= 6; countA++) {
      for (const b of FLOWERS) {
        if (b.id === a.id) continue;
        for (let countB = 2; countB <= 5; countB++) {
          const first = flowerEn(a, countA);
          const second = flowerEn(b, countB);
          say(
            gardenPick
              ? renderPattern(str(gardenPick.en), [first, second])
              : `I want ${first} and ${second}, please!`,
            'garden',
            2,
          );
        }
      }
    }
  }

  // ── 18. 甜品屋：客人点单（单份 / 多份 / 加顶料 tier 1，两份 tier 2） ──
  const recipeEn = new Map(recipes.map((r) => [str(obj(r).id), str(obj(r).en)]));
  const ingredientEn = new Map(ingredients.map((i) => [str(obj(i).id), str(obj(i).en)]));
  const orderItem = (recipeId, qty, toppingIds) => {
    const food = recipeEn.get(recipeId) || recipeId;
    const tops = toppingIds.map((id) => ingredientEn.get(id)).filter(Boolean).join(' and ');
    return `${qty} ${qty === 1 ? 'serving' : 'servings'} of ${food}${tops ? ` with ${tops}` : ''}`;
  };
  const orderLine = (parts) => `Can I have ${parts.join(' and ')}, please?`;
  for (const r of recipes) {
    const id = str(obj(r).id);
    say(orderLine([orderItem(id, 1, [])]), 'bakery-order');
    for (let qty = 2; qty <= 9; qty++) say(orderLine([orderItem(id, qty, [])]), 'bakery-order');
  }
  // 任务里写死了顶料的订单（生日蛋糕、玫瑰果冻、星星饼干……）
  for (const t of quests) {
    for (const step of arr(obj(t).steps)) {
      if (obj(step).type !== 'cook') continue;
      const tops = arr(obj(step).toppings);
      if (!tops.length) continue;
      const recipeRef = obj(step).recipe;
      const recipePool = typeof recipeRef === 'string' && !recipeRef.startsWith('$')
        ? [recipeRef]
        : recipes.map((r) => str(obj(r).id));
      const toppingSets = tops.every((x) => typeof x === 'string' && !x.startsWith('$'))
        ? [tops]
        : toppingIds.map((id) => [id]);
      for (const recipeId of recipePool) {
        for (const set of toppingSets) say(orderLine([orderItem(recipeId, 1, set)]), 'bakery-order');
      }
    }
  }
  // 两份甜品（顺序不同句子也不同）：散客和心愿都会点到
  for (const a of recipes) {
    for (const b of recipes) {
      if (str(obj(a).id) === str(obj(b).id)) continue;
      say(orderLine([orderItem(str(obj(a).id), 1, []), orderItem(str(obj(b).id), 1, [])]), 'bakery-order', 2);
    }
  }

  // ── 19. 精品店：买下之后读的那句 ──
  for (const it of items) {
    const en = str(obj(it).en);
    if (en && !obj(it).none && Number(obj(it).price) > 0) say(`You bought the ${en}!`, 'shop');
  }
  for (const f of furniture) {
    const en = str(obj(f).en);
    if (en) say(`You bought the ${en}!`, 'shop');
  }

  // ── 20. 美妆间：客人的英文心愿 ──
  const candidatePatterns = (targets) => {
    const list = patterns.filter(
      (p) =>
        obj(p).slots === targets.length &&
        str(obj(p).id) !== 'putpet' &&
        (!obj(p).kinds || targets.every((t) => arr(obj(p).kinds).includes(kindOfSlot(t.slot)))) &&
        !(str(obj(p).id) === 'look' && targets.some((t) => !articleFor(t.en))),
    );
    if (list.length) return list;
    const sameSize = patterns.filter(
      (p) => obj(p).slots === targets.length && str(obj(p).id) !== 'putpet' && str(obj(p).id) !== 'look' && !arr(obj(p).kinds).includes('english-room'),
    );
    if (sameSize.length) return sameSize;
    // 连这个数量的句型都没有：把目标并成一句（I want {art} {a}, {art} {b} and {art} {c}!）
    const letters = 'abcdefgh';
    const slots = Array.from({ length: Math.min(targets.length, letters.length) }, (_, i) => `{art} {${letters[i]}}`);
    return [{
      id: 'wantall',
      en: targets.length === 1 ? `I want ${slots[0]}!` : `I want ${slots.slice(0, -1).join(', ')} and ${slots[slots.length - 1]}!`,
    }];
  };
  const wishSentences = (targets, tier) => {
    for (const p of candidatePatterns(targets)) say(renderPattern(str(obj(p).en), targets.map((t) => t.en)), 'salon-wish', tier);
  };
  // 单件：任何一件非「无」物品（临时客人和心愿板都能点到），按它所属的类别挑句型
  const wishPool = [];
  const seenWish = new Set();
  for (const it of items) {
    const slot = str(obj(it).slot);
    const en = str(obj(it).en);
    if (!en || obj(it).none || slot === 'petAcc' || seenWish.has(en.toLowerCase())) continue;
    seenWish.add(en.toLowerCase());
    wishPool.push({ slot, en });
  }
  for (const target of wishPool) wishSentences([target], 1);
  // 任务里写死了两件东西的心愿（wish_p2_pet_outfit / wish_p2_color_outfit）
  const itemById = new Map(items.map((it) => [str(obj(it).id), obj(it)]));
  for (const t of quests) {
    for (const step of arr(obj(t).steps)) {
      if (obj(step).type !== 'dress') continue;
      const refs = arr(obj(step).items);
      if (refs.length < 2 || refs.some((ref) => typeof ref !== 'string' || ref.startsWith('$'))) continue;
      const targets = refs.map((ref) => itemById.get(ref)).filter(Boolean).map((it) => ({ slot: str(it.slot), en: str(it.en) }));
      if (targets.length === refs.length) wishSentences(targets, 2);
    }
  }

  // ── 21. 美妆间多件心愿（两件 / 三件）：句框 + 「冠词 + 物品名」片段 ──
  // 106 件物品 × 6 个两件句型、× 2 个三件句型，穷举整句会爆炸，所以拆成
  // 「句型里写死的那几个词」+「冠词 + 物品名」两种片段。
  // 结尾的 ! / ? 和列表中间的逗号不能单独做片段（合成出来太短，生成脚本会判失败），
  // 所以它们跟着相邻的那件物品走：这样几段拼起来正好就是原句，一个字都不多、一个字都不少。
  const wishFrames = {
    giveMe: piece2('fr-wish-please-give-me', 'Please give me', 'salon-wish').id,
    lookAtMy: piece2('fr-wish-look-at-my', 'Look at my', 'salon-wish').id,
    wouldLike: piece2('fr-wish-i-would-like', 'I would like', 'salon-wish').id,
    putOn: piece2('fr-wish-put-on', 'Put on', 'salon-wish').id,
    iWant: piece2('fr-wish-i-want', 'I want', 'salon-wish').id,
    partyIWant: piece2('fr-wish-for-the-party-i-want', 'For the party I want', 'salon-wish').id,
    andMy: piece2('fr-wish-and-my', 'and my', 'salon-wish').id,
    pleaseDot: piece2('fr-wish-please-dot', 'please.', 'salon-wish').id,
    forTheParty: piece2('fr-wish-for-the-party', 'for the party!', 'salon-wish').id,
    forTheGardenParty: piece2('fr-wish-for-the-garden-party', 'for the garden party!', 'salon-wish').id,
    // 句框和点单共用
    and: piece2('fr-and', 'and', 'fragment').id,
    canIHave: piece2('fr-can-i-have', 'Can I have', 'fragment').id,
  };
  /** 心愿里这一件带不带冠词：unit = 「a pink dress」，bare = 「pink dress」 */
  const unitOf = (en) => {
    const art = articleFor(en);
    return art ? `${art} ${en}` : en;
  };
  const wish = {
    /** 裸物品名 / 冠词 + 物品名（给正则用） */
    items: [],
    units: [],
    /** 裸物品名 → 物品那一条的 id（lookat / party / canhave 的空里没有冠词） */
    bare: new Map(),
    /** 冠词 + 物品名 → 片段 id（没有冠词的就是物品那一条） */
    plain: new Map(),
    /** 冠词 + 物品名 + 逗号 */
    comma: new Map(),
    /** 冠词 + 物品名 + 感叹号 */
    bang: new Map(),
    /** 裸物品名 + 感叹号 / 问号 */
    bangBare: new Map(),
    ask: new Map(),
    frames: wishFrames,
  };
  for (const { slot, en } of wishPool) {
    const bareNorm = normalizeText(en);
    const bareId = sentenceByText.get(bareNorm)?.id;
    if (!bareId) continue;
    const unit = unitOf(en);
    const unitNorm = normalizeText(unit);
    const key = clipId(en);
    const hasArticle = articleFor(en) !== '';
    wish.items.push(en);
    wish.units.push(unit);
    wish.bare.set(bareNorm, bareId);
    wish.plain.set(unitNorm, hasArticle ? piece2(`fr-wish-a-${key}`, unit, 'salon-wish').id : bareId);
    wish.comma.set(unitNorm, piece2(`fr-wish-comma-${key}`, `${unit},`, 'salon-wish').id);
    // 最后一位：临时客人的池子里没有发型（scenes/salon.ts makeLocalCustomer），wish_full_look 里发型也永远排第一，
    // 所以发型用不到结尾标点这两组片段
    if (slot !== 'hairStyle') {
      const bangBare = piece2(`fr-wish-bang-${key}`, `${en}!`, 'salon-wish').id;
      wish.bangBare.set(bareNorm, bangBare);
      wish.ask.set(bareNorm, piece2(`fr-wish-ask-${key}`, `${en}?`, 'salon-wish').id);
      wish.bang.set(unitNorm, hasArticle ? piece2(`fr-wish-a-bang-${key}`, `${unit}!`, 'salon-wish').id : bangBare);
    }
  }

  // ── 22. 甜品屋点单的拼句片段 ──
  // 单份、多份、加顶料、两份都已经穷举成整句；剩下的形状（三份、其中一份要好几份）用片段拼。
  const order = {
    foods: [],
    toppings: [],
    /** 1..9 → 「one serving of」「two servings of」…… */
    qty: new Map(),
    with: piece2('fr-with', 'with', 'fragment').id,
    please: piece2('fr-order-please', ', please?', 'fragment').id,
  };
  for (let n = 1; n <= 9; n++) {
    order.qty.set(String(n), piece2(`fr-servings-${n}`, `${numberWord(n)} ${n === 1 ? 'serving' : 'servings'} of`, 'fragment').id);
  }
  for (const r of recipes) {
    const en = str(obj(r).en);
    if (en && sentenceByText.has(normalizeText(en))) order.foods.push(en);
  }
  for (const id of toppingIds) {
    const en = ingredientEn.get(id);
    if (en && sentenceByText.has(normalizeText(en))) order.toppings.push(en);
  }

  entries.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  return { entries, byId, sentenceByText, wish, order };
}

/**
 * 目录里全部片段（按 id 排序）。
 * raw = public/content 的 7 个 JSON 解析后的对象（{ items, skills, recipes, npcs, economy, scenes, quests }）。
 * 同一段英文只留第一个来源；id 重复、或者同一段英文被安了两个不同的 id 时抛错。
 */
export function catalogEntries(raw) {
  return build(raw).entries;
}

// ───────────────────────── 运行时：文本 → 要播的片段 ─────────────────────────

/**
 * 片段规则（都锚定在整段规范化文本上，只用目录里真实存在的片段 id）。
 * 数字超出 0..100、带前导零、或者句子里有别的东西时都不匹配，交给系统 TTS。
 */
const FRAGMENT_RULES = [
  {
    // What is 12 plus 3?  /  What is 20 minus 5?
    re: new RegExp(`^what is ${NUM} (plus|minus) ${NUM}\\?$`),
    build: (m) => {
      const a = inRange(m[1]);
      const b = inRange(m[3]);
      if (a === null || b === null) return null;
      return ['fr-what-is', `num-${a}`, m[2] === 'plus' ? 'op-plus' : 'op-minus', `num-${b}-q`];
    },
  },
  {
    // You earned 6 coins.
    re: new RegExp(`^you earned ${NUM} coins\\.$`),
    build: (m) => {
      const n = inRange(m[1]);
      return n === null ? null : ['fr-you-earned', `num-${n}`, 'fr-coins'];
    },
  },
  {
    // Task complete! You earned 6 coins.（奖励弹窗：标题 + 星星币）
    re: new RegExp(`^(${REWARD_PREFIX_RE}) you earned ${NUM} coins\\.$`),
    build: (m, catalog) => {
      const n = inRange(m[2]);
      if (n === null) return null;
      const prefix = catalog.sentenceByText.get(m[1]);
      return prefix ? [prefix.id, 'fr-you-earned', `num-${n}`, 'fr-coins'] : null;
    },
  },
];

/**
 * 要用到内容（物品名、食谱名、顶料名）才能拼出来的片段规则：正则里的名字都是目录里真实存在的，
 * 所以规则是精确的——文本里出现任何别的词都不会匹配，也就不会拼出半句话。
 * 多件心愿：句型（core/english.ts 的 want2 / lookat / wouldlike / party / canhave / dress_party / want3 / party3）
 * 里写死的词做句框，物品槽用「冠词 + 物品名」（结尾标点跟着最后一件走）。
 */
function fragmentRulesFor(catalog) {
  const { wish, order } = catalog;
  const itemAlt = altOf(wish.items);
  const unitAlt = altOf(wish.units);
  const foodAlt = altOf(order.foods);
  const toppingAlt = altOf(order.toppings);
  const f = wish.frames;
  /** 一份甜品：「3 servings of strawberry cake with cream and a candle」——4 个捕获组 */
  const top = `(?:${toppingAlt})`;
  const orderUnit = `([1-9]) (serving|servings) of (${foodAlt})((?: with ${top}(?: and ${top})*)?)`;
  return [
    // ── 美妆间：两件 ──
    {
      // Please give me a pink dress and a gold crown!
      re: new RegExp(`^please give me (${unitAlt}) and (${unitAlt})!$`),
      build: (m) => [f.giveMe, wish.plain.get(m[1]), f.and, wish.bang.get(m[2])],
    },
    {
      // Look at my pink dress and my gold crown!（两个空都不带冠词）
      re: new RegExp(`^look at my (${itemAlt}) and my (${itemAlt})!$`),
      build: (m) => [f.lookAtMy, wish.bare.get(m[1]), f.andMy, wish.bangBare.get(m[2])],
    },
    {
      // I would like a pink dress and a gold crown, please.
      re: new RegExp(`^i would like (${unitAlt}) and (${unitAlt}), please\\.$`),
      build: (m) => [f.wouldLike, wish.plain.get(m[1]), f.and, wish.comma.get(m[2]), f.pleaseDot],
    },
    {
      // Put on a pink dress and a gold crown for the party!（两个空都不带冠词）
      re: new RegExp(`^put on (${itemAlt}) and (${itemAlt}) for the party!$`),
      build: (m) => [f.putOn, wish.bare.get(m[1]), f.and, wish.bare.get(m[2]), f.forTheParty],
    },
    {
      // Can I have a pink dress and a gold crown?（两个空都不带冠词）
      re: new RegExp(`^can i have (${itemAlt}) and (${itemAlt})\\?$`),
      build: (m) => [f.canIHave, wish.bare.get(m[1]), f.and, wish.ask.get(m[2])],
    },
    {
      // I want a pink dress and a gold crown for the garden party!
      re: new RegExp(`^i want (${unitAlt}) and (${unitAlt}) for the garden party!$`),
      build: (m) => [f.iWant, wish.plain.get(m[1]), f.and, wish.plain.get(m[2]), f.forTheGardenParty],
    },
    // ── 美妆间：三件 ──
    {
      // Please give me a pink dress, a gold crown and a pink bow!
      re: new RegExp(`^please give me (${unitAlt}), (${unitAlt}) and (${unitAlt})!$`),
      build: (m) => [f.giveMe, wish.comma.get(m[1]), wish.plain.get(m[2]), f.and, wish.bang.get(m[3])],
    },
    {
      // For the party I want a pink dress, a gold crown and a pink bow!
      re: new RegExp(`^for the party i want (${unitAlt}), (${unitAlt}) and (${unitAlt})!$`),
      build: (m) => [f.partyIWant, wish.comma.get(m[1]), wish.plain.get(m[2]), f.and, wish.bang.get(m[3])],
    },
    // ── 甜品屋：一到三份，每份 1–9 份、可加顶料 ──
    {
      // Can I have 1 serving of strawberry cake and 2 servings of waffle, please?
      re: new RegExp(`^can i have ${orderUnit}(?: and ${orderUnit})?(?: and ${orderUnit})?, please\\?$`),
      build: (m) => {
        const ids = [f.canIHave];
        for (let k = 0; k < 3; k++) {
          const at = 1 + k * 4;
          const qty = m[at];
          if (qty === undefined) break;
          // 「1 servings」这种读起来是错的：语法不对就不给计划，交给系统 TTS
          if (m[at + 1] !== (qty === '1' ? 'serving' : 'servings')) return null;
          if (k > 0) ids.push(f.and);
          const unit = order.qty.get(qty);
          const food = catalog.sentenceByText.get(m[at + 2]);
          if (!unit || !food) return null;
          ids.push(unit, food.id);
          const tops = m[at + 3];
          if (tops) {
            ids.push(order.with);
            const names = tops.slice(' with '.length).split(' and ');
            for (let i = 0; i < names.length; i++) {
              if (i) ids.push(f.and);
              const topping = catalog.sentenceByText.get(names[i]);
              if (!topping) return null;
              ids.push(topping.id);
            }
          }
        }
        ids.push(order.please);
        return ids;
      },
    },
  ];
}

export function createCatalog(raw) {
  const catalog = build(raw);
  const { entries, byId, sentenceByText } = catalog;
  const rules = [...FRAGMENT_RULES, ...fragmentRulesFor(catalog)];
  /** 这段文本要播哪些片段（按顺序）；没有计划就返回 null，调用方退回系统 TTS */
  const plan = (text) => {
    const norm = normalizeText(text);
    if (!norm) return null;
    const sentence = sentenceByText.get(norm);
    if (sentence) return [sentence.id];
    for (const rule of rules) {
      const match = rule.re.exec(norm);
      if (!match) continue;
      const ids = rule.build(match, catalog);
      // 规则只允许用目录里真实存在的片段；有一个不存在就整句放弃，不播一半
      if (ids && ids.every((id) => byId.has(id))) return ids;
    }
    return null;
  };
  return { entries, byId, plan };
}
