/**
 * 工程注册表（26 号方案 §3、§5.1）：各工程的目录、端到端端口、静态部署路径和用例超时。
 * 根脚本（check-env.ps1、setup.ps1、browser.mjs）和各工程的 playwright.config.ts 都从这里取，
 * 端口和路径只写这一处。类型声明见 projects.d.mts。
 */

/** 不指定工程时默认操作原版 game/；其余工程冻结，只在显式指定时安装、启动或验证 */
export const DEFAULT_PROJECT = 'game';

export const PROJECTS = Object.freeze({
  // 单例时限 240 秒：每个用例都是全新浏览器，要先注册账号（scrypt）再把整套声音（5963 个片段、约 126 MiB）预加载一遍，
  // 光冷启动就要 1–1.5 分钟；原来的 120 秒已经贴着线（实测 108–114 秒），加上账号后必然超时
  game: Object.freeze({ dir: 'game', port: 4179, basePath: '/xiaowang/', dist: 'dist', timeout: 240_000 }),
  'game-next': Object.freeze({ dir: 'game-next', port: 4180, basePath: '/sub/', dist: 'dist-e2e', timeout: 60_000 }),
  // 原来和 game 共用 4179，改成 4182 避免两个工程同时跑端到端时连到对方的服务
  'game-s1': Object.freeze({ dir: 'game-s1', port: 4182, basePath: '/xiaowang/', dist: 'dist', timeout: 120_000 }),
  prototypes: Object.freeze({ dir: 'prototypes', port: 4187, basePath: '/', dist: 'dist', timeout: 60_000 }),
});

export const PROJECT_NAMES = Object.freeze(Object.keys(PROJECTS));

/** 只接受白名单里的工程名：不传用默认的 game，传了未知的名字直接报错，不接受任意路径拼接 */
export function resolveProject(name = DEFAULT_PROJECT) {
  const project = PROJECTS[name];
  if (!project) throw new Error(`未知工程「${name}」，只支持：${PROJECT_NAMES.join('、')}`);
  return { name, ...project };
}

/** 端到端服务的地址。E2E_PORT 可以临时换一个端口错开；只监听回环地址 */
export function projectOrigin(name = DEFAULT_PROJECT, env = process.env) {
  const project = resolveProject(name);
  const port = Number(env.E2E_PORT ?? project.port);
  return { ...project, port, origin: `http://127.0.0.1:${port}` };
}
