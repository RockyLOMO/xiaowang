/**
 * 家长中心：入口门槛（长按 + 验证）、设置、角色管理、休息提醒、存储不可用时的临时试玩。
 */
import type { Page } from '@playwright/test';
import {
  closeAllDialogs,
  content,
  createCharacter,
  dismissGuide,
  expect,
  gateQuestion,
  gotoScene,
  lastClipAfter,
  holdParentButton,
  listProfiles,
  openApp,
  openParentCenter,
  parentTab,
  passGate,
  readSave,
  reloadAndContinue,
  saveUntil,
  test,
  trackInto,
  typeGateAnswer,
  dismissNotice,
} from './helpers';

const parentGate = (page: Page) => page.getByRole('dialog', { name: '家长验证' });

/** 换声音要先把那一套下载好（完整的两套各有近 6000 个片段）：等到存档里真的换了，最多等 3 分钟 */
const waitVoice = (page: Page, id: string) => expect.poll(async () => (await readSave(page))?.settings?.voiceEn, { timeout: 180_000 }).toBe(id);

test.describe('家长中心（桌面）', () => {
  test.use({ viewport: { width: 1280, height: 860 } });

  test('入口：短按、按不到 3 秒都进不去；按满 3 秒还要过一道乘法题，答错可以重来，关掉就回小镇；键盘也能长按', async ({ page }) => {
    await openApp(page);
    await createCharacter(page, { nickname: '小莓' });
    await dismissGuide(page);
    const press = async (ms: number) => {
      const box = (await page.locator('.parent-btn').boundingBox())!;
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      await page.mouse.down();
      await page.waitForTimeout(ms);
      await page.mouse.up();
    };
    // 短按：什么也不发生
    await press(150);
    await page.waitForTimeout(3200);
    await expect(parentGate(page)).toHaveCount(0);
    await expect(page.locator('.room-editor')).toBeVisible();
    // 按住但不到 3 秒就松手
    await press(1600);
    await page.waitForTimeout(3200);
    await expect(parentGate(page)).toHaveCount(0);

    // 按满 3 秒：出现验证
    const box = (await page.locator('.parent-btn').boundingBox())!;
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await expect(parentGate(page)).toBeVisible({ timeout: 10_000 });
    await page.mouse.up();
    // 题目是两位数乘一位数，7 岁孩子一般还不会
    const question = await gateQuestion(page);
    expect(question.product).toBeGreaterThanOrEqual(78);
    // 答错：提示再试一次，不进入
    await typeGateAnswer(page, question.product === 0 ? 1 : question.product + 1);
    await expect(parentGate(page).locator('.gate-display')).toHaveText('再试一次');
    await expect(page.locator('.parent .parent-body .parent-tab')).toHaveCount(0);
    // 关掉验证：回到小镇，不留在半空的家长页
    await parentGate(page).getByRole('button', { name: '关闭', exact: true }).click();
    await expect(page.locator('.town-canvas')).toBeVisible();
    await expect(page.locator('.parent')).toHaveCount(0);

    // 键盘：聚焦后按住回车同样有效
    await page.locator('.parent-btn').focus();
    await page.keyboard.down('Enter');
    await expect(parentGate(page)).toBeVisible({ timeout: 10_000 });
    await page.keyboard.up('Enter');
    await passGate(page);
    await expect(page.locator('.parent')).toContainText('家长中心 · 只保存在本机');
    await expect(page.locator('.parent')).toContainText('连续 5 次独立答对后自动升一档');
    await parentTab(page, /练习报告/);
    await expect(page.locator('.parent')).toContainText('报告只描述练习情况，不是能力评价');
    await parentTab(page, /数据/);
    await expect(page.locator('.parent')).toContainText('本地存档无法保证永久存在');
    await expect(page.locator('.parent')).toContainText('请定期导出备份');
    // 家长中心里没有任何广告、外链或购买入口
    for (const name of [/角色/, /练习报告/, /设置/, /数据/]) {
      await parentTab(page, name);
      expect(await page.locator('.parent a[href], .parent iframe, .parent [src^="http"]').count(), `${name} 页签`).toBe(0);
    }
  });

  test('设置：课程范围、心愿比例、休息时间、声音动效都会保存；设了 PIN 以后用 PIN 进，输错不进', async ({ page }) => {
    await openApp(page);
    await createCharacter(page, { nickname: '小莓' });
    await dismissGuide(page);
    await openParentCenter(page);
    await parentTab(page, /设置/);

    await page.getByRole('button', { name: '二年级', exact: true }).click();
    await page.getByRole('button', { name: '偏英语', exact: true }).click();
    await page.getByRole('button', { name: '20 分钟', exact: true }).click();
    const tuned = await saveUntil(page, (save) => save.settings?.curriculum === 'g2' && save.settings?.subjectRatio === 'english' && save.settings?.restMinutes === 20);
    expect(tuned.settings).toMatchObject({ curriculum: 'g2', subjectRatio: 'english', restMinutes: 20 });
    await expect(page.getByRole('button', { name: '二年级', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByRole('button', { name: '偏英语', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByRole('button', { name: '20 分钟', exact: true })).toHaveAttribute('aria-pressed', 'true');
    // 关掉动效：页面随之进入「减少动效」状态
    await page.getByLabel(/动画与粒子特效/).uncheck();
    await expect(page.locator('html')).toHaveAttribute('data-motion', 'off');
    expect((await readSave(page))!.settings?.motion).toBe(false);
    await page.getByLabel(/动画与粒子特效/).check();
    await expect(page.locator('html')).toHaveAttribute('data-motion', 'on');

    // ── 设置 PIN：太短不收；设好后离开再进要输入 ──
    await page.getByRole('button', { name: /设置 PIN/ }).click();
    const pinDialog = page.getByRole('dialog', { name: '设置家长 PIN' });
    await pinDialog.getByLabel('新的 PIN').fill('12');
    await pinDialog.getByRole('button', { name: '保存' }).click();
    await dismissNotice(page, 'PIN 至少 4 位数字');
    // 弹窗还开着，可以接着改
    await pinDialog.getByLabel('新的 PIN').fill('2468');
    await pinDialog.getByRole('button', { name: '保存' }).click();
    await expect(pinDialog).toBeHidden();
    expect((await readSave(page))!.settings?.parentPin).toBe('2468');
    await expect(page.locator('.parent')).toContainText('PIN 只保存在这台设备上');

    await page.getByRole('button', { name: '回到小镇地图' }).click();
    await expect(page.locator('.town-canvas')).toBeVisible();
    await holdParentButton(page);
    await expect(parentGate(page).locator('.pin-dots')).toBeVisible();
    await expect(parentGate(page).locator('.gate-question')).toHaveCount(0);
    await passGate(page, '0000');
    await expect(parentGate(page).locator('.pin-dots')).toHaveClass(/shake/);
    await expect(parentGate(page).locator('.pin-dot.filled')).toHaveCount(0);
    await expect(page.locator('.parent .parent-body .parent-tab')).toHaveCount(0);
    await passGate(page, '2468');
    await expect(page.locator('.parent .parent-body .parent-tab')).toBeVisible();
    await expect(page.locator('html')).toHaveAttribute('data-motion', 'on');

    // ── 练习报告：没有记录时如实说「还没有」 ──
    await parentTab(page, /练习报告/);
    await expect(page.locator('.report-table')).toContainText('独立完成');
    await expect(page.locator('.parent')).toContainText('还没有练习记录');
  });

  test('英语朗读的声音：三套声音和「设备自带」可以在设置里切换、试听；游戏里读的就是选中的那一套，刷新后还在', async ({ page }) => {
    const voices = content.manifest.voices ?? [];
    expect(voices.length).toBeGreaterThanOrEqual(3);
    const label = (id: string) => voices.find((v) => v.id === id)!.label;
    const chip = (id: string) => page.getByRole('button', { name: label(id), exact: true });
    const preview = () => page.getByRole('button', { name: '试听选中的英语单词声音' }).click();
    const dressTile = (name: string) => page.locator('.salon-side .item-tile', { hasText: name }).first();
    /** 游戏播放了哪段语音：预加载之后音频从缓存播放，没有网络请求可看，VoiceEngine 把最后播放的片段记在 <html data-last-clip> 上 */
    const waitClip = async (name: string, trigger: () => Promise<void>) => {
      const [voice, key] = name.split('/');
      expect(await lastClipAfter(page, trigger), `应该播放语音片段 ${name}`).toBe(`voice.${voice}.${key}`);
    };
    const noClip = async (trigger: () => Promise<void>) => {
      expect(await lastClipAfter(page, trigger, 900), '不应播放语音片段').toBe('');
    };

    await openApp(page);
    await createCharacter(page, { nickname: '小莓' });
    await dismissGuide(page);
    const defaultId = content.defaultVoice();
    const other = voices.find((v) => v.id !== defaultId)!;
    expect(defaultId).not.toBe('system');

    // 新角色用清单里的默认声音：点一件衣服，读的是这套声音里的音频
    expect((await readSave(page))!.settings?.voiceEn).toBe(defaultId);
    await gotoScene(page, 'salon');
    await page.getByRole('tab', { name: /自由装扮/ }).click();
    await waitClip(`${defaultId}/blue-dress`, () => dressTile('blue dress').click());
    await expect(dressTile('blue dress')).toHaveClass(/selected/);

    // 家长中心：默认声音是选中的；换另一套并试听，读的是这套的片段；选「设备自带」后试听不再读片段
    await openParentCenter(page);
    await parentTab(page, /设置/);
    await expect(chip(defaultId)).toHaveAttribute('aria-pressed', 'true');
    await chip(other.id).click();
    await waitVoice(page, other.id);
    await expect(chip(other.id)).toHaveAttribute('aria-pressed', 'true');
    await waitClip(`${other.id}/strawberry`, preview);
    await page.getByRole('button', { name: '设备自带', exact: true }).click();
    await expect(page.getByRole('button', { name: '设备自带', exact: true })).toHaveAttribute('aria-pressed', 'true');
    expect((await saveUntil(page, (save) => save.settings?.voiceEn === 'system', '选「设备自带」没有保存')).settings?.voiceEn).toBe('system');
    await noClip(preview);

    // 回到游戏：选「设备自带」时点衣服不读语音片段
    await page.getByRole('button', { name: '回到小镇地图' }).click();
    await gotoScene(page, 'salon');
    await page.getByRole('tab', { name: /自由装扮/ }).click();
    await noClip(() => dressTile('pink dress').click());
    await expect(dressTile('pink dress')).toHaveClass(/selected/);

    // 再选回另一套声音：读的是这套声音的片段，刷新后设置还在
    await openParentCenter(page);
    await parentTab(page, /设置/);
    await chip(other.id).click();
    await waitVoice(page, other.id);
    await expect(chip(other.id)).toHaveAttribute('aria-pressed', 'true');
    await page.getByRole('button', { name: '回到小镇地图' }).click();
    await reloadAndContinue(page, '.town-canvas');
    expect((await readSave(page))!.settings?.voiceEn).toBe(other.id);
    // 重新打开时这一套近 6000 个片段要逐个查缓存，查完之前朗读先走设备语音：等下载提示收起再验证
    await expect(page.locator('.resource-download')).toBeHidden({ timeout: 180_000 });
    await gotoScene(page, 'salon');
    await page.getByRole('tab', { name: /自由装扮/ }).click();
    await waitClip(`${other.id}/yellow-dress`, () => dressTile('yellow dress').click());
  });

  test('默认声音换过之后：还停在上一任默认声音上的角色，家长中心有「换成新声音」；点了先下载好再切回默认，不打断别的设置', async ({ page }) => {
    test.setTimeout(300_000);
    const voices = content.manifest.voices ?? [];
    const main = voices.find((v) => v.role === 'main')!;
    // 默认声音换成 maisie 之前，新角色默认用的是 cori-bright
    const previous = voices.find((v) => v.id === 'cori-bright')!;
    expect(main.id).not.toBe(previous.id);
    const chip = (id: string) => page.getByRole('button', { name: voices.find((v) => v.id === id)!.label, exact: true });
    const switchButton = page.getByRole('button', { name: '把朗读声音换成新的默认声音' });

    await openApp(page);
    await createCharacter(page, { nickname: '小莓' });
    await dismissGuide(page);
    await closeAllDialogs(page);

    // 用默认声音的角色没有这个入口；换成上一任默认声音之后出现，并说明现在的默认是哪一套
    //（换过去要先把那一套近 6000 个片段下载好，所以等存档）
    await openParentCenter(page);
    await parentTab(page, /设置/);
    await expect(switchButton).toHaveCount(0);
    await chip(previous.id).click();
    await waitVoice(page, previous.id);
    await expect(page.locator('.parent')).toContainText(`默认的朗读声音现在是「${main.label}」`);
    // 点了之后换回默认声音，入口随之消失
    await switchButton.click();
    await waitVoice(page, main.id);
    await expect(chip(main.id)).toHaveAttribute('aria-pressed', 'true');
    await expect(switchButton).toHaveCount(0);
  });

  test('删除角色要输入昵称确认；昵称不对不删；删掉别的角色不影响正在玩的，删掉正在玩的会回到角色选择', async ({ page }) => {
    await openApp(page);
    await createCharacter(page, { nickname: '小草莓' });
    await dismissGuide(page);

    await openParentCenter(page);
    await parentTab(page, /角色/);
    await page.getByRole('button', { name: /新建角色/ }).click();
    await createCharacter(page, { nickname: '小云朵' }, true);
    await dismissGuide(page);
    const me = (await listProfiles(page))[0].characterId;

    // ── 正在玩小云朵，删掉不玩的小草莓 ──
    await openParentCenter(page);
    await parentTab(page, /角色/);
    await page.locator('.profile-row', { hasText: '小草莓' }).getByRole('button', { name: '删除', exact: true }).click();
    const confirm = page.getByRole('dialog', { name: '删除角色「小草莓」？' });
    await expect(confirm).toContainText('且无法恢复');
    await expect(confirm).toContainText('建议先在「数据」页导出备份');
    await confirm.getByLabel('输入昵称以确认删除').fill('小云朵');
    await confirm.getByRole('button', { name: '确认删除' }).click();
    await dismissNotice(page, '昵称不一致，没有删除');
    expect((await listProfiles(page)).map((p) => p.nickname).sort()).toEqual(['小云朵', '小草莓']);
    // 弹窗还开着，改对昵称再删
    await confirm.getByLabel('输入昵称以确认删除').fill('小草莓');
    await confirm.getByRole('button', { name: '确认删除' }).click();
    await expect(confirm).toBeHidden();
    await expect(page.locator('.toast-pill.show')).toContainText('角色已删除');
    expect((await listProfiles(page)).map((p) => p.nickname)).toEqual(['小云朵']);
    expect((await listProfiles(page))[0].characterId).toBe(me);
    // 正在玩的小云朵不受影响，还留在家长中心里
    await expect(page.locator('.profile-row', { hasText: '正在游玩' })).toBeVisible();

    // ── 删掉正在玩的角色：回到角色选择，一个角色都不剩 ──
    await page.locator('.profile-row', { hasText: '小云朵' }).getByRole('button', { name: '删除', exact: true }).click();
    await page.getByRole('dialog', { name: '删除角色「小云朵」？' }).getByLabel('输入昵称以确认删除').fill('小云朵');
    await page.getByRole('dialog', { name: '删除角色「小云朵」？' }).getByRole('button', { name: '确认删除' }).click();
    await expect(page.locator('.profiles')).toBeVisible();
    await expect(page.locator('.profile-card[data-profile]')).toHaveCount(0);
    expect(await listProfiles(page)).toEqual([]);
  });

  test('玩到家长设定的时间进入「晚安模式」：没有直接继续的出口，家长验证通过才能接着玩，进度都在', async ({ page }) => {
    await page.clock.install();
    await openApp(page);
    await createCharacter(page, { nickname: '小莓' });
    await dismissGuide(page);
    await gotoScene(page, 'salon');
    await openParentCenter(page);
    await parentTab(page, /设置/);
    await page.getByRole('button', { name: '10 分钟', exact: true }).click();
    await saveUntil(page, (save) => save.settings?.restMinutes === 10);
    await page.getByRole('button', { name: '回到小镇地图' }).click();
    await page.locator('.town-canvas [data-scene="home"]').click();
    await expect(page.locator('.room-editor')).toBeVisible();

    // 时间到了
    await page.clock.fastForward('10:05');
    const night = page.getByRole('dialog', { name: '晚安模式' });
    await expect(night).toBeVisible();
    await expect(night).toContainText('进度都保存好了');
    await expect(night).toContainText('家长带我继续');
    // 没有关闭按钮，也没有「再玩一会儿」之类的诱导
    await expect(night.getByRole('button', { name: '关闭', exact: true })).toHaveCount(0);
    await expect(night.getByRole('button')).toHaveCount(2);
    // 时间没到之前不会弹
    await page.clock.resume();

    // 家长验证没通过：仍然留在晚安模式
    await night.getByRole('button', { name: /家长带我继续/ }).click();
    await parentGate(page).getByRole('button', { name: '关闭', exact: true }).click();
    await expect(page.getByRole('dialog', { name: '晚安模式' })).toBeVisible();

    // 通过之后回到游戏，重新开始计时
    await page.getByRole('dialog', { name: '晚安模式' }).getByRole('button', { name: /家长带我继续/ }).click();
    await passGate(page);
    await expect(page.getByRole('dialog', { name: '晚安模式' })).toHaveCount(0);
    await expect(page.locator('.room-editor')).toBeVisible();
    await expect(page.locator('[data-hud="coins"]')).toHaveText('25');

    // 又到了：这次去休息 → 回到角色选择，下次还能继续
    await page.clock.fastForward('10:05');
    await expect(page.getByRole('dialog', { name: '晚安模式' })).toBeVisible();
    await page.getByRole('dialog', { name: '晚安模式' }).getByRole('button', { name: /我去休息啦/ }).click();
    await expect(page.locator('.profiles')).toBeVisible({ timeout: 15_000 });
    await expect(page.locator('.profile-card[data-profile]')).toHaveCount(1);
  });

  test('浏览器打不开本地存储：明确提示「临时试玩」，照样能玩、能导出，但不会谎报已经保存', async ({ browser }) => {
    const context = await browser.newContext({ viewport: { width: 1280, height: 860 }, locale: 'zh-CN' });
    const issues: string[] = [];
    try {
      await context.addInitScript(() => {
        Object.defineProperty(window, 'indexedDB', { value: undefined, configurable: true });
      });
      const page = await context.newPage();
      trackInto(issues, page);
      await openApp(page);
      await expect(page.getByRole('alert')).toContainText('临时试玩：这个浏览器打不开本地存储');
      await expect(page.getByRole('alert')).toContainText('关闭页面就会丢失');
      await createCharacter(page, { nickname: '小莓' });
      await dismissGuide(page);
      await expect(page.locator('.top-hud .chip-warn')).toHaveText(/临时试玩/);
      // 内存里照常玩
      await gotoScene(page, 'salon');
      await page.locator('.salon-side .item-tile').nth(1).click();
      await expect(page.locator('.salon-side .item-tile').nth(1)).toHaveClass(/selected/);

      await openParentCenter(page);
      await parentTab(page, /数据/);
      await expect(page.locator('.parent')).toContainText(/临时试玩：进度只在本次打开期间保留/);
      const file = await exportFromDataTab(page);
      expect(JSON.parse(file).profiles).toHaveLength(1);
      expect(issues).toEqual([]);

      // 关掉页面再打开：角色确实没有了（和提示说的一样），所以一定要导出备份
      await page.reload();
      await expect(page.getByRole('alert')).toContainText('临时试玩：这个浏览器打不开本地存储');
      await dismissNotice(page, '上次的角色存档找不到了');
      await expect(page.locator('.profile-card[data-profile]')).toHaveCount(0);
    } finally {
      await context.close();
    }
  });
});

/** 从家长中心「数据」页导出（不含照片），返回文件文本 */
async function exportFromDataTab(page: Page): Promise<string> {
  const waiting = page.waitForEvent('download');
  await page.getByRole('button', { name: /导出（不含照片图片）/ }).click();
  const download = await waiting;
  const path = await download.path();
  const { readFileSync } = await import('node:fs');
  return readFileSync(path!, 'utf8');
}
