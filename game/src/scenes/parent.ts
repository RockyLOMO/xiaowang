/**
 * 家长中心：入口需要长按 3 秒，再通过 PIN 或一道乘法题（只防孩子误触，不是安全认证）。
 * 角色管理、练习报告、课程与休息设置、数据（导出 / 导入 / 备份 / 删除）。
 */
import type { Game } from '../game';
import type { SkillStat } from '../core/types';
import { mathLabel } from '../core/mathgen';
import { SYSTEM_VOICE } from '../core/content';
import { NICKNAME_MAX } from '../core/default';
import { downloadText, formatBytes, formatTime, h, mount } from '../ui/dom';
import type { Scene } from '../ui/shell';
import { requireParent } from '../ui/shell';
import { candyBtn, closeModal, openModal, toast } from '../ui/feedback';
import { bustNode, sceneName, tabBar } from '../ui/kit';
import { buildExport, exportToJson, listBackups, restoreBackup } from '../storage/transfer';
import { NetworkError } from '../auth/api';
import { confirmSignOut } from './profiles';
import { importFlow } from './profiles';

type Tab = 'account' | 'profiles' | 'report' | 'settings' | 'data';

const OUTCOME_LABEL: Record<string, string> = { independent: '独立完成', hinted: '提示后完成', skipped: '跳过' };
const REST_OPTIONS: Array<[number, string]> = [
  [0, '不提醒'],
  [10, '10 分钟'],
  [15, '15 分钟（默认）'],
  [20, '20 分钟'],
  [30, '30 分钟'],
  [45, '45 分钟'],
  [60, '60 分钟'],
];

function skillLabel(game: Game, id: string): string {
  if (id.startsWith('en.pet.')) {
    const action = game.content.raw.scenes.petActions.find(a => a.id === id.slice(7));
    if (action) return `${action.en}（${action.label}）`;
  }
  if (id.startsWith('en.word.')) {
    const w = game.content.word(id.slice(8));
    return w ? `${w.en}（${w.zh}）` : id;
  }
  if (id.startsWith('math.')) return mathLabel(id.slice(5));
  if (id === 'legacy.english') return '英语任务（旧版存档迁移）';
  return id;
}

function sumOf(skills: Record<string, SkillStat>, prefix: string): SkillStat {
  const out: SkillStat = { independent: 0, hinted: 0, skipped: 0 };
  for (const [id, st] of Object.entries(skills)) {
    if (!id.startsWith(prefix)) continue;
    out.independent += st.independent;
    out.hinted += st.hinted;
    out.skipped += st.skipped;
  }
  return out;
}

export function parentScene(game: Game): Scene {
  const c = () => game.content;
  let root: HTMLElement | null = null;
  let tab: Tab = 'settings';
  let passed = false;
  const off = game.subscribe(() => draw());
  // 云存档状态变了（保存完成、冲突、离线）也重画
  const offSync = game.sync.subscribe(() => draw());

  const set = (patch: Record<string, unknown>): void => void game.do({ type: 'setSettings', patch });

  const toggle = (label: string, value: boolean, onChange: (next: boolean) => void): HTMLElement =>
    h(
      'label',
      { class: 'setting-row' },
      h('span', null, label),
      h('input', { type: 'checkbox', checked: value, onchange: (e: Event) => onChange((e.target as HTMLInputElement).checked) }),
    );

  const choiceRow = (label: string, options: Array<{ value: string; text: string }>, current: string, onPick: (v: string) => void): HTMLElement =>
    h(
      'div',
      { class: 'setting-row column' },
      h('span', { class: 'setting-label' }, label),
      h(
        'div',
        { class: 'row wrap' },
        ...options.map((o) =>
          h('button', { type: 'button', class: `mini-chip${o.value === current ? ' active' : ''}`, 'aria-pressed': o.value === current ? 'true' : 'false', onclick: () => onPick(o.value) }, o.text),
        ),
      ),
    );

  // ───────────────────── 角色 ─────────────────────
  const profilesTab = async (): Promise<HTMLElement> => {
    if (!game.hasProfile) return h('p', { class: 'muted center' }, '角色已被切走……');
    const list = await game.listProfiles();
    if (!game.hasProfile) return h('p', { class: 'muted center' }, '角色已被切走……');
    const current = game.s.profile.characterId;
    const nameInput = h('input', { class: 'text-input', type: 'text', maxlength: NICKNAME_MAX, value: game.s.profile.nickname, 'aria-label': '角色昵称' }) as HTMLInputElement;
    const body = h('div', { class: 'parent-tab' },
      h('section', { class: 'glass-card' },
        h('h3', { class: 'section-title' }, `当前角色：${game.s.profile.nickname}`),
        h('div', { class: 'row' }, nameInput, candyBtn('保存昵称', 'purple', () => void game.do({ type: 'setNickname', nickname: nameInput.value }))),
        h('p', { class: 'muted small' }, `创建于 ${formatTime(game.s.profile.createdAt)} · 上次去了${sceneName(game, game.s.profile.lastScene)}`),
      ),
      h(
        'section',
        { class: 'glass-card' },
        h('h3', { class: 'section-title' }, `全部角色（${list.length} / ${c().raw.economy.maxProfiles}）`),
        h('p', { class: 'muted small' }, '每个角色的进度互相隔离。删除角色需要输入昵称确认，删除后无法恢复。'),
        ...list.map((p) =>
          h(
            'div',
            { class: 'profile-row' },
            bustNode(game, { appearance: p.appearance, outfit: p.outfit }, 60),
            h('div', { class: 'profile-row-info' }, h('b', null, p.nickname), h('div', { class: 'muted small' }, `${p.coins} 星星币 · 上次去了${sceneName(game, p.lastScene)}`)),
            p.characterId === current
              ? h('span', { class: 'chip' }, '正在游玩')
              : candyBtn('切换到这个角色', 'cream', () => void game.openProfile(p.characterId).then((res) => res.ok && game.go('home'))),
            candyBtn('删除', 'pink', () => confirmDelete(p.characterId, p.nickname), { class: 'btn-danger' }),
          ),
        ),
        candyBtn('✨ 新建角色', 'purple', () => {
          void game.closeProfile().then(() => game.go('create'));
        }),
      ),
    );
    return body;
  };

  const confirmDelete = (characterId: string, nickname: string): void => {
    const input = h('input', { class: 'text-input', type: 'text', 'aria-label': '输入昵称以确认删除' }) as HTMLInputElement;
    openModal({
      title: `删除角色「${nickname}」？`,
      content: h('div', null, h('p', null, '这个角色的金币、家具、贴纸、照片和练习记录都会被删除，且无法恢复。建议先在「数据」页导出备份。'), h('label', { class: 'field-label' }, '请输入这个角色的昵称以确认：'), input),
      actions: [
        {
          label: '确认删除',
          variant: 'pink',
          // 昵称不对时弹窗留着，让家长接着改；真的删了才关
          keepOpen: true,
          onClick: () => {
            if (input.value.trim() !== nickname) {
              toast('昵称不一致，没有删除', 'gentle');
              return;
            }
            void (async () => {
              // 云端也要删；云端有更新的进度时先不删，让家长重新决定
              const result = await game.sync.deleteCharacter(characterId);
              if (result === 'conflict') {
                toast('云端有更新的进度，这个角色没有删除。请先在「账号」页同步后再试。', 'gentle');
                return;
              }
              closeModal();
              if (characterId === game.s.profile.characterId) {
                await game.closeProfile();
                game.go('/');
              } else {
                game.notify();
                draw();
              }
              toast('角色已删除', 'info');
            })();
          },
        },
        { label: '不删了', variant: 'cream' },
      ],
    });
  };

  // ───────────────────── 练习报告 ─────────────────────
  const reportTab = (): HTMLElement => {
    const s = game.s;
    const en = sumOf(s.learning.skills, 'en.');
    const math = sumOf(s.learning.skills, 'math.');
    const legacy = sumOf(s.learning.skills, 'legacy.');
    const rows = Object.entries(s.learning.skills)
      .filter(([id]) => id !== 'legacy.english')
      .sort((a, b) => b[1].independent + b[1].hinted + b[1].skipped - (a[1].independent + a[1].hinted + a[1].skipped))
      .slice(0, 16);
    const recent = [...s.learning.recent].reverse().slice(0, 10);
    const m = s.progress.metrics;
    return h(
      'div',
      { class: 'parent-tab' },
      h(
        'section',
        { class: 'glass-card' },
        h('h3', { class: 'section-title' }, '📊 练习情况（独立完成 / 提示后完成 / 跳过）'),
        h('p', { class: 'muted small' }, '报告只描述练习情况，不是能力评价。看了提示才完成的不计为独立完成；自由装扮和自由厨房不计入这里。'),
        h(
          'table',
          { class: 'report-table' },
          h('thead', null, h('tr', null, h('th', null, '科目'), h('th', null, '独立完成'), h('th', null, '提示后完成'), h('th', null, '跳过'))),
          h(
            'tbody',
            null,
            h('tr', null, h('td', null, '英语'), h('td', null, String(en.independent)), h('td', null, String(en.hinted)), h('td', null, String(en.skipped))),
            h('tr', null, h('td', null, '数学'), h('td', null, String(math.independent)), h('td', null, String(math.hinted)), h('td', null, String(math.skipped))),
            legacy.independent ? h('tr', null, h('td', null, '旧版存档带来的记录'), h('td', null, String(legacy.independent)), h('td', null, '—'), h('td', null, '—')) : null,
          ),
        ),
        h('div', { class: 'stat-tiles' },
          h('div', { class: 'stat-tile' }, h('b', null, String(m.wishes ?? 0)), '完成的心愿'),
          h('div', { class: 'stat-tile' }, h('b', null, String(m.cooks ?? 0)), '做过的甜品'),
          h('div', { class: 'stat-tile' }, h('b', null, String(s.inventory.recipes.length)), '学会的食谱'),
          h('div', { class: 'stat-tile' }, h('b', null, String(s.progress.stickers.length)), '收集的贴纸'),
        ),
      ),
      rows.length
        ? h(
            'section',
            { class: 'glass-card' },
            h('h3', { class: 'section-title' }, '练习最多的内容'),
            h('p', { class: 'muted small' }, '「提示后完成」和「跳过」较多的内容，可能是孩子最近需要多陪一陪的地方。'),
            h(
              'table',
              { class: 'report-table' },
              h('thead', null, h('tr', null, h('th', null, '内容'), h('th', null, '独立'), h('th', null, '提示后'), h('th', null, '跳过'))),
              h('tbody', null, ...rows.map(([id, st]) => h('tr', null, h('td', null, skillLabel(game, id)), h('td', null, String(st.independent)), h('td', null, String(st.hinted)), h('td', null, String(st.skipped))))),
            ),
          )
        : h('section', { class: 'glass-card' }, h('p', { class: 'muted' }, '还没有练习记录。接客人心愿或做订单时会出现英语和数学的练习。')),
      recent.length
        ? h('section', { class: 'glass-card' }, h('h3', { class: 'section-title' }, '最近'), h('ul', { class: 'recent-list' }, ...recent.map((r) => h('li', null, formatTime(r.at), ' · ', OUTCOME_LABEL[r.outcome] ?? r.outcome, r.label ? ` · ${r.label}` : ''))))
        : null,
    );
  };

  // ───────────────────── 设置 ─────────────────────
  const settingsTab = (): HTMLElement => {
    const s = game.s;
    // 英语朗读的声音：音频已经入库的声音包各一项，再加一项「设备自带」。声音包里没有的句子和中文用设备自带的语音
    const voices = game.content.voices();
    const mainVoice = voices.find((v) => v.role === 'main') ?? voices[0];
    const chosen = voices.find((v) => v.id === s.settings.voiceEn);
    // 换声音：先把新声音包下载好再切换；没下载成功就保留原来的声音
    const switchVoice = (id: string) =>
      void game.hooks.prepareVoice?.(id).then((ok) => {
        if (ok !== false) set({ voiceEn: id });
        else toast('新声音没有下载成功，先保留原来的声音。', 'gentle');
      });
    const voiceRows: HTMLElement[] = voices.length
      ? [
          choiceRow(
            '英语用哪个声音读',
            [...voices.map((v) => ({ value: v.id, text: v.label })), { value: SYSTEM_VOICE, text: '设备自带' }],
            s.settings.voiceEn,
            (v) => {
              if (v === s.settings.voiceEn) return;
              switchVoice(v);
            },
          ),
          h(
            'div',
            { class: 'row wrap' },
            candyBtn('🔊 试听', 'cream', () => game.previewVoice(s.settings.voiceEn), { 'aria-label': '试听选中的英语单词声音' }),
            h('span', { class: 'muted small' }, '单词、物品名和常用句子都用它朗读；进入游戏前会先把这一套声音下载好。中文朗读用设备自带的语音。'),
          ),
          // 旧声音（不再补新句子），或者默认声音换过之后还停在上一任默认声音上的角色：给一个明确的升级入口，不静默替换
          chosen && mainVoice && chosen.id !== mainVoice.id
            ? h(
                'div',
                { class: 'row wrap' },
                h(
                  'span',
                  { class: 'muted small' },
                  chosen.role === 'legacy'
                    ? '这套是旧声音，已经不再补新句子，新句子会改用设备自带的语音。'
                    : `默认的朗读声音现在是「${mainVoice.label}」。`,
                ),
                candyBtn('换成新声音', 'pink', () => switchVoice(mainVoice.id), { 'aria-label': '把朗读声音换成新的默认声音' }),
              )
            : null,
          toggle('声音包里没有的句子，用设备自带的语音接着读', s.settings.voiceFallback, (voiceFallback) => set({ voiceFallback })),
        ].filter((row): row is HTMLElement => row !== null)
      : [h('p', { class: 'muted small' }, '朗读使用设备自带的语音，离线时不保证可用。')];
    return h(
      'div',
      { class: 'parent-tab' },
      h(
        'section',
        { class: 'glass-card' },
        h('h3', { class: 'section-title' }, '📚 课程范围'),
        choiceRow('孩子目前在学的范围（决定题目难度）', [
          { value: 'g1', text: '一年级' },
          { value: 'g2', text: '二年级' },
          { value: 'both', text: '两个都练' },
        ], s.settings.curriculum, (v) => set({ curriculum: v })),
        choiceRow('心愿板更常出现哪类任务', [
          { value: 'even', text: '英语数学均衡' },
          { value: 'math', text: '偏数学' },
          { value: 'english', text: '偏英语' },
        ], s.settings.subjectRatio, (v) => set({ subjectRatio: v })),
        h('p', { class: 'muted small' }, '难度会在孩子连续 5 次独立答对后自动升一档，第一次就答错时降一档。具体教材册次请按实际书本核对。'),
      ),
      h(
        'section',
        { class: 'glass-card' },
        h('h3', { class: 'section-title' }, '🌙 休息提醒'),
        choiceRow('单次游玩多久后进入「晚安模式」', REST_OPTIONS.map(([value, text]) => ({ value: String(value), text })), String(s.settings.restMinutes), (v) => set({ restMinutes: Number(v) })),
        h('p', { class: 'muted small' }, '到时间后角色会打哈欠去睡觉，需要家长验证才能继续。进度在每一步操作时都已经保存。'),
      ),
      h(
        'section',
        { class: 'glass-card' },
        h('h3', { class: 'section-title' }, '🔊 声音与动效'),
        toggle('音效', s.settings.sound, (v) => set({ sound: v })),
        toggle('背景音乐（八音盒）', s.settings.bgm, (v) => set({ bgm: v })),
        toggle('朗读', s.settings.voice, (v) => set({ voice: v })),
        choiceRow('儿童界面语言', [
          { value: 'en-zh', text: 'English + 中文' },
          { value: 'en', text: 'English only' },
          { value: 'zh-en', text: '中文 + English' },
        ] as const, s.settings.languageMode, (languageMode) => set({ languageMode })),
        toggle('英语互动朗读', s.settings.actionVoice, (actionVoice) => set({ actionVoice })),
        toggle('中文自动朗读', s.settings.chineseNarration, (chineseNarration) => set({ chineseNarration })),
        ...voiceRows,
        toggle('动画与粒子特效（设备较慢时可以关闭）', s.settings.motion, (v) => set({ motion: v })),
      ),
      h(
        'section',
        { class: 'glass-card' },
        h('h3', { class: 'section-title' }, '🔒 家长 PIN'),
        h('p', { class: 'muted small' }, s.settings.parentPin ? '已设置。PIN 只保存在这台设备上，用来防止孩子误入，不是安全认证。' : '还没有设置。没有 PIN 时，进入家长中心需要算一道乘法题。'),
        candyBtn(s.settings.parentPin ? '更换 PIN' : '设置 PIN', 'purple', pinModal),
        s.settings.parentPin ? candyBtn('取消 PIN', 'cream', () => void game.do({ type: 'setSettings', patch: { parentPin: '' } })) : null,
      ),
    );
  };

  const pinModal = (): void => {
    const input = h('input', { class: 'text-input', type: 'password', inputmode: 'numeric', maxlength: 8, pattern: '[0-9]*', 'aria-label': '新的 PIN' }) as HTMLInputElement;
    openModal({
      title: game.s.settings.parentPin ? '更换家长 PIN' : '设置家长 PIN',
      content: h('div', null, h('label', { class: 'field-label' }, '输入 4–8 位数字：'), input),
      actions: [
        {
          label: '保存',
          variant: 'purple',
          // PIN 太短或没保存上时弹窗留着，可以接着改
          keepOpen: true,
          onClick: () => {
            const pin = input.value.replace(/\D/g, '');
            if (pin.length < 4) {
              toast('PIN 至少 4 位数字', 'gentle');
              return;
            }
            void game.do({ type: 'setSettings', patch: { parentPin: pin } }).then((ok) => {
              if (ok) closeModal();
              else toast('PIN 没有保存上，请再试一次', 'gentle');
            });
          },
        },
        { label: '取消', variant: 'cream' },
      ],
    });
  };

  // ───────────────────── 账号与云存档 ─────────────────────
  const STATE_TEXT: Record<string, string> = {
    idle: '已保存到云端',
    syncing: '正在保存…',
    pending: '有改动还没上传',
    offline: '离线：改动先存在这台设备，联网后自动上传',
    conflict: '有冲突需要你决定',
    revoked: '登录已失效：不会上传，重新登录后由你决定怎么处理',
    error: '保存出了问题',
  };
  const REASON_TEXT: Record<string, string> = { manual: '手动保存', overwrite: '覆盖前', restore: '恢复前', delete: '删除前', daily: '每日备份' };

  const accountTab = async (): Promise<HTMLElement> => {
    if (!game.hasProfile) return h('p', { class: 'muted center' }, '角色已被切走……');
    const account = game.account;
    const status = game.sync.status();
    const characters = await game.sync.characters();
    if (!game.hasProfile) return h('p', { class: 'muted center' }, '角色已被切走……');
    const current = game.s.profile.characterId;
    const online = account.canSync;
    let backups: Array<{ id: string; serverRevision: number; createdAt: string; reason: string; sizeBytes: number }> | null = null;
    // 正在退出登录时不再发起云端读取：读到一半会话吊销会吃到 401
    if (online && !account.signingOut) {
      try {
        backups = (await account.api.listBackups(current)).backups;
      } catch (e) {
        backups = null;
        if (!(e instanceof NetworkError)) toast('云端的历史备份暂时读不到', 'gentle');
      }
    }
    const currentInfo = characters.find((c) => c.characterId === current);

    const downloadLocal = async (characterId: string): Promise<void> => {
      const save = await game.repo.load(characterId);
      if (!save) return;
      const stamp = new Date().toISOString().slice(0, 16).replace(/[-:T]/g, '');
      const ok = downloadText(`dreamtown-${save.profile.nickname}-本地-${stamp}.json`, exportToJson(await buildExport([save], game.content, true)));
      toast(ok ? '本地存档已下载，请妥善保管' : '下载没有成功', ok ? 'success' : 'gentle');
    };

    const resolve = (characterId: string, nickname: string, choice: 'cloud' | 'local', deleted: boolean): void => {
      const text = deleted
        ? choice === 'local'
          ? `云端已经删除了「${nickname}」。要把这台设备上的进度重新上传、恢复这个角色吗？`
          : `云端已经删除了「${nickname}」。要把这台设备上的这份也删掉吗？`
        : choice === 'local'
          ? `云端现在的进度会先自动备份，然后用这台设备上的进度替换它。确定吗？`
          : `这台设备上没上传的改动会被云端版本替换（先在本机留一份副本）。确定吗？`;
      openModal({
        title: choice === 'local' ? '用这台设备上的进度覆盖云端？' : deleted ? '本地也删除？' : '采用云端版本？',
        className: 'modal-warn',
        content: h('p', null, text),
        actions: [
          {
            label: choice === 'local' ? '确定覆盖' : '确定',
            variant: 'pink',
            onClick: () => {
              void game.sync.resolveConflict(characterId, choice).then(() => {
                toast(choice === 'local' ? '已经用这台设备上的进度覆盖云端' : deleted ? '角色已删除' : '已经采用云端版本', 'info');
                draw();
              });
            },
          },
          { label: '取消', variant: 'cream' },
        ],
      });
    };

    const restore = (backupId: string, label: string): void => {
      openModal({
        title: '从云端的历史备份恢复？',
        className: 'modal-warn',
        content: h('div', null, h('p', null, `当前角色会换成「${label}」时的进度。云端会先自动把现在的进度留一份备份。`), currentInfo?.dirty ? h('p', { class: 'muted' }, '注意：这台设备上还有没上传的改动，恢复后它们会被丢掉。') : null),
        actions: [
          {
            label: '确定恢复',
            variant: 'pink',
            onClick: () => {
              void game.sync.restoreFromBackup(current, backupId).then((ok) => {
                toast(ok ? '已经恢复到那份备份' : '没有恢复成功，请看状态说明', ok ? 'success' : 'gentle');
                draw();
              });
            },
          },
          { label: '取消', variant: 'cream' },
        ],
      });
    };

    return h(
      'div',
      { class: 'parent-tab', 'data-account-tab': account.status },
      h(
        'section',
        { class: 'glass-card' },
        h('h3', { class: 'section-title' }, '👤 当前账号'),
        h('p', null, `账号名：${account.user?.username ?? '（未登录）'}`),
        h('p', { 'data-sync-state': status.state }, `云存档：${STATE_TEXT[status.state] ?? ''}${status.lastSyncedAt ? ` · 最近一次成功保存 ${formatTime(status.lastSyncedAt)}` : ''}`),
        status.message ? h('p', { class: 'muted small', role: 'alert' }, status.message) : null,
        h(
          'div',
          { class: 'row wrap' },
          candyBtn('☁️ 立即保存（并在云端留一个恢复点）', 'pink', () => {
            void game.sync.saveNow(current).then((ok) => {
              toast(ok ? '已经保存到云端，并留了一个恢复点' : '没有保存成功，请看上面的状态说明', ok ? 'success' : 'gentle');
              draw();
            });
          }, { disabled: !online }),
          account.status === 'revoked' ? candyBtn('重新登录', 'gold', () => game.go('auth')) : null,
          candyBtn('退出登录', 'cream', () => confirmSignOut(game)),
        ),
        !online ? h('p', { class: 'muted small' }, '现在连不上服务器：可以继续玩，进度先存在这台设备，联网后自动上传。退出登录需要联网。') : null,
        status.pending ? h('p', { class: 'muted small' }, `有 ${status.pending} 个角色有改动还没上传。退出登录后，这些改动会留在这台设备上，下次登录同一个账号时由你决定怎么处理。`) : null,
      ),
      h(
        'section',
        { class: 'glass-card' },
        h('h3', { class: 'section-title' }, '☁️ 每个角色的云存档'),
        ...characters.map((c) =>
          h(
            'div',
            { class: 'profile-row', 'data-character': c.characterId, 'data-character-state': c.conflict ? 'conflict' : c.dirty ? 'pending' : c.serverRevision === 0 ? 'local' : 'synced' },
            h(
              'div',
              { class: 'profile-row-info' },
              h('b', null, c.nickname, c.characterId === current ? h('span', { class: 'chip' }, '正在游玩') : null),
              h(
                'div',
                { class: 'muted small' },
                c.conflict
                  ? c.conflict.deleted ? '云端已经删除了这个角色；这台设备上有没上传的改动' : `云端版本 ${c.conflict.serverRevision} 和这台设备上的不一样；自动同步已暂停`
                  : c.dirty ? `有改动还没上传（云端版本 ${c.serverRevision}）`
                  : c.serverRevision === 0 ? '还没上传到云端'
                  : `已保存 · 云端版本 ${c.serverRevision}${c.lastSyncedAt ? ` · ${formatTime(c.lastSyncedAt)}` : ''}`,
                c.photos ? ` · ${c.photos} 张照片的图片在云端` : '',
              ),
            ),
            c.conflict
              ? h(
                  'div',
                  { class: 'row wrap' },
                  candyBtn('下载本地存档', 'cream', () => void downloadLocal(c.characterId)),
                  candyBtn(c.conflict.deleted ? '恢复这个角色' : '用本地覆盖云端', 'gold', () => resolve(c.characterId, c.nickname, 'local', !!c.conflict?.deleted), { disabled: !online }),
                  candyBtn(c.conflict.deleted ? '本地也删除' : '采用云端', 'pink', () => resolve(c.characterId, c.nickname, 'cloud', !!c.conflict?.deleted), { disabled: !online }),
                )
              : null,
          ),
        ),
        h('p', { class: 'muted small' }, '平时不用管这里：游戏每 60 秒自动把有变化的内容保存到云端。出现「冲突」时两边都不会被自动覆盖，由你决定用哪一份。'),
      ),
      h(
        'section',
        { class: 'glass-card' },
        h('h3', { class: 'section-title' }, '🕘 当前角色的历史备份（云端）'),
        backups === null
          ? h('p', { class: 'muted' }, '离线或服务器连不上时看不到云端的历史备份，联网后再来。')
          : backups.length
            ? h('div', { class: 'backup-list' }, ...backups.map((b) => h('div', { class: 'backup-row' }, h('span', null, `${formatTime(new Date(b.createdAt).getTime())} · ${REASON_TEXT[b.reason] ?? b.reason} · 版本 ${b.serverRevision} · ${formatBytes(b.sizeBytes)}`), candyBtn('恢复', 'cream', () => restore(b.id, `${formatTime(new Date(b.createdAt).getTime())}（${REASON_TEXT[b.reason] ?? b.reason}）`)))))
            : h('p', { class: 'muted' }, '还没有历史备份。点上面的「立即保存」会留一个；游戏每天也会自动留一份。'),
      ),
    );
  };

  // ───────────────────── 数据 ─────────────────────
  const dataTab = async (): Promise<HTMLElement> => {
    const s = game.s;
    const info = await game.repo.storageInfo();
    const backups = await listBackups(game.repo);
    const stamp = () => new Date().toISOString().slice(0, 16).replace(/[-:T]/g, '');
    const doExport = async (withPhotos: boolean): Promise<void> => {
      const bundle = await buildExport([game.s], game.content, withPhotos);
      const ok = downloadText(`dreamtown-${game.s.profile.nickname}-${stamp()}.json`, exportToJson(bundle));
      toast(ok ? '存档已导出，请妥善保管文件' : '导出没有成功，浏览器可能拦截了下载', ok ? 'success' : 'gentle');
    };
    return h(
      'div',
      { class: 'parent-tab' },
      h(
        'section',
        { class: 'glass-card' },
        h('h3', { class: 'section-title' }, '💾 存储状态'),
        h('p', null, game.repo.kind === 'idb' ? '✓ 进度保存在账号里（云端）。这台设备的浏览器本地存储（IndexedDB）里另有一份缓存，断网时也能玩。' : '⚠️ 临时试玩：进度只在本次打开期间保留。'),
        info ? h('p', { class: 'muted small' }, `这台设备已用约 ${formatBytes(info.usage)}，可用上限约 ${formatBytes(info.quota)}。${info.persistent ? '存储空间已请求为持久保留。' : '浏览器在空间紧张时仍可能回收本机缓存；云端的那份不受影响。'}`) : null,
        info && !info.persistent
          ? candyBtn('请求浏览器不要自动清理这份数据', 'purple', () => requestPersist())
          : null,
        h('p', { class: 'muted small' }, '本地缓存可能在清除浏览器数据、隐私模式或换设备时丢失；换设备时登录同一个账号就能从云端取回进度。手动导出的备份文件仍然建议定期保存。'),
      ),
      h(
        'section',
        { class: 'glass-card' },
        h('h3', { class: 'section-title' }, '📤 导出备份'),
        h('div', { class: 'row wrap' }, candyBtn('⬇️ 导出（不含照片图片）', 'gold', () => void doExport(false)), candyBtn('⬇️ 导出（含照片图片）', 'gold', () => void doExport(true))),
        h('p', { class: 'muted small' }, '含照片的文件更大。两种都会保留角色的全部进度和照片的搭配快照。'),
      ),
      h(
        'section',
        { class: 'glass-card' },
        h('h3', { class: 'section-title' }, '📥 导入'),
        h('div', { class: 'row wrap' }, candyBtn('选择存档文件导入', 'pink', () => void importFlow(game, () => void game.refresh()))),
        h('p', { class: 'muted small' }, '导入前会校验并预览；覆盖同名角色前会自动备份原档。也支持旧版《星光公主梦幻屋》的存档。'),
        backups.length
          ? h('div', { class: 'backup-list' }, h('b', null, '导入前的自动备份：'), ...backups.map((b) => h('div', { class: 'backup-row' }, h('span', null, `${formatTime(b.at)} · ${b.profiles.join('、')}`), candyBtn('恢复', 'cream', restore(b)))))
          : null,
      ),
      h(
        'section',
        { class: 'glass-card danger-zone' },
        h('h3', { class: 'section-title' }, '⚠️ 危险操作'),
        candyBtn('🗑️ 删除当前角色', 'pink', () => confirmDelete(s.profile.characterId, s.profile.nickname), { class: 'btn-danger' }),
      ),
    );
  };

  /** 请求浏览器把这份数据标记为持久保留（是否批准由浏览器决定） */
  const requestPersist = async (): Promise<void> => {
    const result = await game.repo.requestPersistence();
    const message =
      result === 'granted'
        ? '已获得持久存储许可'
        : result === 'default'
          ? '浏览器暂未授予，数据仍然可用，但请记得导出备份'
          : '这个浏览器不支持该请求，请定期导出备份';
    toast(message, result === 'granted' ? 'success' : 'info');
    draw();
  };

  /** 从导入前的自动备份里恢复（会覆盖同 ID 的角色） */
  const restore = (b: { key: string; profiles: string[] }): (() => void) =>
    () =>
      void (async () => {
        await restoreBackup(game.repo, b.key, game.content);
        await game.refresh();
        toast(`已恢复备份：${b.profiles.join('、')}`, 'success');
      })();

  const draw = (): void => {
    if (!root || !passed) return;
    const body = h('div', { class: 'parent-body' }, h('p', { class: 'muted' }, '加载中…'));
    const load = async () => {
      const node = await (tab === 'account' ? accountTab() : tab === 'profiles' ? profilesTab() : tab === 'report' ? Promise.resolve(reportTab()) : tab === 'settings' ? Promise.resolve(settingsTab()) : dataTab());
      if (root && document.body.contains(body)) mount(body, node);
    };
    void load();
    mount(
      root,
      h(
        'div',
        { class: 'parent' },
        h(
          'div',
          { class: 'sub-header-row' },
          tabBar<Tab>(
            [
              { id: 'account', label: '☁️ 账号' },
              { id: 'profiles', label: '👥 角色' },
              { id: 'report', label: '📊 练习报告' },
              { id: 'settings', label: '⚙️ 设置' },
              { id: 'data', label: '💾 数据' },
            ],
            tab,
            (id) => {
              tab = id;
              draw();
            },
            game,
          ),
          h('span', { class: 'chip' }, `🔒 家长中心 · 账号 ${game.account.user?.username ?? ''}`),
        ),
        body,
      ),
    );
  };

  return {
    mount(view) {
      root = view;
      mount(view, h('div', { class: 'parent' }, h('p', { class: 'muted center' }, '请家长验证后继续……')));
      void requireParent(game).then((ok) => {
        if (!ok) {
          game.go('town');
          return;
        }
        passed = true;
        draw();
      });
    },
    unmount() {
      off();
      offSync();
      passed = false;
      root = null;
      closeModal();
    },
  };
}
