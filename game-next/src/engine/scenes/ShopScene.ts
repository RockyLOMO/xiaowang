/**
 * 小镇精品店（docs/9 §6.5）：所有玩法共享的经济出口。
 *
 * 画布里：精品店的布景和「镜子里的自己」——试穿什么，镜子里就显示什么。
 * 界面面板里：商品列表。试穿只是预览（不保存）；买了的东西才能真的穿上；
 * 买直接花星星币，不是考试；喜欢的东西可以放进愿望单。
 */
import Phaser from 'phaser';
import type { FurnitureDef, ItemDef, RoomThemeDef } from '../../domain/content/types';
import type { CharacterView } from '../../domain/view';
import type { Look, Slot } from '../../domain/model/look';
import { button, clear, el } from '../../ui/dom';
import { itemThumb } from '../../ui/thumbs';
import { PaperDoll } from '../actors/PaperDoll';
import { addArt, fitArt, type Art } from '../art';
import { BaseScene } from '../BaseScene';
import type { Layout, Rect } from '../layout';
import { SCENE_KEY, SCENE_PACKS } from '../SceneRegistry';

type Category = 'all' | 'dress' | 'shoes' | 'crown' | 'accessory' | 'hair' | 'makeup' | 'furniture' | 'theme' | 'wish';

const CATEGORIES: ReadonlyArray<{ id: Category; label: string }> = [
  { id: 'all', label: '全部' },
  { id: 'dress', label: '裙子' },
  { id: 'shoes', label: '鞋子' },
  { id: 'crown', label: '头饰' },
  { id: 'accessory', label: '配饰' },
  { id: 'hair', label: '发型' },
  { id: 'makeup', label: '美妆' },
  { id: 'furniture', label: '家具' },
  { id: 'theme', label: '主题' },
  { id: 'wish', label: '愿望单' },
];

const CATEGORY_OF: Record<string, Category> = { dress: 'dress', shoes: 'shoes', crown: 'crown', bag: 'accessory', wings: 'accessory', wand: 'accessory', hairStyle: 'hair', hairColor: 'hair', lips: 'makeup', blush: 'makeup', eyeshadow: 'makeup' };

export class ShopScene extends BaseScene {
  private category: Category = 'all';
  /** 试穿中的造型：只用于镜子里的预览，不保存 */
  private trying: Look | null = null;
  /** 试看中的家具：摆在镜子旁边 */
  private tryingFurniture: string | null = null;

  constructor() {
    super(SCENE_KEY.Shop, SCENE_PACKS.shop);
  }

  create(): void {
    this.begin();
    this.onceShutdown(() => this.svc.ui.closePanel());
  }

  protected render(layout: Layout): void {
    const { world } = layout;
    const { runtime, assets } = this.svc;
    const view = runtime.store.get().view;
    if (!view) return;
    this.drawRoom(world);
    // 镜子里的自己：穿着试穿的衣服
    const height = Math.max(220, Math.min(world.height - 70, 540));
    const doll = new PaperDoll(this, this.trying ?? view.look, runtime.catalog, assets, { height });
    doll.placeFeetAt(world.x + world.width * 0.5, world.y + world.height - 30);
    this.attach(doll);
    if (!view.settings.reducedMotion) {
      doll.startBlinking(this.scope);
      doll.startBreathing(this.scope);
    }
    // 试看的家具摆在旁边
    if (this.tryingFurniture) {
      const def = runtime.catalog.furniture.get(this.tryingFurniture);
      if (def) {
        const width = Math.min(world.width * 0.3, 190);
        const art: Art = addArt(this, assets, `furn.${def.id}`, world.x + world.width * 0.5, world.y + world.height - 30, width, width);
        if (art instanceof Phaser.GameObjects.Image) {
          art.setOrigin(0.5, 1);
          if (assets.has(`furn.${def.id}`)) art.setScale(width / art.frame.realWidth);
          else fitArt(art, width, width);
        } else fitArt(art, width, width);
        this.attach(art);
      }
    }
    const tag = this.trying ? '这是试穿的样子' : '镜子里的你';
    this.attach(this.add.text(world.x + world.width * 0.5, world.y + 12, tag, { fontFamily: '"Microsoft YaHei", "PingFang SC", "Noto Sans SC", sans-serif', fontSize: '16px', color: '#9B6A8C' }).setOrigin(0.5, 0));
    this.openShop();
    this.scope.own(runtime.store.subscribe(() => this.rerender()));
  }

  private pick(category: Category): void {
    this.category = category;
    this.rerender();
  }

  private async buy(itemId: string): Promise<void> {
    const { runtime } = this.svc;
    const result = await runtime.dispatch({ type: 'BuyItem', requestId: `buy-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`, itemId });
    if (!result.ok) {
      this.svc.ui.toast(result.message);
      return;
    }
    this.svc.ui.toast('买到啦！', 1800);
  }

  /** 已经拥有几件这种家具（家具是有数量的库存，可以买多件） */
  private ownedFurniture(view: CharacterView, furnitureId: string): number {
    const stored = view.storage.filter((entry) => entry.furnitureId === furnitureId).length;
    const placed = view.room.furniture.filter((entry) => entry.furnitureId === furnitureId).length;
    return stored + placed;
  }

  /** 面板：分类 + 商品列表 */
  private openShop(): void {
    const { runtime, ui } = this.svc;
    const catalog = runtime.catalog;
    this.scope.own(
      ui.showPanel(
        (container) => {
          clear(container);
          const view = runtime.store.get().view;
          if (!view) return;
          container.append(el('h2', { class: 'xw-title', text: '小镇精品店' }), el('p', { class: 'xw-muted', attrs: { 'data-testid': 'shop-coins' }, text: `你有 ${view.coins} 个星星币。买不买都可以，先试试看！` }));
          const tabs = el('div', { class: 'xw-tabs', attrs: { role: 'tablist', 'aria-label': '商品分类' } });
          for (const category of CATEGORIES) {
            const node = button(category.label, () => this.pick(category.id), { testId: 'shop-tab' });
            node.setAttribute('role', 'tab');
            node.setAttribute('aria-selected', String(category.id === this.category));
            node.dataset.value = category.id;
            tabs.append(node);
          }
          container.append(tabs);
          if (this.trying || this.tryingFurniture) {
            container.append(
              el('div', { class: 'xw-row' }, [
                el('span', { class: 'xw-muted xw-grow', text: '试穿、试看都只是看看，不会保存。' }),
                button('不试了', () => {
                  this.trying = null;
                  this.tryingFurniture = null;
                  this.rerender();
                }, { testId: 'shop-stop-trying' }),
              ]),
            );
          }
          const list = el('ul', { class: 'xw-list xw-shop-list', attrs: { 'data-testid': 'shop-list' } });

          // 穿戴物品
          for (const item of catalog.raw.items.items) {
            if (item.none || item.slot === 'petAcc') continue;
            if (!this.matches(item, view.ownedItems.includes(item.id), view.wishes.includes(item.id))) continue;
            list.append(this.itemRow(item, view.ownedItems.includes(item.id), view.wishes.includes(item.id)));
          }
          // 家具
          for (const def of catalog.raw.items.furniture) {
            const owned = this.ownedFurniture(view, def.id);
            if (!this.matchesFurniture(def, owned > 0, view.wishes.includes(def.id))) continue;
            list.append(this.furnitureRow(def, owned, view.wishes.includes(def.id)));
          }
          // 主题
          for (const theme of catalog.raw.items.roomThemes) {
            if (theme.price === 0 && this.category !== 'all') continue;
            const owned = view.ownedThemes.includes(theme.id);
            if (this.category === 'wish' && !view.wishes.includes(theme.id)) continue;
            list.append(this.themeRow(theme, owned, view.wishes.includes(theme.id)));
          }
          if (list.childElementCount === 0) list.append(el('li', { class: 'xw-muted', text: this.category === 'wish' ? '愿望单是空的。看到喜欢的东西，点「许个愿」就行。' : '这里暂时没有东西。' }));
          container.append(list);
        },
        { testId: 'shop', className: 'xw-panel-shop' },
      ),
    );
  }

  private matches(item: ItemDef, owned: boolean, wished: boolean): boolean {
    if (this.category === 'wish') return wished;
    if (this.category !== 'all') return CATEGORY_OF[item.slot] === this.category;
    // 「全部」里只列要花钱的和还没有的，免费自带的就不占了
    return item.price > 0 || !owned || wished;
  }

  private matchesFurniture(def: FurnitureDef, owned: boolean, wished: boolean): boolean {
    if (this.category === 'wish') return wished;
    if (this.category === 'furniture') return true;
    if (this.category !== 'all') return false;
    return def.price > 0 && !owned;
  }

  private itemRow(item: ItemDef, owned: boolean, wished: boolean): HTMLElement {
    const row = el('li', { class: 'xw-row xw-product', attrs: { 'data-item': item.id } });
    row.append(itemThumb(this.svc, item.assetId, { swatch: item.color, label: item.zh }));
    const info = el('div', { class: 'xw-grow' }, [el('div', { text: item.zh }), el('div', { class: 'xw-muted', attrs: { lang: 'en' }, text: item.en })]);
    row.append(info);
    row.append(
      button(owned ? '穿上' : '试穿', () => {
        const view = this.svc.runtime.store.get().view;
        if (!view) return;
        // 买了的：直接换上（保存）；没买的：只是试穿
        if (owned) {
          const slot = item.slot as Slot;
          void this.svc.runtime.dispatch({ type: 'SetOutfit', slot, itemId: item.id }).then((result) => {
            if (!result.ok) this.svc.ui.toast(result.message);
          });
        }
        this.trying = { appearance: view.look.appearance, outfit: { ...(this.trying?.outfit ?? view.look.outfit), [item.slot]: item.id } };
        this.tryingFurniture = null;
        this.rerender();
      }, { class: owned ? 'xw-btn-primary' : undefined, testId: owned ? 'shop-wear' : 'shop-try' }),
    );
    if (!owned) row.append(this.buyButton(item.price, this.svc.runtime.store.get().view?.coins ?? 0, item.id));
    row.append(this.wishButton(item.id, wished));
    return row;
  }

  private buyButton(price: number, coins: number, itemId: string): HTMLButtonElement {
    if (coins < price) {
      const node = button(`还差 ${price - coins} 个星星币`, () => undefined, { disabled: true, testId: 'shop-buy' });
      return node;
    }
    return button(`购买 · ${price}`, () => void this.buy(itemId), { primary: true, testId: 'shop-buy' });
  }

  private wishButton(itemId: string, wished: boolean): HTMLButtonElement {
    return button(wished ? '💖' : '🤍', () => void this.svc.runtime.dispatch({ type: wished ? 'RemoveWish' : 'AddWish', itemId }), { class: 'xw-wish-badge', testId: wished ? 'shop-unwish' : 'shop-wish', ariaLabel: wished ? '取消愿望' : '许个愿' });
  }

  private furnitureRow(def: FurnitureDef, ownedCount: number, wished: boolean): HTMLElement {
    const row = el('li', { class: 'xw-row xw-product', attrs: { 'data-item': def.id } });
    row.append(itemThumb(this.svc, `furn.${def.id}`, { swatch: '#FAD9B8', label: def.name }));
    row.append(
      el('div', { class: 'xw-grow' }, [
        el('div', { text: def.name }),
        el('div', { class: 'xw-muted', attrs: { lang: 'en' }, text: `${def.en} · ${def.w}×${def.h} 格${ownedCount > 0 ? ` · 已有 ${ownedCount} 件` : ''}` }),
      ]),
    );
    row.append(
      button('看一看', () => {
        this.tryingFurniture = def.id;
        this.rerender();
      }, { testId: 'shop-try' }),
    );
    // 家具是有数量的库存：有了还可以再买
    row.append(this.buyButton(def.price, this.svc.runtime.store.get().view?.coins ?? 0, def.id));
    row.append(this.wishButton(def.id, wished));
    return row;
  }

  private themeRow(theme: RoomThemeDef, owned: boolean, wished: boolean): HTMLElement {
    const row = el('li', { class: 'xw-row xw-product', attrs: { 'data-item': theme.id } });
    const swatch = el('span', { class: 'xw-thumb xw-thumb-dot', attrs: { 'aria-hidden': 'true' } });
    swatch.style.background = theme.accent;
    row.append(swatch, el('div', { class: 'xw-grow' }, [el('div', { text: theme.name })]));
    if (owned) row.append(el('span', { class: 'xw-badge', text: '已拥有' }));
    else row.append(this.buyButton(theme.price, this.svc.runtime.store.get().view?.coins ?? 0, theme.id));
    row.append(this.wishButton(theme.id, wished));
    return row;
  }

  /** 布景：薄荷绿的墙、两排货架 */
  private drawRoom(world: Rect): void {
    this.attach(this.add.rectangle(world.x, world.y, world.width, world.height, 0xecfdf5).setOrigin(0, 0));
    const g = this.add.graphics();
    const floorY = world.y + world.height * 0.8;
    g.fillStyle(0xf6d7b0, 1);
    g.fillRect(world.x, floorY, world.width, (world.y + world.height) - floorY);
    for (const ratio of [0.2, 0.42]) {
      const y = world.y + world.height * ratio;
      g.fillStyle(0xd8f3ea, 1);
      g.fillRect(world.x, y, world.width, 10);
      for (let x = world.x + 26, index = 0; x < (world.x + world.width) - 10; x += 40, index++) {
        g.fillStyle([0xff8ac2, 0xc4b5fd, 0xfde047, 0x60a5fa][index % 4] ?? 0xffffff, 1);
        g.fillRoundedRect(x - 12, y - 26, 24, 26, 5);
      }
    }
    this.attach(g);
  }
}
