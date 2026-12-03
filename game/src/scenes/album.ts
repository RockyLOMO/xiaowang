/**
 * 魔法贴纸图鉴：贴纸 / 照片 / 食谱 / 朋友 / 居民手册。
 * 只记录真实游玩得到的成就。
 */
import type { Game } from '../game';
import type { AlbumRecord, StickerDef, StickerUnlock } from '../core/types';
import { storyDone, METRIC_LABELS } from '../core/progress';
import type { Scene } from '../ui/shell';
import { h, mount } from '../ui/dom';
import { bilingual } from '../ui/bilingual';
import { candyBtn, closeModal, openModal, toast } from '../ui/feedback';
import { npcAvatar, openDialogue, stickerNode, tabBar } from '../ui/kit';
import { renderFoodSVG } from '../renderers/food';

type Tab = 'stickers' | 'photos' | 'recipes' | 'friends' | 'book';

function unlockHint(game: Game, u: StickerUnlock): string {
  switch (u.type) {
    case 'story':
      return `完成故事「${game.content.templates.get(u.id)?.title ?? u.id}」`;
    case 'metric':
      return `${METRIC_LABELS[u.id] ?? '游玩'}达到 ${u.count} 次`;
    case 'recipes':
      return `学会 ${u.count} 种甜品`;
    case 'learning':
      return `独立完成 ${u.count} 次${u.subject === 'math' ? '数学' : '英语'}练习`;
    case 'friends':
      return `认识全部 ${u.count} 位小镇居民`;
    case 'friend':
      return `和${game.content.npcs.get(u.npc)?.name ?? '居民'}聊 ${u.count} 次天`;
    case 'petFavorite':
      return '发现小伙伴最喜欢的动作';
    case 'wishes':
      return `完成 ${u.count} 个居民心愿`;
    case 'discoveries':
      return u.all ? '找到全部隐藏星星' : `找到 ${u.count ?? game.content.raw.scenes.discoveries.length} 颗隐藏星星`;
  }
}

export function albumScene(game: Game): Scene {
  const c = () => game.content;
  let root: HTMLElement | null = null;
  let tab: Tab = 'stickers';
  let collectedOnly = false;
  const urls: string[] = [];
  const off = game.subscribe(() => draw());

  const photoUrl = (photo: AlbumRecord): string | null => {
    if (!photo.png) return null;
    const url = URL.createObjectURL(photo.png);
    urls.push(url);
    return url;
  };

  const stickersTab = (): HTMLElement => {
    const s = game.s;
    const all = c().raw.scenes.stickers;
    const got = all.filter((x) => s.progress.stickers.includes(x.id)).length;
    const shown = collectedOnly ? all.filter((sticker) => s.progress.stickers.includes(sticker.id)) : all;
    return h(
      'div',
      { class: 'album-tab' },
      h('div', { class: 'album-progress glass-card' }, h('b', null, `⭐️ 已收集 ${got} / ${all.length} 枚贴纸`), h('div', { class: 'progress-track' }, h('div', { class: 'progress-fill', style: { width: `${Math.round((got / all.length) * 100)}%` } }))),
      h('div', { class: 'row wrap' },
        ...([false, true] as const).map((collected) => candyBtn(bilingual(collected ? 'Collected' : 'All Stickers', collected ? '已收集' : '全部贴纸', s.settings.languageMode),
          collected === collectedOnly ? 'pink' : 'cream', () => { collectedOnly = collected; draw(); }, { 'aria-pressed': collected === collectedOnly }))),
      shown.length ? null : h('p', null, bilingual('You can earn stickers by playing.', '完成玩法后，就能收集贴纸。', s.settings.languageMode)),
      h(
        'div',
        { class: 'sticker-grid' },
        ...shown.map((st: StickerDef) => {
          const has = s.progress.stickers.includes(st.id);
          return h(
            'button',
            {
              type: 'button',
              class: `sticker-cell${has ? '' : ' locked'}`,
              'aria-label': has ? `贴纸：${st.name}` : `还没获得的贴纸：${st.name}，${unlockHint(game, st.unlock)}`,
              onclick: () => {
                if (!has) {
                  toast(`还没有获得哦：${unlockHint(game, st.unlock)}`, 'gentle');
                  return;
                }
                game.audio.sparkle();
                openModal({ title: `贴纸：${st.name}`, className: 'modal-reward', content: h('div', { class: 'reward-body center' }, stickerNode(game, st.id, 180)), actions: [{ label: '真好看！', variant: 'pink' }] });
              },
            },
            stickerNode(game, st.id, 92, !has),
            h('span', { class: 'sticker-name' }, has ? st.name : '？？？'),
            has ? null : h('span', { class: 'sticker-hint' }, unlockHint(game, st.unlock)),
          );
        }),
      ),
    );
  };

  const photosTab = (): HTMLElement => {
    const photos = [...game.s.album].reverse();
    if (!photos.length) {
      return h('div', { class: 'album-tab empty-state glass-card' }, h('p', null, '📷 相册还是空的。'), h('p', { class: 'muted' }, '去美妆间的「拍照」拍一张吧：可以选背景、表情、动作，还能贴上收集到的贴纸。'), candyBtn('📸 去拍照', 'pink', () => game.goScene('salon')));
    }
    return h(
      'div',
      { class: 'album-tab' },
      h(
        'div',
        { class: 'photo-grid' },
        ...photos.map((p) => {
          const cell = h('button', { type: 'button', class: 'photo-cell', 'aria-label': `查看照片` });
          const url = photoUrl(p);
          if (url) cell.appendChild(h('img', { src: url, alt: '我的照片', decoding: 'async' }));
          else {
            const snap = h('div', { class: 'photo-snap' });
            snap.innerHTML = p.svg;
            cell.appendChild(snap);
          }
          cell.addEventListener('click', () => openPhoto(p));
          return cell;
        }),
      ),
      h('p', { class: 'muted small' }, `共 ${photos.length} 张。照片保存在这台设备上；导出存档时可以选择带上照片图片。`),
    );
  };

  const openPhoto = (p: AlbumRecord): void => {
    const big = h('div', { class: 'photo-big' });
    const url = photoUrl(p);
    if (url) big.appendChild(h('img', { src: url, alt: '我的照片' }));
    else {
      big.innerHTML = p.svg;
    }
    openModal({
      title: '我的照片',
      className: 'modal-photo',
      content: big,
      actions: [
        ...(p.png
          ? [
              {
                label: '⬇️ 下载图片',
                variant: 'gold' as const,
                keepOpen: true,
                onClick: () => {
                  const a = document.createElement('a');
                  a.href = URL.createObjectURL(p.png!);
                  a.download = `${p.subjectName || '小莓'}的照片.png`;
                  a.rel = 'noopener';
                  document.body.appendChild(a);
                  a.click();
                  a.remove();
                },
              },
            ]
          : []),
        {
          label: '🗑️ 删除这张',
          variant: 'cream',
          onClick: () => {
            closeModal();
            openModal({
              title: '确定要删除这张照片吗？',
              content: h('p', null, '删除以后就找不回来了。'),
              actions: [
                { label: '删除', variant: 'pink', onClick: () => void game.do({ type: 'deletePhoto', photoId: p.photoId }) },
                { label: '不删了', variant: 'cream' },
              ],
            });
          },
        },
        { label: '关闭', variant: 'cream' },
      ],
    });
  };

  const recipesTab = (): HTMLElement => {
    const s = game.s;
    return h(
      'div',
      { class: 'album-tab' },
      h(
        'section',
        { class: 'glass-card' },
        h('h3', { class: 'section-title' }, `📖 食谱（已学会 ${s.inventory.recipes.length} / ${c().raw.recipes.recipes.length}）`),
        h(
          'div',
          { class: 'recipe-grid' },
          ...c().raw.recipes.recipes.map((r) => {
            const known = s.inventory.recipes.includes(r.id);
            return h('div', { class: `recipe-card-small${known ? '' : ' locked'}` }, h('span', { class: 'furn-tile-art', html: renderFoodSVG(r, [], 64) }), h('b', null, known ? r.name : '？？？'), h('span', { class: 'muted small' }, known ? r.en : '在魔法屋做一次就能学会'));
          }),
        ),
      ),
      h(
        'section',
        { class: 'glass-card' },
        h('h3', { class: 'section-title' }, `🎨 我的创作（${s.inventory.customRecipes.length}）`),
        s.inventory.customRecipes.length
          ? h(
              'div',
              { class: 'recipe-grid' },
              ...s.inventory.customRecipes.map((r) =>
                h(
                  'div',
                  { class: 'recipe-card-small custom' },
                  h('span', { class: 'furn-tile-art', html: renderFoodSVG(c().recipes.get(r.recipe)!, r.toppings, 64) }),
                  h('b', null, r.name),
                  h('button', { type: 'button', class: 'icon-pill-btn', 'aria-label': `删除作品${r.name}`, onclick: () => void game.do({ type: 'deleteCustomRecipe', id: r.id }) }, '✕'),
                ),
              ),
            )
          : h('p', { class: 'muted' }, '在自由厨房做出自己的甜品后，可以存进这里。'),
        candyBtn('🍦 去自由厨房', 'pink', () => game.goScene('bakery')),
      ),
    );
  };

  const friendsTab = (): HTMLElement => {
    const s = game.s;
    return h(
      'div',
      { class: 'album-tab' },
      h('div', { class: 'friend-grid' },
        ...c().raw.npcs.npcs.map((n) => {
          const seen = (s.npcs.friendship[n.id] ?? 0) > 0;
          const hearts = Math.min(5, Math.ceil((s.npcs.friendship[n.id] ?? 0) / 2));
          return h(
            'section',
            { class: `glass-card friend-card${seen ? '' : ' not-met'}` },
            npcAvatar(game, n.id, 96, seen),
            h('b', null, seen ? n.name : '？？？'),
            seen ? h('div', { class: 'muted small' }, n.role === 'guide' ? '小镇向导' : `喜欢：${n.likes.map((l) => ({ star: '星星', carrot: '胡萝卜', dress: '裙子', crown: '皇冠', cake: '蛋糕', honey: '蜂蜜', macaron: '马卡龙', ribbon: '蝴蝶结', juice: '果汁', orange: '橙色', soft: '软软的东西', rain: '下雨天' }[l] ?? l)).join('、')}`) : h('div', { class: 'muted small' }, '在小镇地图上点一点她，就能认识'),
            h('div', { class: 'hearts', 'aria-label': `友谊 ${hearts} / 5` }, ...Array.from({ length: 5 }, (_, i) => h('span', { class: i < hearts ? 'heart on' : 'heart' }, '💖'))),
            candyBtn('💬 聊聊天', seen ? 'pink' : 'cream', () => openDialogue(game, n.id)),
          );
        }),
      ),
    );
  };

  const bookTab = (): HTMLElement => {
    const s = game.s;
    const all = c().raw.scenes.discoveries;
    return h(
      'div',
      { class: 'album-tab book' },
      h(
        'section',
        { class: 'glass-card' },
        h('h3', { class: 'section-title' }, '🗺️ 小镇居民手册'),
        h(
          'ol',
          { class: 'milestone-path' },
          ...c().raw.scenes.milestones.map((m, i) => {
            const got = s.progress.milestones.includes(m.id);
            const next = !got && c().raw.scenes.milestones[i - 1] && s.progress.milestones.includes(c().raw.scenes.milestones[i - 1].id);
            return h(
              'li',
              { class: `milestone${got ? ' done' : ''}${next ? ' next' : ''}` },
              h('div', { class: 'milestone-badge' }, got ? '🏅' : String(i + 1)),
              h('div', null, h('b', null, m.name), h('div', { class: 'muted small' }, m.desc), next && m.goals.length ? h('ul', { class: 'goal-list' }, ...m.goals.map((g) => h('li', null, '☆ ', g.label))) : null),
            );
          }),
        ),
      ),
      h(
        'section',
        { class: 'glass-card' },
        h('h3', { class: 'section-title' }, `📖 我的故事（${STORY_IDS.filter((id) => storyDone(s.progress, id)).length} / ${STORY_IDS.length}）`),
        h(
          'ul',
          { class: 'story-list' },
          ...STORY_IDS.map((id) => {
            const t = c().templates.get(id);
            return h('li', { class: storyDone(s.progress, id) ? 'done' : '' }, storyDone(s.progress, id) ? '✅ ' : '⭕️ ', h('b', null, t?.title ?? id), h('span', { class: 'muted small' }, ` ${t?.summary ?? ''}`));
          }),
        ),
      ),
      h(
        'section',
        { class: 'glass-card' },
        h('h3', { class: 'section-title' }, `⭐️ 隐藏星星（${s.progress.discovered.length} / ${all.length}）`),
        h(
          'ul',
          { class: 'star-list' },
          ...all.map((d) => {
            const found = s.progress.discovered.includes(d.id);
            return h('li', { class: found ? 'found' : '' }, found ? '🌟 ' : '✧ ', found ? `在${sceneLabel(d.scene)}的${d.hint}找到了` : `还没找到：在${sceneLabel(d.scene)}的${d.hint}附近找找看`);
          }),
        ),
      ),
    );
  };

  const sceneLabel = (scene: string): string => (scene === 'town' ? '小镇地图' : scene === 'home' ? '我的小屋' : c().scene(scene)?.name ?? scene);
  const STORY_IDS = ['story_first_decor', 'story_bunny_birthday', 'story_starlight_party'];

  const draw = (): void => {
    if (!root) return;
    urls.splice(0).forEach((u) => URL.revokeObjectURL(u));
    mount(
      root,
      h(
        'div',
        { class: 'album' },
        tabBar<Tab>(
          [
            { id: 'stickers', label: bilingual('Stickers', '贴纸', game.s.settings.languageMode) },
            { id: 'photos', label: bilingual('Photos', '照片', game.s.settings.languageMode) },
            { id: 'recipes', label: bilingual('Recipes', '食谱', game.s.settings.languageMode) },
            { id: 'friends', label: bilingual('Friends', '朋友', game.s.settings.languageMode) },
            { id: 'book', label: bilingual('Town Guide', '居民手册', game.s.settings.languageMode) },
          ],
          tab,
          (id) => {
            tab = id;
            draw();
          },
          game,
        ),
        tab === 'stickers' ? stickersTab() : tab === 'photos' ? photosTab() : tab === 'recipes' ? recipesTab() : tab === 'friends' ? friendsTab() : bookTab(),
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
      urls.splice(0).forEach((u) => URL.revokeObjectURL(u));
      root = null;
    },
  };
}
