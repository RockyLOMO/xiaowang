/**
 * 账号状态：登录、恢复会话、离线继续、退出。
 *
 * - 正式游玩必须登录账号。登录后这个账号的本地数据放在自己的 IndexedDB 库里（dreamtown-<账号 id>），
 *   同一台设备上的不同账号互相看不到对方的数据；
 * - 断网时，只有「这台设备上以前登录过、而且没有退出过」才允许继续玩（离线状态），不能离线注册或登录别的账号；
 * - 服务端说会话已失效（被别的设备接管 / 过期）时进入「登录失效」状态：停止一切上传，本地可以继续玩，等家长重新登录；
 * - 密码和会话 token 都不存 localStorage：会话只在 HttpOnly Cookie 里，这里只记「这台设备上是谁的账号」。
 */
import type { SessionDto, UserDto } from '../../../shared/protocol';
import type { Game } from '../game';
import { LS_ACCOUNT, LS_CURRENT_PROFILE, accountDbName, readLocal, writeLocal } from '../storage/db';
import { openRepository } from '../storage/repository';
import { ApiClient, ApiError } from './api';

export type AccountStatus =
  /** 启动时正在确认会话 */
  | 'loading'
  /** 没有登录：显示登录 / 注册页 */
  | 'signed-out'
  /** 已登录，服务器可达 */
  | 'online'
  /** 断网：用的是这台设备上缓存的账号，只能离线玩 */
  | 'offline'
  /** 服务端说会话已失效（被接管或过期）：停止上传，本地可以继续玩 */
  | 'revoked';

interface CachedAccount {
  userId: string;
  username: string;
}

/** 「上次玩的角色」按账号隔离：值是 `<账号 id>/<角色 id>`，换账号后不会指到别人的角色上 */
export const profilePointer = (userId: string, characterId: string): string => `${userId}/${characterId}`;

export function readProfilePointer(userId: string | null): string | null {
  const raw = readLocal(LS_CURRENT_PROFILE);
  if (!raw || !userId) return null;
  const [owner, id] = raw.split('/');
  return owner === userId && id ? id : null;
}

function readCachedAccount(): CachedAccount | null {
  const raw = readLocal(LS_ACCOUNT);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<CachedAccount>;
    return typeof parsed.userId === 'string' && parsed.userId && typeof parsed.username === 'string' ? { userId: parsed.userId, username: parsed.username } : null;
  } catch {
    return null;
  }
}

export type SignInResult = { status: 'ok' } | { status: 'takeover'; takeoverToken: string; otherDeviceLastSeenAt: string | null };

export class AccountManager {
  readonly api: ApiClient;
  status: AccountStatus = 'loading';
  user: UserDto | null = null;
  /** 启动时连不上服务器（登录页要说明原因） */
  serverUnreachable = false;
  /** 正在退出登录：账号页此刻不要再发起云端读取（读到一半会话吊销会吃到 401） */
  signingOut = false;
  private readonly game: Game;
  private readonly listeners = new Set<() => void>();

  constructor(game: Game) {
    this.game = game;
    this.api = new ApiClient(game.base);
  }

  /** 可以进入游戏（已登录，或离线 / 失效状态下用本机缓存的账号） */
  get ready(): boolean {
    return this.status === 'online' || this.status === 'offline' || this.status === 'revoked';
  }

  /** 允许和服务器同步 */
  get canSync(): boolean {
    return this.status === 'online';
  }

  subscribe(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private notify(): void {
    for (const fn of [...this.listeners]) fn();
  }

  /** 启动时调用一次：先问服务器当前会话；服务器连不上或会话失效时按本机缓存决定能不能离线继续 */
  async restore(): Promise<void> {
    const cached = readCachedAccount();
    const cachedUser = (): UserDto => ({ id: cached!.userId, username: cached!.username, createdAt: '' });
    try {
      const state = await this.api.session();
      this.serverUnreachable = false;
      if (state.session) {
        await this.enter(state.session, 'online');
        return;
      }
      // 服务器连得上，但这个浏览器没有有效会话：没登录过、已过期，或被别的设备接管了
      if (cached) await this.enter({ user: cachedUser() }, 'revoked');
      else {
        this.status = 'signed-out';
        this.user = null;
        this.notify();
      }
    } catch {
      // 断网或服务器暂时出错
      this.serverUnreachable = true;
      if (cached) await this.enter({ user: cachedUser() }, 'offline');
      else {
        this.status = 'signed-out';
        this.user = null;
        this.notify();
      }
    }
  }

  private async enter(session: Pick<SessionDto, 'user'>, status: Exclude<AccountStatus, 'loading' | 'signed-out'>): Promise<void> {
    this.user = session.user;
    this.status = status;
    // 换账号 / 重新登录时换掉本地库：先开新的，再关旧的（旧的连接上还可能有在途的读取）
    const opened = await openRepository(this.game.content, accountDbName(session.user.id));
    const previous = this.game.repo;
    this.game.repo = opened.repo;
    this.game.storageProblem = opened.problem;
    if (previous && previous !== opened.repo) await previous.close().catch(() => undefined);
    writeLocal(LS_ACCOUNT, JSON.stringify({ userId: session.user.id, username: session.user.username } satisfies CachedAccount));
    // 开始和云端对账、定时保存。重复登录 / 接管回来时 start 是空操作，主动再对一次账：
    // 另一台设备在我们离开期间保存过进度的话，这里才能发现冲突
    this.game.sync.start();
    void this.game.sync.reconcile();
    this.notify();
  }

  async signIn(username: string, password: string, remember: boolean): Promise<SignInResult> {
    const result = await this.api.login({ username, password, remember });
    if (result.status === 'takeover_required') {
      return { status: 'takeover', takeoverToken: result.takeoverToken, otherDeviceLastSeenAt: result.otherDeviceLastSeenAt };
    }
    this.serverUnreachable = false;
    await this.enter(result.session, 'online');
    return { status: 'ok' };
  }

  /** 家长确认「切换到这台设备」：顶掉另一台设备的会话 */
  async takeover(takeoverToken: string, remember: boolean): Promise<void> {
    const result = await this.api.takeover({ takeoverToken, remember });
    if (result.status !== 'ok') throw new ApiError('TAKEOVER_INVALID', 409, '接管确认已经过期，请重新登录');
    this.serverUnreachable = false;
    await this.enter(result.session, 'online');
  }

  async register(username: string, password: string, inviteCode: string): Promise<void> {
    const { session } = await this.api.register({ username, password, ...(inviteCode ? { inviteCode } : {}) });
    this.serverUnreachable = false;
    await this.enter(session, 'online');
  }

  /** 浏览器说自己断网了（offline 事件）：立刻进入离线状态，不等下一次请求失败才发现 */
  noteOffline(): void {
    if (this.status !== 'online') return;
    this.status = 'offline';
    this.serverUnreachable = true;
    this.notify();
  }

  /**
   * 重新确认会话（回到前台、恢复联网、定时保存前）。
   * 返回会话是否还有效；失效时状态变成 revoked，调用方要停止上传。
   */
  async checkSession(): Promise<boolean> {
    if (this.status === 'signed-out' || this.status === 'loading') return false;
    try {
      const state = await this.api.session();
      if (!state.session) {
        if (this.status !== 'revoked') {
          this.status = 'revoked';
          this.notify();
        }
        return false;
      }
      this.serverUnreachable = false;
      if (this.status !== 'online') {
        this.status = 'online';
        this.user = state.session.user;
        this.notify();
      }
      return true;
    } catch {
      // 断网或服务器暂时出错：保持离线状态，下次再试
      if (this.status === 'online') {
        this.status = 'offline';
        this.serverUnreachable = true;
        this.notify();
      }
      return false;
    }
  }

  /**
   * 退出登录。必须能连上服务器（否则服务器上的会话吊销不掉，共享设备上别人就能直接进来），
   * 连不上时抛 NetworkError，界面提示家长联网后再退出。
   */
  async signOut(): Promise<void> {
    this.signingOut = true;
    // 先停掉同步的订阅：flush 完成时的状态通知会让还在家长中心的账号页又去读云端备份（读到一半会话吊销 → 401）
    this.game.sync.stop();
    // 先把没传上去的改动传一下（传不上去也继续退出：改动留在本机，下次登录同一个账号时由家长决定怎么处理）
    await this.game.sync.flush();
    await this.api.logout();
    this.game.save = null;
    this.game.lock.releaseAll();
    // 本地库不在退出时关：在途的界面读取会撞上「连接正在关闭」。库在下一次登录（enter）换掉时再关。
    writeLocal(LS_ACCOUNT, null);
    writeLocal(LS_CURRENT_PROFILE, null);
    this.user = null;
    this.status = 'signed-out';
    this.serverUnreachable = false;
    this.notify();
  }
}
