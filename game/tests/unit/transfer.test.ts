import { beforeEach, describe, expect, it, vi } from 'vitest';
import { applyImport, buildExport, exportToJson, inspectImport, listBackups, restoreBackup, validateNickname, type ExportBundle } from '../../src/storage/transfer';
import { LEGACY_KEY, convertLegacy, parseLegacy } from '../../src/storage/legacy';
import { MemoryRepository, type Repository } from '../../src/storage/repository';
import { apply, freshSave, loadContent, NOW, photoFixture } from '../helpers';

const content = loadContent();
const opts = { existingIds: [] as string[], maxProfiles: content.raw.economy.maxProfiles };

async function populatedRepo(): Promise<Repository> {
  const repo = new MemoryRepository(content);
  const save = freshSave(content, 'c_export');
  apply(save, { type: 'buy', kind: 'item', id: 'dress_purple' }, content);
  apply(save, { type: 'startQuest', templateId: 'wish_dress_one', seed: 'exp' }, content);
  apply(save, { type: 'savePhoto', photo: { ...photoFixture(save, 'starry'), photoId: 'ph1', png: new Blob([new Uint8Array([1, 2, 3, 4])], { type: 'image/png' }) } }, content);
  apply(save, { type: 'savePreset', name: '蓝色', outfit: { ...save.profile.outfit, dress: 'dress_blue' } }, content);
  apply(save, { type: 'setOutfit', subject: 'kitty', outfit: { ...content.npcs.get('kitty')!.look.outfit, lips: 'lips_red' } }, content);
  await repo.create(save);
  return repo;
}

async function bundleJson(includePhotos: boolean): Promise<string> {
  const repo = await populatedRepo();
  return exportToJson(await buildExport([(await repo.load('c_export'))!], content, includePhotos));
}

// 故意构造不合法的存档：这里用 any 是有意的，修改的内容本身就不符合类型
// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function mutateJson(mutate: (b: any) => void): Promise<string> {
  const b = JSON.parse(await bundleJson(true)) as ExportBundle;
  mutate(b);
  return JSON.stringify(b);
}

describe('导出 / 导入', () => {
  let target: Repository;
  beforeEach(async () => {
    target = new MemoryRepository(content);
  });

  it('带照片导出后导入到「另一台设备」，数据一致', async () => {
    const preview = await inspectImport(await bundleJson(true), content, opts);
    expect(preview.ok).toBe(true);
    if (!preview.ok) return;
    expect(preview.kind).toBe('bundle');
    expect(preview.saves).toHaveLength(1);
    const outcome = await applyImport(target, preview, 'add', content);
    expect(outcome.saved[0]).toMatchObject({ characterId: 'c_export', nickname: '测试莓', replaced: false });
    const loaded = (await target.load('c_export'))!;
    const source = (await (await populatedRepo()).load('c_export'))!;
    expect(loaded.inventory.coins).toBe(source.inventory.coins);
    expect(loaded.inventory.ownedItems).toContain('dress_purple');
    expect(loaded.album).toHaveLength(1);
    expect(loaded.album[0].png?.size).toBe(4);
    expect(loaded.album[0].svg).toBe(source.album[0].svg);
    expect(loaded.inventory.presets[0].name).toBe('蓝色');
    expect(loaded.npcs.outfits.kitty.lips).toBe('lips_red');
    expect(loaded.quests.map((q) => q.templateId).sort()).toEqual(['story_new_home', 'wish_dress_one']);
    expect(loaded.quests.find((q) => q.templateId === 'wish_dress_one')?.params).toEqual(source.quests.find((q) => q.templateId === 'wish_dress_one')?.params);
    // 导入后还能继续玩
    const next = await target.transact('c_export', loaded.profile.revision, (s) => {
      apply(s, { type: 'rotateWishes' }, content);
      return s.progress.wishCursor;
    });
    expect(next.result).toBeGreaterThan(loaded.progress.wishCursor);
    expect(next.save.profile.revision).toBe(loaded.profile.revision + 1);
  });

  it('不带照片图片导出时保留搭配快照，仍能显示', async () => {
    const json = JSON.parse(await bundleJson(false)) as ExportBundle;
    expect(json.profiles[0].album[0].pngDataUrl).toBeUndefined();
    expect(json.profiles[0].album[0].svg).toContain('<svg');
    const preview = await inspectImport(JSON.stringify(json), content, opts);
    expect(preview.ok).toBe(true);
    await applyImport(target, preview as Extract<typeof preview, { ok: true }>, 'add', content);
    expect((await target.load('c_export'))!.album[0].png).toBeUndefined();
  });

  it('损坏或不合法的导入被拒绝，原档不变', async () => {
    await target.create(freshSave(content, 'keep'));
    const before = (await target.load('keep'))!.inventory.coins;
    const cases: Array<[string, string]> = [
      ['不是 JSON', '{oops'],
      ['不是对象', '[1,2,3]'],
      ['空文件', ''],
      ['文件太大', 'x'.repeat(24 * 1024 * 1024 + 1)],
      ['其它软件的存档', JSON.stringify({ format: 'other-game', profiles: [] })],
      ['未来版本', await mutateJson((b) => (b.formatVersion = 99))],
      ['金币是字符串', await mutateJson((b) => (b.profiles[0].inventory.coins = '25'))],
      ['金币为负', await mutateJson((b) => (b.profiles[0].inventory.coins = -1))],
      ['未知字段', await mutateJson((b) => (b.profiles[0].profile.extra = 1))],
      ['昵称超长', await mutateJson((b) => (b.profiles[0].profile.nickname = '名'.repeat(25)))],
      ['ID 格式非法', await mutateJson((b) => (b.profiles[0].profile.characterId = '../etc/passwd?x=' + 'a'.repeat(9)))],
      ['集合归属不一致', await mutateJson((b) => (b.profiles[0].inventory.characterId = 'someone_else'))],
      ['房间不属于该角色', await mutateJson((b) => (b.profiles[0].rooms[0].roomId = 'other:home'))],
      ['表情取值非法', await mutateJson((b) => (b.profiles[0].album[0].expression = 'evil' as never))],
      ['SVG 含脚本', await mutateJson((b) => (b.profiles[0].album[0].svg = '<svg><script>alert(1)</script></svg>'))],
      ['照片图片不是 PNG', await mutateJson((b) => (b.profiles[0].album[0].pngDataUrl = 'data:text/html;base64,PHNjcmlwdD4='))],
      ['列表过长', await mutateJson((b) => (b.profiles[0].progress.stickers = new Array(101).fill('st_party')))],
      ['没有角色', await mutateJson((b) => (b.profiles = []))],
      ['父 PIN 含非数字', await mutateJson((b) => (b.profiles[0].settings.parentPin = 'abcd'))],
      ['朗读声音的格式非法', await mutateJson((b) => (b.profiles[0].settings.voiceEn = '../voice'))],
    ];
    for (const [label, text] of cases) {
      const preview = await inspectImport(text, content, opts);
      expect(preview.ok, label).toBe(false);
      if (!preview.ok) expect(preview.errors.length, label).toBeGreaterThan(0);
    }
    // 空字符串被当作「不是存档」而不是崩溃
    expect((await target.listProfiles()).map((p) => p.characterId)).toEqual(['keep']);
    expect((await target.load('keep'))!.inventory.coins).toBe(before);
  });

  it('英语朗读的声音包跟着存档走：导出再导入后不变；这个功能上线前导出的文件没有这一项，导入后用默认声音', async () => {
    const chosen = content.voices().find((v) => v.id !== content.defaultVoice())?.id ?? 'system';
    const repo = new MemoryRepository(content);
    const save = freshSave(content, 'c_voice');
    apply(save, { type: 'setSettings', patch: { voiceEn: chosen } }, content);
    await repo.create(save);
    const json = JSON.parse(await exportToJson(await buildExport([(await repo.load('c_voice'))!], content, false))) as ExportBundle;
    expect(json.profiles[0].settings.voiceEn).toBe(chosen);

    const importInto = async (bundle: object) => {
      const into = new MemoryRepository(content);
      const preview = await inspectImport(JSON.stringify(bundle), content, opts);
      expect(preview.ok).toBe(true);
      if (!preview.ok) return undefined;
      await applyImport(into, preview, 'add', content);
      return (await into.load('c_voice'))!.settings.voiceEn;
    };
    expect(await importInto(json)).toBe(chosen);
    // 旧版本导出的文件没有 voiceEn；存着一套这个版本不认识的声音时，读取后换成默认的那一套
    const old = JSON.parse(JSON.stringify(json)) as { profiles: Array<{ settings: Record<string, unknown> }> };
    delete old.profiles[0].settings.voiceEn;
    expect(await importInto(old)).toBe(content.defaultVoice());
    const retired = JSON.parse(JSON.stringify(json)) as { profiles: Array<{ settings: Record<string, unknown> }> };
    retired.profiles[0].settings.voiceEn = 'retired-voice';
    expect(await importInto(retired)).toBe(content.defaultVoice());
  });

  it('系统语音兜底跟着存档走：导出再导入后不变；旧文件没有这一项时按开启处理；非布尔值被拒绝', async () => {
    const repo = new MemoryRepository(content);
    const save = freshSave(content, 'c_fallback');
    apply(save, { type: 'setSettings', patch: { voiceFallback: false } }, content);
    await repo.create(save);
    const json = JSON.parse(await exportToJson(await buildExport([(await repo.load('c_fallback'))!], content, false))) as ExportBundle;
    expect(json.profiles[0].settings.voiceFallback).toBe(false);

    const importInto = async (bundle: object) => {
      const into = new MemoryRepository(content);
      const preview = await inspectImport(JSON.stringify(bundle), content, opts);
      expect(preview.ok).toBe(true);
      if (!preview.ok) return undefined;
      await applyImport(into, preview, 'add', content);
      return (await into.load('c_fallback'))!.settings.voiceFallback;
    };
    expect(await importInto(json)).toBe(false);
    const old = JSON.parse(JSON.stringify(json)) as { profiles: Array<{ settings: Record<string, unknown> }> };
    delete old.profiles[0].settings.voiceFallback;
    expect(await importInto(old)).toBe(true);
    const bad = JSON.parse(JSON.stringify(json)) as { profiles: Array<{ settings: Record<string, unknown> }> };
    bad.profiles[0].settings.voiceFallback = 'yes';
    expect((await inspectImport(JSON.stringify(bad), content, opts)).ok).toBe(false);
  });

  it('角色数量达到上限时拒绝再新增', async () => {
    for (let i = 0; i < opts.maxProfiles; i++) await target.create(freshSave(content, `full${i}`));
    const preview = await inspectImport(await bundleJson(false), content, { existingIds: ['full0', 'full1', 'full2', 'full3', 'full4'], maxProfiles: 5 });
    expect(preview.ok).toBe(false);
  });

  it('add 模式：同 ID 角色变成新角色；replace 模式：覆盖并先备份原档，备份可恢复', async () => {
    const existing = freshSave(content, 'c_export');
    existing.inventory.coins = 7;
    existing.profile.nickname = '原来的小莓';
    await target.create(existing);

    const preview = (await inspectImport(await bundleJson(false), content, { existingIds: ['c_export'], maxProfiles: 5 })) as Extract<
      Awaited<ReturnType<typeof inspectImport>>,
      { ok: true }
    >;
    expect(preview.ok).toBe(true);

    const added = await applyImport(target, preview, 'add', content);
    expect(added.saved[0].replaced).toBe(false);
    expect(added.saved[0].characterId).not.toBe('c_export');
    expect(added.backupKey).toBeNull();
    expect((await target.load('c_export'))!.profile.nickname).toBe('原来的小莓');
    const copy = (await target.load(added.saved[0].characterId))!;
    expect(copy.rooms.map((r) => r.roomId).sort()).toEqual([`${copy.profile.characterId}:bakery`, `${copy.profile.characterId}:home`]);
    expect(copy.progress.characterId).toBe(copy.profile.characterId);

    // 第二次导入用新解析的一份（上一份的 ID 已经在 add 模式下被改掉）
    const preview2 = (await inspectImport(await bundleJson(false), content, { existingIds: ['c_export'], maxProfiles: 5 })) as Extract<
      Awaited<ReturnType<typeof inspectImport>>,
      { ok: true }
    >;
    const replaced = await applyImport(target, preview2, 'replace', content);
    expect(replaced.saved[0].replaced).toBe(true);
    expect(replaced.backupKey).toBeTruthy();
    expect((await target.listProfiles()).length).toBe(2); // 原来的「新角色」不受影响
    expect((await target.load('c_export'))!.profile.nickname).toBe('测试莓');
    expect((await target.load('c_export'))!.inventory.coins).toBe(10);

    const backups = await listBackups(target);
    expect(backups).toHaveLength(1);
    expect(backups[0].profiles).toEqual(['原来的小莓']);
    expect(await restoreBackup(target, backups[0].key, content)).toBe(1);
    expect((await target.load('c_export'))!.profile.nickname).toBe('原来的小莓');
    expect((await target.load('c_export'))!.inventory.coins).toBe(7);
  });

  it('备份最多保留 3 份', async () => {
    const preview = (await inspectImport(await bundleJson(false), content, opts)) as Extract<Awaited<ReturnType<typeof inspectImport>>, { ok: true }>;
    await applyImport(target, preview, 'add', content);
    const clock = vi.spyOn(Date, 'now').mockReturnValue(NOW);
    try {
      const keys: (string | null)[] = [];
      for (let i = 0; i < 5; i++) keys.push((await applyImport(target, preview, 'replace', content)).backupKey);
      expect(new Set(keys).size).toBe(5);
      expect((await listBackups(target)).map(({ key }) => key)).toEqual(keys.slice(-3).reverse());
    } finally {
      clock.mockRestore();
    }
  });
});

describe('旧原型存档迁移', () => {
  const legacy = {
    coins: 120,
    stars: 9,
    grade: 2,
    soundEnabled: false,
    unlockedItems: ['dress_aurora', 'crown_pearl', 'wings_sakura', 'wand_rainbow', 'hair_lavender', 'pet_bunny', 'mystery_item'],
    outfit: { hair: 'hair_lavender', dress: 'dress_aurora', crown: 'crown_pearl', wings: 'wings_sakura', wand: 'wand_rainbow', bag: 'bag_none', lips: 'lips_red', blush: 'blush_pink', eyes: 'eyes_blue', pet: 'pet_bunny', bogus: 'nope' },
    stats: { englishSolved: 12, mathSolved: 30, mathAttempts: 33, practicedWords: { 'pink dress': { en: 'pink dress', zh: '粉色公主裙', count: 4 }, 'sakura wings': { en: 'sakura wings', zh: '樱花水晶翅', count: 2 } }, mathTopics: { add: 10, sub: 12, mul: 8 } },
  };

  it('识别旧档结构', () => {
    expect(parseLegacy(legacy)).not.toBeNull();
    expect(parseLegacy({ foo: 1 })).toBeNull();
    expect(parseLegacy(null)).toBeNull();
    expect(parseLegacy({ coins: 'x', outfit: {} })).toBeNull();
  });

  it('金币、星星、难度、声音、已购物品、造型、练习统计都带过来；未知 ID 进兼容记录', () => {
    const { save, unknownItemIds } = convertLegacy(legacy as never, content, 'c_legacy', NOW);
    expect(save.inventory.coins).toBe(120);
    expect(save.inventory.stars).toBe(9);
    expect(save.settings.curriculum).toBe('g2');
    expect(save.settings.sound).toBe(false);
    expect(save.inventory.ownedItems).toEqual(expect.arrayContaining(['dress_aurora', 'crown_pearl', 'wings_sakura', 'wand_rainbow']));
    expect(save.profile.outfit).toMatchObject({ hairStyle: 'hair_twin', hairColor: 'hairc_purple', dress: 'dress_aurora', crown: 'crown_pearl', wings: 'wings_sakura', wand: 'wand_rainbow', lips: 'lips_red', eyeshadow: 'eyes_blue' });
    expect(save.pet.kind).toBe('rabbit');
    expect(save.pet.name).toBe('棉花糖');
    expect([...unknownItemIds].sort()).toEqual(['mystery_item', 'nope']);
    expect(save.progress.compat).toEqual({ unknownItemIds: unknownItemIds, legacy: LEGACY_KEY });
    // 练习统计：旧档的 practicedWords 以物品英文名为键（如 "pink dress"），拆成对应单词的练习次数；
    // 无法对应到单词的汇总次数保留为兼容记录
    expect(save.learning.skills).toMatchObject({
      'legacy.english': { independent: 12 },
      'math.add20': { independent: 10 },
      'math.change': { independent: 12 },
      'math.mul': { independent: 8 },
      'en.word.pink': { independent: 6 },
      'en.word.dress': { independent: 4 },
      'en.word.wings': { independent: 2 },
    });
    // 迁移后穿着的每一件都是自己拥有的
    for (const id of Object.values(save.profile.outfit)) {
      const item = content.item(id)!;
      if (!item.none) expect(save.inventory.ownedItems).toContain(id);
    }
  });

  it('通过导入入口迁移旧档 JSON', async () => {
    const target = new MemoryRepository(content);
    const preview = await inspectImport(JSON.stringify(legacy), content, opts);
    expect(preview.ok).toBe(true);
    if (!preview.ok) return;
    expect(preview.kind).toBe('legacy');
    expect(preview.label).toContain('旧版原型');
    await applyImport(target, preview, 'add', content);
    const list = await target.listProfiles();
    expect(list).toHaveLength(1);
    expect(list[0].coins).toBe(120);
  });

  it('旧档 JSON 结构不合法时拒绝', async () => {
    for (const bad of [{ ...legacy, coins: 'lots' }, { ...legacy, unlockedItems: 'nope' }, { ...legacy, outfit: [] }, { ...legacy, grade: 7 }, { ...legacy, extra: 1 }]) {
      const preview = await inspectImport(JSON.stringify(bad), content, opts);
      expect(preview.ok).toBe(false);
    }
  });
});

describe('输入校验', () => {
  it('昵称', () => {
    expect(validateNickname('小莓')).toBeNull();
    expect(validateNickname('')).toMatch(/不能为空/);
    expect(validateNickname('名'.repeat(13))).toMatch(/最多 12/);
    expect(validateNickname(42 as never)).toMatch(/文字/);
  });
});
