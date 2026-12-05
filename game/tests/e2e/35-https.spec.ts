/**
 * 28 号方案批次 F：HTTPS 部署形态。
 * 反向代理终止 TLS（自签名证书，测试专用）→ 转发给本机服务端（TRUST_PROXY=loopback）。
 * 验证：会话 Cookie 带 Secure；Service Worker 在 HTTPS 下注册并接管（断网能重新打开）；
 * 照片按哈希单独上传（安全上下文里才有 crypto.subtle）；接口和静态文件在子路径下都正常。
 *
 * 本机没有受信任的证书。Chrome 启动时带上 `--ignore-certificate-errors-spki-list=<证书公钥指纹>`：
 * 浏览器把这一张证书当成有效证书（而不是「忽略证书错误」——那样页面不算安全上下文，SW 和 crypto.subtle 都不可用）。
 * 即便如此这也只验证「HTTPS + 反代」这条链路本身，不能代替真实证书下的验收。
 */
import { expect as rawExpect, test as rawTest, type Page } from '@playwright/test';
import type { ChildProcess } from 'node:child_process';
import { request as httpsRequest } from 'node:https';
import { join } from 'node:path';
import { closeAllDialogs, createCharacter, dismissGuide, gotoScene, passStartGate, readSave, registerAccount } from './helpers';
import { ensureCertificate, findOpenSsl, spkiFingerprint, startHttpsProxy } from './https-proxy.mjs';
import { dataDirFor, startServer } from './start-server.mjs';

const BACKEND = 4195;
const PROXY = 4196;
const ORIGIN = `https://localhost:${PROXY}`;
const BASE = `${ORIGIN}/xiaowang/`;
const TLS_DIR = join(dataDirFor(BACKEND), 'tls');

// 先把证书生成出来（同步），再按它的公钥指纹给这个文件的浏览器加启动参数。
// 没有 OpenSSL 时不生成，用例自己 skip。
const TRUST_ARGS = (() => {
  if (!findOpenSsl()) return [];
  try {
    return [`--ignore-certificate-errors-spki-list=${spkiFingerprint(ensureCertificate(TLS_DIR).cert)}`];
  } catch {
    return [];
  }
})();
rawTest.use({ launchOptions: { args: TRUST_ARGS } });

function health(): Promise<boolean> {
  return new Promise((resolve) => {
    const req = httpsRequest(`${ORIGIN}/healthz`, { rejectUnauthorized: false }, (res) => {
      res.resume();
      resolve(res.statusCode === 200);
    });
    req.on('error', () => resolve(false));
    req.end();
  });
}

async function waitForHealth(timeoutMs = 30_000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await health()) return;
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error('HTTPS 代理没有起来');
}

const cloud = (page: Page) =>
  page.evaluate(async () => {
    const list = (await (await fetch('api/v1/saves', { credentials: 'same-origin', headers: { 'x-dreamtown-request': '1' } })).json()) as { saves: Array<{ characterId: string }> };
    const id = list.saves[0]?.characterId;
    if (!id) return null;
    const one = (await (await fetch(`api/v1/saves/${id}`, { credentials: 'same-origin', headers: { 'x-dreamtown-request': '1' } })).json()) as { bundle: { profiles: Array<{ album: Array<{ pngRef?: { sha256: string }; pngDataUrl?: string }> }> } };
    return one.bundle.profiles[0];
  });

rawTest('HTTPS + 反向代理：Secure Cookie、Service Worker 离线重开、照片按哈希上传', async ({ browser }) => {
  rawTest.setTimeout(600_000);
  rawTest.skip(TRUST_ARGS.length === 0, '本机没有 OpenSSL（或证书生成失败），生成不了测试证书：HTTPS 形态未验证');
  let server: ChildProcess | null = null;
  let proxy: ReturnType<typeof startHttpsProxy> | null = null;
  const context = await browser.newContext({ viewport: { width: 1366, height: 768 }, locale: 'zh-CN', timezoneId: 'Asia/Shanghai' });
  try {
    server = startServer(BACKEND, undefined, { TRUST_PROXY: 'loopback', COOKIE_SECURE: 'auto' });
    proxy = startHttpsProxy(PROXY, BACKEND, TLS_DIR);
    await waitForHealth();

    const page = await context.newPage();
    await page.goto(BASE);
    await registerAccount(page);
    // 浏览器认为这是安全上下文（证书按「有效」处理，不是「忽略错误」）
    rawExpect(await page.evaluate(() => window.isSecureContext)).toBe(true);
    const cookie = (await context.cookies()).find((c) => c.name === 'dt_session')!;
    rawExpect(cookie).toMatchObject({ secure: true, httpOnly: true, sameSite: 'Lax' });

    await createCharacter(page);
    await dismissGuide(page);
    await rawExpect.poll(() => page.evaluate(() => Boolean(navigator.serviceWorker?.controller)), { timeout: 20_000 }).toBe(true);

    // 拍一张照片：安全上下文里按哈希单独上传
    await gotoScene(page, 'salon');
    await page.getByRole('tab', { name: /拍照/ }).click();
    await page.getByRole('button', { name: /咔嚓！保存到相册/ }).click();
    // 拍照是异步的（导出图片 + 写入存档）：等到「照片已经存进相册」的弹窗再读存档
    await rawExpect(page.getByRole('dialog', { name: /咔嚓！/ })).toBeVisible({ timeout: 15_000 });
    await closeAllDialogs(page);
    rawExpect((await readSave(page))!.album[0].hasPng).toBe(true);
    await page.goto(BASE);
    await rawExpect.poll(async () => (await cloud(page))?.album[0]?.pngRef?.sha256, { timeout: 30_000 }).toMatch(/^[a-f0-9]{64}$/);
    rawExpect((await cloud(page))!.album[0].pngDataUrl).toBeUndefined();

    // 断网重新打开：页面和声音都来自缓存
    await context.setOffline(true);
    try {
      await page.reload();
      await rawExpect(page.locator('.account-bar')).toHaveAttribute('data-account-status', 'offline');
      await page.getByRole('button', { name: /继续/ }).first().click();
      // 资源全部命中缓存、这个标签页刚才已经点过一次：不再要求点击；第一次没过这道门时才显示按钮
      await passStartGate(page);
      // 「继续」回到上次离开的场景（这条用例里是美妆间），不一定是小屋：等任意场景挂上来
      await page.waitForSelector('#app[data-game-scene]', { timeout: 30_000 });
    } finally {
      await context.setOffline(false);
    }
  } finally {
    await context.close();
    proxy?.close();
    server?.kill();
  }
});
