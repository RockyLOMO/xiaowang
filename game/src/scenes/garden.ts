/**
 * 魔法花园（P1 新场景）。
 * - 种花苗圃：选一包种子 → 点花圃：播种 → 浇水 → 晒太阳 → 采摘。每点一下推进一个阶段，没有现实里的等待；
 *   采下的花放进花篮。全程读英文（花名、seed、water、sun）。
 * - 花束包装台：居民提出带颜色和数量的花束心愿（听英语 + 数数），照着把花篮里的花放进去，包好送出去，按星级发星星币。
 *   不接单也可以「自由插花」，没有奖励，随便玩。
 * 跨场景故事「魔法花园下午茶」从这里开始：桔桔狐在花园里等孩子来接。
 * 场景只提交动作，花圃和花篮的真实数据都在存档的 garden 记录里。
 */
import type { Game } from '../game';
import { openBouquetPattern } from '../activities/bouquetPattern';
import { openTeaClock } from '../activities/teaClock';
import type { FlowerId, GardenPlot, StepDef } from '../core/types';
import { draftOf, offeredStories, questStepScene, stepText } from '../core/quests';
import { bouquetSentence, bouquetSkillIds, bouquetZh, defaultGarden, FLOWERS, flowerCounts, flowerOf, makeBouquetOrder, type BouquetLine, type BouquetOrder } from '../core/garden';
import { Rng } from '../core/rng';
import { rewardText } from '../core/tiers';
import type { Scene } from '../ui/shell';
import { h, mount } from '../ui/dom';
import { bilingual } from '../ui/bilingual';
import { burst, candyBtn, celebrate, flyCoinsFrom, toast } from '../ui/feedback';
import { npcAvatar, sceneHint, tabBar } from '../ui/kit';
import { renderBouquetSVG, renderFlowerSVG, renderPlotSVG } from '../renderers/flowers';

type Tab = 'beds' | 'bouquet';
type Basket = Record<FlowerId, number>;

const emptyBasket = flowerCounts;
const totalOf = (counts: Partial<Record<FlowerId, number>>): number => FLOWERS.reduce((n, f) => n + Math.max(0, counts[f.id] ?? 0), 0);

export function gardenScene(game: Game, entry?: string): Scene {
  const c = () => game.content;
  let root: HTMLElement | null = null;
  let tab: Tab = entry === 'pattern' ? 'bouquet' : 'beds';
  let pickedSeed: FlowerId = 'rose';
  let order: BouquetOrder | null = null;
  /** 这一单已经放进包装纸的花（还没从花篮里扣，包装成功时才扣） */
  let basket: Basket = emptyBasket();
  /** 这一单包错过几次：错过就是「提示后完成」 */
  let tries = 0;
  /** 自由插花：不接单，随便插 */
  let free: Basket | null = null;
  const off = game.subscribe(() => draw());

  const garden = () => game.s.garden ?? defaultGarden(game.s.profile.characterId);
  const stock = (id: FlowerId): number => garden().flowers[id] ?? 0;

  // ───────────────────── 故事 ─────────────────────
  /** 花园里正在进行的故事，和它现在等孩子做的那一步 */
  const storyHere = (): { questId: string; step: StepDef | undefined } | null => {
    const s = game.s;
    const q = s.quests.find((x) => x.status === 'active' && questStepScene(x, s, c()) === 'garden');
    if (!q) return null;
    const draft = draftOf(q, s, c());
    return { questId: q.questId, step: draft?.steps[q.stepIndex] };
  };

  const startStory = (templateId: string) => (): void => {
    void game.do({ type: 'startQuest', templateId }).then((ok) => {
      if (ok) greet();
    });
  };

  /** 故事的第一步往往是「和某人打招呼」：点一下就算说过话了 */
  const greet = (): void => {
    const here = storyHere();
    if (here?.step?.type !== 'talk') return;
    void game.emit({ type: 'talk', npc: here.step.npc }).then((ok) => {
      if (ok) {
        game.audio.pop();
        draw();
      }
    });
  };

  const hostPanel = (): HTMLElement | null => {
    const offered = offeredStories(c(), game.s).filter((t) => t.scene === 'garden');
    const here = storyHere();
    if (here?.step?.type === 'talk') {
      const npc = c().npcs.get(here.step.npc);
      return h(
        'section',
        { class: 'glass-card garden-host', 'data-story': here.questId },
        npcAvatar(game, here.step.npc, 76, true),
        h('div', { class: 'garden-host-text' }, h('b', null, npc?.name ?? '居民'), h('p', null, stepText(game.s.quests.find((q) => q.questId === here.questId)!, game.s, c()))),
        candyBtn(`👋 你好呀，${npc?.name ?? ''}！`, 'pink', greet),
      );
    }
    if (here || !offered.length) return null;
    return h(
      'section',
      { class: 'glass-card garden-host', 'data-story': 'offered' },
      npcAvatar(game, offered[0].npc ?? c().guide().id, 76, true),
      h(
        'div',
        { class: 'garden-host-text' },
        h('b', null, `${c().npcs.get(offered[0].npc ?? '')?.name ?? '居民'}有一个新故事：${offered[0].title}`),
        h('p', null, offered[0].summary ?? ''),
      ),
      candyBtn('💐 我来帮你！', 'pink', startStory(offered[0].id)),
    );
  };

  // ───────────────────── 种花苗圃 ─────────────────────
  const plotLabel = (p: GardenPlot): string => {
    const spec = flowerOf(p.flower);
    if (!spec || p.stage === 0) return '空地，点我种花';
    return p.stage === 1 ? `${spec.zh}，该浇水了` : p.stage === 2 ? `${spec.zh}，该晒太阳了` : `${spec.zh}开花啦，快来采摘`;
  };

  /** 正在保存的花圃：保存还没写完时的连点不算（双击空地会变成一条「已经种上花啦」的提示）。
   *  只在点击时挡一下，不禁用按钮——禁用以后要等下一次重画才恢复，容易卡在「灰着点不了」的样子 */
  const busyPlots = new Set<number>();

  const tapPlot = async (index: number, el: HTMLElement): Promise<void> => {
    if (busyPlots.has(index)) return;
    const p = garden().plots[index];
    if (!p) return;
    busyPlots.add(index);
    try {
      if (p.stage === 0) {
        const seed = flowerOf(pickedSeed) ?? FLOWERS[0];
        game.audio.pop();
        if (await game.do({ type: 'gardenPlant', plot: index, flower: seed.id })) game.speakAction(seed.en);
        return;
      }
      const spec = flowerOf(p.flower) ?? FLOWERS[0];
      if (p.stage < 3) {
        game.audio.sparkle();
        burst(el, p.stage === 1 ? ['💧️', '✨'] : ['☀️', '✨'], 10);
        if (await game.do({ type: 'gardenCare', plot: index })) game.speakAction(p.stage === 1 ? 'water' : 'sun');
        return;
      }
      game.audio.fanfare();
      burst(el, ['🌸', '✨', '⭐️'], 14);
      const ok = await game.do({ type: 'gardenHarvest', plot: index });
      if (ok) {
        game.speakAction(spec.en);
        toast(`摘到了 2 朵${spec.zh}，放进花篮啦！`, 'success');
      }
    } finally {
      busyPlots.delete(index);
    }
  };

  const bedsTab = (): HTMLElement => {
    const here = storyHere();
    const wanted: FlowerId | null = here?.step?.type === 'harvest' ? here.step.flower : null;
    return h(
      'div',
      { class: 'garden-beds glass-card' },
      h('h3', { class: 'section-title' }, bilingual('Pick seeds and tap a flower bed.', '选一包种子，再点花圃。', game.s.settings.languageMode)),
      h(
        'div',
        { class: 'seed-row', role: 'group', 'aria-label': '选种子' },
        ...FLOWERS.map((f) =>
          h(
            'button',
            {
              type: 'button',
              class: `seed-chip${pickedSeed === f.id ? ' active' : ''}${wanted === f.id ? ' pulse-guide' : ''}`,
              'aria-pressed': pickedSeed === f.id ? 'true' : 'false',
              'aria-label': `${f.zh}的种子（${f.en}），花篮里有 ${stock(f.id)} 朵`,
              onclick: () => {
                pickedSeed = f.id;
                game.audio.click();
                game.speakAction(f.en);
                draw();
              },
            },
            h('span', { class: 'seed-art', html: renderFlowerSVG(f.id, 40) }),
            bilingual(f.en, f.zh, game.s.settings.languageMode),
            h('span', { class: 'seed-stock' }, `篮中 ${stock(f.id)}`),
          ),
        ),
      ),
      h(
        'div',
        { class: 'plot-grid' },
        ...garden().plots.map((p, idx) =>
          h(
            'button',
            {
              type: 'button',
              class: `plot-tile plot-stage-${p.stage}`,
              'data-plot': idx,
              'aria-label': `第 ${idx + 1} 块花圃：${plotLabel(p)}`,
              onclick: (e: MouseEvent) => void tapPlot(idx, e.currentTarget as HTMLElement),
            },
            h('span', { class: 'plot-art', html: renderPlotSVG(p.flower, p.stage) }),
            h('span', { class: 'plot-action' }, p.stage === 0 ? '点我种花' : p.stage === 1 ? '浇水' : p.stage === 2 ? '晒太阳' : '采摘'),
            h('span', { class: 'opt-name' }, flowerOf(p.flower) ? `${flowerOf(p.flower)!.zh} · ${flowerOf(p.flower)!.en}` : '松好的花圃'),
          ),
        ),
      ),
      h('p', { class: 'muted small' }, '种花不用等：每点一下就长大一点。采下的花放进花篮，可以到「花束包装台」包成花束送给居民。'),
    );
  };

  // ───────────────────── 花束包装台 ─────────────────────
  const newOrder = (tier: 1 | 2): void => {
    order = makeBouquetOrder(new Rng(`${Date.now()}:${Math.random()}`), tier, garden().flowers);
    basket = emptyBasket();
    tries = 0;
    draw();
    game.audio.page();
    window.setTimeout(() => order && root && game.speakEn(bouquetSentence(order, c())), 350);
  };

  /** 「− 花名 +」一行计数器：加号不会超过花篮里现有的数量；target 是「要几朵」的说法（自由插花时是「有几朵」） */
  const counter = (line: BouquetLine, counts: Basket, change: (id: FlowerId, delta: number) => void, target = `要 ${line.count}`): HTMLElement => {
    const id = line.flower.id;
    return h(
      'div',
      { class: 'bouquet-line' },
      h('span', { class: 'bouquet-flower', html: renderFlowerSVG(id, 34) }),
      h('span', { class: 'bouquet-name' }, `${line.flower.zh}`, h('small', { lang: 'en' }, ` ${line.flower.en}`)),
      // 「− 篮里几朵 +」绑在一起：手机上放不下时整组换到下一行，不会只剩一个加号孤零零地掉下去
      h(
        'span',
        { class: 'bouquet-controls' },
        candyBtn('−', 'cream', () => change(id, -1), { class: 'btn-sm bouquet-minus', 'aria-label': `拿出一朵${line.flower.zh}` }),
        h('span', { class: 'bouquet-count', 'aria-live': 'polite' }, `篮里 ${counts[id]} / ${target}`),
        candyBtn('+', 'pink', () => change(id, 1), {
          class: 'btn-sm bouquet-plus',
          'aria-label': `放进去一朵${line.flower.zh}`,
          disabled: counts[id] >= stock(id) || null,
        }),
      ),
    );
  };

  const changeBasket = (id: FlowerId, delta: number): void => {
    const counts = order ? basket : free;
    if (!counts) return;
    const next = Math.max(0, Math.min(stock(id), counts[id] + delta));
    if (next === counts[id]) {
      if (delta > 0) toast('花篮里这种花不够啦，去苗圃再种一些吧～', 'gentle');
      return;
    }
    counts[id] = next;
    if (delta > 0) {
      game.audio.pop();
      game.speakAction(flowerOf(id)!.en);
    } else game.audio.click();
    draw();
  };

  /** 这一单正在包装（保存中）：按钮先禁用，双击不会提交两次 */
  let submitting = false;

  const submit = async (el: HTMLElement): Promise<void> => {
    const o = order;
    if (!o || submitting) return;
    const exact = o.lines.every((l) => basket[l.flower.id] === l.count);
    if (!exact) {
      tries += 1;
      game.audio.gentle();
      const enough = o.lines.every((l) => stock(l.flower.id) >= l.count);
      toast(enough ? '再数一数：客人要的是几朵什么颜色的花？' : '花篮里的花还不够，去「种花苗圃」再种一些吧～', 'gentle');
      game.speakEn(bouquetSentence(o, c()));
      draw();
      return;
    }
    submitting = true;
    flyCoinsFrom(el, o.tier === 2 ? 6 : 4);
    try {
      const ok = await game.do({
        type: 'gardenBouquet',
        orderId: o.id,
        tier: o.tier,
        used: { ...basket },
        outcome: tries ? 'hinted' : 'independent',
        skillIds: bouquetSkillIds(o),
      });
      if (ok) {
        game.audio.fanfare();
        celebrate();
        order = null;
        basket = emptyBasket();
      }
    } finally {
      submitting = false;
    }
    // 成功、失败都要重画：按钮上的「包装中」状态要去掉
    draw();
  };

  const orderPanel = (): HTMLElement => {
    const o = order!;
    const sentence = bouquetSentence(o, c());
    const npc = c().npcs.get(o.npc);
    return h(
      'div',
      { class: 'glass-card column garden-order', 'aria-label': '花束订单' },
      h(
        'div',
        { class: 'row between wrap' },
        h('div', { class: 'row order-customer' }, npcAvatar(game, o.npc, 68, true), h('div', null, h('b', { class: 'customer-name-tag' }, npc?.name ?? ''), h('p', { class: 'serve-en', lang: 'en' }, sentence))),
        h('span', { class: `tier-badge tier-${o.tier}` }, o.tier === 2 ? '★★ 进阶双色单' : '★ 轻松单'),
      ),
      h(
        'div',
        { class: 'row wrap' },
        candyBtn('🔊 再听一遍英文', 'purple', () => game.speakEn(sentence), { class: 'btn-sm' }),
        h('span', { class: 'chip' }, `中文提示：${bouquetZh(o)}`),
      ),
      h('div', { class: 'bouquet-lines' }, ...o.lines.map((line) => counter(line, basket, changeBasket))),
      h(
        'div',
        { class: 'row between wrap' },
        h('span', { class: 'chip' }, `包装纸上现在一共 ${totalOf(basket)} 朵`),
        h('span', { class: 'bouquet-preview', html: renderBouquetSVG(basket, 116) }),
      ),
      h(
        'div',
        { class: 'row wrap' },
        candyBtn('🎁 包装送给客人', 'gold', (e: MouseEvent) => void submit(e.currentTarget as HTMLElement), { disabled: submitting || totalOf(basket) === 0 || null }),
        candyBtn('换一单', 'cream', () => {
          order = null;
          basket = emptyBasket();
          draw();
        }),
      ),
    );
  };

  const freePanel = (): HTMLElement =>
    h(
      'div',
      { class: 'glass-card column garden-order', 'aria-label': '自由插花' },
      h('h3', { class: 'section-title' }, '🌷 自由插花：喜欢什么花就放什么花，不计分也没有对错'),
      h(
        'div',
        { class: 'bouquet-lines' },
        ...FLOWERS.map((f) => counter({ flower: f, count: stock(f.id) }, free!, changeBasket, `有 ${stock(f.id)}`)),
      ),
      h(
        'div',
        { class: 'row between wrap' },
        h('span', { class: 'chip' }, `一共 ${totalOf(free ?? {})} 朵`),
        h('span', { class: 'bouquet-preview', html: renderBouquetSVG(free ?? {}, 116) }),
      ),
      h(
        'div',
        { class: 'row wrap' },
        candyBtn('💐 插好啦！', 'gold', () => {
          if (totalOf(free ?? {}) === 0) {
            toast('先放几朵花进去吧～', 'gentle');
            return;
          }
          game.audio.fanfare();
          celebrate();
          toast('好漂亮的一束花！自由插花不发给奖励，想赚星星币可以去接花束心愿～', 'success');
        }),
        candyBtn('重新插', 'cream', () => {
          free = emptyBasket();
          draw();
        }),
        candyBtn('退出自由插花', 'cream', () => {
          free = null;
          draw();
        }),
      ),
    );

  const bouquetTab = (): HTMLElement => {
    if (free) return freePanel();
    if (order) return orderPanel();
    const eco = c().raw.economy.gardenBouquet;
    const stockLine = FLOWERS.map((f) => `${f.zh} ${stock(f.id)} 朵`).join('、');
    return h(
      'div',
      { class: 'glass-card column garden-order' },
      h('h3', { class: 'section-title' }, '💐 花束包装台（听英语里的颜色和数量，再数一数）'),
      h('p', { class: 'muted' }, '接一单花束心愿：星级越高，要的花越多，星星币也越多。'),
      h(
        'div',
        { class: 'order-options' },
        h(
          'div',
          { class: 'order-option' },
          h('span', { class: 'tier-badge tier-1' }, '★ 轻松单'),
          h('span', { class: 'muted small' }, '1 种花，2–4 朵'),
          candyBtn(`接一单轻松花束（${rewardText(eco.tier1)}）`, 'mint', () => newOrder(1)),
        ),
        h(
          'div',
          { class: 'order-option' },
          h('span', { class: 'tier-badge tier-2' }, '★★ 进阶单'),
          h('span', { class: 'muted small' }, '2 种花，一共 4–11 朵'),
          candyBtn(`接一单双色大花束（${rewardText(eco.tier2)}）`, 'pink', () => newOrder(2)),
        ),
        h(
          'div',
          { class: 'order-option' },
          h('span', { class: 'chip' }, '自由玩法'),
          h('span', { class: 'muted small' }, '随便插，不计分'),
          candyBtn('🌷 自由插花', 'cream', () => {
            free = emptyBasket();
            draw();
          }),
        ),
      ),
      h('p', { class: 'muted small' }, `花篮里有：${stockLine}。花不够就去「种花苗圃」再种一些。`),
      candyBtn(bilingual('Rainbow Bouquet', '彩虹规律花束', game.s.settings.languageMode), 'mint', () => openBouquetPattern(game)),
      game.s.settings.curriculum === 'both' ? candyBtn(bilingual('Tea Time', '茶会时间', game.s.settings.languageMode), 'cream', () => openTeaClock(game)) : null,
    );
  };

  // ───────────────────── 整体绘制 ─────────────────────
  /** 花园里的故事这一步做完、下一步要去别的地方时，提醒一声去哪里 */
  let lastStepKey = '';
  const draw = (): void => {
    if (!root) return;
    const here = storyHere();
    const stepKey = here ? `${here.questId}:${here.step?.type}:${(here.step as { flower?: string } | undefined)?.flower ?? ''}` : '';
    if (lastStepKey && !stepKey) {
      const q = game.s.quests.find((x) => x.questId === lastStepKey.split(':')[0] && x.status === 'active');
      if (q) window.setTimeout(() => toast(`下一步：${stepText(q, game.s, c())}`, 'info', 4200), 700);
    }
    lastStepKey = stepKey;
    const hint = sceneHint(game, 'garden');
    mount(
      root,
      h(
        'div',
        { class: 'garden' },
        h(
          'div',
          { class: 'sub-header-row' },
          tabBar<Tab>(
            [
              { id: 'beds', label: bilingual('Flower Beds', '种花苗圃', game.s.settings.languageMode) },
              { id: 'bouquet', label: bilingual('Bouquet Stand', '花束包装台', game.s.settings.languageMode) },
            ],
            tab,
            (next) => {
              tab = next;
              draw();
            },
            game,
          ),
          hint && tab === 'beds' ? h('div', { class: 'scene-hint', role: 'status' }, '🐰 ', hint) : null,
        ),
        hostPanel(),
        tab === 'beds' ? bedsTab() : bouquetTab(),
      ),
    );
  };

  return {
    mount(view) {
      root = view;
      draw();
      if (entry === 'pattern') openBouquetPattern(game);
    },
    unmount() {
      off();
      root = null;
    },
  };
}
