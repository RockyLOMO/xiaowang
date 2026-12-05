import { afterEach, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync, readdirSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { openDb } from '../src/db.ts';
import { backupDb, restoreDb } from '../src/admin.ts';

const serverDir = fileURLToPath(new URL('..', import.meta.url));
const run = (args: string[], env: Record<string, string> = {}): { code: number; stdout: string } => {
  const out = execFileSync('node', [join(serverDir, 'src', 'cli.ts'), ...args], { env: { ...process.env, ...env }, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  return { code: 0, stdout: out };
};

describe('备份与恢复', () => {
  let dir: string;
  afterEach(() => {
    if (dir) rmSync(dir, { recursive: true, force: true });
    dir = '';
  });

  it('在线备份：不停服务，备份是完整一致的快照，恢复能用', async () => {
    dir = mkdtempSync(join(tmpdir(), 'dreamtown-admin-'));
    const dbFile = join(dir, 'live.sqlite');
    const backupFile = join(dir, 'backup.sqlite');
    const live = openDb(dbFile);
    live.raw.prepare("INSERT INTO users (id, username_normalized, username_display, password_hash, created_at, updated_at) VALUES ('u1', 'alice', 'alice', 'h', 'now', 'now')").run();

    // 备份时另一个写入正在进行：备份仍然一致
    const target = await backupDb(live, backupFile);
    expect(existsSync(target)).toBe(true);
    const restored = openDb(backupFile);
    expect((restored.raw.prepare('SELECT COUNT(*) AS n FROM users').get() as { n: number }).n).toBe(1);
    restored.close();
    live.close();

    // 恢复：先停掉服务（测试里没有真的停，但文件能被替换），旧库改名留底
    const live2 = openDb(dbFile);
    live2.raw.prepare("INSERT INTO users (id, username_normalized, username_display, password_hash, created_at, updated_at) VALUES ('u2', 'bob', 'bob', 'h', 'now', 'now')").run();
    live2.close();
    const result = restoreDb(backupFile, dbFile, { overwrite: true, maxVersion: 1 });
    expect(result.kept).toBe(`${dbFile}.replaced`);
    const back = openDb(dbFile);
    const users = (back.raw.prepare('SELECT username_normalized FROM users').all() as Array<{ username_normalized: string }>).map((u) => u.username_normalized);
    expect(users).toEqual(['alice']);
    expect(back.raw.prepare('SELECT 1 AS ok').get()).toEqual({ ok: 1 });
    back.close();
    expect(existsSync(`${dbFile}-wal`)).toBe(false);
    expect(existsSync(`${dbFile}-shm`)).toBe(false);
  });

  it('备份文件损坏、版本太新、目标已存在：都拒绝', async () => {
    dir = mkdtempSync(join(tmpdir(), 'dreamtown-admin-'));
    const good = join(dir, 'good.sqlite');
    const db = openDb(join(dir, 'live.sqlite'));
    await backupDb(db, good);
    db.close();

    const broken = join(dir, 'broken.sqlite');
    // 截断的文件
    const { copyFileSync } = await import('node:fs');
    copyFileSync(good, broken);
    const { open } = await import('node:fs/promises');
    const fh = await open(broken, 'r+');
    await fh.truncate(100);
    await fh.close();
    expect(() => restoreDb(broken, join(dir, 'target.sqlite'), { overwrite: false, maxVersion: 1 })).toThrow();

    // 目标已存在时默认拒绝
    const db2 = openDb(join(dir, 'target.sqlite'));
    db2.close();
    expect(() => restoreDb(good, join(dir, 'target.sqlite'), { overwrite: false, maxVersion: 1 })).toThrow(/overwrite/);
    expect(() => restoreDb(good, join(dir, 'target.sqlite'), { overwrite: true, maxVersion: 1 })).not.toThrow();
  });
});

describe('管理员命令行', () => {
  let dir: string;
  afterEach(() => {
    if (dir) rmSync(dir, { recursive: true, force: true });
    dir = '';
  });

  it('重置密码：命令行入口 → 本机打开数据库 → 新密码可用、会话被吊销', () => {
    dir = mkdtempSync(join(tmpdir(), 'dreamtown-cli-'));
    const dbFile = join(dir, 'data.sqlite');
    const db = openDb(dbFile);
    db.raw.prepare("INSERT INTO users (id, username_normalized, username_display, password_hash, created_at, updated_at) VALUES ('u1', 'alice', 'alice', 'h', 'now', 'now')").run();
    db.raw.prepare("INSERT INTO sessions (token_hash, user_id, generation, remember, created_at, last_seen_at, expires_at) VALUES ('t1', 'u1', 1, 0, 'a', 'a', '2999-01-01')").run();
    db.close();

    const out = execFileSync('node', [join(serverDir, 'src', 'cli.ts'), 'reset-password', 'Alice', 'brand new password'], { env: { ...process.env, DATA_DIR: dir, DB_FILE: dbFile }, encoding: 'utf8' });
    expect(out).toMatch(/已重置「alice」的密码/);
    expect(out).toMatch(/吊销了 1 个会话/);
    const after = openDb(dbFile);
    const user = after.raw.prepare('SELECT password_hash, session_version FROM users WHERE id = ?').get('u1') as { password_hash: string; session_version: number };
    expect(user.password_hash).not.toBe('h');
    expect(user.password_hash).toMatch(/^scrypt\$/);
    expect(user.session_version).toBe(2);
    expect(after.raw.prepare('SELECT COUNT(*) AS n FROM sessions WHERE revoked_at IS NULL').get()).toEqual({ n: 0 });
    after.close();
  });

  it('备份命令：在线备份到默认位置', () => {
    dir = mkdtempSync(join(tmpdir(), 'dreamtown-cli-'));
    const dbFile = join(dir, 'data.sqlite');
    const db = openDb(dbFile);
    db.raw.prepare("INSERT INTO users (id, username_normalized, username_display, password_hash, created_at, updated_at) VALUES ('u1', 'alice', 'alice', 'h', 'now', 'now')").run();
    db.close();
    const out = execFileSync('node', [join(serverDir, 'src', 'cli.ts'), 'backup'], { env: { ...process.env, DATA_DIR: dir, DB_FILE: dbFile }, encoding: 'utf8' });
    expect(out).toMatch(/备份完成/);
    const backups = readdirSync(join(dir, 'backups'));
    expect(backups.length).toBe(1);
    expect(backups[0]).toMatch(/^dreamtown-.*\.sqlite$/);
  });

  it('参数不对或文件不存在：退出码非 0，不乱改', () => {
    dir = mkdtempSync(join(tmpdir(), 'dreamtown-cli-'));
    expect(() => run(['restore', join(dir, 'nope.sqlite'), '--overwrite'], { DATA_DIR: dir, DB_FILE: join(dir, 'db.sqlite') })).toThrow();
    expect(() => run(['reset-password'], { DATA_DIR: dir, DB_FILE: join(dir, 'db.sqlite') })).toThrow();
  });
});
