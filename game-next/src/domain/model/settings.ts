/**
 * 家长设置的默认值与校验。读取存档、家长中心修改设置都走同一个函数，
 * 保证任何一条路径写进存档的设置都是合法的。
 */
import type { ContentCatalog } from '../content/catalog';
import type { Tier } from './base';
import type { Settings } from './state';

export function defaultSettings(restMinutes: number): Settings {
  return {
    curriculum: 'both',
    subjectRatio: 'even',
    englishMode: 'listening',
    tierCap: { en: 5, math: 5 },
    skillWhitelist: [],
    autoAdjust: true,
    sound: true,
    bgm: true,
    voice: true,
    systemVoice: true,
    reducedMotion: false,
    restMinutes,
    sessionLimitMinutes: 0,
    parentPin: '',
  };
}

const MAX_REST_MINUTES = 180;
const MAX_SESSION_MINUTES = 240;
const PIN_LENGTH = 8;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function oneOf<T extends string>(value: unknown, options: readonly T[], fallback: T): T {
  return options.includes(value as T) ? (value as T) : fallback;
}

/**
 * 以 base 为底，把 input 里合法的字段盖上去。不认识的字段、越界的数字、非法的枚举值一律忽略。
 * 返回 base 本身（同一个对象）表示什么都没变。
 */
export function sanitizeSettings(base: Settings, input: unknown, catalog: ContentCatalog): Settings {
  if (!isRecord(input)) return base;
  const next = { ...base, tierCap: { ...base.tierCap } };
  let changed = false;
  const set = <K extends keyof Settings>(key: K, value: Settings[K]): void => {
    if (next[key] === value) return;
    next[key] = value;
    changed = true;
  };
  if ('curriculum' in input) set('curriculum', oneOf(input.curriculum, ['g1', 'g2', 'both'] as const, base.curriculum));
  if ('subjectRatio' in input) set('subjectRatio', oneOf(input.subjectRatio, ['even', 'math', 'english'] as const, base.subjectRatio));
  if ('englishMode' in input) set('englishMode', oneOf(input.englishMode, ['listening', 'listenRead', 'reading'] as const, base.englishMode));
  if ('tierCap' in input) {
    const cap = isRecord(input.tierCap) ? input.tierCap : {};
    const tier = (value: unknown, fallback: Tier): Tier => (isTierValue(value) ? value : fallback);
    next.tierCap = { en: tier(cap.en, base.tierCap.en), math: tier(cap.math, base.tierCap.math) };
    if (next.tierCap.en !== base.tierCap.en || next.tierCap.math !== base.tierCap.math) changed = true;
  }
  if ('skillWhitelist' in input) {
    const list = Array.isArray(input.skillWhitelist) ? input.skillWhitelist : [];
    const whitelist = [...new Set(list.filter((id): id is string => typeof id === 'string' && catalog.families.has(id)))];
    if (whitelist.length !== base.skillWhitelist.length || whitelist.some((id, index) => id !== base.skillWhitelist[index])) {
      next.skillWhitelist = whitelist;
      changed = true;
    }
  }
  for (const key of ['autoAdjust', 'sound', 'bgm', 'voice', 'systemVoice', 'reducedMotion'] as const) {
    if (key in input && typeof input[key] === 'boolean') set(key, input[key] as boolean);
  }
  if ('restMinutes' in input && typeof input.restMinutes === 'number' && Number.isFinite(input.restMinutes)) {
    set('restMinutes', Math.max(0, Math.min(MAX_REST_MINUTES, Math.trunc(input.restMinutes))));
  }
  if ('sessionLimitMinutes' in input && typeof input.sessionLimitMinutes === 'number' && Number.isFinite(input.sessionLimitMinutes)) {
    set('sessionLimitMinutes', Math.max(0, Math.min(MAX_SESSION_MINUTES, Math.trunc(input.sessionLimitMinutes))));
  }
  if ('parentPin' in input && typeof input.parentPin === 'string') set('parentPin', input.parentPin.replace(/\D/g, '').slice(0, PIN_LENGTH));
  return changed ? next : base;
}

function isTierValue(value: unknown): value is 1 | 2 | 3 | 4 | 5 {
  return value === 1 || value === 2 || value === 3 || value === 4 || value === 5;
}
