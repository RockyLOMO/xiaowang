/**
 * 账号与存档接口（/api/v1）的线上协议：请求、响应和错误码。
 * 游戏端（game/src/auth、game/src/storage/remote.ts）和服务端（server/src）共用这一份类型。
 * 这里只有类型和常量，没有逻辑。
 */

/** 相对部署根目录的接口路径：页面在 / 或 /xiaowang/ 下都解析成同源的 <base>api/v1/ */
export const API_ROOT = 'api/v1/';
/** 所有会改动状态的请求都要带这个头（跨站表单和图片标签都带不了自定义头） */
export const CSRF_HEADER = 'x-dreamtown-request';
export const CSRF_VALUE = '1';
/** 会话 Cookie 的名字 */
export const SESSION_COOKIE = 'dt_session';

export type ApiErrorCode =
  | 'AUTH_REQUIRED'        // 没有登录，或会话已过期
  | 'SESSION_REVOKED'      // 会话被另一台设备接管，或被注销 / 重置密码吊销
  | 'INVALID_CREDENTIALS'  // 用户名或密码不对（不区分账号是否存在）
  | 'USERNAME_TAKEN'
  | 'REGISTRATION_CLOSED'  // 没有配置邀请码，也没有开放注册
  | 'INVITE_REQUIRED'
  | 'INVALID_INVITE'
  | 'RATE_LIMITED'
  | 'CSRF_FAILED'
  | 'TAKEOVER_INVALID'     // 接管确认已过期、已用过或不存在
  | 'FORBIDDEN'
  | 'NOT_FOUND'
  | 'VALIDATION_FAILED'
  | 'INVALID_SAVE'
  | 'SAVE_TOO_NEW'         // 存档来自更新的版本，不能悄悄截断
  | 'SAVE_TOO_LARGE'
  | 'SAVE_CONFLICT'        // 版本不一致（CAS 失败）
  | 'SAVE_LIMIT'           // 角色数达到上限
  | 'REQUEST_ID_REUSED'    // 同一个 requestId 带了不同的内容
  | 'INVALID_PHOTO'
  | 'TEMPORARY_UNAVAILABLE';

export interface ApiErrorBody {
  error: {
    code: ApiErrorCode;
    message: string;
    details?: Record<string, unknown>;
  };
}

export interface UserDto {
  id: string;
  username: string;
  createdAt: string;
}

export interface SessionDto {
  user: UserDto;
  expiresAt: string;
  remember: boolean;
}

/** GET /auth/session 的结果：没有登录时 session 为 null（200）；revoked = 曾经登录过，但会话已被接管 / 吊销 */
export interface SessionStateDto {
  session: SessionDto | null;
  revoked: boolean;
}

export interface RegisterRequest {
  username: string;
  password: string;
  inviteCode?: string;
}

export interface LoginRequest {
  username: string;
  password: string;
  remember?: boolean;
}

export type LoginResult =
  | { status: 'ok'; session: SessionDto }
  | { status: 'takeover_required'; takeoverToken: string; otherDeviceLastSeenAt: string | null };

export interface TakeoverRequest {
  takeoverToken: string;
  remember?: boolean;
}

export interface SaveSummaryDto {
  characterId: string;
  nickname: string;
  appearance: { skin: string; eyes: string };
  outfit: Record<string, string>;
  createdAt: number;
  updatedAt: number;
  lastScene: string;
  coins: number;
  /** 服务端版本：只有成功存档才会增长 */
  serverRevision: number;
  savedAt: string;
}

export interface SaveListDto {
  saves: SaveSummaryDto[];
}

/** 存档包里一个角色的摘要（服务端从存档里读出来，不另外存业务表） */
export interface ProfileSummary {
  characterId: string;
  nickname: string;
  appearance: { skin: string; eyes: string };
  outfit: Record<string, string>;
  createdAt: number;
  updatedAt: number;
  lastScene: string;
  coins: number;
}

export interface SaveDto {
  serverRevision: number;
  savedAt: string;
  /** 一个角色的存档包（shared/save-schema.ts 的格式） */
  bundle: unknown;
}

export interface PutSaveRequest {
  /** 幂等键：网络超时后重试要用同一个值 */
  requestId: string;
  /** 客户端认为的云端版本；null = 这个角色还没上传过 */
  expectedServerRevision: number | null;
  bundle: unknown;
  /** manual：家长手动保存并留恢复点；overwrite：家长明确选择用本地覆盖云端（服务端先备份云端版本） */
  reason?: 'manual' | 'overwrite';
}

export interface PutSaveResult {
  serverRevision: number;
  savedAt: string;
  created: boolean;
}

export interface DeleteSaveRequest {
  requestId: string;
  expectedServerRevision: number;
}

export interface DeleteSaveResult {
  serverRevision: number;
  deleted: true;
}

export interface SaveConflictDetails {
  serverRevision: number;
  deleted: boolean;
  savedAt: string | null;
}

export interface BackupDto {
  id: string;
  serverRevision: number;
  createdAt: string;
  reason: 'manual' | 'overwrite' | 'restore' | 'delete' | 'daily';
  sizeBytes: number;
}

export interface BackupListDto {
  backups: BackupDto[];
}

export interface RestoreRequest {
  backupId: string;
  requestId: string;
  expectedServerRevision: number;
}

export interface RestoreResult {
  serverRevision: number;
  savedAt: string;
  bundle: unknown;
}

export interface PhotoUploadResult {
  sha256: string;
  bytes: number;
}
