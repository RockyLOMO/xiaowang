/**
 * 云存档同步（SaveSync）。
 *
 * - 服务端是正式进度的来源；本机的 IndexedDB 是安全缓存和断网时的暂存区。游戏动作只写本地，不等网络；
 * - 每个角色独立同步：本地有改动（dirtyRevision > ackedRevision）才上传完整快照，带上本机知道的云端版本；
 *   云端版本不一致就停下来等家长选择，绝不按时间覆盖；
 * - 照片的 PNG 按内容哈希单独上传，存档里只放引用：没变的图片不会每次保存都重传；
 * - 收到确认只推进 ackedRevision：上传期间新产生的改动不会被清掉，下次会再传；
 * - 默认每 60 秒同步一次有改动的角色；恢复联网、回到前台、切角色、注销时也会同步；
 * - 失败退避重试（带抖动、有上限）；401 / 409 / 422 / 413 不无限重试。
 */
import type { SaveConflictDetails } from '../../../shared/protocol';
import { validateSaveBundle } from '../../../shared/save-schema';
import type { AccountManager } from '../auth/account';
import { ApiError, NetworkError, type ApiClient } from '../auth/api';
import { makeId } from '../core/rng';
import type { Game } from '../game';
import type { PendingDelete, SyncRecord } from './repository';
import { buildExport, profileFromBundle, type ExportBundle, type ExportPhoto } from './transfer';

export type SyncState = 'idle' | 'syncing' | 'pending' | 'offline' | 'conflict' | 'revoked' | 'error';

export interface SyncStatus {
  state: SyncState;
  /** 最近一次成功上传的时刻 */
  lastSyncedAt: number | null;
  /** 有改动还没上传的角色数 */
  pending: number;
  /** 等待家长处理的冲突数 */
  conflicts: number;
  /** 给家长看的一句话（出错时） */
  message: string | null;
}

export interface CharacterSyncInfo {
  characterId: string;
  nickname: string;
  serverRevision: number;
  dirty: boolean;
  conflict: SyncRecord['conflict'];
  lastSyncedAt: number | null;
  /** 云端已有的照片图片数 */
  photos: number;
}

const INTERVAL_MS = 60_000;
const MAX_BACKOFF_MS = 5 * 60_000;
const NO_RETRY = new Set(['SAVE_TOO_LARGE', 'INVALID_SAVE', 'SAVE_TOO_NEW', 'SAVE_LIMIT', 'REQUEST_ID_REUSED']);
const newRequestId = (): string => makeId('r');

/** 只有安全上下文（HTTPS / localhost）里才有 crypto.subtle；没有时照片只能内嵌在存档里 */
const hasSubtle = (): boolean => typeof crypto !== 'undefined' && !!crypto.subtle;

async function sha256Hex(blob: Blob): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', await blob.arrayBuffer());
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export class SaveSync {
  private readonly game: Game;
  private readonly api: ApiClient;
  private readonly account: AccountManager;
  private readonly listeners = new Set<() => void>();
  private timer: number | null = null;
  private offs: Array<() => void> = [];
  private running = false;
  private again = false;
  private attempts = 0;
  private nextAttemptAt = 0;
  private lastError: string | null = null;
  /** 正在上传 / 等待重试的请求：同一个本地版本重试时沿用同一个 requestId（服务端幂等） */
  private readonly inFlight = new Map<string, { requestId: string; revision: number }>();
  private statusCache: SyncStatus = { state: 'idle', lastSyncedAt: null, pending: 0, conflicts: 0, message: null };
  private statusQueued = false;

  constructor(game: Game, api: ApiClient, account: AccountManager) {
    this.game = game;
    this.api = api;
    this.account = account;
  }

  subscribe(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private emit(): void {
    for (const fn of [...this.listeners]) fn();
  }

  status(): SyncStatus {
    return this.statusCache;
  }

  /** 重新统计各角色的同步状态（角色多时也很快：每个角色读一条记录），然后通知界面 */
  private scheduleStatus(): void {
    if (this.statusQueued) return;
    this.statusQueued = true;
    void Promise.resolve().then(async () => {
      this.statusQueued = false;
      try {
        this.statusCache = await this.computeStatus();
      } catch {
        /* 读本地库失败：保留上一次的状态 */
      }
      this.emit();
    });
  }

  private async computeStatus(): Promise<SyncStatus> {
    const list = await this.game.repo.listProfiles();
    let pending = 0;
    let conflicts = 0;
    let lastSyncedAt: number | null = null;
    for (const profile of list) {
      const sync = await this.game.repo.getSync(profile.characterId);
      if (sync.conflict) conflicts += 1;
      else if (sync.dirtyRevision > sync.ackedRevision) pending += 1;
      if (sync.lastSyncedAt && (!lastSyncedAt || sync.lastSyncedAt > lastSyncedAt)) lastSyncedAt = sync.lastSyncedAt;
    }
    const account = this.account.status;
    const state: SyncState =
      account === 'revoked' ? 'revoked'
      : conflicts ? 'conflict'
      : this.lastError ? 'error'
      : this.running ? 'syncing'
      : account === 'offline' ? 'offline'
      : pending ? 'pending'
      : 'idle';
    return { state, lastSyncedAt, pending, conflicts, message: this.lastError };
  }

  /** 家长中心用：每个角色的同步情况 */
  async characters(): Promise<CharacterSyncInfo[]> {
    const list = await this.game.repo.listProfiles();
    const out: CharacterSyncInfo[] = [];
    for (const profile of list) {
      const sync = await this.game.repo.getSync(profile.characterId);
      out.push({
        characterId: profile.characterId,
        nickname: profile.nickname,
        serverRevision: sync.serverRevision,
        dirty: sync.dirtyRevision > sync.ackedRevision,
        conflict: sync.conflict,
        lastSyncedAt: sync.lastSyncedAt,
        photos: Object.keys(sync.photos).length,
      });
    }
    return out;
  }

  /** 登录之后调用：开始定时同步，监听联网 / 前后台，先和云端对一次账 */
  start(): void {
    if (this.timer !== null) return;
    this.timer = window.setInterval(() => void this.tick(), INTERVAL_MS);
    window.addEventListener('online', this.onOnline);
    window.addEventListener('offline', this.onOffline);
    window.addEventListener('pagehide', this.onPageHide);
    document.addEventListener('visibilitychange', this.onVisibility);
    this.offs.push(
      () => window.removeEventListener('online', this.onOnline),
      () => window.removeEventListener('offline', this.onOffline),
      () => window.removeEventListener('pagehide', this.onPageHide),
      () => document.removeEventListener('visibilitychange', this.onVisibility),
      this.game.subscribe(() => this.scheduleStatus()),
      this.account.subscribe(() => this.scheduleStatus()),
    );
    this.scheduleStatus();
    void this.reconcile();
  }

  stop(): void {
    if (this.timer !== null) window.clearInterval(this.timer);
    this.timer = null;
    for (const off of this.offs) off();
    this.offs = [];
    this.inFlight.clear();
    this.attempts = 0;
    this.nextAttemptAt = 0;
    this.lastError = null;
  }

  private onOnline = (): void => {
    this.attempts = 0;
    this.nextAttemptAt = 0;
    void this.reconcile();
  };

  /** 浏览器说自己断网了：立刻把账号标成离线，小标记和家长中心马上反映出来（不等下一次同步失败） */
  private onOffline = (): void => {
    this.account.noteOffline();
  };

  private onVisibility = (): void => {
    if (document.visibilityState === 'hidden') void this.flush();
    else void this.reconcile();
  };

  private onPageHide = (): void => {
    // 尽力而为：关掉浏览器时能不能传完不保证，下次打开会接着传
    void this.flush();
  };

  private tick(): void {
    if (!this.account.canSync || Date.now() < this.nextAttemptAt) return;
    void this.flush();
  }

  /** 同一时间只跑一个同步任务；期间又来了请求就在结束后再跑一次 */
  private run(job: () => Promise<void>): Promise<void> {
    if (this.running) {
      this.again = true;
      return Promise.resolve();
    }
    this.running = true;
    this.emit();
    const task = (async () => {
      do {
        this.again = false;
        await job();
      } while (this.again);
    })().catch(() => undefined);
    const done = task.then(async () => {
      this.running = false;
      this.statusCache = await this.computeStatus().catch(() => this.statusCache);
      this.emit();
    });
    // 这个 Promise 先接住异常（里面都是尽力而为的清理），调用方可以放心不带 catch
    done.catch(() => undefined);
    return done;
  }

  private backoff(): void {
    this.attempts += 1;
    const base = Math.min(MAX_BACKOFF_MS, 2000 * 2 ** (this.attempts - 1));
    this.nextAttemptAt = Date.now() + Math.round(base * (0.5 + Math.random()));
  }

  private fail(message: string): void {
    this.lastError = message;
  }

  private handleError(e: unknown): void {
    if (e instanceof ApiError) {
      if (e.isAuth) {
        // 会话没了：停止上传，等家长重新登录
        void this.account.checkSession();
        return;
      }
      if (NO_RETRY.has(e.code)) {
        this.fail(e.message);
        return;
      }
      this.backoff();
      return;
    }
    if (e instanceof NetworkError) {
      this.backoff();
      return;
    }
    this.fail('同步时出了点问题，稍后会自动再试。');
  }

  /** 和云端对账：登录后、恢复联网、回到前台时调用 */
  async reconcile(): Promise<void> {
    await this.run(async () => {
      if (!(await this.account.checkSession())) return;
      try {
        await this.doReconcile();
        this.lastError = null;
      } catch (e) {
        this.handleError(e);
      }
    });
  }

  /** 把所有有改动的角色传上去（没有改动就不发请求） */
  async flush(): Promise<void> {
    await this.run(async () => {
      if (!this.account.canSync) return;
      try {
        await this.flushDeletes();
        for (const profile of await this.game.repo.listProfiles()) {
          const sync = await this.game.repo.getSync(profile.characterId);
          if (sync.conflict || sync.dirtyRevision <= sync.ackedRevision) continue;
          await this.push(profile.characterId);
          if (!this.account.canSync) return;
        }
        if (this.attempts === 0) this.lastError = null;
      } catch (e) {
        this.handleError(e);
      }
    });
  }

  /** 家长点「立即保存」：当前角色上传并在云端留一个恢复点（即使没有改动也留） */
  async saveNow(characterId: string): Promise<boolean> {
    let ok = false;
    await this.run(async () => {
      if (!this.account.canSync) return;
      try {
        await this.push(characterId, 'manual');
        ok = this.lastError === null;
      } catch (e) {
        this.handleError(e);
      }
    });
    return ok;
  }

  private async doReconcile(): Promise<void> {
    const repo = this.game.repo;
    const remote = (await this.api.listSaves()).saves;
    const remoteById = new Map(remote.map((s) => [s.characterId, s]));
    await this.flushDeletes();
    const locals = await repo.listProfiles();
    let changed = false;
    for (const local of locals) {
      const sync = await repo.getSync(local.characterId);
      const dirty = sync.dirtyRevision > sync.ackedRevision;
      const onServer = remoteById.get(local.characterId);
      if (!onServer) {
        if (sync.serverRevision === 0) {
          await this.push(local.characterId); // 云端还没有这个角色
          continue;
        }
        // 云端没有、本地却记得它上传过：在别的设备上被删除了。干净的本地副本直接删掉，不让它复活；
        // 有未上传改动的留给家长决定
        if (dirty) await this.markConflict(local.characterId, { serverRevision: sync.serverRevision, deleted: true, savedAt: null });
        else {
          await this.removeLocal(local.characterId);
          changed = true;
        }
        continue;
      }
      if (sync.serverRevision === 0) {
        // 本地从没上传过，云端却有同一个 id：不是同一份进度，不能互相覆盖
        if (dirty) await this.markConflict(local.characterId, { serverRevision: onServer.serverRevision, deleted: false, savedAt: onServer.savedAt });
        else await this.pull(local.characterId);
        continue;
      }
      if (sync.conflict) {
        // 已经在等家长处理：云端又变了就更新一下云端版本
        if (sync.conflict.serverRevision !== onServer.serverRevision) {
          await this.markConflict(local.characterId, { serverRevision: onServer.serverRevision, deleted: false, savedAt: onServer.savedAt });
        }
        continue;
      }
      if (dirty) {
        if (sync.serverRevision === onServer.serverRevision) await this.push(local.characterId);
        else await this.markConflict(local.characterId, { serverRevision: onServer.serverRevision, deleted: false, savedAt: onServer.savedAt });
      } else if (sync.serverRevision !== onServer.serverRevision) {
        await this.pull(local.characterId); // 本地干净：采用云端最新
      }
    }
    for (const onServer of remote) {
      if (!locals.some((l) => l.characterId === onServer.characterId)) {
        await this.pull(onServer.characterId);
        changed = true;
      }
    }
    if (changed) this.game.notify();
  }

  private async removeLocal(characterId: string): Promise<void> {
    if (this.game.s?.profile.characterId === characterId) {
      await this.game.closeProfile();
      this.game.go('/');
    }
    await this.game.repo.deleteProfile(characterId);
  }

  private async markConflict(characterId: string, details: SaveConflictDetails): Promise<void> {
    await this.game.repo.updateSync(characterId, { conflict: { serverRevision: details.serverRevision, deleted: details.deleted, at: Date.now() } });
  }

  /** 把云端的存档取回来写进本地（标成干净），并补齐照片图片 */
  private async pull(characterId: string): Promise<void> {
    let dto;
    try {
      dto = await this.api.getSave(characterId);
    } catch (e) {
      if (e instanceof ApiError && e.code === 'NOT_FOUND') return;
      throw e;
    }
    const validation = validateSaveBundle(dto.bundle);
    if (!validation.ok) {
      this.fail(validation.tooNew ? '云端有更新版本的游戏存档，请先更新游戏。' : '云端的存档没有通过检查，没有采用它。');
      return;
    }
    const profile = validation.profiles[0];
    const save = profileFromBundle(profile, this.game.content);
    const photos: Record<string, { sha256: string; bytes: number }> = {};
    for (const photo of profile.album as ExportPhoto[]) {
      if (photo.pngRef) photos[photo.photoId] = { sha256: photo.pngRef.sha256, bytes: photo.pngRef.bytes };
    }
    await this.game.repo.adoptRemote(save, dto.serverRevision, photos);
    await this.hydratePhotos(characterId);
    if (this.game.s?.profile.characterId === characterId) await this.game.refresh();
  }

  /** 云端有、本地还没有 Blob 的照片图片取回来（取不到就下次再取，照片的搭配快照不受影响） */
  private async hydratePhotos(characterId: string): Promise<void> {
    const repo = this.game.repo;
    const sync = await repo.getSync(characterId);
    const save = await repo.load(characterId);
    if (!save) return;
    for (const photo of save.album) {
      const known = sync.photos[photo.photoId];
      if (!known || photo.png) continue;
      try {
        const blob = await this.api.getPhoto(characterId, known.sha256);
        await repo.setPhotoBlob(characterId, photo.photoId, blob);
      } catch {
        return;
      }
    }
  }

  /** 生成要上传的存档包：没变的照片只放引用，新照片先单独传 */
  private async buildCloudBundle(characterId: string, sync: SyncRecord): Promise<ExportBundle> {
    const save = await this.game.repo.load(characterId);
    if (!save) throw new ApiError('NOT_FOUND', 404, '本地找不到这个角色');
    const bundle = await buildExport([save], this.game.content, !hasSubtle());
    if (!hasSubtle()) return bundle;
    const photos = { ...sync.photos };
    let changed = false;
    const album = bundle.profiles[0].album;
    for (let i = 0; i < save.album.length; i++) {
      const blob = save.album[i].png;
      if (!blob) continue;
      const sha256 = await sha256Hex(blob);
      if (photos[save.album[i].photoId]?.sha256 !== sha256) {
        await this.api.putPhoto(characterId, sha256, blob);
        photos[save.album[i].photoId] = { sha256, bytes: blob.size };
        changed = true;
      }
      (album[i] as ExportPhoto).pngRef = { sha256, bytes: blob.size };
    }
    const keep = new Set(save.album.map((p) => p.photoId));
    for (const id of Object.keys(photos)) {
      if (!keep.has(id)) {
        delete photos[id];
        changed = true;
      }
    }
    if (changed) await this.game.repo.updateSync(characterId, { photos });
    return bundle;
  }

  private async push(characterId: string, reason?: 'manual' | 'overwrite'): Promise<void> {
    const repo = this.game.repo;
    const sync = await repo.getSync(characterId);
    if (sync.conflict && !reason) return;
    if (sync.dirtyRevision <= sync.ackedRevision && !reason) return; // 干净：不发空存档
    const revision = (await repo.load(characterId))?.profile.revision ?? sync.dirtyRevision;
    const bundle = await this.buildCloudBundle(characterId, sync);
    let flight = this.inFlight.get(characterId);
    if (!flight || flight.revision !== revision || reason) flight = { requestId: newRequestId(), revision };
    this.inFlight.set(characterId, flight);
    // 覆盖云端：家长明确选择了「用本地覆盖」，基线是冲突里记下的云端版本（服务端会先备份云端那份）
    const expected = reason === 'overwrite' ? (sync.conflict?.serverRevision ?? sync.serverRevision) : sync.serverRevision === 0 ? null : sync.serverRevision;
    try {
      const result = await this.api.putSave(characterId, { requestId: flight.requestId, expectedServerRevision: expected, bundle, ...(reason ? { reason } : {}) });
      this.inFlight.delete(characterId);
      await repo.updateSync(characterId, {
        serverRevision: result.serverRevision,
        ackedRevision: Math.max(sync.ackedRevision, revision),
        lastSyncedAt: Date.now(),
        conflict: null,
      });
      this.attempts = 0;
      this.nextAttemptAt = 0;
      this.lastError = null;
    } catch (e) {
      if (e instanceof ApiError && e.code === 'SAVE_CONFLICT') {
        this.inFlight.delete(characterId);
        await this.markConflict(characterId, e.details as unknown as SaveConflictDetails);
        return;
      }
      // 其它错误：保留 inFlight（网络超时后用同一个 requestId 重试），交给 handleError 决定退避还是停下来
      this.handleError(e);
    }
  }

  /** 把本地已经删掉、云端还没删的角色补删（断网时删的角色） */
  private async flushDeletes(): Promise<void> {
    const repo = this.game.repo;
    const outbox = await repo.getOutbox();
    if (!outbox.deletes.length) return;
    const remaining: PendingDelete[] = [];
    for (const pending of outbox.deletes) {
      try {
        await this.api.deleteSave(pending.characterId, { requestId: pending.requestId, expectedServerRevision: pending.expectedServerRevision });
      } catch (e) {
        if (e instanceof ApiError && e.code === 'NOT_FOUND') continue; // 云端已经没有了
        if (e instanceof ApiError && e.code === 'SAVE_CONFLICT') {
          // 删除期间云端有了新的进度：角色恢复出来，让家长重新决定
          await this.pull(pending.characterId);
          this.game.notify();
          continue;
        }
        remaining.push(pending);
      }
    }
    outbox.deletes = remaining;
    await repo.setOutbox(outbox);
  }

  /**
   * 删除角色（家长中心）。在线：先让云端删（墓碑），成功后再删本地；
   * 断网或云端删不了：本地先删并记下待办，联网后补删。返回是否已经删掉。
   */
  async deleteCharacter(characterId: string): Promise<'deleted' | 'conflict'> {
    const repo = this.game.repo;
    const sync = await repo.getSync(characterId);
    const pending: PendingDelete = { characterId, expectedServerRevision: sync.serverRevision, at: Date.now(), requestId: newRequestId() };
    if (sync.serverRevision === 0) {
      await repo.deleteProfile(characterId); // 从没上传过：只有本地
      return 'deleted';
    }
    if (!this.account.canSync) {
      await repo.deleteProfile(characterId, pending);
      return 'deleted';
    }
    try {
      await this.api.deleteSave(characterId, { requestId: pending.requestId, expectedServerRevision: sync.serverRevision });
      await repo.deleteProfile(characterId);
      return 'deleted';
    } catch (e) {
      if (e instanceof ApiError && e.code === 'SAVE_CONFLICT') return 'conflict';
      if (e instanceof NetworkError) {
        await repo.deleteProfile(characterId, pending);
        return 'deleted';
      }
      throw e;
    }
  }

  /**
   * 家长处理冲突。
   * - cloud：采用云端版本。本地这份先整体备份到本机（之后可以在家长中心恢复），再取云端；
   * - local：用本地覆盖云端（服务端先备份云端那份，再存本地这份）；
   * - deleted 的冲突（云端已删除）：cloud = 本地也删掉，local = 把本地这份重新上传（恢复角色）。
   */
  async resolveConflict(characterId: string, choice: 'cloud' | 'local'): Promise<void> {
    await this.run(async () => {
      if (!this.account.canSync) return;
      try {
        if (choice === 'local') {
          await this.push(characterId, 'overwrite');
          return;
        }
        const local = await this.game.repo.load(characterId);
        if (local) await this.game.repo.setMeta(`conflict:${characterId}`, await buildExport([local], this.game.content, true));
        const sync = await this.game.repo.getSync(characterId);
        if (sync.conflict?.deleted) {
          await this.removeLocal(characterId);
          this.game.notify();
          return;
        }
        await this.pull(characterId);
        await this.game.repo.updateSync(characterId, { conflict: null });
      } catch (e) {
        this.handleError(e);
      }
    });
  }

  /** 本机留着的冲突副本（家长选了「用云端」之后还能找回来） */
  async conflictCopy(characterId: string): Promise<ExportBundle | null> {
    return (await this.game.repo.getMeta<ExportBundle>(`conflict:${characterId}`)) ?? null;
  }

  /** 从云端的历史备份恢复（当前云端版本要先对得上；恢复前云端会自动留一份备份） */
  async restoreFromBackup(characterId: string, backupId: string): Promise<boolean> {
    let ok = false;
    await this.run(async () => {
      if (!this.account.canSync) return;
      try {
        const sync = await this.game.repo.getSync(characterId);
        const result = await this.api.restoreBackup(characterId, { backupId, requestId: newRequestId(), expectedServerRevision: sync.serverRevision });
        const validation = validateSaveBundle(result.bundle);
        if (!validation.ok) {
          this.fail('备份没有通过检查，没有恢复。');
          return;
        }
        const profile = validation.profiles[0];
        const photos: Record<string, { sha256: string; bytes: number }> = {};
        for (const photo of profile.album as ExportPhoto[]) {
          if (photo.pngRef) photos[photo.photoId] = { sha256: photo.pngRef.sha256, bytes: photo.pngRef.bytes };
        }
        await this.game.repo.adoptRemote(profileFromBundle(profile, this.game.content), result.serverRevision, photos);
        await this.hydratePhotos(characterId);
        if (this.game.s?.profile.characterId === characterId) await this.game.refresh();
        this.lastError = null;
        ok = true;
      } catch (e) {
        this.handleError(e);
      }
    });
    return ok;
  }
}
