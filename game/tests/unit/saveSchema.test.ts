import { describe, expect, it } from 'vitest';
import {
  MAX_PROFILES,
  SAVE_FLOWER_IDS,
  SAVE_SLOTS,
  validateSaveBundle,
} from '../../../shared/save-schema';
import { inspectPng } from '../../../shared/png';
import { FLOWER_IDS, SLOTS } from '../../src/core/types';
import { buildExport } from '../../src/storage/transfer';
import { freshSave, loadContent, photoFixture } from '../helpers';

const content = loadContent();

async function bundleOf(id = 'c_ok'): Promise<Record<string, any>> {
  return JSON.parse(JSON.stringify(await buildExport([freshSave(content, id)], content, false)));
}

function withPhoto(bundle: Record<string, any>, extra: Record<string, unknown>): void {
  const save = freshSave(content, 'c_ok');
  bundle.profiles[0].album = [{ photoId: 'p1', characterId: 'c_ok', ...photoFixture(save), ...extra }];
}

describe('共享的存档格式（游戏和服务端共用）', () => {
  it('常量与游戏里的一致', () => {
    expect([...SAVE_SLOTS]).toEqual([...SLOTS]);
    expect([...SAVE_FLOWER_IDS]).toEqual([...FLOWER_IDS]);
    expect(MAX_PROFILES).toBe(content.raw.economy.maxProfiles);
  });

  it('游戏里导出的存档包能通过校验', async () => {
    const result = validateSaveBundle(await bundleOf());
    expect(result.ok).toBe(true);
  });

  it('多余字段一律拒绝（不会悄悄丢掉）', async () => {
    const bundle = await bundleOf();
    bundle.profiles[0].inventory.coins = 5;
    bundle.profiles[0].inventory.hack = true;
    const result = validateSaveBundle(bundle);
    expect(result.ok).toBe(false);
    expect(result.ok === false && result.errors.join(' ')).toMatch(/含未知字段 hack/);
  });

  it('__proto__ / constructor 这类键一律拒绝', () => {
    const raw = JSON.parse('{"format":"dreamtown-save","formatVersion":2,"profiles":[{"__proto__":{"polluted":1}}]}');
    const result = validateSaveBundle(raw);
    expect(result.ok).toBe(false);
    expect(result.ok === false && result.errors.join(' ')).toMatch(/不允许的键/);
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
    expect(validateSaveBundle(JSON.parse('{"constructor":{"prototype":{"x":1}}}')).ok).toBe(false);
  });

  it('各集合的 characterId 必须一致，房间必须属于该角色', async () => {
    const mismatch = await bundleOf();
    mismatch.profiles[0].inventory.characterId = 'c_other';
    expect(validateSaveBundle(mismatch).ok).toBe(false);

    const room = await bundleOf();
    room.profiles[0].rooms[0].roomId = 'c_other:home';
    expect(validateSaveBundle(room).ok).toBe(false);

    const photo = await bundleOf();
    withPhoto(photo, { characterId: 'c_other' });
    expect(validateSaveBundle(photo).ok).toBe(false);
  });

  it('照片快照里有脚本或事件属性就拒绝', async () => {
    for (const svg of ['<svg onload="x()"></svg>', '<svg><script>x()</script></svg>', '<svg><a href="https://evil.example">x</a></svg>']) {
      const bundle = await bundleOf();
      withPhoto(bundle, { svg });
      expect(validateSaveBundle(bundle).ok, svg).toBe(false);
    }
  });

  it('比当前新的版本不会被悄悄截断，而是明确标成 tooNew', async () => {
    const format = await bundleOf();
    format.formatVersion = 99;
    const a = validateSaveBundle(format);
    expect(a.ok).toBe(false);
    expect(a.ok === false && a.tooNew).toBe(true);

    const schema = await bundleOf();
    schema.app = { schemaVersion: 99, contentVersion: 'x' };
    const b = validateSaveBundle(schema);
    expect(b.ok === false && b.tooNew).toBe(true);
  });

  it('照片：可以带图片引用（pngRef），不能同时带内嵌图片，引用格式要合法', async () => {
    const ref = { sha256: 'a'.repeat(64), bytes: 1234 };
    const ok = await bundleOf();
    withPhoto(ok, { pngRef: ref });
    expect(validateSaveBundle(ok).ok).toBe(true);

    const both = await bundleOf();
    withPhoto(both, { pngRef: ref, pngDataUrl: 'data:image/png;base64,AAAA' });
    expect(validateSaveBundle(both).ok).toBe(false);

    for (const bad of [{ sha256: 'xyz', bytes: 10 }, { sha256: 'a'.repeat(64), bytes: 0 }, { sha256: 'a'.repeat(64), bytes: 9_000_000 }]) {
      const bundle = await bundleOf();
      withPhoto(bundle, { pngRef: bad });
      expect(validateSaveBundle(bundle).ok, JSON.stringify(bad)).toBe(false);
    }
  });

  it('学习记录里的技能 id 带点（math.add20、en.word.pink、legacy.english）是合法的；别的字符不行', async () => {
    const bundle = await bundleOf();
    bundle.profiles[0].learning.skills = {
      'math.add20': { independent: 3, hinted: 1, skipped: 0 },
      'en.word.pink': { independent: 2, hinted: 0, skipped: 0 },
      'legacy.english': { independent: 12, hinted: 0, skipped: 0 },
    };
    bundle.profiles[0].learning.recent = [{ at: 1, skillId: 'math.add20', outcome: 'independent', label: '加法' }];
    expect(validateSaveBundle(bundle).ok).toBe(true);

    for (const key of ['math add20', 'math/add20', '<script>', 'a'.repeat(65), '']) {
      const bad = await bundleOf();
      bad.profiles[0].learning.skills = { [key]: { independent: 1, hinted: 0, skipped: 0 } };
      expect(validateSaveBundle(bad).ok, key).toBe(false);
    }
    // 居民 id 仍然只能是字母数字下划线减号
    const npc = await bundleOf();
    npc.profiles[0].npcs.friendship = { 'mimi.b': 1 };
    expect(validateSaveBundle(npc).ok).toBe(false);
  });

  it('同一个存档包里角色 id 不能重复，也不能一个都没有', async () => {
    const twice = await bundleOf();
    twice.profiles.push(JSON.parse(JSON.stringify(twice.profiles[0])));
    expect(validateSaveBundle(twice).ok).toBe(false);
    const empty = await bundleOf();
    empty.profiles = [];
    expect(validateSaveBundle(empty).ok).toBe(false);
    expect(validateSaveBundle('not an object').ok).toBe(false);
    expect(validateSaveBundle({ format: 'something-else', formatVersion: 2, profiles: [] }).ok).toBe(false);
  });
});

describe('PNG 文件头检查', () => {
  const png = (width: number, height: number): Uint8Array => {
    const bytes = new Uint8Array(33);
    bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52], 0);
    new DataView(bytes.buffer).setUint32(16, width, false);
    new DataView(bytes.buffer).setUint32(20, height, false);
    return bytes;
  };

  it('合法 PNG 头返回宽高', () => {
    expect(inspectPng(png(640, 800))).toEqual({ width: 640, height: 800 });
  });

  it('不是 PNG、太短、宽高为 0 都返回 null', () => {
    const notPng = png(1, 1);
    notPng[1] = 0x51;
    expect(inspectPng(notPng)).toBeNull();
    expect(inspectPng(new Uint8Array(10))).toBeNull();
    expect(inspectPng(png(0, 10))).toBeNull();
    const html = new TextEncoder().encode('<!doctype html><script>alert(1)</script>');
    expect(inspectPng(html)).toBeNull();
  });
});
