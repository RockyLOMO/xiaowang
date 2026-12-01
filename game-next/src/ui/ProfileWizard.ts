/**
 * 创建角色的向导（docs/9 §3.1：六步角色创建）。纯 DOM：输入框、选项按钮。
 * 每改一步就回调 onChange，让启动场景里的纸娃娃实时预览。
 * 创建时只能选免费的自带物品；其它衣服去精品店买。
 */
import type { AppRuntime } from '../app/runtime';
import type { UiRoot } from './UiRoot';
import type { Result } from '../domain/errors';
import type { ItemSlot } from '../domain/content/types';
import { DEFAULT_THEME, EYE_IDS, FAIRY_NAMES, NICKNAME_MAX, PET_NAME_MAX, SKIN_IDS, type EyeId, type Look, type SkinId } from '../domain/model/look';
import type { Profile } from '../domain/model/state';
import { button, el } from './dom';

export interface WizardDraft {
  nickname: string;
  skin: SkinId;
  eyes: EyeId;
  hairStyle: string;
  hairColor: string;
  dress: string;
  shoes: string;
  crown: string;
  themeId: string;
  petKind: string;
  petName: string;
}

const STEP_TITLES = ['你叫什么名字？', '选一选肤色和眼睛', '换个发型和发色吧', '挑一条喜欢的裙子', '给小屋选个主题', '选一只小伙伴', '准备好啦！'];

/** 向导里没让选的槽位，用默认造型 */
const BASE_OUTFIT: Look['outfit'] = {
  hairStyle: 'hair_long',
  hairColor: 'hairc_yellow',
  dress: 'dress_pink',
  shoes: 'shoes_pink',
  crown: 'crown_gold',
  bag: 'bag_none',
  wings: 'wings_none',
  wand: 'wand_none',
  lips: 'lips_natural',
  blush: 'blush_pink',
  eyeshadow: 'eyes_none',
};

/** 肤色和眼睛的颜色小圆点（和 art-src/character/rig.json 里的取色一致） */
const SKIN_SWATCH: Record<string, string> = { peach: '#FFE2CE', cream: '#FFF0E2', honey: '#F5CFAE', cocoa: '#B97B56' };
const SKIN_LABEL: Record<string, string> = { peach: '桃子', cream: '奶油', honey: '蜂蜜', cocoa: '可可' };
const EYE_SWATCH: Record<string, string> = { violet: '#9333EA', brown: '#8B5A2B', blue: '#2563EB', green: '#059669' };
const EYE_LABEL: Record<string, string> = { violet: '紫色', brown: '棕色', blue: '蓝色', green: '绿色' };

/** 向导里选的东西 → 角色造型 */
export function draftLook(draft: WizardDraft): Look {
  return {
    appearance: { skin: draft.skin, eyes: draft.eyes },
    outfit: { ...BASE_OUTFIT, hairStyle: draft.hairStyle, hairColor: draft.hairColor, dress: draft.dress, shoes: draft.shoes, crown: draft.crown },
  };
}

interface Choice {
  value: string;
  label: string;
  swatch?: string;
  /** 物品的小图标；素材还没做出来时是 null，改用颜色小圆点 */
  image?: HTMLImageElement | null;
}

export class ProfileWizard {
  private step = 0;
  private readonly draft: WizardDraft;
  private closePanel: (() => void) | null = null;
  private body: HTMLElement | null = null;

  constructor(
    private ui: UiRoot,
    private runtime: AppRuntime,
    private imageFor: (assetId: string) => HTMLImageElement | null,
    private onChange: (look: Look) => void,
  ) {
    this.draft = {
      nickname: '',
      skin: 'peach',
      eyes: 'violet',
      hairStyle: 'hair_long',
      hairColor: 'hairc_yellow',
      dress: 'dress_pink',
      shoes: 'shoes_pink',
      crown: 'crown_gold',
      themeId: DEFAULT_THEME,
      petKind: runtime.catalog.pets.get('cat')?.id ?? [...runtime.catalog.pets.keys()][0] ?? 'cat',
      petName: '',
    };
  }

  get look(): Look {
    return draftLook(this.draft);
  }

  open(onDone: (result: Result<Profile>) => void): void {
    this.closePanel = this.ui.showPanel(
      (container) => {
        this.body = container;
        this.render(onDone);
        return (): void => {
          this.body = null;
        };
      },
      { className: 'xw-panel-wizard', testId: 'wizard' },
    );
  }

  close(): void {
    this.closePanel?.();
    this.closePanel = null;
  }

  private render(onDone: (result: Result<Profile>) => void): void {
    const body = this.body;
    if (!body) return;
    const draft = this.draft;
    const catalog = this.runtime.catalog;
    const last = STEP_TITLES.length - 1;
    // 换了一个选项：重画这一步并通知预览
    const rerender = (): void => {
      this.render(onDone);
      this.onChange(this.look);
    };
    body.replaceChildren();
    body.append(el('p', { class: 'xw-muted', text: `第 ${this.step + 1} 步，共 ${STEP_TITLES.length} 步` }), el('h2', { class: 'xw-title', text: STEP_TITLES[this.step] ?? '' }));
    const content = el('div', { class: 'xw-stack xw-grow' });
    body.append(content);

    switch (this.step) {
      case 0: {
        const input = el('input', {
          class: 'xw-input',
          attrs: { type: 'text', maxlength: NICKNAME_MAX, placeholder: '写一个昵称', 'aria-label': '昵称', 'data-testid': 'wizard-nickname', value: draft.nickname },
        });
        input.addEventListener('input', () => {
          draft.nickname = input.value;
        });
        content.append(
          input,
          button('换一个名字', () => {
            draft.nickname = FAIRY_NAMES[Math.floor(Math.random() * FAIRY_NAMES.length)] ?? FAIRY_NAMES[0]!;
            input.value = draft.nickname;
            input.focus();
          }, { testId: 'wizard-random-name' }),
          el('p', { class: 'xw-muted', text: '不写也可以，那就叫你「苏小莓」。' }),
        );
        window.setTimeout(() => input.focus({ preventScroll: true }), 60);
        break;
      }
      case 1: {
        content.append(this.group('肤色', SKIN_IDS.map((skin) => ({ value: skin, label: SKIN_LABEL[skin] ?? skin, swatch: SKIN_SWATCH[skin] })), draft.skin, (value) => { draft.skin = value as SkinId; rerender(); }));
        content.append(this.group('眼睛', EYE_IDS.map((eyes) => ({ value: eyes, label: EYE_LABEL[eyes] ?? eyes, swatch: EYE_SWATCH[eyes] })), draft.eyes, (value) => { draft.eyes = value as EyeId; rerender(); }));
        break;
      }
      case 2: {
        content.append(this.group('发型', this.free('hairStyle'), draft.hairStyle, (value) => { draft.hairStyle = value; rerender(); }));
        content.append(this.group('发色', this.free('hairColor'), draft.hairColor, (value) => { draft.hairColor = value; rerender(); }));
        break;
      }
      case 3: {
        content.append(this.group('裙子', this.free('dress'), draft.dress, (value) => { draft.dress = value; rerender(); }));
        content.append(this.group('鞋子', this.free('shoes'), draft.shoes, (value) => { draft.shoes = value; rerender(); }));
        content.append(this.group('头饰', this.free('crown'), draft.crown, (value) => { draft.crown = value; rerender(); }));
        break;
      }
      case 4: {
        content.append(
          this.group(
            '小屋主题',
            [...catalog.themes.values()].filter((theme) => theme.price === 0).map((theme) => ({ value: theme.id, label: theme.name, swatch: theme.accent })),
            draft.themeId,
            (value) => { draft.themeId = value; rerender(); },
          ),
          el('p', { class: 'xw-muted', text: '更多主题以后可以在精品店买到。' }),
        );
        break;
      }
      case 5: {
        const petDef = catalog.pets.get(draft.petKind);
        content.append(
          this.group(
            '小伙伴',
            [...catalog.pets.values()].map((pet) => ({ value: pet.id, label: `${pet.name}（${pet.en}）`, image: this.imageFor(`pet.${pet.id}`) })),
            draft.petKind,
            (value) => { draft.petKind = value; rerender(); },
          ),
        );
        const name = el('input', {
          class: 'xw-input',
          attrs: { type: 'text', maxlength: PET_NAME_MAX, placeholder: `给它起个名字，不写就叫「${petDef?.defaultName ?? ''}」`, 'aria-label': '伙伴的名字', 'data-testid': 'wizard-pet-name', value: draft.petName },
        });
        name.addEventListener('input', () => {
          draft.petName = name.value;
        });
        content.append(name);
        break;
      }
      default: {
        content.append(
          el('div', { class: 'xw-card xw-stack' }, [
            el('p', { text: `你好，${draft.nickname.trim() || FAIRY_NAMES[0]}！` }),
            el('p', { class: 'xw-muted', text: '先去认识一下米米兔，它会带你看看你的新家。想怎么玩都可以，做错了也没关系。' }),
          ]),
        );
      }
    }

    const nav = el('div', { class: 'xw-row xw-row-between xw-wizard-nav' });
    if (this.step > 0) nav.append(button('上一步', () => { this.step -= 1; this.render(onDone); }, { testId: 'wizard-prev' }));
    if (this.step < last) {
      const next = button('下一步', () => { this.step += 1; this.render(onDone); }, { primary: true, testId: 'wizard-next' });
      next.setAttribute('autofocus', '');
      nav.append(next);
      window.setTimeout(() => next.focus({ preventScroll: true }), 30);
    } else {
      const submit = button('开始游戏', async () => {
        submit.disabled = true;
        const petDef = catalog.pets.get(draft.petKind);
        const result = await this.runtime.createCharacter({
          nickname: draft.nickname,
          look: this.look,
          themeId: draft.themeId,
          pet: { kind: draft.petKind, name: draft.petName || petDef?.defaultName },
        });
        if (!result.ok) {
          this.ui.toast(result.message);
          submit.disabled = false;
          return;
        }
        this.close();
        onDone(result);
      }, { primary: true, testId: 'wizard-done' });
      nav.append(submit);
    }
    body.append(nav);
  }

  /** 某个槽位里免费自带的物品 */
  private free(slot: string): Choice[] {
    const items = this.runtime.catalog.itemsBySlot.get(slot as ItemSlot) ?? [];
    return items.filter((item) => item.price === 0 && !item.none).map((item) => ({ value: item.id, label: item.zh, swatch: item.color && item.color !== 'none' ? item.color : undefined, image: this.imageFor(`item.${item.id}`) }));
  }

  /** 一组互斥的选项按钮 */
  private group(label: string, choices: Choice[], current: string, onPick: (value: string) => void): HTMLElement {
    const field = el('div', { class: 'xw-stack', attrs: { role: 'group', 'aria-label': label } }, [el('span', { class: 'xw-muted', text: label })]);
    const seg = el('div', { class: 'xw-seg' });
    for (const choice of choices) {
      const node = button('', () => onPick(choice.value), { class: 'xw-choice', testId: `wizard-pick` });
      node.setAttribute('aria-pressed', String(choice.value === current));
      node.dataset.value = choice.value;
      if (choice.image) node.append(choice.image.cloneNode() as HTMLImageElement);
      else if (choice.swatch) node.append(el('span', { class: 'xw-swatch', attrs: { style: `background:${choice.swatch}` } }));
      node.append(el('span', { text: choice.label }));
      seg.append(node);
    }
    field.append(seg);
    return field;
  }
}
