/**
 * 角色选择：角色卡片、继续、新建、导入、旧版存档迁移。
 */
import type { Game } from '../game';
import type { Look, SceneId } from '../core/types';
import { newOutfit } from '../core/default';
import { LEGACY_LABEL, convertLegacy, readLegacySave } from '../storage/legacy';
import { applyImport, inspectImport, MAX_IMPORT_BYTES, type ImportPreview } from '../storage/transfer';
import { makeId } from '../core/rng';
import { h, mount, pickFile, readFileText } from '../ui/dom';
import { candyBtn, closeModal, openModal, toast } from '../ui/feedback';
import { bustNode, sceneName } from '../ui/kit';
import type { Scene } from '../ui/shell';

const SCENES: SceneId[] = ['home', 'town', 'salon', 'bakery', 'shop', 'album'];

/** 「继续」去哪里：上次离开的场景（还没解锁的场景会由路由带回小镇） */
function continueScene(lastScene: string): SceneId {
  return SCENES.includes(lastScene as SceneId) ? (lastScene as SceneId) : 'home';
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

export function profilesScene(game: Game): Scene {
  let alive = true;
  let busy = false;
  let host: HTMLElement | null = null;

  const render = async (): Promise<void> => {
    if (!host) return;
    const root = host;
    const [list, migrated] = await Promise.all([game.listProfiles(), game.repo.getMeta<boolean>('legacyMigrated')]);
    if (!alive || host !== root) return;
    const max = game.content.raw.economy.maxProfiles;
    const full = list.length >= max;
    const legacy = migrated ? null : readLegacySave();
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
        h('p', { class: 'foot-note' }, '所有进度只保存在这台设备的浏览器里，不会上传。请家长定期在「家长中心 → 数据」里导出备份。'),
      ),
    );
  };

  return {
    mount(root) {
      alive = true;
      host = root;
      void render();
    },
    unmount() {
      alive = false;
      host = null;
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
