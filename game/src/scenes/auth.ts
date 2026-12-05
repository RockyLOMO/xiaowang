/**
 * 登录 / 注册页（家长操作）。沿用游戏的童话画风；登录成功后进入角色选择。
 * 账号和角色是分开的：一个账号可以建多个角色。密码只发给同源的存档服务器，不保存在浏览器里。
 */
import type { Game } from '../game';
import { newOutfit } from '../core/default';
import type { Look } from '../core/types';
import { ApiError, NetworkError } from '../auth/api';
import { formatTime, h, mount } from '../ui/dom';
import { candyBtn, openModal } from '../ui/feedback';
import { bustNode } from '../ui/kit';
import type { Scene } from '../ui/shell';

const DEFAULT_LOOK: Look = { appearance: { skin: 'peach', eyes: 'violet' }, outfit: newOutfit({ dress: 'dress_pink' }) };

function errorText(e: unknown): string {
  if (e instanceof NetworkError) return '连不上存档服务器。请检查网络（或服务器有没有开）后再试。';
  if (e instanceof ApiError) return e.message;
  return '出了点小问题，请再试一次。';
}

export function authScene(game: Game): Scene {
  let host: HTMLElement | null = null;
  let mode: 'login' | 'register' = 'login';
  let message = '';
  let busy = false;

  const field = (id: string, label: string, type: 'text' | 'password', maxLength: number, autocomplete: string): HTMLElement =>
    h('label', { class: 'field-label' }, label, h('input', { class: 'text-input', id, type, maxlength: maxLength, autocomplete, autocapitalize: 'none', spellcheck: 'false' }));

  const render = (): void => {
    if (!host) return;
    const account = game.account;
    const username = field('auth-username', '账号名（3–24 个字母、数字）', 'text', 64, 'username');
    // 登录失效（被别的设备接管 / 过期）：表单里预填账号名，家长只用重新输入密码
    if (account.status === 'revoked' && account.user?.username) {
      const input = username.querySelector('input');
      if (input && !input.value) input.value = account.user.username;
    }
    const password = field('auth-password', '密码（至少 8 个字符）', 'password', 128, mode === 'login' ? 'current-password' : 'new-password');
    const again = field('auth-password-again', '再输一遍密码', 'password', 128, 'new-password');
    const invite = field('auth-invite', '邀请码（问管理员）', 'text', 128, 'off');
    const remember = h('label', { class: 'setting-row' }, h('span', null, '记住登录（30 天内不用再输密码）'), h('input', { id: 'auth-remember', type: 'checkbox' }));

    const value = (id: string): string => (host?.querySelector<HTMLInputElement>(`#${id}`)?.value ?? '').trim();
    const rememberOn = (): boolean => host?.querySelector<HTMLInputElement>('#auth-remember')?.checked ?? false;

    const submit = async (): Promise<void> => {
      if (busy) return;
      message = '';
      // 先把输入读出来：下面会重绘表单（按钮变成「请稍等…」），重绘后输入框就空了
      const name = value('auth-username');
      const pass = value('auth-password');
      const invite = value('auth-invite');
      const rememberLogin = rememberOn();
      if (mode === 'register') {
        if (pass !== value('auth-password-again')) {
          message = '两次输入的密码不一样。';
          render();
          return;
        }
        if (!invite) {
          message = '请输入邀请码。';
          render();
          return;
        }
      }
      busy = true;
      render();
      try {
        if (mode === 'register') {
          await game.account.register(name, pass, invite);
          game.goHome();
          return;
        }
        const result = await game.account.signIn(name, pass, rememberLogin);
        if (result.status === 'ok') {
          game.goHome();
          return;
        }
        const lastSeen = result.otherDeviceLastSeenAt ? `（那边最后一次操作：${formatTime(new Date(result.otherDeviceLastSeenAt).getTime())}）` : '';
        openModal({
          title: '这个账号正在另一台设备上玩',
          className: 'modal-warn',
          content: h('div', null, h('p', null, `同一个账号同一时间只能在一台设备上玩${lastSeen}。`), h('p', { class: 'muted' }, '切换到这台设备后，那台设备会立刻退出登录，它没有保存到云端的进度不会自动合并。')),
          actions: [
            {
              label: '切换到这台设备',
              variant: 'pink',
              onClick: () => {
                void game.account
                  .takeover(result.takeoverToken, rememberLogin)
                  .then(() => game.goHome())
                  .catch((e: unknown) => {
                    message = errorText(e);
                    render();
                  });
              },
            },
            { label: '先不登录', variant: 'cream' },
          ],
        });
      } catch (e) {
        message = errorText(e);
      } finally {
        busy = false;
        render();
      }
    };

    mount(
      host,
      h(
        'div',
        { class: 'auth' },
        h(
          'section',
          { class: 'glass-card auth-card' },
          h('div', { class: 'auth-head' }, h('div', { class: 'hero-art', 'aria-hidden': 'true' }, bustNode(game, DEFAULT_LOOK, 120)), h('div', null, h('h1', { class: 'game-title' }, '苏小莓的梦幻小镇'), h('p', { class: 'game-sub' }, '家长登录 · Sign in'))),
          account.status === 'online' || account.status === 'offline'
            ? h(
                'div',
                { class: 'auth-form' },
                h('p', null, `已经登录账号「${account.user?.username ?? ''}」。`),
                candyBtn('回到小镇', 'pink', () => game.goHome()),
              )
            : h(
                'form',
                { class: 'auth-form', onsubmit: (e: Event) => { e.preventDefault(); void submit(); } },
                h(
                  'div',
                  { class: 'auth-tabs', role: 'tablist' },
                  h('button', { type: 'button', role: 'tab', class: `tab-btn${mode === 'login' ? ' active' : ''}`, 'aria-selected': mode === 'login' ? 'true' : 'false', onclick: () => { mode = 'login'; message = ''; render(); } }, '登录'),
                  h('button', { type: 'button', role: 'tab', class: `tab-btn${mode === 'register' ? ' active' : ''}`, 'aria-selected': mode === 'register' ? 'true' : 'false', onclick: () => { mode = 'register'; message = ''; render(); } }, '注册'),
                ),
                account.serverUnreachable ? h('div', { class: 'banner banner-warn', role: 'alert' }, '连不上存档服务器。登录和注册需要联网；如果你以前在这台设备上登录过，可以先离线继续玩。') : null,
                username,
                password,
                mode === 'register' ? again : remember,
                mode === 'register' ? invite : null,
                message ? h('p', { class: 'auth-message', role: 'alert' }, message) : null,
                h('div', { class: 'row' }, candyBtn(busy ? '请稍等…' : mode === 'login' ? '登录' : '注册并登录', 'pink', () => void submit(), { type: 'submit', disabled: busy })),
              ),
          h('p', { class: 'foot-note' }, '账号由家长保管。进度默认保存在服务器上，换一台设备登录同一个账号可以接着玩。'),
        ),
      ),
    );
  };

  return {
    mount(root) {
      host = root;
      render();
    },
    unmount() {
      host = null;
    },
  };
}
