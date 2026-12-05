/**
 * 多角色、家长中心里的数据搬家（导出 / 导入 / 旧版存档迁移）、多窗口同时打开。
 */
import { Buffer } from 'node:buffer';
import type { Page } from '@playwright/test';
import {
  SUB,
  accountDbName,
  closeCelebrations,
  coinsOf,
  createCharacter,
  currentCharacterId,
  dismissGuide,
  downloadText,
  expect,
  listProfiles,
  openApp,
  openParentCenter,
  ownedItemsOf,
  outfitOf,
  parentTab,
  passStartGate,
  playIntroStory,
  readSave,
  registerAccount,
  skillsOf,
  starsOf,
  test,
  trackInto,
} from './helpers';

const LEGACY_KEY = 'starlight_princess_dreamhouse_v1';
const LEGACY_SAVE = {
  coins: 77,
  stars: 3,
  grade: 2,
  soundEnabled: false,
  unlockedItems: ['dress_purple', 'bag_star', 'crown_flower', 'hair_pink', 'pet_bunny', 'mystery_hat'],
  outfit: { hair: 'hair_pink', dress: 'dress_blue', shoes: 'shoes_pink', eyes: 'eyes_blue', pet: 'pet_bunny' },
  stats: {
    englishSolved: 4,
    mathSolved: 6,
    mathTopics: { add: 2, sub: 3, mul: 1 },
    practicedWords: { 'blue dress': { en: 'blue dress', zh: '蓝色星河裙', count: 2 } },
  },
};
type Bundle = { format: string; formatVersion: number; profiles: Array<Record<string, unknown>> };

const jsonFile = (name: string, data: unknown) => ({ name, mimeType: 'application/json', buffer: Buffer.from(typeof data === 'string' ? data : JSON.stringify(data), 'utf8') });
const clickSoundButton = (page: Page) => page.evaluate(() => (document.querySelector('[data-hud="sound"]') as HTMLElement | null)?.click());
const legacyCard = (page: Page) => page.locator('.legacy-card');

/** 点「选择存档文件…」并替用户选中文件 */
async function importFile(page: Page, file: { name: string; mimeType: string; buffer: Buffer }): Promise<void> {
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: /选择存档文件/ }).first().click();
  await (await chooser).setFiles(file);
}

/** 「旧存档已处理」的标记记在当前账号库的 meta 里；要重新走一遍「发现旧存档」，先把它清掉再打开 */
async function reopenWithLegacy(page: Page): Promise<void> {
  const dbName = await accountDbName(page);
  await page.evaluate(
    (name) =>
      new Promise<void>((resolve, reject) => {
        const request = indexedDB.open(name!);
        request.onerror = () => reject(request.error);
        request.onsuccess = () => {
          const db = request.result;
          const tx = db.transaction('meta', 'readwrite');
          tx.objectStore('meta').clear();
          tx.oncomplete = () => {
            db.close();
            resolve();
          };
          tx.onabort = () => reject(tx.error);
        };
      }),
    dbName,
  );
  await page.goto(SUB);
  await expect(legacyCard(page)).toBeVisible({ timeout: 15_000 });
}

test.describe('多角色与数据搬家', () => {
  test.use({ viewport: { width: 1280, height: 860 } });

  test('第二个角色的进度和第一个互不影响；在家长中心切换角色后，原来那个角色别的窗口可以打开', async ({ page, context, issues }) => {
    await openApp(page);
    await createCharacter(page, { nickname: '小草莓' });
    await playIntroStory(page, 'cook');
    const idA = (await currentCharacterId(page))!;
    const aBefore = (await readSave(page))!;
    expect(coinsOf(aBefore)).toBe(32);

    // ── 家长中心 → 新建第二个角色 ──
    await openParentCenter(page);
    await parentTab(page, /角色/);
    await expect(page.locator('.parent')).toContainText('全部角色（1 / 5）');
    await page.getByRole('button', { name: /新建角色/ }).click();
    await createCharacter(page, { nickname: '小云朵' }, true);
    await dismissGuide(page);
    const idB = (await currentCharacterId(page))!;
    expect(idB).not.toBe(idA);

    // 小云朵从零开始；小草莓的存档一个字节都没变
    await expect(page.locator('[data-hud="coins"]')).toHaveText('25');
    const b = (await readSave(page))!;
    expect(b.profile?.nickname).toBe('小云朵');
    expect(coinsOf(b)).toBe(25);
    expect(b.quests.map((q) => q.templateId)).toEqual(['story_new_home']);
    const aAfter = (await readSave(page, idA))!;
    for (const key of ['profile', 'inventory', 'progress', 'quests', 'rooms', 'learning', 'pet'] as const) {
      expect(aAfter[key], `${key} 不应被第二个角色改动`).toEqual(aBefore[key]);
    }
    expect((await listProfiles(page)).map((p) => p.nickname).sort()).toEqual(['小云朵', '小草莓']);

    // ── 切回小草莓 ──
    await openParentCenter(page);
    await parentTab(page, /角色/);
    await page.locator('.profile-row', { hasText: '小草莓' }).getByRole('button', { name: /切换到这个角色/ }).click();
    await expect(page.locator('.room-editor')).toBeVisible();
    expect(await currentCharacterId(page)).toBe(idA);
    await expect(page.locator('[data-hud="coins"]')).toHaveText('32');
    // 小云朵的存档也没被「切换」这个动作碰到
    expect((await readSave(page, idB))!.profile).toEqual(b.profile);

    // ── 切换角色后，小云朵的页签锁已经放开：另一个窗口能打开她 ──
    const other = await context.newPage();
    trackInto(issues, other);
    await other.goto(SUB);
    await other.getByRole('button', { name: '继续扮演小云朵' }).click();
    await passStartGate(other);
    await expect(other.locator('.room-editor')).toBeVisible();
    expect(await other.locator('[data-hud="coins"]').innerText()).toBe('25');

    // 正在被别的窗口玩的角色打不开：只提示，不开第二个写入者
    const third = await context.newPage();
    trackInto(issues, third);
    await third.goto(`${SUB}#/home`);
    const busy = third.getByRole('dialog', { name: '这个角色正在另一个窗口里玩' });
    await expect(busy).toBeVisible();
    await expect(third.locator('.room-editor')).toHaveCount(0);
    // 关掉占着的那个窗口，再试一次就进去了
    await other.close();
    await busy.getByRole('button', { name: /我关好了，再试一次/ }).click();
    await passStartGate(third);
    await expect(busy).toBeHidden();
    await expect(third.locator('.room-editor')).toBeVisible();
    expect(await third.locator('[data-hud="coins"]').innerText()).toBe('25');
    await third.close();
    await page.bringToFront();
  });

  test('导出备份 → 在另一个浏览器里导入，进度原样带过去；损坏的文件被拒绝，原档不变；覆盖前自动备份', async ({ page, browser, issues }) => {
    await openApp(page);
    await createCharacter(page, { nickname: '小莓' });
    await playIntroStory(page, 'cook');

    // ── 家长中心 → 数据 → 导出 ──
    await openParentCenter(page);
    await parentTab(page, /数据/);
    await expect(page.locator('.parent')).toContainText('进度保存在账号里（云端）');
    await expect(page.locator('.parent')).toContainText('另有一份缓存');
    const full = await downloadText(page, /导出（含照片图片）/);
    expect(full.name).toMatch(/^dreamtown-小莓-\d{12}\.json$/);
    const lite = await downloadText(page, /导出（不含照片图片）/);
    const bundle = JSON.parse(full.text) as Bundle;
    expect(bundle.format).toBe('dreamtown-save');
    expect(bundle.profiles).toHaveLength(1);
    expect(JSON.parse(lite.text).profiles).toHaveLength(1);
    const idHere = await currentCharacterId(page);
    const source = (await readSave(page))!;
    expect((bundle.profiles[0].inventory as { coins: number }).coins).toBe(coinsOf(source));

    // ── 另一台设备（全新的浏览器存储） ──
    const otherContext = await browser.newContext({ viewport: { width: 1280, height: 860 }, locale: 'zh-CN' });
    try {
      const other = await otherContext.newPage();
      trackInto(issues, other);
      // 另一台设备是全新的浏览器：先注册一个自己的账号（和这台设备上的账号无关）
      await openApp(other);
      await expect(other.locator('.profile-card[data-profile]')).toHaveCount(0);

      // 损坏 / 不合法的文件：一律拒绝并说明原因，什么都不会写进去
      const negative = JSON.parse(full.text) as Bundle;
      negative.profiles[0].inventory = { ...(negative.profiles[0].inventory as object), coins: -999 };
      const attempts: Array<[string, string, RegExp]> = [
        ['负数金币.json', JSON.stringify(negative), /超出范围/],
        ['不是JSON.json', '{"format":"dreamtown-save", oops', /JSON/],
        ['未来版本.json', JSON.stringify({ ...bundle, formatVersion: 999 }), /更新的版本/],
        ['冒名顶替.json', JSON.stringify({ ...bundle, format: 'someone-else' }), /不是《梦幻小镇》的存档文件/],
        [
          '带脚本的昵称.json',
          JSON.stringify({
            ...bundle,
            profiles: [{ ...bundle.profiles[0], profile: { ...(bundle.profiles[0].profile as object), nickname: '<b>坏名字</b>' } }],
          }),
          /昵称/,
        ],
        ['空文件.json', '', /JSON/],
      ];
      for (const [name, text, reason] of attempts) {
        await importFile(other, jsonFile(name, text));
        const rejected = other.getByRole('dialog', { name: '这个文件不能导入' });
        await expect(rejected).toContainText('原来的存档没有任何改动');
        await expect(rejected.locator('.error-list')).toContainText(reason);
        await rejected.getByRole('button', { name: '知道啦' }).click();
      }
      expect(await listProfiles(other)).toEqual([]);
      expect(await other.locator('img[src="x"]').count()).toBe(0);

      // 正常导入：先预览，再选择「作为新角色加入」
      await importFile(other, jsonFile('备份.json', full.text));
      const preview = other.getByRole('dialog', { name: /导入预览/ });
      await expect(preview).toContainText('小莓');
      await expect(preview).toContainText('32 星星币');
      await preview.getByRole('button', { name: /全部作为新角色加入/ }).click();
      await expect(other.locator('.toast-pill.show')).toContainText('导入完成：小莓');
      await expect(other.locator('.profile-card[data-profile]')).toHaveCount(1);
      const [importedRow] = await listProfiles(other);
      expect(importedRow.characterId).toBe(idHere);
      expect(importedRow.coins).toBe(32);
      const imported = (await readSave(other, importedRow.characterId))!;
      for (const key of ['inventory', 'progress', 'quests', 'learning', 'pet', 'rooms'] as const) {
        expect(imported[key], `${key} 应原样带过来`).toEqual(source[key]);
      }
      expect(outfitOf(imported)).toEqual(outfitOf(source));
      // 昵称在页面上是纯文字，不会被当成标签
      expect(await other.locator('.profile-card b, .profile-card img').count()).toBe(0);

      // 在新设备上接着玩：回到导出时所在的场景
      await other.getByRole('button', { name: /继续/ }).click();
      await passStartGate(other);
      await expect(other.locator('.bakery')).toBeVisible();
      await expect(other.locator('[data-hud="coins"]')).toHaveText('32');

      // ── 同一个角色再次导回来：提示覆盖，并先备份原档 ──
      await openParentCenter(other);
      await parentTab(other, /数据/);
      const snapshot = await downloadText(other, /导出（不含照片图片）/);
      await parentTab(other, /设置/);
      await other.getByLabel('音效', { exact: true }).uncheck();
      await expect(other.getByLabel('音效', { exact: true })).not.toBeChecked();
      await parentTab(other, /数据/);
      await importFile(other, jsonFile('之前的备份.json', snapshot.text));
      const overwrite = other.getByRole('dialog', { name: /导入预览/ });
      const overwriteButton = overwrite.getByRole('button', { name: '覆盖 1 个同 ID 角色（原档会先备份）' });
      await expect(overwriteButton).toBeVisible();
      await overwriteButton.click();
      await expect(other.locator('.toast-pill.show')).toContainText('导入完成');
      // 正在打开的角色被覆盖后，界面立刻显示导入进来的状态（音效又开着了）
      await parentTab(other, /设置/);
      await expect(other.getByLabel('音效', { exact: true })).toBeChecked();
      expect((await readSave(other, importedRow.characterId))!.settings?.sound).toBe(true);

      // 自动备份可以一键恢复
      await parentTab(other, /数据/);
      const backup = other.locator('.backup-row', { hasText: '小莓' });
      await expect(backup).toBeVisible();
      await backup.getByRole('button', { name: '恢复' }).click();
      await expect(other.locator('.toast-pill.show')).toContainText('已恢复备份');
      await expect
        .poll(async () => (await readSave(other, importedRow.characterId))!.settings?.sound)
        .toBe(false);
    } finally {
      await otherContext.close();
    }
  });

  test('旧原型《星光公主梦幻屋》的存档：同一浏览器里发现后一键带来，金币、星星、衣服和练习记录都在，旧存档不删', async ({ page }) => {
    await page.addInitScript(([key, value]) => localStorage.setItem(key, value), [LEGACY_KEY, JSON.stringify(LEGACY_SAVE)] as const);
    await openApp(page);
    await expect(legacyCard(page)).toContainText('发现旧版存档：星光公主梦幻屋（旧版原型）');
    await expect(legacyCard(page)).toContainText('77 星星币、3 颗星星、6 件物品');
    await expect(legacyCard(page)).toContainText('旧存档不会被删除');

    // 「先不用」只是收起提示，不创建角色；刷新后也不再啰嗦
    await legacyCard(page).getByRole('button', { name: '先不用' }).click();
    await expect(legacyCard(page)).toHaveCount(0);
    expect(await listProfiles(page)).toEqual([]);
    await page.reload();
    await expect(page.locator('.profiles')).toBeVisible({ timeout: 15_000 });
    await expect(legacyCard(page)).toHaveCount(0);

    // 真正迁移
    await reopenWithLegacy(page);
    await legacyCard(page).getByRole('button', { name: '带到新小镇' }).click();
    await expect(page.locator('.toast-pill.show')).toContainText('旧存档已经带到新小镇啦');
    await expect(legacyCard(page)).toHaveCount(0);

    const [row] = await listProfiles(page);
    expect(row.nickname).toBe('苏小莓');
    expect(row.coins).toBe(77);
    const save = (await readSave(page, row.characterId))!;
    expect(coinsOf(save)).toBe(77);
    expect(starsOf(save)).toBe(3);
    // 原型里的发型同时带颜色：拆成「发型 + 发色」；眼睛妆容映射到新槽位；已购买的物品都在
    expect(outfitOf(save)).toMatchObject({ hairStyle: 'hair_twin', hairColor: 'hairc_pink', dress: 'dress_blue', shoes: 'shoes_pink', eyeshadow: 'eyes_blue' });
    expect(ownedItemsOf(save)).toEqual(expect.arrayContaining(['dress_purple', 'bag_star', 'crown_flower']));
    expect(save.settings).toMatchObject({ sound: false, curriculum: 'g2' });
    // 认不出的旧物品留在兼容记录里，不丢也不会乱穿
    expect((save.progress?.compat as { unknownItemIds: string[] }).unknownItemIds).toEqual(['mystery_hat']);
    // 练习记录带过来
    const skills = skillsOf(save);
    expect(skills['legacy.english'].independent).toBe(4);
    expect(skills['math.add20'].independent).toBe(2);
    expect(skills['math.change'].independent).toBe(3);
    expect(skills['math.mul'].independent).toBe(1);
    expect(skills['en.word.blue'].independent).toBe(2);
    expect(skills['en.word.dress'].independent).toBe(2);
    // 旧存档原样留在 localStorage，没有被动过
    expect(await page.evaluate((key) => localStorage.getItem(key), LEGACY_KEY)).toBe(JSON.stringify(LEGACY_SAVE));

    // 带着旧进度继续玩
    await page.getByRole('button', { name: /继续/ }).click();
    await passStartGate(page);
    await expect(page.locator('.room-editor')).toBeVisible();
    await expect(page.locator('[data-hud="coins"]')).toHaveText('77');
    await dismissGuide(page);
    // 旧档带来的练习记录在第一次保存时就攒够了贴纸：弹窗和向导叠在一起，向导关掉后它还在
    await closeCelebrations(page);
    await expect(page.locator('.modal-backdrop.open')).toHaveCount(0);

    // 换了浏览器的情况：把旧档 JSON 从家长中心的「导入」入口带进来
    await openParentCenter(page);
    await parentTab(page, /数据/);
    await importFile(page, jsonFile('旧版存档.json', LEGACY_SAVE));
    const legacyPreview = page.getByRole('dialog', { name: /导入预览/ });
    await expect(legacyPreview).toContainText('星光公主梦幻屋');
    await expect(legacyPreview).toContainText('1 个无法识别的旧物品已记入兼容记录');
    await legacyPreview.getByRole('button', { name: /全部作为新角色加入/ }).click();
    await expect(page.locator('.toast-pill.show')).toContainText('导入完成');
    expect((await listProfiles(page)).map((p) => p.coins)).toEqual([77, 77]);
  });

  test('浏览器不支持页签锁时：两个窗口都在玩同一个角色，后操作的一方会被告知并同步到最新进度，不会互相覆盖', async ({ browser }) => {
    const context = await browser.newContext({ viewport: { width: 1280, height: 860 }, locale: 'zh-CN' });
    const issues: string[] = [];
    try {
      await context.addInitScript(() => {
        Object.defineProperty(navigator, 'locks', { value: undefined, configurable: true });
      });
      const first = await context.newPage();
      trackInto(issues, first);
      await first.goto(SUB);
      await registerAccount(first);
      await createCharacter(first, { nickname: '小莓' });
      await dismissGuide(first);
      const second = await context.newPage();
      trackInto(issues, second);
      await second.goto(`${SUB}#/home`);
      await passStartGate(second);
      await expect(second.locator('.room-editor')).toBeVisible();

      // 第二个窗口一进来就写了一笔（记下「来过小屋」），第一个窗口手里的进度已经旧了：
      // 它再去关声音会被拒绝、被告知，然后同步到最新进度——它那一下不算数
      await clickSoundButton(first);
      await expect(first.locator('.toast-pill.show')).toContainText('另一个窗口也在玩这个角色');
      await expect(first.locator('[data-hud="sound"]')).toHaveAttribute('aria-label', '声音：开（点一下关掉）');
      expect((await readSave(second))!.settings?.sound).toBe(true);

      // 现在第二个窗口关掉声音
      await clickSoundButton(second);
      await expect(second.locator('[data-hud="sound"]')).toHaveAttribute('aria-label', '声音：关（点一下打开）');

      // 第一个窗口（刚同步到「声音开着」）不知道声音又被关了，又去点了一下：同样被拒绝并同步
      await clickSoundButton(first);
      await expect(first.locator('.toast-pill.show')).toContainText('另一个窗口也在玩这个角色');
      await expect(first.locator('[data-hud="sound"]')).toHaveAttribute('aria-label', '声音：关（点一下打开）');
      expect((await readSave(second))!.settings?.sound).toBe(false);
      // 同步之后再操作就正常了
      await clickSoundButton(first);
      await expect(first.locator('[data-hud="sound"]')).toHaveAttribute('aria-label', '声音：开（点一下关掉）');
      expect((await readSave(second))!.settings?.sound).toBe(true);
      expect(issues).toEqual([]);
    } finally {
      await context.close();
    }
  });
});
