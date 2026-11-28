/**
 * 单写入页签锁：同一个角色同一时间只允许一个页签写入，避免互相覆盖。
 * 优先使用 Web Locks API（页签关闭自动释放）；不支持时由事务内的 revision 校验兜底。
 */
export type LockState = 'acquired' | 'busy' | 'unsupported';

export class TabLock {
  private held = new Map<string, () => void>();

  async acquire(name: string): Promise<LockState> {
    if (this.held.has(name)) return 'acquired';
    if (typeof navigator === 'undefined' || !navigator.locks) return 'unsupported';
    return new Promise<LockState>((resolve) => {
      let settled = false;
      navigator.locks
        .request(name, { mode: 'exclusive', ifAvailable: true }, (lock) => {
          if (!lock) {
            settled = true;
            resolve('busy');
            return undefined;
          }
          settled = true;
          resolve('acquired');
          return new Promise<void>((release) => {
            this.held.set(name, release);
          });
        })
        .catch(() => {
          if (!settled) resolve('unsupported');
        });
    });
  }

  release(name: string): void {
    const release = this.held.get(name);
    if (!release) return;
    this.held.delete(name);
    try {
      release();
    } catch {
      /* 锁已随页面释放 */
    }
  }

  releaseAll(): void {
    for (const name of [...this.held.keys()]) this.release(name);
  }
}
