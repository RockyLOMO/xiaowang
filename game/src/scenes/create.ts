/**
 * 角色创建向导：6 步，每页只有少量大图选项，可上一步、随机、跳过可选步骤。
 * 草稿自动保存在 localStorage，关掉页面再回来可以接着选；确认后才生成正式角色。
 */
import type { Game } from '../game';
import type { Appearance, ItemDef, Outfit, PetKind, Slot } from '../core/types';
import { EYE_IDS, FAIRY_NAMES, SKIN_IDS, STARTER_DRESS_IDS, STARTER_SHOE_IDS, cleanText, themeOf } from '../core/default';
import { LS_CREATE_DRAFT, readLocal, writeLocal } from '../storage/db';
import { makeId } from '../core/rng';
import { h, mount } from '../ui/dom';
import { candyBtn, toast } from '../ui/feedback';
import { artNode } from '../ui/art';
import type { Scene } from '../ui/shell';
import { renderCharacterSVG } from '../renderers/character';
import { renderPetSVG } from '../renderers/pets';
import { renderRoomSVG } from '../renderers/roomScene';

interface Draft {
  step: number;
  nickname: string;
  skin: string;
  eyes: string;
  hairStyle: string;
  hairColor: string;
  dress: string;
  shoes: string;
  crown: string;
  bag: string;
  themeId: string;
  petKind: PetKind;
  petName: string;
}

const STEPS = ['我是谁', '我的样子', '我的穿搭', '我的小屋', '第一位伙伴', '我的小镇'];
/** 这些步骤可以直接跳过，保留默认选择 */
const SKIPPABLE = new Set([2, 3, 4]);

function loadDraft(game: Game): Draft {
  const base: Draft = {
    step: 0,
    nickname: '苏小莓',
    skin: 'peach',
    eyes: 'violet',
    hairStyle: 'hair_long',
    hairColor: 'hairc_yellow',
    dress: 'dress_pink',
    shoes: 'shoes_pink',
    crown: 'crown_gold',
    bag: 'bag_none',
    themeId: 'strawberry',
    petKind: 'rabbit',
    petName: game.content.petDef('rabbit')?.defaultName ?? '棉花糖',
  };
  try {
    const raw = readLocal(draftKey(game));
    if (!raw) return base;
    const saved = JSON.parse(raw) as Partial<Draft>;
    const c = game.content;
    const okItem = (id: unknown, slot: Slot) => {
      const item = typeof id === 'string' ? c.item(id) : undefined;
      return item?.slot === slot && item.price === 0;
    };
    const merged: Draft = {
      ...base,
      step: typeof saved.step === 'number' && saved.step >= 0 && saved.step < STEPS.length ? saved.step : 0,
      nickname: cleanText(saved.nickname, 12) || base.nickname,
      skin: (SKIN_IDS as readonly string[]).includes(saved.skin ?? '') ? (saved.skin as string) : base.skin,
      eyes: (EYE_IDS as readonly string[]).includes(saved.eyes ?? '') ? (saved.eyes as string) : base.eyes,
      hairStyle: okItem(saved.hairStyle, 'hairStyle') ? (saved.hairStyle as string) : base.hairStyle,
      hairColor: okItem(saved.hairColor, 'hairColor') ? (saved.hairColor as string) : base.hairColor,
      dress: okItem(saved.dress, 'dress') ? (saved.dress as string) : base.dress,
      shoes: okItem(saved.shoes, 'shoes') ? (saved.shoes as string) : base.shoes,
      crown: okItem(saved.crown, 'crown') ? (saved.crown as string) : base.crown,
      bag: okItem(saved.bag, 'bag') ? (saved.bag as string) : base.bag,
      themeId: c.roomThemes.get(saved.themeId ?? '')?.starter ? (saved.themeId as string) : base.themeId,
      petKind: c.petDef(saved.petKind ?? '')?.id ?? base.petKind,
      petName: cleanText(saved.petName, 8) || base.petName,
    };
    return merged;
  } catch {
    return base;
  }
}

/** 建号草稿按账号隔离：同一个浏览器里换账号，不会读到别人没建完的角色 */
const draftKey = (game: Game): string => `${LS_CREATE_DRAFT}.${game.account.user?.id ?? 'none'}`;

function outfitOf(d: Draft): Outfit {  return {
    hairStyle: d.hairStyle,
    hairColor: d.hairColor,
    dress: d.dress,
    shoes: d.shoes,
    crown: d.crown,
    bag: d.bag,
    wings: 'wings_none',
    wand: 'wand_none',
    lips: 'lips_natural',
    blush: 'blush_pink',
    eyeshadow: 'eyes_none',
  };
}

export function createScene(game: Game): Scene {
  const c = game.content;
  const draft = loadDraft(game);
  let root: HTMLElement | null = null;
  let busy = false;
  const save = () => writeLocal(draftKey(game), JSON.stringify(draft));

  const optionGrid = <T extends string>(
    label: string,
    options: Array<{ id: T; node: Element; name: string; hint?: string }>,
    current: T,
    onPick: (id: T) => void,
  ): HTMLElement =>
    h(
      'div',
      { class: 'opt-group' },
      h('h4', { class: 'opt-title' }, label),
      h(
        'div',
        { class: 'opt-grid', role: 'radiogroup', 'aria-label': label },
        options.map((o) =>
          h(
            'button',
            {
              type: 'button',
              role: 'radio',
              'aria-checked': o.id === current ? 'true' : 'false',
              class: `opt-tile${o.id === current ? ' selected' : ''}`,
              title: o.name,
              onclick: () => {
                game.audio.click();
                onPick(o.id);
              },
            },
            h('span', { class: 'opt-art' }, o.node),
            h('span', { class: 'opt-name' }, o.name),
            o.hint ? h('span', { class: 'opt-hint' }, o.hint) : null,
          ),
        ),
      ),
    );

  const itemOptions = (ids: string[], size = 60) =>
    ids
      .filter((id) => c.item(id))
      .map((id) => {
        const item = c.item(id) as ItemDef;
        return { id, node: artNode(c, item.assetId, { size }), name: item.zh };
      });

  const randomLook = () => {
    const pick = <T,>(a: readonly T[]): T => a[Math.floor(Math.random() * a.length)];
    draft.skin = pick(SKIN_IDS);
    draft.eyes = pick(EYE_IDS);
    draft.hairStyle = pick(c.itemsInCategory('hair').filter((i) => i.slot === 'hairStyle' && i.price === 0)).id;
    draft.hairColor = pick(c.itemsInCategory('hair').filter((i) => i.slot === 'hairColor' && i.price === 0)).id;
  };

  const steps: Array<() => HTMLElement> = [
    // 1 我是谁
    () =>
      h(
        'div',
        { class: 'step-body' },
        h('label', { class: 'field-label', for: 'nickname' }, '你想叫什么名字？'),
        h('div', { class: 'row' },
          h('input', {
            id: 'nickname',
            class: 'text-input',
            type: 'text',
            maxlength: 12,
            value: draft.nickname,
            autocomplete: 'off',
            'aria-label': '昵称',
            oninput: (e: Event) => {
              draft.nickname = (e.target as HTMLInputElement).value;
              save();
              paintPreview();
            },
          }),
          candyBtn('🎲 随机童话名', 'cream', () => {
            draft.nickname = FAIRY_NAMES[Math.floor(Math.random() * FAIRY_NAMES.length)];
            const input = root?.querySelector('#nickname') as HTMLInputElement | null;
            if (input) input.value = draft.nickname;
            save();
            paintPreview();
          }),
        ),
        h('p', { class: 'muted small' }, '不需要用真实姓名，随便取一个童话里的名字就好。'),
      ),
    // 2 我的样子（桌面端 2×2 面板平铺，不出现滚动条）
    () =>
      h(
        'div',
        { class: 'step-body step-grid-2x2' },
        h('div', { class: 'step-toolbar' }, candyBtn('🎲 随机一下', 'cream', () => {
          randomLook();
          save();
          draw();
        })),
        optionGrid(
          '肤色',
          SKIN_IDS.map((id) => ({ id, name: { peach: '蜜桃', cream: '奶油', honey: '蜂蜜', cocoa: '可可' }[id] ?? id, node: h('span', { class: 'skin-dot', style: { background: { peach: '#FFE2CE', cream: '#FFF0E2', honey: '#F5CFAE', cocoa: '#B97B56' }[id] } }) })),
          draft.skin,
          (id) => {
            draft.skin = id;
            save();
            draw();
          },
        ),
        optionGrid('眼睛的颜色', EYE_IDS.map((id) => ({ id, name: { violet: '紫色', brown: '棕色', blue: '蓝色', green: '绿色' }[id] ?? id, node: h('span', { class: 'skin-dot', style: { background: { violet: '#9333EA', brown: '#8B5A2B', blue: '#2563EB', green: '#059669' }[id] } }) })), draft.eyes, (id) => {
          draft.eyes = id;
          save();
          draw();
        }),
        optionGrid('发型', itemOptions(c.itemsInCategory('hair').filter((i) => i.slot === 'hairStyle' && i.price === 0).map((i) => i.id), 44), draft.hairStyle, (id) => {
          draft.hairStyle = id;
          save();
          draw();
        }),
        optionGrid('头发颜色', itemOptions(c.itemsInCategory('hair').filter((i) => i.slot === 'hairColor' && i.price === 0).map((i) => i.id), 44), draft.hairColor, (id) => {
          draft.hairColor = id;
          save();
          draw();
        }),
      ),
    // 3 我的穿搭（桌面端 2×2 面板平铺，不出现滚动条）
    () =>
      h(
        'div',
        { class: 'step-body step-grid-2x2' },
        h('p', { class: 'muted small step-toolbar' }, '选中的这套是免费的，以后随时可以换。'),
        optionGrid('裙子', itemOptions(STARTER_DRESS_IDS, 44), draft.dress, (id) => { draft.dress = id; save(); draw(); }),
        optionGrid('鞋子', itemOptions(STARTER_SHOE_IDS, 44), draft.shoes, (id) => { draft.shoes = id; save(); draw(); }),
        optionGrid('头饰', itemOptions(['crown_none', 'crown_gold', 'crown_bow'], 44), draft.crown, (id) => { draft.crown = id; save(); draw(); }),
        optionGrid('包包', itemOptions(['bag_none', 'bag_heart'], 44), draft.bag, (id) => { draft.bag = id; save(); draw(); }),
      ),
    // 4 我的小屋
    () =>
      h(
        'div',
        { class: 'step-body' },
        h('p', { class: 'muted small' }, '每个小屋都会送一张床、一张桌子和一盏灯。选中的主题是免费的。'),
        optionGrid(
          '小屋主题',
          // 只有标了 starter 的主题能在这里免费选；别的小屋主题以后在精品店买
          c.starterThemes().map((t) => ({ id: t.id, name: t.name, node: h('span', { class: 'theme-chip', style: { background: t.wall, borderColor: t.accent } }, h('span', { class: 'theme-floor', style: { background: t.floor } })) })),
          draft.themeId,
          (id) => {
            draft.themeId = id;
            save();
            draw();
          },
        ),
      ),
    // 5 第一位伙伴
    () =>
      h(
        'div',
        { class: 'step-body' },
        h('p', { class: 'muted small' }, '伙伴是免费的，永远不会因为没打开游戏而生病或离开。'),
        optionGrid(
          '选一位小伙伴',
          c.raw.scenes.pets.map((p) => ({ id: p.id, name: p.name, node: artNode(c, `pet.${p.id}`, { size: 84 }) })),
          draft.petKind,
          (id) => {
            draft.petKind = id;
            draft.petName = c.petDef(id)?.defaultName ?? draft.petName;
            save();
            draw();
          },
        ),
        h('label', { class: 'field-label', for: 'petname' }, '它叫什么名字？'),
        h('input', {
          id: 'petname',
          class: 'text-input',
          type: 'text',
          maxlength: 8,
          value: draft.petName,
          'aria-label': '伙伴的名字',
          oninput: (e: Event) => {
            draft.petName = (e.target as HTMLInputElement).value;
            save();
          },
        }),
      ),
    // 6 我的小镇
    () =>
      h(
        'div',
        { class: 'step-body final' },
        h('div', { class: 'summary glass-card' },
          h('p', null, h('b', null, draft.nickname), ' 和 ', h('b', null, draft.petName), ' 即将搬进「', themeOf(c, draft.themeId).name, '」。'),
          h('p', { class: 'muted' }, '你会得到一把钥匙、25 个星星币，还会认识向导米米兔。')),
        h('p', { class: 'muted small' }, '确认之后才会生成正式角色。创建后可以在家长中心改昵称。'),
      ),
  ];

  const paintPreview = () => {
    const preview = root?.querySelector('[data-preview="character"]');
    const name = root?.querySelector('[data-preview="name"]');
    if (preview)
      preview.innerHTML = renderCharacterSVG({ appearance: { skin: draft.skin, eyes: draft.eyes }, outfit: outfitOf(draft) }, c, { expression: draft.step === 5 ? 'happy' : 'smile', label: draft.nickname });
    if (name) name.textContent = draft.nickname || '…';
  };

  const draw = () => {
    if (!root) return;
    draft.step = Math.max(0, Math.min(STEPS.length - 1, draft.step));
    const last = draft.step === STEPS.length - 1;
    const theme = themeOf(c, draft.themeId);
    const petDef = c.petDef(draft.petKind);
    mount(
      root,
      h(
        'div',
        { class: 'create-layout' },
        h(
          'section',
          { class: 'glass-card create-preview', style: { background: `linear-gradient(180deg, ${theme.wall} 0%, #FFFFFF 62%, ${theme.floor} 100%)` } },
          h('div', { class: 'create-preview-stage', 'data-preview': 'character' }),
          h('div', { class: 'create-preview-name', 'data-preview': 'name' }, draft.nickname),
          petDef
            ? h('div', { class: 'create-preview-pet', 'aria-hidden': 'true', html: renderPetSVG(draft.petKind, petDef, { size: 96 }) })
            : null,
          draft.step >= 3
            ? h('div', { class: 'create-preview-room', 'aria-hidden': 'true', html: renderRoomSVG(c, { roomId: `preview-${draft.themeId}`, characterId: 'preview', themeId: draft.themeId, furniture: [], ambience: { time: 'day', weather: 'sunny' }, petSpot: { kind: 'floor', x: 0.5, y: 0.86 }, layouts: [] }, { mode: 'play' }).replace('<svg ', '<svg tabindex="-1" focusable="false" ') })
            : null,
        ),
        h(
          'section',
          { class: 'glass-card create-steps' },
          h(
            'ol',
            { class: 'step-dots', 'aria-label': '创建进度' },
            STEPS.map((label, i) => h('li', { class: `step-dot${i === draft.step ? ' active' : ''}${i < draft.step ? ' done' : ''}`, 'aria-current': i === draft.step ? 'step' : undefined }, h('span', { class: 'step-dot-n' }, i < draft.step ? '✓' : String(i + 1)), h('span', { class: 'step-dot-t' }, label))),
          ),
          h('h2', { class: 'step-title' }, `${draft.step + 1}. ${STEPS[draft.step]}`),
          steps[draft.step](),
          h(
            'div',
            { class: 'create-nav' },
            draft.step > 0 ? candyBtn('← 上一步', 'cream', () => { draft.step--; save(); draw(); }) : candyBtn('← 回去', 'cream', () => game.go('/')),
            SKIPPABLE.has(draft.step)
              ? candyBtn('跳过这一步 →', 'cream', () => { draft.step++; save(); draw(); })
              : null,
            last
              ? candyBtn('🗝️ 拿到钥匙，开始！', 'gold', () => void finish())
              : candyBtn('下一步 →', 'pink', () => { draft.step++; save(); draw(); }, { class: 'btn-next' }),
          ),
        ),
      ),
    );
    paintPreview();
  };

  const finish = async (): Promise<void> => {
    if (busy) return;
    busy = true;
    const res = await game.createProfile({
      characterId: makeId('c'),
      nickname: draft.nickname,
      appearance: { skin: draft.skin, eyes: draft.eyes } as Appearance,
      outfit: outfitOf(draft),
      themeId: draft.themeId,
      petKind: draft.petKind,
      petName: draft.petName,
    });
    busy = false;
    if (res?.ok) {
      writeLocal(draftKey(game), null);
      game.audio.fanfare();
      game.go('home');
    } else if (res === null) {
      toast('角色没有创建成功，请再试一次', 'gentle');
    }
  };

  return {
    mount(view) {
      root = view;
      draw();
    },
    unmount() {
      root = null;
    },
  };
}
