/**
 * 账号与存档接口的客户端：同源 /api/v1，Cookie 会话，写请求带安全标记。
 *
 * - 接口地址从页面所在的部署根目录解析（站点根目录或 /xiaowang/ 都一样），不写死域名；
 * - 服务端返回的错误统一成 ApiError（带稳定的错误码）；连不上服务器是 NetworkError；
 * - 不在 localStorage 里存任何密码或 token：会话只在 HttpOnly Cookie 里。
 */
import {
  API_ROOT,
  CSRF_HEADER,
  CSRF_VALUE,
  type ApiErrorBody,
  type ApiErrorCode,
  type BackupListDto,
  type DeleteSaveRequest,
  type DeleteSaveResult,
  type LoginRequest,
  type LoginResult,
  type PhotoUploadResult,
  type PutSaveRequest,
  type PutSaveResult,
  type RegisterRequest,
  type RestoreRequest,
  type RestoreResult,
  type SaveDto,
  type SaveListDto,
  type SessionDto,
  type SessionStateDto,
  type TakeoverRequest,
} from '../../../shared/protocol';

export class ApiError extends Error {
  readonly code: ApiErrorCode;
  readonly status: number;
  readonly details: Record<string, unknown> | undefined;

  constructor(code: ApiErrorCode, status: number, message: string, details?: Record<string, unknown>) {
    super(message);
    this.name = 'ApiError';
    this.code = code;
    this.status = status;
    this.details = details;
  }

  /** 会话没了：没登录、过期，或者被别的设备接管 */
  get isAuth(): boolean {
    return this.code === 'AUTH_REQUIRED' || this.code === 'SESSION_REVOKED';
  }
}

/** 连不上服务器（断网、服务器没开、超时） */
export class NetworkError extends Error {
  constructor(message = '连不上存档服务器') {
    super(message);
    this.name = 'NetworkError';
  }
}

export interface ApiOptions {
  /** 普通请求的超时（毫秒） */
  timeoutMs?: number;
  /** 上传 / 下载存档和照片的超时（毫秒） */
  largeTimeoutMs?: number;
  fetchImpl?: typeof fetch;
}

export class ApiClient {
  /** 以 / 结尾的绝对地址 */
  readonly root: string;
  private readonly timeoutMs: number;
  private readonly largeTimeoutMs: number;
  private readonly fetchImpl: typeof fetch;

  constructor(base: string, options: ApiOptions = {}) {
    this.root = new URL(API_ROOT, base).href;
    this.timeoutMs = options.timeoutMs ?? 15_000;
    this.largeTimeoutMs = options.largeTimeoutMs ?? 60_000;
    this.fetchImpl = options.fetchImpl ?? ((...args) => fetch(...args));
  }

  private async request<T>(method: 'GET' | 'POST' | 'PUT' | 'DELETE', path: string, body?: unknown, large = false): Promise<T> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), large ? this.largeTimeoutMs : this.timeoutMs);
    let response: Response;
    try {
      response = await this.fetchImpl(new URL(path, this.root).href, {
        method,
        credentials: 'same-origin',
        headers: body === undefined ? { [CSRF_HEADER]: CSRF_VALUE } : { [CSRF_HEADER]: CSRF_VALUE, 'content-type': 'application/json' },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: controller.signal,
        cache: 'no-store',
      });
    } catch {
      throw new NetworkError();
    } finally {
      clearTimeout(timer);
    }
    if (response.status === 204) return undefined as T;
    const text = await response.text().catch(() => '');
    if (!response.ok) {
      let parsed: ApiErrorBody | undefined;
      try {
        parsed = JSON.parse(text) as ApiErrorBody;
      } catch {
        parsed = undefined;
      }
      throw new ApiError(parsed?.error?.code ?? 'TEMPORARY_UNAVAILABLE', response.status, parsed?.error?.message ?? `服务器返回了 ${response.status}`, parsed?.error?.details);
    }
    return (text ? JSON.parse(text) : undefined) as T;
  }

  register(body: RegisterRequest): Promise<{ session: SessionDto }> {
    return this.request('POST', 'auth/register', body);
  }

  login(body: LoginRequest): Promise<LoginResult> {
    return this.request('POST', 'auth/login', body);
  }

  takeover(body: TakeoverRequest): Promise<LoginResult> {
    return this.request('POST', 'auth/takeover', body);
  }

  session(): Promise<SessionStateDto> {
    return this.request('GET', 'auth/session');
  }

  logout(): Promise<void> {
    return this.request('POST', 'auth/logout', {});
  }

  listSaves(): Promise<SaveListDto> {
    return this.request('GET', 'saves');
  }

  getSave(characterId: string): Promise<SaveDto> {
    return this.request('GET', `saves/${encodeURIComponent(characterId)}`, undefined, true);
  }

  putSave(characterId: string, body: PutSaveRequest): Promise<PutSaveResult> {
    return this.request('PUT', `saves/${encodeURIComponent(characterId)}`, body, true);
  }

  deleteSave(characterId: string, body: DeleteSaveRequest): Promise<DeleteSaveResult> {
    return this.request('DELETE', `saves/${encodeURIComponent(characterId)}`, body);
  }

  listBackups(characterId: string): Promise<BackupListDto> {
    return this.request('GET', `saves/${encodeURIComponent(characterId)}/backups`);
  }

  restoreBackup(characterId: string, body: RestoreRequest): Promise<RestoreResult> {
    return this.request('POST', `saves/${encodeURIComponent(characterId)}/restore`, body, true);
  }

  /** 上传一张照片的 PNG（按内容哈希去重：同一张图传多少次都只存一份） */
  async putPhoto(characterId: string, sha256: string, blob: Blob): Promise<PhotoUploadResult> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.largeTimeoutMs);
    let response: Response;
    try {
      response = await this.fetchImpl(new URL(`saves/${encodeURIComponent(characterId)}/photos/${sha256}`, this.root).href, {
        method: 'PUT',
        credentials: 'same-origin',
        headers: { [CSRF_HEADER]: CSRF_VALUE, 'content-type': 'image/png' },
        body: blob,
        signal: controller.signal,
      });
    } catch {
      throw new NetworkError();
    } finally {
      clearTimeout(timer);
    }
    if (!response.ok) {
      const text = await response.text().catch(() => '');
      let parsed: ApiErrorBody | undefined;
      try {
        parsed = JSON.parse(text) as ApiErrorBody;
      } catch {
        parsed = undefined;
      }
      throw new ApiError(parsed?.error?.code ?? 'TEMPORARY_UNAVAILABLE', response.status, parsed?.error?.message ?? `服务器返回了 ${response.status}`, parsed?.error?.details);
    }
    return (await response.json()) as PhotoUploadResult;
  }

  async getPhoto(characterId: string, sha256: string): Promise<Blob> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.largeTimeoutMs);
    let response: Response;
    try {
      response = await this.fetchImpl(new URL(`saves/${encodeURIComponent(characterId)}/photos/${sha256}`, this.root).href, {
        credentials: 'same-origin',
        signal: controller.signal,
        cache: 'no-store',
      });
    } catch {
      throw new NetworkError();
    } finally {
      clearTimeout(timer);
    }
    if (!response.ok) throw new ApiError('NOT_FOUND', response.status, '照片图片取不回来');
    return response.blob();
  }
}
