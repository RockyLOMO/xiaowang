import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { SUB, content, createCharacter, dismissGuide, expect, expectHealthyPage, gotoScene, lastClipAfter, openApp, registerAccount, test } from './helpers';

/**
 * 25 号方案 §8：启动加载、预加载和语音播放的实测（截图存到 docs/game/29-voice-preload-playtest/）。
 * - 冷启动：进度是真实的份数和字节数，进入游戏时下载可继续在后台进行；每个片段正好请求一次；
 *   只下载选中的这一套声音，别的声音包的音频不请求；
 * - 进入游戏后播放语音走缓存，不再发请求；同一个标签页里刷新（热启动）也不联网、不再要求点击；
 * - 声音文件损坏时页面不出错，英语屋的题目改成文字显示，不卡住孩子。
 */
const OUT = join('..', 'docs', 'game', '29-voice-preload-playtest');

test('打开登录页即后台下载声音；进入后播放语音不再发请求；刷新后热启动不联网', async ({ page }, testInfo) => {
  test.setTimeout(300_000);
  await page.setViewportSize({ width: 1366, height: 768 });
  const requested: string[] = [];
  let releaseSlowClip!: () => void;
  const slowClip = new Promise<void>((resolve) => { releaseSlowClip = resolve; });
  await page.route('**/assets/audio/voice/*/blue-dress.mp3', async (route) => {
    await slowClip;
    await route.continue();
  });
  await page.addInitScript(() => {
    const voice = { name: 'Test local English', lang: 'en-GB', localService: true } as SpeechSynthesisVoice;
    Object.defineProperty(speechSynthesis, 'getVoices', { value: () => [voice] });
    Object.defineProperty(SpeechSynthesisUtterance.prototype, 'voice', { set: () => undefined });
    Object.defineProperty(speechSynthesis, 'speak', { value: (utterance: SpeechSynthesisUtterance) => {
      document.documentElement.dataset.testSystemSpeech = utterance.text;
      utterance.dispatchEvent(new Event('start'));
      utterance.dispatchEvent(new Event('end'));
    } });
  });
  page.on('request', (request) => {
    if (/\/assets\/audio\/voice\/[^/]+\/[^/]+\.mp3$/.test(request.url())) requested.push(request.url());
  });
  const backgroundRequest = page.waitForRequest((request) => /\/assets\/audio\/voice\/[^/]+\/[^/]+\.mp3$/.test(request.url()), { timeout: 15_000 });
  await page.goto(SUB);
  await expect(page.getByRole('tab', { name: '注册' })).toBeVisible();
  await backgroundRequest;
  await expect(page.locator('#loading-root')).toBeHidden();
  await registerAccount(page);
  await page.getByRole('button', { name: /开始创建我的角色/ }).click();
  const next = page.getByRole('button', { name: '下一步 →' });
  for (let step = 0; step < 5; step++) await next.click();
  await page.getByRole('button', { name: /拿到钥匙/ }).click();

  const loading = page.locator('#loading-root');
  await expect(loading).toBeVisible();
  await loading.getByRole('button', { name: /Start Game/ }).click();
  await expect(loading).toBeHidden();
  await expect(page.locator('.room-editor')).toBeVisible();
  await dismissGuide(page);

  const panel = page.locator('.resource-download');
  await panel.locator('summary').click();
  await expect(panel.getByRole('progressbar')).toBeVisible();
  await expect(panel.locator('.resource-download-body')).toContainText(/\d+%/);
  await page.screenshot({ path: testInfo.outputPath('background-download.png'), animations: 'disabled' });
  await gotoScene(page, 'salon');
  await page.getByRole('tab', { name: /自由装扮/ }).click();
  const dress = page.locator('.salon-side .item-tile', { hasText: 'blue dress' }).first();
  await dress.click();
  await expect(page.locator('html')).toHaveAttribute('data-test-system-speech', /blue dress/i);

  releaseSlowClip();
  await expect(panel).toBeHidden({ timeout: 180_000 });
  const voiceId = content.defaultVoice();
  const total = content.manifest.assets.filter((asset) => asset.type === 'audio' && asset.voice === voiceId).length;
  const before = requested.length;
  expect(new Set(requested).size).toBe(total);
  expect(before).toBe(total);
  // 只下载这一套声音：清单里还有别的声音包，但它们的音频一个都不请求
  expect(content.manifest.voices?.some((v) => v.status === 'ready' && v.id !== voiceId), '清单里应该还有别的声音包').toBe(true);
  expect(requested.every((url) => url.includes(`/assets/audio/voice/${voiceId}/`)), '只下载选中的这一套声音').toBe(true);
  const clip = await lastClipAfter(page, () => dress.click());
  expect(clip).toBe(`voice.${voiceId}.blue-dress`);
  expect(requested.length).toBe(before);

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
