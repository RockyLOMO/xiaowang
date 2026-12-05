/**
 * 云存档：角色列表、读取、上传（CAS + requestId 幂等）、删除（墓碑）、历史备份与恢复、照片图片。
 *
 * - 服务端是正式进度的来源。客户端每次上传完整的角色快照，带上它认为的云端版本（expectedServerRevision），
 *   不一致就返回 409 SAVE_CONFLICT 和云端版本，由家长决定，绝不按时间「最后写入获胜」；
 * - 照片的 PNG 单独按内容哈希（sha256）存一份，存档里只记引用（pngRef）：没变的图片不会每次保存都重传；
 * - 账号标识只从会话里取，所有查询都带 user_id；任何角色读写都按 user_id + character_id；
 * - 每个写操作在同一个事务里：再次确认会话代际 → 幂等检查 → 版本比较 → 写入 → 照片引用 → 清理。
 */
import { createHash, randomBytes } from 'node:crypto';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { inspectPng } from '../../shared/png.ts';
import {
  type BackupDto,
  type BackupListDto,
  type DeleteSaveResult,
  type ProfileSummary,
  type PutSaveResult,
  type RestoreResult,
  type SaveDto,
  type SaveListDto,
  type SaveSummaryDto,
} from '../../shared/protocol.ts';
import {
  MAX_PHOTO_BYTES,
  MAX_SAVE_BYTES,
  photoRefsOf,
  validateSaveBundle,
  type PhotoRef,
} from '../../shared/save-schema.ts';
import type { Auth, Session } from './auth.ts';
import type { ServerConfig } from './config.ts';
import type { Db } from './db.ts';
import { AppError, notFound } from './errors.ts';

const ID_SCHEMA = { type: 'string', pattern: '^[A-Za-z0-9_-]{1,64}$' } as const;
const SHA_SCHEMA = { type: 'string', pattern: '^[a-f0-9]{64}$' } as const;
const REQUEST_ID_SCHEMA = { type: 'string', pattern: '^[A-Za-z0-9_-]{8,80}$' } as const;
const REQUEST_TTL_MS = 24 * 3600_000;
const DAILY_BACKUP_MS = 24 * 3600_000;
const MAX_PHOTO_SIDE = 4096;

interface SaveRow {
  server_revision: number;
  save_json: string | null;
  summary_json: string;
  size_bytes: number;
  schema_version: number;
  content_version: string;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
}

interface BackupRow {
  id: string;
  server_revision: number;
  reason: string;
  save_json: string;
  size_bytes: number;
  created_at: string;
}

const sha256 = (data: string | Buffer): string => createHash('sha256').update(data).digest('hex');
const nowIso = (): string => new Date().toISOString();

function summarize(profile: Record<string, any>): ProfileSummary {
  return {
    characterId: String(profile.profile.characterId),
    nickname: String(profile.profile.nickname),
    appearance: profile.profile.appearance,
    outfit: profile.profile.outfit,
    createdAt: Number(profile.profile.createdAt),
    updatedAt: Number(profile.profile.updatedAt),
    lastScene: String(profile.profile.lastScene),
    coins: Number(profile.inventory.coins),
  };
}

export class SaveStore {
  private readonly db: Db;
  private readonly config: ServerConfig;

  constructor(db: Db, config: ServerConfig) {
    this.db = db;
    this.config = config;
  }

  list(userId: string): SaveListDto {
    const rows = this.db.raw
      .prepare('SELECT server_revision, summary_json, updated_at FROM saves WHERE user_id = ? AND deleted_at IS NULL ORDER BY updated_at DESC')
      .all(userId) as Array<{ server_revision: number; summary_json: string; updated_at: string }>;
    const saves: SaveSummaryDto[] = rows.map((row) => ({ ...(JSON.parse(row.summary_json) as ProfileSummary), serverRevision: row.server_revision, savedAt: row.updated_at }));
    return { saves };
  }

  get(userId: string, characterId: string): SaveDto {
    const row = this.row(userId, characterId);
    if (!row || row.deleted_at || !row.save_json) throw notFound('云端没有这个角色');
    return { serverRevision: row.server_revision, savedAt: row.updated_at, bundle: JSON.parse(row.save_json) };
  }

  private row(userId: string, characterId: string): SaveRow | undefined {
    return this.db.raw
      .prepare('SELECT server_revision, save_json, summary_json, size_bytes, schema_version, content_version, created_at, updated_at, deleted_at FROM saves WHERE user_id = ? AND character_id = ?')
      .get(userId, characterId) as SaveRow | undefined;
  }

  /** 写入前检查：只能有一个角色、id 和地址一致、照片引用 / 内嵌图片都合法 */
  private prepare(bundle: unknown, characterId: string): { profile: Record<string, any>; json: string; refs: PhotoRef[]; schemaVersion: number; contentVersion: string } {
    const result = validateSaveBundle(bundle);
    if (!result.ok) {
      throw new AppError(result.tooNew ? 'SAVE_TOO_NEW' : 'INVALID_SAVE', 422, result.errors[0] ?? '存档内容不正确', { errors: result.errors.slice(0, 10) });
    }
    if (result.profiles.length !== 1) throw new AppError('INVALID_SAVE', 422, '一次只能保存一个角色');
    const profile = result.profiles[0];
    if (String((profile.profile as Record<string, unknown>).characterId) !== characterId) throw new AppError('INVALID_SAVE', 422, '存档里的角色 id 和地址不一致');
    const json = JSON.stringify(bundle);
    if (Buffer.byteLength(json, 'utf8') > MAX_SAVE_BYTES) throw new AppError('SAVE_TOO_LARGE', 413, '存档太大，超出了服务器允许的大小');
    const refs: PhotoRef[] = [];
    for (const photo of profile.album as Array<Record<string, unknown>>) {
      if (typeof photo.pngDataUrl !== 'string') continue;
      const bytes = Buffer.from(photo.pngDataUrl.slice(photo.pngDataUrl.indexOf(',') + 1), 'base64');
      const info = inspectPng(bytes);
      if (!info || info.width > MAX_PHOTO_SIDE || info.height > MAX_PHOTO_SIDE) {
        throw new AppError('INVALID_SAVE', 422, `照片 ${String(photo.photoId).slice(0, 12)} 的图片不是有效的 PNG`);
      }
    }
    for (const ref of photoRefsOf(profile)) {
      if (!refs.some((r) => r.sha256 === ref.sha256)) refs.push(ref);
    }
    const app = (bundle as { app?: { schemaVersion?: number; contentVersion?: string } }).app;
    return { profile, json, refs, schemaVersion: app?.schemaVersion ?? 1, contentVersion: app?.contentVersion ?? '' };
  }

  /** 幂等：同一个 requestId 重试时直接返回上次的结果；带了不同的内容就拒绝 */
  private replay(session: Session, characterId: string, requestId: string, payloadHash: string): number | null {
    const prev = this.db.raw
      .prepare('SELECT payload_hash, result_revision FROM save_requests WHERE user_id = ? AND character_id = ? AND request_id = ?')
      .get(session.userId, characterId, requestId) as { payload_hash: string; result_revision: number } | undefined;
    if (!prev) return null;
    if (prev.payload_hash !== payloadHash) throw new AppError('REQUEST_ID_REUSED', 409, '这个请求编号已经用过，而且内容不一样');
    return prev.result_revision;
  }

  private remember(session: Session, characterId: string, requestId: string, payloadHash: string, revision: number, now: string): void {
    this.db.raw
      .prepare(
        `INSERT INTO save_requests (user_id, character_id, request_id, generation, payload_hash, result_revision, created_at, expires_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(session.userId, characterId, requestId, session.generation, payloadHash, revision, now, new Date(Date.now() + REQUEST_TTL_MS).toISOString());
    this.db.raw.prepare('DELETE FROM save_requests WHERE expires_at <= ?').run(now);
  }

  /** 把当前（或指定的）存档存成一份历史备份，返回备份 id */
  private backup(userId: string, characterId: string, row: { server_revision: number; save_json: string }, reason: BackupDto['reason'], now: string): string {
    const id = `b_${randomBytes(12).toString('hex')}`;
    this.db.raw
      .prepare('INSERT INTO save_backups (id, user_id, character_id, server_revision, reason, save_json, size_bytes, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
      .run(id, userId, characterId, row.server_revision, reason, row.save_json, Buffer.byteLength(row.save_json, 'utf8'), now);
    const refs = photoRefsOf(JSON.parse(row.save_json).profiles[0]);
    const insert = this.db.raw.prepare('INSERT OR IGNORE INTO photo_refs (user_id, character_id, sha256, ref_kind, ref_id) VALUES (?, ?, ?, ?, ?)');
    for (const ref of refs) insert.run(userId, characterId, ref.sha256, 'backup', id);
    return id;
  }

  /** 当前存档引用的图片换成这一组；引用不到的图片说明还没上传，整次保存拒绝（不会丢照片） */
  private setCurrentRefs(userId: string, characterId: string, refs: PhotoRef[]): void {
    this.db.raw.prepare("DELETE FROM photo_refs WHERE user_id = ? AND character_id = ? AND ref_kind = 'current'").run(userId, characterId);
    const insert = this.db.raw.prepare('INSERT OR IGNORE INTO photo_refs (user_id, character_id, sha256, ref_kind, ref_id) VALUES (?, ?, ?, ?, ?)');
    const exists = this.db.raw.prepare('SELECT 1 AS ok FROM photos WHERE user_id = ? AND character_id = ? AND sha256 = ?');
    for (const ref of refs) {
      if (!exists.get(userId, characterId, ref.sha256)) {
        throw new AppError('INVALID_SAVE', 422, '有照片的图片还没有上传到服务器，这次没有保存', { missingPhotos: refs.length });
      }
      insert.run(userId, characterId, ref.sha256, 'current', '');
    }
  }

  /** 没有任何存档或备份引用的图片删掉；只保留最近 backupKeep 份备份 */
  private collect(userId: string, characterId: string): void {
    const stale = this.db.raw
      .prepare('SELECT id FROM save_backups WHERE user_id = ? AND character_id = ? ORDER BY created_at DESC, rowid DESC LIMIT -1 OFFSET ?')
      .all(userId, characterId, this.config.backupKeep) as Array<{ id: string }>;
    for (const row of stale) {
      this.db.raw.prepare("DELETE FROM photo_refs WHERE user_id = ? AND character_id = ? AND ref_kind = 'backup' AND ref_id = ?").run(userId, characterId, row.id);
      this.db.raw.prepare('DELETE FROM save_backups WHERE id = ?').run(row.id);
    }
    this.db.raw
      .prepare(
        `DELETE FROM photos WHERE user_id = ? AND character_id = ?
         AND sha256 NOT IN (SELECT sha256 FROM photo_refs WHERE user_id = ? AND character_id = ?)`,
      )
      .run(userId, characterId, userId, characterId);
  }

  private conflict(row: SaveRow | undefined): AppError {
    return new AppError('SAVE_CONFLICT', 409, row?.deleted_at ? '这个角色已经在云端被删除了' : '云端有更新的进度，这次没有保存', {
      serverRevision: row?.server_revision ?? 0,
      deleted: !!row?.deleted_at,
      savedAt: row?.updated_at ?? null,
    });
  }

  put(
    auth: Auth,
    session: Session,
    characterId: string,
    body: { requestId: string; expectedServerRevision: number | null; bundle: unknown; reason?: 'manual' | 'overwrite' },
  ): PutSaveResult {
    const prepared = this.prepare(body.bundle, characterId);
    const payloadHash = sha256(prepared.json);
    return this.db.tx(() => {
      // 代际校验优先于幂等重放：被接管后，旧设备即使重试同一个请求也会被拒绝
      auth.assertCurrent(session);
      const now = nowIso();
      const replayed = this.replay(session, characterId, body.requestId, payloadHash);
      if (replayed !== null) return { serverRevision: replayed, savedAt: this.row(session.userId, characterId)?.updated_at ?? now, created: false };

      const row = this.row(session.userId, characterId);
      if (!row) {
        if (body.expectedServerRevision !== null && body.expectedServerRevision !== 0) throw this.conflict(row);
        const count = (this.db.raw.prepare('SELECT COUNT(*) AS n FROM saves WHERE user_id = ? AND deleted_at IS NULL').get(session.userId) as { n: number }).n;
        if (count >= this.config.maxCharacters) throw new AppError('SAVE_LIMIT', 409, `一个账号最多 ${this.config.maxCharacters} 个角色`);
        this.db.raw
          .prepare(
            `INSERT INTO saves (user_id, character_id, server_revision, schema_version, content_version, save_json, summary_json, size_bytes, created_at, updated_at)
             VALUES (?, ?, 1, ?, ?, ?, ?, ?, ?, ?)`,
          )
          .run(session.userId, characterId, prepared.schemaVersion, prepared.contentVersion, prepared.json, JSON.stringify(summarize(prepared.profile)), Buffer.byteLength(prepared.json, 'utf8'), now, now);
        this.setCurrentRefs(session.userId, characterId, prepared.refs);
        this.remember(session, characterId, body.requestId, payloadHash, 1, now);
        return { serverRevision: 1, savedAt: now, created: true };
      }

      // 墓碑（已删除）：只有家长明确知道墓碑版本并选择恢复时才允许重新写入；旧缓存不能让它复活
      if (row.deleted_at) {
        if (body.expectedServerRevision !== row.server_revision) throw this.conflict(row);
      } else if (body.expectedServerRevision !== row.server_revision) {
        throw this.conflict(row);
      }
      if (row.save_json) {
        const lastDaily = this.db.raw
          .prepare("SELECT created_at FROM save_backups WHERE user_id = ? AND character_id = ? AND reason = 'daily' ORDER BY created_at DESC LIMIT 1")
          .get(session.userId, characterId) as { created_at: string } | undefined;
        const dailyDue = !lastDaily || Date.now() - new Date(lastDaily.created_at).getTime() >= DAILY_BACKUP_MS;
        const reason = body.reason === 'manual' || body.reason === 'overwrite' ? body.reason : dailyDue ? 'daily' : null;
        if (reason) this.backup(session.userId, characterId, { server_revision: row.server_revision, save_json: row.save_json }, reason, now);
      }
      const revision = row.server_revision + 1;
      this.db.raw
        .prepare(
          `UPDATE saves SET server_revision = ?, schema_version = ?, content_version = ?, save_json = ?, summary_json = ?, size_bytes = ?, updated_at = ?, deleted_at = NULL
           WHERE user_id = ? AND character_id = ?`,
        )
        .run(revision, prepared.schemaVersion, prepared.contentVersion, prepared.json, JSON.stringify(summarize(prepared.profile)), Buffer.byteLength(prepared.json, 'utf8'), now, session.userId, characterId);
      this.setCurrentRefs(session.userId, characterId, prepared.refs);
      this.collect(session.userId, characterId);
      this.remember(session, characterId, body.requestId, payloadHash, revision, now);
      return { serverRevision: revision, savedAt: now, created: false };
    });
  }

  delete(auth: Auth, session: Session, characterId: string, body: { requestId: string; expectedServerRevision: number }): DeleteSaveResult {
    const payloadHash = sha256(`delete:${body.expectedServerRevision}`);
    return this.db.tx(() => {
      auth.assertCurrent(session);
      const now = nowIso();
      const replayed = this.replay(session, characterId, body.requestId, payloadHash);
      if (replayed !== null) return { serverRevision: replayed, deleted: true as const };
      const row = this.row(session.userId, characterId);
      if (!row) throw notFound('云端没有这个角色');
      if (row.deleted_at) {
        // 已经是墓碑：再删一次只需要推进版本
        if (body.expectedServerRevision !== row.server_revision) throw this.conflict(row);
      } else if (body.expectedServerRevision !== row.server_revision) {
        throw this.conflict(row);
      }
      if (row.save_json) this.backup(session.userId, characterId, { server_revision: row.server_revision, save_json: row.save_json }, 'delete', now);
      const revision = row.server_revision + 1;
      this.db.raw
        .prepare("UPDATE saves SET server_revision = ?, save_json = NULL, size_bytes = 0, updated_at = ?, deleted_at = ? WHERE user_id = ? AND character_id = ?")
        .run(revision, now, now, session.userId, characterId);
      this.db.raw.prepare("DELETE FROM photo_refs WHERE user_id = ? AND character_id = ? AND ref_kind = 'current'").run(session.userId, characterId);
      this.collect(session.userId, characterId);
      this.remember(session, characterId, body.requestId, payloadHash, revision, now);
      return { serverRevision: revision, deleted: true as const };
    });
  }

  backups(userId: string, characterId: string): BackupListDto {
    const rows = this.db.raw
      .prepare('SELECT id, server_revision, reason, size_bytes, created_at FROM save_backups WHERE user_id = ? AND character_id = ? ORDER BY created_at DESC, rowid DESC')
      .all(userId, characterId) as unknown as BackupRow[];
    const backups: BackupDto[] = rows.map((row) => ({
      id: row.id,
      serverRevision: row.server_revision,
      createdAt: row.created_at,
      reason: row.reason as BackupDto['reason'],
      sizeBytes: row.size_bytes,
    }));
    return { backups };
  }

  restore(auth: Auth, session: Session, characterId: string, body: { backupId: string; requestId: string; expectedServerRevision: number }): RestoreResult {
    const payloadHash = sha256(`restore:${body.backupId}`);
    return this.db.tx(() => {
      auth.assertCurrent(session);
      const now = nowIso();
      const replayed = this.replay(session, characterId, body.requestId, payloadHash);
      const backup = this.db.raw
        .prepare('SELECT id, server_revision, reason, save_json, size_bytes, created_at FROM save_backups WHERE id = ? AND user_id = ? AND character_id = ?')
        .get(body.backupId, session.userId, characterId) as BackupRow | undefined;
      if (!backup) throw notFound('找不到这份备份');
      if (replayed !== null) return { serverRevision: replayed, savedAt: now, bundle: JSON.parse(backup.save_json) };

      const prepared = this.prepare(JSON.parse(backup.save_json), characterId);
      const row = this.row(session.userId, characterId);
      if (!row) {
        if (body.expectedServerRevision !== 0 && body.expectedServerRevision !== null) throw this.conflict(row);
      } else if (body.expectedServerRevision !== row.server_revision) {
        throw this.conflict(row);
      }
      if (row?.save_json) this.backup(session.userId, characterId, { server_revision: row.server_revision, save_json: row.save_json }, 'restore', now);
      const revision = (row?.server_revision ?? 0) + 1;
      this.db.raw
        .prepare(
          `INSERT INTO saves (user_id, character_id, server_revision, schema_version, content_version, save_json, summary_json, size_bytes, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(user_id, character_id) DO UPDATE SET server_revision = excluded.server_revision, schema_version = excluded.schema_version,
             content_version = excluded.content_version, save_json = excluded.save_json, summary_json = excluded.summary_json,
             size_bytes = excluded.size_bytes, updated_at = excluded.updated_at, deleted_at = NULL`,
        )
        .run(session.userId, characterId, revision, prepared.schemaVersion, prepared.contentVersion, prepared.json, JSON.stringify(summarize(prepared.profile)), Buffer.byteLength(prepared.json, 'utf8'), row?.created_at ?? now, now);
      this.setCurrentRefs(session.userId, characterId, prepared.refs);
      this.collect(session.userId, characterId);
      this.remember(session, characterId, body.requestId, payloadHash, revision, now);
      return { serverRevision: revision, savedAt: now, bundle: JSON.parse(prepared.json) };
    });
  }

  putPhoto(auth: Auth, session: Session, characterId: string, hash: string, data: Buffer): { sha256: string; bytes: number; created: boolean } {
    if (sha256(data) !== hash) throw new AppError('INVALID_PHOTO', 400, '图片内容和它的哈希对不上');
    if (data.length > MAX_PHOTO_BYTES) throw new AppError('SAVE_TOO_LARGE', 413, '照片太大');
    const info = inspectPng(data);
    if (!info || info.width > MAX_PHOTO_SIDE || info.height > MAX_PHOTO_SIDE) throw new AppError('INVALID_PHOTO', 400, '这不是有效的 PNG 图片（或尺寸太大）');
    const created = this.db.tx(() => {
      auth.assertCurrent(session);
      const result = this.db.raw
        .prepare('INSERT OR IGNORE INTO photos (user_id, character_id, sha256, bytes, data, created_at) VALUES (?, ?, ?, ?, ?, ?)')
        .run(session.userId, characterId, hash, data.length, data, nowIso());
      return Number(result.changes) === 1;
    });
    return { sha256: hash, bytes: data.length, created };
  }

  getPhoto(userId: string, characterId: string, hash: string): Buffer {
    const row = this.db.raw.prepare('SELECT data FROM photos WHERE user_id = ? AND character_id = ? AND sha256 = ?').get(userId, characterId, hash) as { data: Uint8Array } | undefined;
    if (!row) throw notFound('找不到这张照片的图片');
    return Buffer.from(row.data);
  }
}

const params = (extra: Record<string, unknown> = {}) => ({ type: 'object', additionalProperties: false, required: Object.keys(extra), properties: extra }) as const;

type PutBody = { requestId: string; expectedServerRevision: number | null; bundle: unknown; reason?: 'manual' | 'overwrite' };
type DeleteBody = { requestId: string; expectedServerRevision: number };
type RestoreBody = { backupId: string; requestId: string; expectedServerRevision: number };

/** 存档接口。全部要求已有有效会话，账号只从会话里取。 */
export function saveRoutes(app: FastifyInstance, auth: Auth, store: SaveStore): void {
  type Req = FastifyRequest;
  const withSession = <T>(handler: (session: Session, request: Req) => T) => async (request: Req): Promise<T> => handler(auth.require(request), request);
  const paramsOf = (request: Req): { characterId: string; sha256: string } => request.params as { characterId: string; sha256: string };

  app.get('/saves', withSession((session) => store.list(session.userId)));

  app.get('/saves/:characterId', { schema: { params: params({ characterId: ID_SCHEMA }) } }, withSession((session, request) => store.get(session.userId, paramsOf(request).characterId)));

  app.put<{ Body: { requestId: string; expectedServerRevision: number | null; bundle: unknown; reason?: 'manual' | 'overwrite' } }>(
    '/saves/:characterId',
    {
      bodyLimit: MAX_SAVE_BYTES + 1024 * 1024,
      schema: {
        params: params({ characterId: ID_SCHEMA }),
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['requestId', 'bundle'],
          properties: {
            requestId: REQUEST_ID_SCHEMA,
            expectedServerRevision: { type: ['integer', 'null'], minimum: 0, maximum: 1_000_000_000 },
            bundle: { type: 'object' },
            reason: { type: 'string', enum: ['manual', 'overwrite'] },
          },
        },
      },
    },
    withSession((session, request) => store.put(auth, session, paramsOf(request).characterId, request.body as PutBody)),
  );

  app.delete<{ Body: { requestId: string; expectedServerRevision: number } }>(
    '/saves/:characterId',
    {
      schema: {
        params: params({ characterId: ID_SCHEMA }),
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['requestId', 'expectedServerRevision'],
          properties: { requestId: REQUEST_ID_SCHEMA, expectedServerRevision: { type: 'integer', minimum: 0, maximum: 1_000_000_000 } },
        },
      },
    },
    withSession((session, request) => store.delete(auth, session, paramsOf(request).characterId, request.body as DeleteBody)),
  );

  app.get('/saves/:characterId/backups', { schema: { params: params({ characterId: ID_SCHEMA }) } }, withSession((session, request) => store.backups(session.userId, paramsOf(request).characterId)));

  app.post<{ Body: { backupId: string; requestId: string; expectedServerRevision: number } }>(
    '/saves/:characterId/restore',
    {
      schema: {
        params: params({ characterId: ID_SCHEMA }),
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['backupId', 'requestId', 'expectedServerRevision'],
          properties: { backupId: { type: 'string', maxLength: 64 }, requestId: REQUEST_ID_SCHEMA, expectedServerRevision: { type: 'integer', minimum: 0, maximum: 1_000_000_000 } },
        },
      },
    },
    withSession((session, request) => store.restore(auth, session, paramsOf(request).characterId, request.body as RestoreBody)),
  );

  app.put('/saves/:characterId/photos/:sha256', { bodyLimit: MAX_PHOTO_BYTES + 64 * 1024, schema: { params: params({ characterId: ID_SCHEMA, sha256: SHA_SCHEMA }) } }, async (request, reply) => {
    const session = auth.require(request);
    const { characterId, sha256 } = request.params as { characterId: string; sha256: string };
    const result = store.putPhoto(auth, session, characterId, sha256, request.body as Buffer);
    // 第一次存是 201；同一张图再传一次是 200（已经有一份了）
    return reply.status(result.created ? 201 : 200).send({ sha256: result.sha256, bytes: result.bytes });
  });

  app.get('/saves/:characterId/photos/:sha256', { schema: { params: params({ characterId: ID_SCHEMA, sha256: SHA_SCHEMA }) } }, async (request, reply) => {
    const session = auth.require(request);
    const { characterId, sha256 } = request.params as { characterId: string; sha256: string };
    const data = store.getPhoto(session.userId, characterId, sha256);
    return reply.type('image/png').header('content-length', String(data.length)).send(data);
  });
}
