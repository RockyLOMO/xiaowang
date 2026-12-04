import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { content, createCharacter, dismissGuide, expect, expectHealthyPage, gotoScene, lastClipAfter, openApp, test } from './helpers';

/**
 * 25 号方案 §8：启动加载、预加载和语音播放的实测（截图存到 docs/game/29-voice-preload-playtest/）。
 * - 冷启动：进度是真实的份数和字节数，整套声音下载完才出现「开始游戏」；每个片段正好请求一次；
 * - 进入游戏后播放语音走缓存，不再发请求；同一个标签页里刷新（热启动）也不联网、不再要求点击；
 * - 声音文件损坏时页面不出错，英语屋的题目改成文字显示，不卡住孩子。
 */
const OUT = join('..', 'docs', 'game', '29-voice-preload-playtest');

test('冷启动把整套声音下载好才出现「开始游戏」；进入后播放语音不再发请求；刷新后热启动不联网', async ({ page }) => {
  test.setTimeout(300_000);
  mkdirSync(OUT, { recursive: true });
  await page.setViewportSize({ width: 1366, height: 768 });
  const requested: string[] = [];
  page.on('request', (request) => {
    if (/\/assets\/audio\/voice\/[^/]+\/[^/]+\.mp3$/.test(request.url())) requested.push(request.url());
  });
  await openApp(page);
  await page.getByRole('button', { name: /开始创建我的角色/ }).click();
  const next = page.getByRole('button', { name: '下一步 →' });
  for (let step = 0; step < 5; step++) await next.click();
  await page.getByRole('button', { name: /拿到钥匙/ }).click();

  const loading = page.locator('#loading-root');
  await expect(loading).toBeVisible();
  await expect(loading.locator('[data-loading-stage]')).toContainText('Loading voices');
  await expect(loading.locator('[data-loading-stage]')).toContainText('正在加载声音');
  const voiceId = content.defaultVoice();
  const total = content.manifest.assets.filter((asset) => asset.type === 'audio' && asset.voice === voiceId).length;
  expect(total).toBeGreaterThan(1000);
  // 进度里的份数和字节数都是真实的；全部下载完才到 100%，才出现「开始游戏」
  await expect.poll(() => loading.locator('[data-loading-count]').textContent(), { timeout: 180_000, message: '进度应停在「总数 / 总数」' }).toMatch(new RegExp(`^${total} / ${total} · [\\d.]+ / [\\d.]+ MiB$`));
  await expect(loading.locator('[data-loading-bar]')).toHaveAttribute('aria-valuenow', '100');
  const start = loading.getByRole('button', { name: /Start Game/ });
  await expect(start).toBeVisible();
  await page.screenshot({ path: join(OUT, 'loading-ready-1366x768.png'), animations: 'disabled' });
  expect(new Set(requested).size, '每个片段正好请求一次').toBe(total);
  expect(requested.length).toBe(total);
  await start.click();
  await expect(loading).toBeHidden();
  await expect(page.locator('.room-editor')).toBeVisible();
  await dismissGuide(page);

  // 进入之后：点衣服播放的是缓存里的片段，不再发请求
  const before = requested.length;
  await gotoScene(page, 'salon');
  await page.getByRole('tab', { name: /自由装扮/ }).click();
  const clip = await lastClipAfter(page, () => page.locator('.salon-side .item-tile', { hasText: 'blue dress' }).first().click());
  expect(clip).toBe(`voice.${voiceId}.blue-dress`);
  expect(requested.length, '预加载之后播放语音不应再发请求').toBe(before);

  // 刷新：资源全部命中缓存，不再联网，也不再要求点「开始游戏」
  await page.reload();
  await expect(page.locator('.salon')).toBeVisible({ timeout: 60_000 });
  await expect(loading).toBeHidden();
  expect(requested.length, '热启动不应联网').toBe(before);
  await expectHealthyPage(page);
});

test('声音文件损坏时页面不出错：英语屋的题目改成文字显示，不卡住孩子', async ({ page }) => {
  test.setTimeout(300_000);
  mkdirSync(OUT, { recursive: true });
  await page.setViewportSize({ width: 1366, height: 768 });
  // 所有语音片段都返回一段不是音频的内容：加载阶段不算失败（HTTP 200），播放时解码失败
  await page.route('**/assets/audio/voice/**/*.mp3', (route) => route.fulfill({ status: 200, contentType: 'audio/mpeg', body: 'this is not audio' }));
  await openApp(page);
  await createCharacter(page);
  await dismissGuide(page);
  await gotoScene(page, 'english');
  const board = page.getByRole('region', { name: '英语练习' });
  // 播放失败后题目以文字显示，选项不再被锁住（「听题目」还在，可以重试）
  await expect(board.locator('.english-question [lang="en"]')).toBeVisible({ timeout: 30_000 });
  await expect(board.locator('.english-option').first()).toBeEnabled();
  await page.screenshot({ path: join(OUT, 'english-text-fallback-1366x768.png'), animations: 'disabled' });
  await expectHealthyPage(page);
});
