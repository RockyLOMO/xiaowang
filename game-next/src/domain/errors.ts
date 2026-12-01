/**
 * 领域错误。命令处理不抛异常给界面看，而是返回带错误码的结果；
 * 只有「不应该发生」的程序错误才向外抛。
 */
export type ErrorCode =
  | 'CHARACTER_NOT_FOUND'
  | 'LIMIT_EXCEEDED'
  | 'INVALID_INPUT'
  | 'NOT_FOUND'
  | 'ALREADY_DONE'
  | 'NOT_ALLOWED'
  | 'NOT_OWNED'
  | 'INSUFFICIENT_COINS'
  | 'CANNOT_PLACE'
  | 'NOT_UNLOCKED'
  | 'LOCKED'
  | 'REVISION_CONFLICT'
  | 'STORAGE';

export class DomainError extends Error {
  readonly code: ErrorCode;

  constructor(code: ErrorCode, message = code) {
    super(message);
    this.name = 'DomainError';
    this.code = code;
  }
}

/** 命令结果：成功带值，失败带错误码和给人看的说明 */
export type Ok<T> = { ok: true; value: T };
export type Failed = { ok: false; code: ErrorCode; message: string };
export type Result<T> = Ok<T> | Failed;

export function ok<T>(value: T): Ok<T> {
  return { ok: true, value };
}

export function fail(code: ErrorCode, message?: string): Failed {
  return { ok: false, code, message: message ?? code };
}

/** 文本清理：去掉控制字符和尖括号并限制长度。昵称、宠物名等外部输入一律先过这里，显示时仍只用 textContent。 */
export function cleanText(text: unknown, max: number): string {
  if (typeof text !== 'string') return '';
  return text.replace(/[\u0000-\u001f\u007f<>]/g, '').trim().slice(0, max);
}
