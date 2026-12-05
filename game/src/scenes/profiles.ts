/**
 * 角色选择：角色卡片、继续、新建、导入、旧版存档迁移。
 */
import type { Game } from '../game';
import type { Content } from '../core/content';
import { SCENE_IDS, type Look, type SaveData, type SceneId } from '../core/types';
import { newOutfit } from '../core/default';
import { LEGACY_LABEL, convertLegacy, readLegacySave } from '../storage/legacy';
import { applyImport, inspectImport, MAX_IMPORT_BYTES, type ImportPreview } from '../storage/transfer';
import { openLegacyDatabase } from '../storage/db';
import { IdbRepository, readSaveFrom, type ProfileSummary } from '../storage/repository';
import { NetworkError } from '../auth/api';
import { makeId } from '../core/rng';
import { h, mount, pickFile, readFileText } from '../ui/dom';
import { candyBtn, closeModal, openModal, toast } from '../ui/feedback';
import { bustNode, sceneName } from '../ui/kit';
import type { Scene } from '../ui/shell';

/** 「继续」去哪里：上次离开的场景（还没解锁的场景会由路由带回小镇） */
function continueScene(lastScene: string): SceneId {
  return SCENE_IDS.includes(lastScene as SceneId) ? (lastScene as SceneId) : 'home';
}

async function enter(game: Game, characterId: string, lastScene: string): Promise<void> {
  const res = await game.openProfile(characterId);
  if (!res.ok) {
    toast(res.reason === 'busy' ? '这个角色正在另一个窗口里玩，请先关掉那个窗口' : '找不到这个角色的存档', 'gentle');
    return;
  }
  game.go(continueScene(lastScene));
}

const DEFAULT_LOOK: Look = { appearance: { skin: 'peach', eyes: 'violet' }, outfit: newOutfit({ dress: 'dress_pink' }) };

const ACCOUNT_STATE: Record<string, string> = {
  online: '已登录 · 进度会保存到云端',
  offline: '离线 · 进度先存在这台设备，联网后自动上传',
  revoked: '登录已失效 · 进度只存在这台设备，不会上传',
};

/** 退出登录（家长确认）。必须能连上服务器，否则这台设备上的登录吊销不掉 */
export function confirmSignOut(game: Game): void {
  openModal({
    title: '退出登录？',
    content: h(
      'div',
      null,
      h('p', null, '退出后这台设备上不能再继续玩这个账号，需要重新输入账号和密码。'),
      h('p', { class: 'muted small' }, '还没有保存到云端的进度会留在这台设备上，下次登录同一个账号时由家长决定怎么处理。'),
    ),
    actions: [
      {
        label: '退出登录',
        variant: 'pink',
        onClick: () => {
          void game.account
            .signOut()
            .then(() => game.goHome())
            .catch((e: unknown) => toast(e instanceof NetworkError ? '现在连不上服务器，不能退出登录：请先联网（否则别人可以直接进到这个账号）。' : '退出没有成功，请再试一次', 'gentle'));
        },
      },
      { label: '取消', variant: 'cream' },
    ],
  });
}

/** 账号状态条：当前账号、在线 / 离线 / 登录失效，以及退出或重新登录 */
function accountBar(game: Game): HTMLElement {
  const account = game.account;
  return h(
    'section',
    { class: 'glass-card account-bar', 'data-account-status': account.status },
    h('div', null, h('span', { class: 'account-name' }, `👤 ${account.user?.username ?? ''}`), h('div', { class: 'account-state' }, ACCOUNT_STATE[account.status] ?? '')),
    h(
      'div',
      { class: 'row' },
      account.status === 'revoked' ? candyBtn('重新登录', 'pink', () => game.go('auth')) : null,
      account.status === 'online' || account.status === 'revoked' ? candyBtn('退出登录', 'cream', () => confirmSignOut(game)) : null,
    ),
  );
}

/** 旧库（还没有账号时用的 dreamtown）里的角色；只读，不升级也不修改旧库 */
async function listLegacyProfiles(content: Content): Promise<ProfileSummary[]> {
  const db = await openLegacyDatabase();
  if (!db) return [];
  try {
    return await new IdbRepository(db, content).listProfiles();
  } catch {
    return [];
  } finally {
    db.close();
  }
}

/** 家长明确同意后，把旧库里的角色复制进当前账号（之后由同步模块上传到云端）。旧库原样保留 */
async function claimLegacy(game: Game): Promise<number> {
  const db = await openLegacyDatabase();
  if (!db) return 0;
  try {
    const existing = new Set((await game.listProfiles()).map((p) => p.characterId));
    const saves: SaveData[] = [];
    for (const p of await new IdbRepository(db, game.content).listProfiles()) {
      if (existing.has(p.characterId)) continue;
      const save = await readSaveFrom(db, p.characterId, game.content);
      if (save) saves.push(save);
    }
    const room = Math.max(0, game.content.raw.economy.maxProfiles - existing.size);
    const toWrite = saves.slice(0, room);
    if (toWrite.length) await game.repo.writeMany(toWrite, { replace: false });
    await game.repo.setMeta('legacyClaim', 'done');
    return toWrite.length;
  } finally {
    db.close();
  }
}

export function profilesScene(game: Game): Scene {
  let alive = true;
  let busy = false;
  let host: HTMLElement | null = null;
  let offSync: (() => void) | null = null;

  const render = async (): Promise<void> => {
    if (!host) return;
    const root = host;
    const [list, migrated, claimState] = await Promise.all([game.listProfiles(), game.repo.getMeta<boolean>('legacyMigrated'), game.repo.getMeta<'done' | 'dismissed'>('legacyClaim')]);
    if (!alive || host !== root) return;
    const max = game.content.raw.economy.maxProfiles;
    const full = list.length >= max;
    const legacy = migrated ? null : readLegacySave();
    const claimable = claimState ? [] : await listLegacyProfiles(game.content);
    if (!alive || host !== root) return;
    const first = list[0];

    mount(
      root,
      h(
        'div',
        { class: 'profiles' },
        h(
          'section',
          { class: 'profiles-hero glass-card' },
          h(
            'div',
            { class: 'hero-text' },
            h('h1', { class: 'game-title' }, '苏小莓的梦幻小镇'),
            h('p', { class: 'game-sub' }, '我的角色 · 我的房间 · 我的宠物 · 我的小店 · 我的朋友'),
            list.length ? null : candyBtn('✨ 开始创建我的角色', 'pink', () => game.go('create')),
          ),
          h('div', { class: 'hero-art', 'aria-hidden': 'true' }, bustNode(game, first ? { appearance: first.appearance, outfit: first.outfit } : DEFAULT_LOOK, 200)),
        ),
        game.storageProblem
          ? h('div', { class: 'banner banner-warn', role: 'alert' }, '⚠️ 临时试玩：这个浏览器打不开本地存储，进度只在本次打开期间保留，关闭页面就会丢失。可以在家长中心导出备份。')
          : null,
        accountBar(game),
        claimable.length
          ? h(
              'section',
              { class: 'glass-card legacy-card', 'data-legacy-claim': 'pending' },
              h(
                'div',
                { class: 'legacy-text' },
                h('b', null, `这台设备上有 ${claimable.length} 个旧存档（还没有账号的时候存的）`),
                h('div', { class: 'muted small' }, `${claimable.map((p) => `${p.nickname}（${p.coins} 星星币）`).join('、')}。认领后它们会放进当前账号并保存到云端；原来的旧存档不会被删除。`),
              ),
              h(
                'div',
                { class: 'row' },
                candyBtn('认领到当前账号', 'gold', () => void claimLegacy(game).then((n) => {
                  toast(n ? `已认领 ${n} 个旧存档` : '没有可以认领的旧存档（角色已满或已经认领过）', n ? 'success' : 'info');
                  return render();
                })),
                candyBtn('先不用', 'cream', () => void game.repo.setMeta('legacyClaim', 'dismissed').then(render)),
              ),
            )
          : null,
        h(
          'section',
          { class: 'profile-list' },
          list.map((p) =>
            h(
              'section',
              { class: 'profile-card glass-card', 'data-profile': p.characterId },
              bustNode(game, { appearance: p.appearance, outfit: p.outfit }, 136),
              h('div', { class: 'profile-name' }, p.nickname),
              h('div', { class: 'profile-meta' }, `上次去了：${sceneName(game, p.lastScene)}`, h('br'), h('span', { class: 'muted' }, `${p.coins} 星星币`)),
              candyBtn(
                '继续 ▶️',
                'pink',
                () => {
                  if (busy) return;
                  busy = true;
                  void enter(game, p.characterId, p.lastScene).finally(() => {
                    busy = false;
                  });
                },
                { class: 'btn-block', 'aria-label': `继续扮演${p.nickname}` },
              ),
            ),
          ),
          h(
            'section',
            { class: `profile-card glass-card profile-new${full ? ' is-disabled' : ''}` },
            h('div', { class: 'profile-new-art', 'aria-hidden': 'true' }, '✨'),
            h('div', { class: 'profile-name' }, full ? `角色存档已满（${max} 个）` : '新的小镇居民'),
            h('div', { class: 'profile-meta muted' }, full ? '请家长在家长中心删除不用的角色' : '选名字、样子、小屋和第一位小伙伴'),
            candyBtn('✨ 新建角色', 'purple', () => game.go('create'), { class: 'btn-block', disabled: full }),
          ),
          h(
            'section',
            { class: 'profile-card glass-card profile-import' },
            h('div', { class: 'profile-new-art', 'aria-hidden': 'true' }, '📥'),
            h('div', { class: 'profile-name' }, '导入存档'),
            h('div', { class: 'profile-meta muted' }, '从备份文件带回角色'),
            candyBtn('选择存档文件', 'cream', () => void importFlow(game, render), { class: 'btn-block' }),
          ),
        ),
        legacy
          ? h(
              'section',
              { class: 'glass-card legacy-card' },
              h('div', { class: 'legacy-text' }, h('b', null, `发现旧版存档：${LEGACY_LABEL}`), h('div', { class: 'muted small' }, `${legacy.coins} 星星币、${legacy.stars} 颗星星、${legacy.unlockedItems.length} 件物品。旧存档不会被删除。`)),
              h(
                'div',
                { class: 'row' },
                candyBtn('带到新小镇', 'gold', () => void migrateLegacy(game, render)),
                candyBtn('先不用', 'cream', () => void game.repo.setMeta('legacyMigrated', true).then(render)),
              ),
            )
          : null,
        h('p', { class: 'foot-note' }, '进度默认保存在账号里（云端），这台设备上另有一份缓存。请家长在「家长中心 → 数据」里查看保存状态、下载备份。'),
      ),
    );
  };

  return {
    mount(root) {
      alive = true;
      host = root;
      // 同步完成后角色列表可能变了（从云端取回角色、云端删掉了角色）：重新画一遍
      offSync = game.sync.subscribe(() => {
        if (alive) void render();
      });
      void render();
    },
    unmount() {
      alive = false;
      host = null;
      offSync?.();
      offSync = null;
    },
  };
}

/** 导入存档文件：选文件 → 校验并预览 → 选择新增或覆盖 → 写入 */
export async function importFlow(game: Game, onDone?: () => void): Promise<void> {
  const file = await pickFile('.json,application/json');
  if (!file) return;
  const text = await readFileText(file, MAX_IMPORT_BYTES);
  if (text === null) {
    toast('文件太大或读取失败', 'gentle');
    return;
  }
  const existing = await game.listProfiles();
  const preview = await inspectImport(text, game.content, {
    existingIds: existing.map((p) => p.characterId),
    maxProfiles: game.content.raw.economy.maxProfiles,
  });
  if (!preview.ok) {
    openModal({
      title: '这个文件不能导入',
      content: h('div', null, h('p', { class: 'muted' }, '文件没有通过检查，原来的存档没有任何改动。'), h('ul', { class: 'error-list' }, ...preview.errors.slice(0, 6).map((e) => h('li', null, e)))),
      actions: [{ label: '知道啦', variant: 'pink' }],
    });
    return;
  }
  showImportPreview(game, preview, onDone);
}

function showImportPreview(game: Game, preview: Extract<ImportPreview, { ok: true }>, onDone?: () => void): void {
  void game.listProfiles().then((list) => {
    const existingIds = new Set(list.map((p) => p.characterId));
    const conflicts = preview.saves.filter((s) => existingIds.has(s.profile.characterId)).length;
    const run = (mode: 'add' | 'replace') => {
      closeModal();
      void applyImport(game.repo, preview, mode, game.content).then((outcome) => {
        toast(`导入完成：${outcome.saved.map((s) => s.nickname).join('、')}`, 'success');
        game.notify();
        onDone?.();
      });
    };
    const actions = [];
    if (conflicts) actions.push({ label: `覆盖 ${conflicts} 个同 ID 角色（原档会先备份）`, variant: 'gold' as const, onClick: () => run('replace') });
    actions.push({ label: '全部作为新角色加入', variant: 'pink' as const, onClick: () => run('add') });
    actions.push({ label: '取消', variant: 'cream' as const });
    openModal({
      title: `导入预览：${preview.label}`,
      className: 'modal-wide',
      content: h(
        'div',
        null,
        h(
          'ul',
          { class: 'import-list' },
          ...preview.saves.map((s) =>
            h('li', { class: 'import-row' }, bustNode(game, { appearance: s.profile.appearance, outfit: s.profile.outfit }, 60), h('div', null, h('b', null, s.profile.nickname), h('div', { class: 'muted small' }, `${s.inventory.coins} 星星币 · ${sceneName(game, s.profile.lastScene)} · ${s.album.length} 张照片`))),
          ),
        ),
        preview.exportedAt ? h('p', { class: 'muted small' }, `导出于 ${preview.exportedAt.slice(0, 10)}`) : null,
      ),
      actions,
    });
  });
}

async function migrateLegacy(game: Game, refresh: () => Promise<void>): Promise<void> {
  const legacy = readLegacySave();
  if (!legacy) return;
  const list = await game.listProfiles();
  if (list.length >= game.content.raw.economy.maxProfiles) {
    toast('角色存档已满，无法迁移', 'gentle');
    return;
  }
  const { save } = convertLegacy(legacy, game.content, makeId('c'));
  try {
    await game.repo.create(save);
    await game.repo.setMeta('legacyMigrated', true);
    toast('旧存档已经带到新小镇啦！', 'success');
  } catch {
    toast('迁移失败了，旧存档没有变化', 'gentle');
  }
  await refresh();
}
