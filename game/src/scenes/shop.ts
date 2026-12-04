/**
 * 小镇精品店：试穿 / 预览、购买、整理衣柜，以及「帮忙收银」的百以内加法练习。
 * 购买是原子操作：余额不够就整笔拒绝，不会出现扣了钱没拿到东西的情况。
 */
import type { Game } from '../game';
import type { Outcome } from '../core/types';
import { generateMathTask } from '../core/mathgen';
import { Rng, makeId } from '../core/rng';
import type { Scene } from '../ui/shell';
import { h, mount } from '../ui/dom';
import { bilingual, ITEM_CATEGORY_EN } from '../ui/bilingual';
import { candyBtn, celebrate, closeModal, openModal, toast } from '../ui/feedback';
import { artNode } from '../ui/art';
import { coinIcon, openWishes, priceTag, sceneHint, tabBar } from '../ui/kit';
import { Cashier } from '../activities/cashier';
import { renderCharacterSVG } from '../renderers/character';
import { renderRoomSVG } from '../renderers/roomScene';
import { renderPetSVG } from '../renderers/pets';

type Cat = 'hair' | 'dress' | 'shoes' | 'accessory' | 'makeup' | 'pet' | 'furniture' | 'theme';

type Good =
  | { kind: 'item'; id: string; name: string; en: string; price: number; assetId: string }
  | { kind: 'furniture'; id: string; name: string; en: string; price: number; assetId: string; rooms: string[] }
  | { kind: 'theme'; id: string; name: string; en: string; price: number; assetId: string };

export function shopScene(game: Game): Scene {
  const c = () => game.content;
  let root: HTMLElement | null = null;
  let cat: Cat = 'dress';
  const off = game.subscribe(() => draw());

  const goods = (id: Cat): Good[] => {
    const cc = c();
    if (id === 'furniture') return cc.raw.items.furniture.map((f) => ({ kind: 'furniture', id: f.id, name: f.name, en: f.en, price: f.price, assetId: f.assetId, rooms: f.rooms }));
    if (id === 'theme') return cc.raw.items.roomThemes.filter((t) => t.price > 0).map((t) => ({ kind: 'theme', id: t.id, name: t.name, en: '', price: t.price, assetId: t.assetId }));
    return cc.itemsInCategory(id).filter((i) => !i.none && i.price > 0).map((i) => ({ kind: 'item', id: i.id, name: i.zh, en: i.en, price: i.price, assetId: i.assetId }));
  };

  const owned = (g: Good): boolean => {
    const s = game.s;
    if (g.kind === 'item') return s.inventory.ownedItems.includes(g.id);
    if (g.kind === 'furniture') return s.inventory.furniture.some((f) => f.furnitureId === g.id);
    return s.inventory.ownedThemes.includes(g.id);
  };

  const art = (g: Good, size = 64): Element => {
    if (g.kind === 'furniture') return scaledArt(c(), g.assetId, size);
    return artNode(c(), g.assetId, { size });
  };

  const scaledArt = (content: Game['content'], assetId: string, box: number): HTMLElement => {
    const wrap = h('span', { class: 'furn-art-box', style: { width: `${box}px`, height: `${box}px` } });
    wrap.appendChild(artNode(content, assetId, {}));
    return wrap;
  };

  const tile = (g: Good): HTMLElement =>
    h(
      'button',
      {
        type: 'button',
        class: `shop-tile${owned(g) ? ' owned' : ''}`,
        'aria-label': `${g.name}，${owned(g) ? '已拥有' : `${g.price} 星星币`}`,
        onclick: () => preview(g),
      },
      h('span', { class: 'item-svg-thumb' }, art(g, 64)),
      g.en ? bilingual(g.en, g.name, game.s.settings.languageMode) : h('span', { class: 'item-zh-label strong' }, g.name),
      owned(g) ? h('span', { class: 'owned-tag' }, '✓ 已拥有') : priceTag(g.price),
    );

  const previewBody = (g: Good): HTMLElement => {
    const big = h('div', { class: 'shop-preview' });
    if (g.kind === 'item') {
      const item = c().item(g.id)!;
      const s = game.s;
      if (item.slot === 'petAcc') {
        const pet = c().petDef(s.pet.kind);
        if (pet) big.innerHTML = renderPetSVG(s.pet.kind, pet, { accessory: g.id, happy: true, size: 150 });
      } else big.innerHTML = renderCharacterSVG({ appearance: s.profile.appearance, outfit: { ...s.profile.outfit, [item.slot]: g.id } }, c(), { expression: 'happy' });
    } else if (g.kind === 'furniture') {
      big.appendChild(scaledArt(c(), g.assetId, 150));
    } else {
      big.innerHTML = renderRoomSVG(c(), { roomId: `preview:${g.id}`, characterId: 'preview', themeId: g.id, furniture: [], ambience: { time: 'day', weather: 'sunny' }, petSpot: { kind: 'floor', x: 0.5, y: 0.86 }, layouts: [] });
    }
    return h('div', { class: 'shop-preview-wrap' }, big, h('div', { class: 'unlock-name' }, g.en ? bilingual(g.en, g.name, game.s.settings.languageMode) : g.name));
  };

  const preview = (g: Good): void => {
    game.audio.click();
    game.speakPrompt(g.en);
    const title = g.kind === 'furniture' ? '家具预览' : g.kind === 'theme' ? '房间主题预览' : '试穿一下';
    const handle = openModal({
      title, titleContent: bilingual(g.kind === 'item' ? 'Try On' : 'Preview', title, game.s.settings.languageMode),
      closeContent: bilingual('Close', '关闭', game.s.settings.languageMode), kind: 'catalog',
      className: 'modal-unlock',
      content: h('div', { class: 'unlock-body' }, previewBody(g), h('div', { class: 'unlock-price' }, owned(g) ? '你已经拥有它啦。' : `售价 ${g.price} 星星币（你有 ${game.s.inventory.coins}）`)),
      actions: [],
      onClose: () => game.voice.stop(),
    });
    paintActions(handle, g);
    const offSub = game.subscribe(() => {
      if (document.body.contains(handle.el)) paintActions(handle, g);
    });
    const originalClose = handle.close;
    handle.close = () => {
      offSub();
      originalClose();
    };
  };

  const paintActions = (handle: ReturnType<typeof openModal>, g: Good): void => {
    const s = game.s;
    if (owned(g)) {
      const bakeryFurniture = g.kind === 'furniture' && !g.rooms.includes('home');
      handle.setActions([
        {
          label: g.kind === 'item' ? '👗 去美妆间穿上' : g.kind === 'furniture' ? (bakeryFurniture ? '🍩 去魔法屋摆出来' : '🛋️ 回家摆出来') : '🏠 应用到我的小屋',
          variant: 'pink',
          onClick: () => {
            if (g.kind === 'theme') void game.do({ type: 'setRoomTheme', room: 'home', themeId: g.id }).then(() => game.goScene('home'));
            else game.goScene(g.kind === 'item' ? 'salon' : bakeryFurniture ? 'bakery' : 'home');
          },
        },
        { label: '继续逛逛', variant: 'cream' },
      ]);
      return;
    }
    const afford = s.inventory.coins >= g.price;
    handle.setActions([
      {
        label: afford ? `买下（${g.price} 星星币）` : `还差 ${g.price - s.inventory.coins} 个星星币`,
        variant: 'gold',
        keepOpen: true,
        onClick: () => {
          if (!afford) {
            toast('星星币还不够。去接一个心愿或做一份甜品就能赚到啦～', 'gentle');
            return;
          }
          void game.do({ type: 'buy', kind: g.kind, id: g.id }).then((ok) => {
            if (!ok) return;
            game.audio.fanfare();
            celebrate();
            closeModal(handle);
            game.speakPrompt(g.en ? `You bought the ${g.en}!` : 'It is yours now!');
            toast(`🎁 恭喜！${g.name}是你的啦`, 'success');
          });
        },
      },
      afford ? { label: '继续逛逛', variant: 'cream' } : { label: '💌 去看心愿板', variant: 'pink', onClick: () => window.setTimeout(() => openWishes(game), 150) },
    ]);
  };

  /** 帮店里的居民算账：两件商品合计（百以内加法），奖励只发一次 */
  const helpCashier = (): void => {
    const menu = [...goods('dress'), ...goods('accessory'), ...goods('furniture')].filter((g) => g.price >= 10 && g.price <= 45);
    const rng = new Rng(makeId('help'));
    const pair = rng.shuffle(menu).slice(0, 2);
    if (pair.length < 2) return;
    const level = game.s.learning.levels['math.add100'] ?? 0;
    const task = generateMathTask('add100', rng, level, { names: [pair[0].name, pair[1].name], prices: [pair[0].price, pair[1].price] });
    const cashier = new Cashier(game, task, {
      onDone: (outcome: Outcome) => {
        void game.do({ type: 'shopHelp', orderId: makeId('help'), outcome }).then((ok) => ok && toast('🛎️ 帮上忙啦，这是店员给你的零花钱～', 'success'));
        closeModal(handle);
      },
      onSkip: () => closeModal(handle),
      skipLabel: '不算了',
      confirmLabel: '🛎️ 算好了！',
    });
    const host = h('div');
    const handle = openModal({ title: '帮忙收银：小店员换班啦', kind: 'activity', className: 'modal-wide', content: host, actions: [], onClose: () => game.voice.stop() });
    cashier.mount(host);
  };

  const draw = (): void => {
    if (!root) return;
    const cc = c();
    const label = (en: string, zh: string) => bilingual(en, zh.replace(/^\S+\s+/, ''), game.s.settings.languageMode);
    const cats: Array<{ id: Cat; label: HTMLElement }> = [
      ...cc.raw.items.categories.map((x) => ({ id: x.id as Cat, label: label(ITEM_CATEGORY_EN[x.id], x.label) })),
      { id: 'furniture', label: label('Furniture', '家具') },
      { id: 'theme', label: label('Room Themes', '房间主题') },
    ];
    mount(
      root,
      h(
        'div',
        { class: 'shop' },
        h('div', { class: 'shop-awning', 'aria-hidden': 'true' }),
        h(
          'div',
          { class: 'sub-header-row' },
          tabBar<Cat>(
            cats,
            cat,
            (id) => {
              cat = id;
              draw();
            },
            game,
          ),
          sceneHint(game, 'shop') ? h('div', { class: 'scene-hint', role: 'status' }, '🐰 ', sceneHint(game, 'shop')) : null,
        ),
        h(
          'div',
          { class: 'shop-head glass-card' },
          h('div', null, h('b', { class: 'shop-coins' }, coinIcon(20), ` 我有 ${game.s.inventory.coins} 个星星币`), h('div', { class: 'muted small' }, '买过的东西永远是你的。星星币不够时，去接一个心愿或做一份甜品就能赚到。')),
          candyBtn('🛎️ 帮小熊收银（百以内加法）', 'purple', helpCashier),
        ),
        h('div', { class: 'items-grid shop-grid' }, ...goods(cat).map(tile)),
      ),
    );
  };

  return {
    mount(view) {
      root = view;
      draw();
    },
    unmount() {
      off();
      root = null;
    },
  };
}
