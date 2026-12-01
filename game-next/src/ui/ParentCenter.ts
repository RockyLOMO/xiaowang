/**
 * 家长中心（docs/9 §4.4、§9.3、§15）：学习设置、声音与画面、学习报告、数据（备份、角色、PIN）。
 * 家长 PIN 只用来防误触，不宣称身份安全；它明文存在本机存档里。
 * 所有修改都通过 UpdateSettings 命令，经同一套校验后生效。
 */
import type { AppServices } from '../app/services';
import { fail, type Result } from '../domain/errors';
import type { Tier } from '../domain/model/base';
import type { Settings } from '../domain/model/state';
import { BACKUP_MAX_BYTES, exportBackup, importBackup, parseBackup, serializeBackup, type ParsedBackup } from '../storage/backup';
import { button, el, emojiSafe } from './dom';

type Tab = 'learning' | 'media' | 'report' | 'data';

const TAB_LABELS: Record<Tab, string> = { learning: '学习设置', media: '声音与画面', report: '学习报告', data: '数据' };
const REST_MINUTES = [0, 10, 15, 20, 30];
const SESSION_MINUTES = [0, 20, 30, 45, 60];
const TIERS: readonly Tier[] = [1, 2, 3, 4, 5];

function settingsOf(services: AppServices): Settings | null {
  return services.runtime.store.get().view?.settings ?? null;
}

async function save(services: AppServices, patch: Partial<Settings>): Promise<void> {
  const result = await services.runtime.dispatch({ type: 'UpdateSettings', patch });
  if (!result.ok) services.ui.toast(result.message);
}

/** 一组互斥的小按钮（单选） */
function segmented<T extends string | number>(label: string, options: readonly { value: T; label: string }[], current: T, onPick: (value: T) => void, testId: string): HTMLElement {
  const seg = el('div', { class: 'xw-seg', attrs: { role: 'group', 'aria-label': label } });
  for (const option of options) {
    const node = button(option.label, () => onPick(option.value), { testId });
    node.setAttribute('aria-pressed', String(option.value === current));
    node.dataset.value = String(option.value);
    seg.append(node);
  }
  return el('div', { class: 'xw-stack' }, [el('span', { class: 'xw-muted', text: label }), seg]);
}

/** 一个开关 */
function toggle(label: string, value: boolean, onChange: (next: boolean) => void, testId: string, note?: string): HTMLElement {
  const node = button(value ? '已打开' : '已关闭', () => onChange(!value), { testId });
  node.setAttribute('aria-pressed', String(value));
  return el('div', { class: 'xw-stack' }, [el('div', { class: 'xw-row xw-row-between' }, [el('span', { text: label }), node]), note ? el('p', { class: 'xw-muted', text: note }) : null]);
}

/** 打开家长中心。设置了 PIN 的话先核对 PIN */
export function openParentCenter(services: AppServices): void {
  const { ui, runtime } = services;
  if (ui.modalOpen || !runtime.store.get().view) return;
  const pin = settingsOf(services)?.parentPin ?? '';
  if (pin) askParentPin(services, pin, (): void => openCenter(services));
  else openCenter(services);
}

/**
 * 请家长输入 PIN，输对了才执行 onPass。「时间上限到了，家长带我继续」也用它（见 RestReminder.ts）。
 * 这个弹窗可以关掉：关掉就回到原来停着的地方。
 */
export function askParentPin(services: AppServices, expected: string, onPass: () => void): void {
  services.ui.modal.open(
    (modal) => {
      const input = el('input', { class: 'xw-input', attrs: { type: 'password', inputmode: 'numeric', maxlength: '8', 'aria-label': '家长 PIN', 'data-testid': 'parent-pin' } });
      const message = el('p', { class: 'xw-muted', text: '请家长输入 PIN。' });
      const check = (): void => {
        if (input.value === expected) {
          modal.close();
          onPass();
        } else {
          message.textContent = 'PIN 不对，请再试一次。';
          input.value = '';
          input.focus();
        }
      };
      input.addEventListener('keydown', (event) => {
        if (event.key === 'Enter') check();
      });
      modal.body.append(message, input);
      modal.addButton('确定', check, { primary: true, testId: 'parent-pin-submit' });
      window.setTimeout(() => input.focus({ preventScroll: true }), 50);
    },
    { title: '家长中心' },
  );
}

function openCenter(services: AppServices): void {
  const { ui } = services;
  let tab: Tab = 'learning';
  ui.modal.open(
    (modal) => {
      const tabs = el('div', { class: 'xw-tabs', attrs: { role: 'tablist' } });
      const page = el('div', { class: 'xw-stack', attrs: { role: 'tabpanel' } });
      modal.body.append(tabs, page);
      const draw = (): void => {
        tabs.replaceChildren(
          ...(Object.keys(TAB_LABELS) as Tab[]).map((key) => {
            const node = button(TAB_LABELS[key], () => {
              tab = key;
              draw();
            }, { testId: `parent-tab-${key}` });
            node.setAttribute('role', 'tab');
            node.setAttribute('aria-selected', String(key === tab));
            return node;
          }),
        );
        page.replaceChildren();
        if (tab === 'learning') page.append(...learningPage(services));
        else if (tab === 'media') page.append(...mediaPage(services));
        else if (tab === 'report') page.append(...reportPage(services));
        else page.append(...dataPage(services, draw));
      };
      draw();
    },
    { title: '家长中心', className: 'xw-modal-parent', cardClass: 'xw-modal-card-wide' },
  );
}

// ───────────────────────── 学习设置 ─────────────────────────

function learningPage(services: AppServices): HTMLElement[] {
  const settings = settingsOf(services);
  if (!settings) return [];
  const families = [...services.runtime.catalog.families.values()];

  // 允许练习的内容是多选：白名单为空表示全部允许
  const group = el('div', { class: 'xw-seg', attrs: { role: 'group', 'aria-label': '允许练习的内容' } });
  for (const family of families) {
    const checked = settings.skillWhitelist.length === 0 || settings.skillWhitelist.includes(family.id);
    const node = button(family.label, () => {
      const current = settings.skillWhitelist.length === 0 ? families.map((entry) => entry.id) : settings.skillWhitelist;
      void save(services, { skillWhitelist: checked ? current.filter((id) => id !== family.id) : [...current, family.id] });
    }, { testId: 'parent-whitelist' });
    node.setAttribute('aria-pressed', String(checked));
    node.dataset.value = family.id;
    group.append(node);
  }
  const whitelistBox = el('div', { class: 'xw-stack' }, [
    el('h3', { class: 'xw-subtitle', text: '允许练习的内容' }),
    group,
    el('div', { class: 'xw-row' }, [button('全部允许', () => void save(services, { skillWhitelist: [] }), { testId: 'parent-whitelist-all' })]),
    el('p', { class: 'xw-muted', text: '关掉的内容不会再出现在任何委托里；已经开放的难度不会因此收回。' }),
  ]);

  return [
    el('p', { class: 'xw-muted', text: '这里的设置对所有场景同时生效：生成委托、判断能不能做、记证据、发奖励用的是同一套规则。' }),
    segmented('课程范围', [{ value: 'g1', label: '一年级' }, { value: 'g2', label: '二年级' }, { value: 'both', label: '都学' }], settings.curriculum, (value) => void save(services, { curriculum: value }), 'parent-curriculum'),
    segmented('学科偏好', [{ value: 'even', label: '均衡' }, { value: 'math', label: '多练数学' }, { value: 'english', label: '多练英语' }], settings.subjectRatio, (value) => void save(services, { subjectRatio: value }), 'parent-subject'),
    segmented('英语怎么出现', [{ value: 'listening', label: '只听' }, { value: 'listenRead', label: '听和读' }, { value: 'reading', label: '只读' }], settings.englishMode, (value) => void save(services, { englishMode: value }), 'parent-english-mode'),
    segmented('英语难度上限', TIERS.map((tier) => ({ value: tier, label: `D${tier}` })), settings.tierCap.en, (value) => void save(services, { tierCap: { ...settings.tierCap, en: value } }), 'parent-cap-en'),
    segmented('数学难度上限', TIERS.map((tier) => ({ value: tier, label: `D${tier}` })), settings.tierCap.math, (value) => void save(services, { tierCap: { ...settings.tierCap, math: value } }), 'parent-cap-math'),
    segmented('自动调整难度', [{ value: 'on', label: '自动' }, { value: 'off', label: '不自动' }], settings.autoAdjust ? 'on' : 'off', (value) => void save(services, { autoAdjust: value === 'on' }), 'parent-auto-adjust'),
    whitelistBox,
  ];
}

// ───────────────────────── 声音与画面 ─────────────────────────

function mediaPage(services: AppServices): HTMLElement[] {
  const settings = settingsOf(services);
  if (!settings) return [];
  return [
    toggle('音效', settings.sound, (next) => void save(services, { sound: next }), 'parent-sound'),
    toggle('背景音乐', settings.bgm, (next) => void save(services, { bgm: next }), 'parent-bgm', '音乐素材还没有做，现在打开也不会有声音。'),
    toggle('英语语音', settings.voice, (next) => void save(services, { voice: next }), 'parent-voice', '关掉之后英语题改成看文字，并按阅读记证据，不算听力。'),
    toggle('没有语音文件时用系统朗读', settings.systemVoice, (next) => void save(services, { systemVoice: next }), 'parent-system-voice'),
    toggle('减少动态效果', settings.reducedMotion, (next) => void save(services, { reducedMotion: next }), 'parent-reduced-motion'),
    segmented('休息提醒', REST_MINUTES.map((minutes) => ({ value: minutes, label: minutes === 0 ? '不提醒' : `每 ${minutes} 分钟` })), settings.restMinutes, (value) => void save(services, { restMinutes: value }), 'parent-rest'),
    segmented('一次最多玩', SESSION_MINUTES.map((minutes) => ({ value: minutes, label: minutes === 0 ? '不限制' : `${minutes} 分钟` })), settings.sessionLimitMinutes, (value) => void save(services, { sessionLimitMinutes: value }), 'parent-session'),
    el('p', { class: 'xw-muted', text: '时间到了会先保存，再提醒休息；已经拿到的奖励不会取消。玩满「一次最多玩」的时间后，要家长同意才能接着玩。' }),
  ];
}

// ───────────────────────── 学习报告 ─────────────────────────

function formatDuration(ms: number): string {
  const minutes = Math.floor(ms / 60_000);
  return minutes < 60 ? `${minutes} 分钟` : `${Math.floor(minutes / 60)} 小时 ${minutes % 60} 分钟`;
}

function reportPage(services: AppServices): HTMLElement[] {
  const view = services.runtime.store.get().view;
  const state = services.runtime.currentState;
  if (!view || !state) return [];
  const rows = view.skills.map((skill) =>
    el('tr', {}, [
      el('td', { text: skill.label }),
      el('td', { text: skill.allowed ? `推荐 D${skill.tier}，已开放 D${skill.unlocked}` : '未开放' }),
      el('td', { text: `${skill.counts.independent} / ${skill.counts.hinted} / ${skill.counts.skipped}` }),
    ]),
  );
  const words = Object.entries(state.progress.metrics)
    .filter(([key]) => key.startsWith('word:'))
    .map(([key, value]) => `${services.runtime.catalog.words.get(key.slice(5))?.en ?? key.slice(5)}（${value}）`);
  return [
    el('p', { class: 'xw-muted', text: emojiSafe(`「${view.nickname}」· 小镇 Lv${view.town.level} · 玩了 ${formatDuration(state.progress.playMs)}`) }),
    el('h3', { class: 'xw-subtitle', text: '各技能的情况' }),
    el('table', { class: 'xw-table', attrs: { 'data-testid': 'parent-report' } }, [
      el('thead', {}, [el('tr', {}, [el('th', { text: '技能' }), el('th', { text: '难度' }), el('th', { text: '独立 / 提示后 / 跳过' })])]),
      el('tbody', {}, rows),
    ]),
    el('h3', { class: 'xw-subtitle', text: '做过的委托' }),
    el('p', { text: `一共 ${state.progress.metrics.orders ?? 0} 份：英语 ${state.progress.metrics['orders:en'] ?? 0} 份，数学 ${state.progress.metrics['orders:math'] ?? 0} 份。` }),
    el('h3', { class: 'xw-subtitle', text: '练过的英文单词' }),
    el('p', { text: words.length > 0 ? words.join('、') : '还没有独立完成的英语题。' }),
    el('p', { class: 'xw-muted', text: '词表还没有对照教材人工校验；这里的记录只在本地，不上传。' }),
  ];
}

// ───────────────────────── 数据 ─────────────────────────

function dataPage(services: AppServices, refresh: () => void): HTMLElement[] {
  const { runtime } = services;
  const view = runtime.store.get().view;
  if (!view) return [];
  const parts: HTMLElement[] = [];

  parts.push(el('h3', { class: 'xw-subtitle', text: '备份与恢复' }));
  parts.push(el('p', { class: 'xw-muted', text: '备份是一个文件，里面有本机全部角色。换浏览器、换设备或者清理缓存之前，先导出一份。' }));
  const fileInput = el('input', { class: 'xw-file', attrs: { type: 'file', accept: '.json,application/json', 'data-testid': 'parent-import-file', 'aria-label': '选择备份文件' } });
  fileInput.addEventListener('change', (): void => {
    const file = fileInput.files?.[0];
    fileInput.value = '';
    if (file) void chooseBackup(services, file);
  });
  parts.push(
    el('div', { class: 'xw-row' }, [
      button('导出备份', () => void downloadBackup(services), { primary: true, testId: 'parent-export' }),
      button('导入备份', () => fileInput.click(), { testId: 'parent-import' }),
      fileInput,
    ]),
  );

  const pin = settingsOf(services)?.parentPin ?? '';
  parts.push(el('h3', { class: 'xw-subtitle', text: '家长 PIN' }), el('p', { class: 'xw-muted', text: pin ? '已经设置了 PIN。它只用来防止孩子误点，不是安全密码。' : '可以设一个 PIN，防止孩子误点进这里。' }));
  const pinInput = el('input', { class: 'xw-input', attrs: { type: 'password', inputmode: 'numeric', maxlength: '8', placeholder: '4–8 位数字', 'aria-label': '新的家长 PIN', 'data-testid': 'parent-pin-new' } });
  pinInput.addEventListener('input', (): void => {
    pinInput.value = pinInput.value.replace(/\D/g, '').slice(0, 8);
  });
  parts.push(
    el('div', { class: 'xw-row' }, [
      pinInput,
      button('保存 PIN', () => {
        const value = pinInput.value;
        if (value.length < 4) {
          services.ui.toast('PIN 至少 4 位数字');
          return;
        }
        // 保存之后原地刷新这一页，不另外叠一层弹窗
        void save(services, { parentPin: value }).then(refresh);
      }, { testId: 'parent-pin-save' }),
      pin ? button('清除 PIN', () => void save(services, { parentPin: '' }).then(refresh), { testId: 'parent-pin-clear' }) : null,
    ]),
  );

  parts.push(el('h3', { class: 'xw-subtitle', text: '角色' }));
  const list = el('ul', { class: 'xw-list' });
  for (const character of runtime.store.get().characters) {
    list.append(
      el('li', { class: 'xw-row xw-row-between xw-card' }, [
        el('span', { text: emojiSafe(`${character.nickname}${character.id === view.id ? '（正在玩）' : ''}`) }),
        button('删除', () => confirmDelete(services, character.nickname, character.id), { testId: 'parent-delete' }),
      ]),
    );
  }
  parts.push(list);
  return parts;
}

async function downloadBackup(services: AppServices): Promise<void> {
  const { ui, runtime } = services;
  try {
    const backup = await exportBackup(runtime.storage);
    const blob = new Blob([serializeBackup(backup)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `xiaowang-backup-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.append(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    ui.toast(`备份已导出（${backup.characters.length} 个角色）`);
  } catch (error) {
    ui.toast(`导出失败：${error instanceof Error ? error.message : String(error)}`);
  }
}

/** 选了备份文件：先解析、校验，给家长预览，确认后才写入 */
async function chooseBackup(services: AppServices, file: File): Promise<void> {
  const { ui, runtime } = services;
  if (file.size > BACKUP_MAX_BYTES) {
    ui.toast('备份文件太大了');
    return;
  }
  let parsed: Result<ParsedBackup>;
  try {
    parsed = parseBackup(await file.text(), runtime.catalog);
  } catch {
    parsed = fail('INVALID_INPUT', '读取文件失败');
  }
  if (!parsed.ok) {
    ui.toast(`没有导入：${parsed.message}`);
    return;
  }
  const states = parsed.value.states;
  const existing = new Set(runtime.store.get().characters.map((character) => character.id));
  const hasConflict = states.some((state) => existing.has(state.profile.id));

  ui.modal.open(
    (modal) => {
      modal.body.append(el('p', { text: `这个备份里有 ${states.length} 个角色：` }));
      modal.body.append(
        el('ul', { class: 'xw-list' }, states.map((state) => el('li', { class: 'xw-row xw-row-between xw-card' }, [el('span', { text: state.profile.nickname }), el('span', { class: 'xw-muted', text: existing.has(state.profile.id) ? '本机已经有这个角色' : '新的角色' })]))),
      );
      modal.addButton('导入，已有的不动', () => void commitImport(services, parsed.ok ? parsed.value : null, false), { primary: true, autofocus: true, testId: 'parent-import-confirm' });
      if (hasConflict) {
        modal.addButton('导入并覆盖已有的角色', () => {
          // 覆盖是收不回来的：再确认一次
          modal.body.append(el('p', { class: 'xw-warning', text: '覆盖之后，本机这些角色原来的进度就找不回来了。确定吗？' }));
          const confirm = button('真的覆盖', () => void commitImport(services, parsed.ok ? parsed.value : null, true), { testId: 'parent-import-overwrite' });
          modal.body.append(confirm);
          confirm.focus();
        }, { testId: 'parent-import-overwrite-ask' });
      }
    },
    { title: '导入备份' },
  );
}

async function commitImport(services: AppServices, parsed: ParsedBackup | null, overwrite: boolean): Promise<void> {
  const { ui, runtime } = services;
  if (!parsed) return;
  const result = await importBackup(runtime.storage, parsed, { overwrite });
  if (!result.ok) {
    ui.toast(result.message);
    return;
  }
  ui.modal.closeAll();
  await runtime.reloadCharacters();
  ui.toast(`导入了 ${result.value.imported.length} 个角色${result.value.skipped.length > 0 ? `，跳过 ${result.value.skipped.length} 个已经有的角色` : ''}`);
}

function confirmDelete(services: AppServices, nickname: string, id: string): void {
  const { ui, runtime } = services;
  ui.modal.open(
    (modal) => {
      modal.body.append(el('p', { text: emojiSafe(`真的要删除「${nickname}」吗？这个角色的全部进度、物品和存档都会删掉，删了就找不回来。`) }));
      modal.addButton('再想想', () => modal.close(), { primary: true, autofocus: true });
      modal.addButton('真的删除', async () => {
        const wasCurrent = runtime.store.get().characterId === id;
        const result = await runtime.deleteCharacter(id);
        if (!result.ok) {
          ui.toast(result.message);
          return;
        }
        // 正在玩的角色被删了：回到启动界面重新选
        if (wasCurrent) window.location.reload();
        else openCenter(services);
      }, { testId: 'parent-delete-confirm' });
    },
    { title: '删除角色' },
  );
}
