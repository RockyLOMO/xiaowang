/**
 * 跨场景复用的界面组件：向导、心愿板、居民对话、奖励展示。
 */
import type { Content } from '../core/content';
import type { JournalEntry, Look, QuestRecord, QuestTemplate, SaveData, SceneId, Species, Tier } from '../core/types';
import { canStart, draftOf, offerWishes, offeredStories, questStepScene, stepText, subjectLook } from '../core/quests';
import { bilingual } from './bilingual';
import { storyDone } from '../core/progress';
import { Rng } from '../core/rng';
import { tierLabel, tierOf } from '../core/tiers';
import type { Game } from '../game';
import { h, mount, svgNode, withKeptFocus, type Child } from './dom';
import { artNode } from './art';
import { candyBtn, celebrate, closeModal, openModal, toast, type ButtonVariant, type ModalAction, type ModalHandle } from './feedback';
import { renderCharacterSVG } from '../renderers/character';
import { renderSticker } from '../renderers/registry';
import { renderIconSVG } from '../renderers/icons';

export function sceneName(game: Game, scene: string): string {
  if (scene === 'parent') return '家长中心';
  if (scene === 'english') return '星光英语屋';
  return game.content.scene(scene)?.name ?? scene;
}

export function npcAvatar(game: Game, npcId: string, size = 64, happy = false): HTMLElement {
  const host = h('span', { class: 'avatar', style: { width: `${size}px`, height: `${size}px` } });
  if (game.content.npcs.has(npcId)) host.appendChild(artNode(game.content, `npc.${npcId}`, { size, happy }));
  return host;
}

export function stickerNode(game: Game, stickerId: string, size = 72, locked = false): HTMLElement {
  const span = h('span', { class: 'sticker', style: { width: `${size}px`, height: `${size}px` } });
  span.innerHTML = renderSticker(game.content, stickerId, { size, locked });
  return span;
}

/** 星星币的小图标：不用 emoji，避免旧系统缺字形 */
export function coinIcon(size = 14): SVGSVGElement {
  return svgNode(renderIconSVG('coin', size), { class: 'coin-ico', 'aria-hidden': 'true' });
}

/** 「N 星星币」的价格标签 */
export function priceTag(price: number): HTMLElement {
  return h('span', { class: 'lock-price-tag', 'aria-label': `${price} 星星币` }, coinIcon(14), String(price));
}

/** 角色舞台：自己或某位居民 */
export function characterStage(game: Game, subject: string, opts: { expression?: 'happy' | 'smile' | 'sleepy'; className?: string; overlay?: Partial<Look['outfit']> } = {}): HTMLElement {
  const base = subjectLook(game.s, subject, game.content);
  const look: Look = opts.overlay ? { appearance: base.appearance, outfit: { ...base.outfit, ...opts.overlay } } : base;
  const npc = subject === 'self' ? undefined : game.content.npcs.get(subject);
  const el = h('div', { class: `stage-box ${opts.className ?? ''}` });
  el.innerHTML = renderCharacterSVG(look, game.content, {
    species: npc?.species,
    expression: opts.expression ?? 'smile',
    label: npc?.name ?? game.s.profile.nickname,
  });
  return el;
}

/** 头像：只取角色头部 */
export function bustNode(game: Game, look: Look, size = 84, species?: Species): HTMLElement {
  const host = h('div', { class: 'bust', style: { width: `${size}px`, height: `${size}px` } });
  host.innerHTML = renderCharacterSVG(look, game.content, { still: true, shadow: false, species }).replace('viewBox="0 0 320 400"', 'viewBox="58 6 204 204"');
  return host;
}

export function tabBar<T extends string>(
  items: Array<{ id: T; label: Child }>,
  active: T,
  onSelect: (id: T) => void,
  game: Game,
): HTMLElement {
  return h(
    'div',
    { class: 'tab-bar', role: 'tablist' },
    items.map((it) =>
      h(
        'button',
        {
          type: 'button',
          role: 'tab',
          'aria-selected': it.id === active ? 'true' : 'false',
          class: `tab-btn${it.id === active ? ' active' : ''}`,
          onclick: () => {
            game.audio.page();
            const english = it.label instanceof HTMLElement ? it.label.querySelector('[lang="en"]')?.textContent : null;
            if (english && it.id !== active) game.speakAction(english);
            // 切换页签会整块重绘：焦点留在同一个页签上，键盘可以继续操作
            withKeptFocus(() => onSelect(it.id));
          },
        },
        it.label,
      ),
    ),
  );
}

export function sectionCard(title: string, ...children: Child[]): HTMLElement {
  return h('section', { class: 'glass-card section-card' }, title ? h('h3', { class: 'section-title' }, title) : null, ...children);
}

export function pill(label: string, variant: ButtonVariant, onClick: () => void): HTMLButtonElement {
  return candyBtn(label, variant, onClick);
}

// ───────────────────── 故事辅助 ─────────────────────
export function activeStory(save: SaveData): QuestRecord | undefined {
  return save.quests.find((q) => q.kind === 'story' && q.status === 'active');
}

/** 有正在进行的故事步骤的场景（地图上给这些建筑标感叹号） */
export function busyScenes(save: SaveData, content: Content): string[] {
  return [...new Set(save.quests.filter((q) => q.kind === 'story' && q.status === 'active').map((q) => questStepScene(q, save, content)))];
}

/** 新手故事完成后，等待玩家在两个分支里选一个 */
export function pendingStoryChoice(content: Content, save: SaveData): QuestTemplate | undefined {
  return content.raw.quests.templates.find(
    (t) =>
      !!t.choiceOf?.length &&
      storyDone(save.progress, t.id) &&
      !t.choiceOf.some((c) => save.progress.storyFlags[`started:${c.template}`] || storyDone(save.progress, c.template)),
  );
}

/** 开始过、既没完成也不在进行中的故事（被取消了），可以重新开始 */
export function cancelledStories(content: Content, save: SaveData): QuestTemplate[] {
  return content.raw.quests.templates.filter(
    (t) =>
      t.kind === 'story' &&
      save.progress.storyFlags[`started:${t.id}`] &&
      !storyDone(save.progress, t.id) &&
      !save.quests.some((q) => q.templateId === t.id),
  );
}

/** 当前场景里正在等待的那一步的提示（只在这一步真正发生的场景里显示） */
export function sceneHint(game: Game, scene: SceneId): string {
  const { content, s } = game;
  const q = s.quests.find((x) => x.status === 'active' && questStepScene(x, s, content) === scene);
  return q ? stepText(q, s, content) : '';
}

/** 场景里的故事提示：向导的小头像 + 提示文字。不用 emoji 当头像——旧系统的字体里它会回退成黑白线条 */
export function hintBubble(game: Game, hint: string): HTMLElement {
  return h('div', { class: 'scene-hint', role: 'status' }, npcAvatar(game, game.content.guide().id, 26, true), h('span', null, hint));
}

function questLine(game: Game, text: string): Child {
  const [en, zh] = text.split(' / ', 2);
  return zh ? bilingual(en, zh, game.s.settings.languageMode) : text;
}

// ───────────────────── 向导 ─────────────────────
export function openGuide(game: Game, questId?: string): ModalHandle {
  const content = game.content;
  const guide = content.guide();
  const makeHead = (npcId: string) => {
    const npc = content.npcs.get(npcId) ?? guide;
    return h('div', { class: 'guide-head' }, npcAvatar(game, npc.id, 88, true), h('div', { class: 'guide-name' }, `${npc.name}${npc.role === 'guide' ? ' · 小镇向导' : ''}`));
  };

  const choice = pendingStoryChoice(content, game.s);
  if (!questId && choice?.choiceOf?.length) {
    const handle = openModal({
      title: '接下来想去哪里？',
      className: 'modal-guide',
      content: h('div', { class: 'guide-body' }, makeHead(guide.id), h('p', { class: 'guide-text' }, '新家布置好啦！你想先做点什么呢？两个都可以哦～')),
      actions: choice.choiceOf.map((c) => ({
        label: c.label,
        variant: 'pink' as const,
        onClick: () => {
          void game.do({ type: 'startQuest', templateId: c.template, doneSteps: 3 }).then((ok) => {
            if (ok) game.go(game.s.quests.find((q) => q.templateId === c.template)?.scene ?? choice.scene);
          });
        },
      })),
    });
    game.narrateZh('新家布置好啦！你想先做点什么呢？');
    return handle;
  }

  const story = (questId ? game.s.quests.find((quest) => quest.questId === questId && quest.kind === 'story' && quest.status === 'active') : undefined) ?? activeStory(game.s);
  if (story) {
    const text = stepText(story, game.s, content);
    const [en, zh] = text.split(' / ', 2);
    const template = content.templates.get(story.templateId);
    const step = draftOf(story, game.s, content)?.steps[story.stepIndex];
    const actions: ModalAction[] = [
      { label: zh ? 'Listen Again / 再说一遍' : '🔊 再说一遍', variant: 'cream', keepOpen: true,
        onClick: () => zh ? game.speakEn(en) : game.speakZh(text, {
          started: () => undefined,
          failed: () => toast('设备中文朗读暂不可用，可以看上面的提示。', 'gentle'),
        }) },
    ];
    if (step?.type === 'talk') {
      // 故事的第一步往往是「和某人打招呼」：点一下就算说过话了，然后接着讲下一步
      actions.push({
        label: `👋 你好呀，${content.npcs.get(step.npc)?.name ?? ''}！`,
        variant: 'pink',
        onClick: () =>
          void game.emit({ type: 'talk', npc: step.npc }).then(() => {
            window.setTimeout(() => openGuide(game, story.questId), 140);
          }),
      });
    } else {
      if (template?.skippable) {
        actions.push({ label: '这一步先跳过', variant: 'cream', onClick: () => void game.do({ type: 'skipQuestStep', questId: story.questId }) });
      }
      // 故事可能跨场景：去当前这一步所在的场景，而不是故事开始的那个
      const where = questStepScene(story, game.s, content);
      actions.push({ label: `去${sceneName(game, where)} →`, variant: 'pink', onClick: () => game.go(where as SceneId) });
    }
    const handle = openModal({ title: story.title, className: 'modal-guide', content: h('div', { class: 'guide-body' }, makeHead(story.npc || guide.id), h('p', { class: 'guide-text' }, questLine(game, text))), actions });
    if (zh) game.speakAction(en);
    else game.narrateZh(text);
    return handle;
  }

  const cancelled = cancelledStories(content, game.s);
  if (cancelled.length) {
    return openModal({
      title: '有故事还在等你',
      className: 'modal-guide',
      content: h('div', { class: 'guide-body' }, makeHead(guide.id), h('p', { class: 'guide-text' }, '之前的故事还没有讲完，要继续吗？')),
      actions: cancelled.map((t) => ({
        label: `继续「${t.title}」`,
        variant: 'pink' as const,
        onClick: () =>
          void game.do({ type: 'startQuest', templateId: t.id }).then((ok) => {
            if (ok) game.go(t.scene);
          }),
      })),
    });
  }

  const next = content.raw.scenes.milestones.find((m) => !game.s.progress.milestones.includes(m.id));
  return openModal({
    title: '自由时间！',
    className: 'modal-guide',
    content: h(
      'div',
      { class: 'guide-body' },
      makeHead(guide.id),
      h('p', { class: 'guide-text' }, next ? `下一站是「${next.name}」：${next.desc}` : '你已经成为了小镇梦想家！想做什么都可以哦。'),
      next?.goals.length ? h('ul', { class: 'goal-list' }, next.goals.map((g) => h('li', null, '☆ ', g.label))) : null,
      h('p', { class: 'guide-sub' }, '想去哪里都可以，做错了也没关系。玩一会儿记得休息一下眼睛哦～'),
    ),
    actions: [
      { label: '💌 看看心愿板', variant: 'gold', onClick: () => window.setTimeout(() => openWishes(game), 140) },
      { label: '知道啦', variant: 'pink' },
    ],
  });
}

// ───────────────────── 心愿板 ─────────────────────
/** 一张心愿卡片。tier 是难度星级：标题后面画一个星级徽章 */
function wishCard(game: Game, avatarId: string, title: string, text: string, actions: Child[], tier?: Tier): HTMLElement {
  return h('div', { class: 'wish-card' }, npcAvatar(game, avatarId, 56), h('div', { class: 'wish-info' }, h('b', { class: 'wish-title' }, title, tier ? h('span', { class: `tier-badge tier-${tier}` }, tierLabel(tier)) : null), h('span', null, questLine(game, text))), h('div', { class: 'wish-actions' }, ...actions));
}

export function openWishes(game: Game): ModalHandle {
  const content = game.content;
  const max = content.raw.economy.maxActiveWishes;
  let handle: ModalHandle;
  const render = (): HTMLElement => {
    const s = game.s;
    const active = s.quests.filter((q) => q.kind === 'wish' && q.status === 'active');
    const offers = offerWishes(s, content, max - active.length, s.settings.subjectRatio);
    const choice = pendingStoryChoice(content, s);
    // 正在讲的故事（可能同时有几段），和还没开始、等孩子来接的故事
    const stories = s.quests.filter((q) => q.kind === 'story' && q.status === 'active');
    const offered = offeredStories(content, s);
    const activeChallenges = s.quests.filter((q) => q.status === 'active' && q.kind === 'challenge' && content.templates.get(q.templateId)?.steps.some((step) => step.type === 'activity'));
    const challenges = content.raw.quests.templates.filter((template) => template.kind === 'challenge' && template.steps.some((step) => step.type === 'activity') && canStart(template, s, content).ok);
    const goStory = (q: QuestRecord) => {
      closeModal(handle);
      game.go(questStepScene(q, s, content) as SceneId);
    };
    return h(
      'div',
      { class: 'wish-board' },
      activeChallenges.length || challenges.length ? h('div', { class: 'wish-group' },
        h('h4', null, bilingual('Play Challenges', '小游戏挑战', s.settings.languageMode)),
        ...activeChallenges.map((q) => wishCard(game, q.npc, q.title, stepText(q, s, content), [
          pill('去完成 →', 'gold', () => goStory(q)),
          candyBtn('✕', 'cream', () => void game.do({ type: 'skipQuest', questId: q.questId }), { 'aria-label': '放弃挑战' }),
        ], tierOf(content, q.templateId))),
        ...challenges.map((template) => wishCard(game, template.npc ?? content.guide().id, template.title, template.stepTexts?.[0] ?? '', [
          pill('开始挑战 →', 'mint', async () => {
            if (!await game.do({ type: 'startQuest', templateId: template.id })) return;
            closeModal(handle);
            game.go(template.scene);
          }),
        ], template.tier)),
      ) : null,
      choice || stories.length || offered.length
        ? h(
            'div',
            { class: 'wish-group' },
            h('h4', null, '📖 我的故事'),
            choice
              ? wishCard(game, content.guide().id, '新家的钥匙', '向导在等你选择接下来做什么～', [
                  pill('去选择', 'pink', () => {
                    closeModal(handle);
                    window.setTimeout(() => openGuide(game), 140);
                  }),
                ])
              : null,
            ...stories.map((q) =>
              wishCard(
                game,
                q.npc || content.guide().id,
                q.title,
                stepText(q, s, content),
                [
                  content.templates.get(q.templateId)?.autoStart === false ?
                    candyBtn('✕', 'cream', () => void game.do({ type: 'skipQuest', questId: q.questId }), { 'aria-label': '暂放故事' }) : null,
                  activeStory(s) === q || draftOf(q, s, content)?.steps[q.stepIndex]?.type === 'talk'
                    ? pill('去看看', 'pink', () => {
                        closeModal(handle);
                        window.setTimeout(() => openGuide(game, q.questId), 140);
                      })
                    : pill('去看看 →', 'pink', () => goStory(q)),
                ].filter((action) => action !== null),
                content.templates.get(q.templateId)?.tier,
              ),
            ),
            // 不会自动开始的故事（比如魔法花园的下午茶）：在这里列出来，孩子想接再接
            ...offered.map((t) =>
              wishCard(game, t.npc ?? content.guide().id, t.title, t.summary ?? '', [
                pill('开始这个故事 →', 'pink', () =>
                  game.do({ type: 'startQuest', templateId: t.id }).then((ok) => {
                    if (ok) game.go(t.scene);
                  }),
                ),
              ]),
            ),
          )
        : null,
      h(
        'div',
        { class: 'wish-group' },
        h('h4', null, `💌 进行中的心愿（${active.length}/${max}）`),
        active.length
          ? h(
              'div',
              { class: 'wish-list' },
              active.map((q) =>
                wishCard(game, q.npc, q.title, stepText(q, s, content), [
                  candyBtn('✕', 'cream', () => void game.do({ type: 'skipQuest', questId: q.questId }), { title: '放弃这个心愿', 'aria-label': '放弃这个心愿' }),
                  pill('去完成 →', 'gold', () => {
                    closeModal(handle);
                    game.go(questStepScene(q, s, content) as SceneId);
                  }),
                ], tierOf(content, q.templateId)),
              ),
            )
          : h('p', { class: 'muted' }, '暂时没有进行中的心愿'),
      ),
      h(
        'div',
        { class: 'wish-group' },
        h('h4', null, '🌟 小镇居民的心愿'),
        h('p', { class: 'muted small' }, '星级越多越难：★ 轻松单、★★ 进阶单、★★★ 派对大单，星星币也一档比一档多。'),
        offers.length
          ? h(
              'div',
              { class: 'wish-list' },
              offers.map((o) =>
                wishCard(game, o.npc, o.title, `${content.npcs.get(o.npc)?.name ?? '居民'} · ${sceneName(game, o.scene)}`, [
                  pill('接下 →', 'mint', () =>
                    game.do({ type: 'startQuest', templateId: o.templateId, seed: o.seed }).then((ok) => {
                      if (!ok) return;
                      closeModal(handle);
                      game.go(o.scene);
                    }),
                  ),
                ], tierOf(content, o.templateId)),
              ),
            )
          : h('p', { class: 'muted' }, active.length >= max ? '心愿板满了，先完成或放弃一个心愿吧' : '暂时没有新的心愿，去小镇里逛逛吧'),
        h('div', { class: 'wish-footer' }, pill('🔄 换一批', 'cream', () => void game.do({ type: 'rotateWishes' }))),
      ),
    );
  };
  handle = openModal({ title: '心愿板', className: 'modal-wide', content: render(), actions: [{ label: '知道啦', variant: 'pink' }] });
  // 心愿板打开期间存档可能变化（接下 / 放弃），跟着刷新
  const off = game.subscribe(() => {
    if (document.body.contains(handle.el)) mount(handle.body, render());
  });
  const originalClose = handle.close;
  handle.close = () => {
    off();
    originalClose();
  };
  game.audio.page();
  return handle;
}

// ───────────────────── 居民对话 ─────────────────────
export function openDialogue(game: Game, npcId: string): ModalHandle {
  const npc = game.content.npcs.get(npcId);
  if (!npc) return openModal({ title: '小镇', content: h('p', null, '这位居民暂时不在家。') });
  const rng = new Rng(`${npcId}:${Math.floor(Date.now() / 60000)}`);
  const line = `${rng.pick(npc.hello)} ${rng.pick(npc.lines)}`;
  const linesEn: Record<string, string> = {
    mimi: 'Hello! I am Mimi, your town guide. Tap me if you need help.',
    princess: 'Hello! I love dresses and crowns. Shall we dress up?',
    bear: 'Hello! I love cake. Let’s bake something together!',
    kitty: 'Hello! I love pink bows. Would you help me choose a hairstyle?',
    fox: 'Hello! I love orange flowers and peach juice.',
    sheep: 'Hello! I love soft things. Let’s turn on a lamp when it rains.',
  };
  const en = linesEn[npcId] ?? `Hello, I am ${npc.en}. Nice to meet you!`;
  const label = (english: string, chinese: string) => bilingual(english, chinese, game.s.settings.languageMode);
  void game.emit({ type: 'talk', npc: npcId });
  const handle = openModal({
    title: npc.name,
    titleContent: label(npc.en, npc.name), closeContent: label('Close', '关闭'), kind: 'dialogue', className: 'modal-guide',
    content: h('div', { class: 'dialogue' }, npcAvatar(game, npcId, 96, true), h('div', { class: 'speech-bubble' }, h('p', null, label(en, line)))),
    actions: [
      { label: label('Listen', '再听一遍'), variant: 'cream', keepOpen: true, onClick: () => game.speakEn(en) },
      { label: label('Goodbye!', '再见'), variant: 'pink' },
    ],
    onClose: () => game.voice.stop(),
  });
  if (game.s.settings.chineseNarration) game.narrateZh(line);
  else game.speakPrompt(en);
  return handle;
}

// ───────────────────── 奖励展示 ─────────────────────
const UNLOCK_LABELS: Record<string, string> = {
  shop: '🛍️ 小镇精品店开门啦！',
  garden: '🌻 魔法花园开张啦！去小镇地图看看吧',
  'pet.brush': '小伙伴解锁了新动作：梳毛',
  'pet.wash': '小伙伴解锁了新动作：洗澡',
  'pet.sleep': '小伙伴解锁了新动作：睡觉',
};

/** 一次提交后的奖励：任务完成 / 里程碑 / 新贴纸用弹窗庆祝，其余用轻提示 */
export function presentJournal(game: Game, entries: JournalEntry[]): void {
  if (!entries.length) return;
  const quest = entries.find((e) => e.kind === 'questDone');
  const milestone = entries.find((e) => e.kind === 'milestone');
  const stickers = entries.filter((e) => e.kind === 'sticker');
  const coins = entries.reduce((n, e) => n + (e.kind === 'reward' ? e.coins : 0), 0);
  const stars = entries.reduce((n, e) => n + (e.kind === 'reward' ? e.stars : 0), 0);
  const label = (en: string, zh: string) => bilingual(en, zh, game.s.settings.languageMode);
  let delay = 0;
  const later = (fn: () => void) => {
    window.setTimeout(fn, delay);
    delay += 900;
  };
  for (const e of entries) {
    if (e.kind === 'learned') later(() => toast(`📖 学会新食谱：${game.content.recipes.get(e.recipeId)?.name ?? e.recipeId}`, 'success'));
    else if (e.kind === 'unlock') later(() => toast(UNLOCK_LABELS[e.id] ?? `解锁：${e.id}`, 'success'));
    else if (e.kind === 'petFavorite') later(() => toast(`💖 你发现了${game.s.pet.name}最喜欢的动作！`, 'success'));
  }
  if (!quest && !milestone && !stickers.length) {
    if (coins || stars) later(() => toast(`+${coins} 星星币${stars ? `，+${stars} 颗星星` : ''}`, 'success'));
    return;
  }
  game.audio.fanfare();
  celebrate();
  const lines: Child[] = [];
  if (milestone) {
    const m = game.content.raw.scenes.milestones.find((x) => x.id === milestone.id);
    lines.push(h('div', { class: 'milestone-line' }, `🏅 居民手册：你成为了「${m?.name ?? milestone.id}」！`));
  }
  if (coins || stars) lines.push(h('div', { class: 'reward-line' }, label(`+${coins} coins${stars ? `, +${stars} stars` : ''}`, `+${coins} 星星币${stars ? `，+${stars} 颗星星` : ''}`)));
  for (const e of stickers) lines.push(h('div', { class: 'reward-line' }, stickerNode(game, e.id, 76), h('span', null, '获得贴纸「', h('b', null, game.content.stickers.get(e.id)?.name ?? e.id), '」')));
  const actions: ModalAction[] = [];
  const choice = quest ? pendingStoryChoice(game.content, game.s) : undefined;
  const nextStory = quest ? activeStory(game.s) : undefined;
  if (choice?.choiceOf?.length) {
    for (const c of choice.choiceOf) {
      actions.push({
        label: c.label,
        variant: 'pink',
        onClick: () =>
          void game.do({ type: 'startQuest', templateId: c.template, doneSteps: 3 }).then((ok) => {
            if (ok) game.go(game.s.quests.find((q) => q.templateId === c.template)?.scene ?? choice.scene);
          }),
      });
    }
  } else if (nextStory) {
    actions.push({ label: `继续故事：${nextStory.title} →`, variant: 'pink', onClick: () => game.go(questStepScene(nextStory, game.s, game.content) as SceneId) });
  }
  actions.push({ label: nextStory ? label('Later', '等会儿再去') : label('Great!', '太棒啦！'), variant: nextStory ? 'cream' : 'pink' });
  const title = quest ? `🎉 完成：${quest.title}` : milestone ? '🏅 居民手册升级！' : '✨ 获得新贴纸！';
  const en = quest ? 'Task complete!' : milestone ? 'New milestone!' : 'New sticker!';
  openModal({
    title, titleContent: label(en, title), closeContent: label('Close', '关闭'), kind: 'reward',
    className: 'modal-reward',
    content: h('div', { class: 'reward-body' }, ...lines),
    actions,
    onClose: () => game.voice.stop(),
  });
  game.speakPrompt(`${en}${coins ? ` You earned ${coins} coins.` : ''}`);
}
