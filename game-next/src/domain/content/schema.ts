/**
 * 一个很小的结构校验器：够用来校验内容 JSON 的形状，不引入 Ajv 之类的依赖。
 * 跨文件的引用检查（物品 ID、技能族 ID 是否存在等）在 validate.ts 里单独写。
 */

export type Schema =
  | 'string'
  | 'number'
  | 'integer'
  | 'boolean'
  | 'null'
  | 'unknown'
  | { enum: readonly (string | number)[] }
  | { num: 'number' | 'integer'; min?: number; max?: number }
  | { array: Schema; min?: number; max?: number }
  | { object: Record<string, Schema>; optional?: readonly string[]; closed?: boolean }
  | { dict: Schema }
  | { tuple: readonly Schema[] }
  | { union: readonly Schema[] };

export interface ContentIssue {
  path: string;
  message: string;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** 校验一个值；有问题就写进 errors，返回是否通过 */
export function check(schema: Schema, value: unknown, path: string, errors: ContentIssue[]): boolean {
  if (typeof schema === 'string') {
    switch (schema) {
      case 'string':
        if (typeof value !== 'string') return bad(errors, path, '应为字符串');
        return true;
      case 'number':
        if (typeof value !== 'number' || !Number.isFinite(value)) return bad(errors, path, '应为有限数字');
        return true;
      case 'integer':
        if (typeof value !== 'number' || !Number.isInteger(value)) return bad(errors, path, '应为整数');
        return true;
      case 'boolean':
        if (typeof value !== 'boolean') return bad(errors, path, '应为布尔值');
        return true;
      case 'null':
        if (value !== null) return bad(errors, path, '应为 null');
        return true;
      default:
        return true;
    }
  }
  if ('enum' in schema) {
    if (!schema.enum.some((option) => option === value)) {
      return bad(errors, path, `应为 ${schema.enum.map(String).join(' / ')} 之一`);
    }
    return true;
  }
  if ('num' in schema) {
    const base: Schema = schema.num === 'integer' ? 'integer' : 'number';
    if (!check(base, value, path, errors)) return false;
    const n = value as number;
    if (schema.min !== undefined && n < schema.min) return bad(errors, path, `不应小于 ${schema.min}`);
    if (schema.max !== undefined && n > schema.max) return bad(errors, path, `不应大于 ${schema.max}`);
    return true;
  }
  if ('array' in schema) {
    if (!Array.isArray(value)) return bad(errors, path, '应为数组');
    if (schema.min !== undefined && value.length < schema.min) return bad(errors, path, `至少 ${schema.min} 项`);
    if (schema.max !== undefined && value.length > schema.max) return bad(errors, path, `最多 ${schema.max} 项`);
    let ok = true;
    value.forEach((item, index) => {
      if (!check(schema.array, item, `${path}[${index}]`, errors)) ok = false;
    });
    return ok;
  }
  if ('object' in schema) {
    if (!isPlainObject(value)) return bad(errors, path, '应为对象');
    const optional = new Set(schema.optional ?? []);
    let ok = true;
    for (const [key, sub] of Object.entries(schema.object)) {
      if (!(key in value)) {
        if (!optional.has(key)) {
          bad(errors, `${path}.${key}`, '缺少必填字段');
          ok = false;
        }
      } else if (!check(sub, value[key], `${path}.${key}`, errors)) {
        ok = false;
      }
    }
    if (schema.closed) {
      for (const key of Object.keys(value)) {
        if (!(key in schema.object)) {
          bad(errors, `${path}.${key}`, '多出来的字段（拼错了？）');
          ok = false;
        }
      }
    }
    return ok;
  }
  if ('dict' in schema) {
    if (!isPlainObject(value)) return bad(errors, path, '应为对象');
    let ok = true;
    for (const [key, item] of Object.entries(value)) {
      if (!check(schema.dict, item, `${path}.${key}`, errors)) ok = false;
    }
    return ok;
  }
  if ('tuple' in schema) {
    if (!Array.isArray(value)) return bad(errors, path, '应为数组');
    if (value.length !== schema.tuple.length) return bad(errors, path, `应为 ${schema.tuple.length} 项`);
    let ok = true;
    schema.tuple.forEach((sub, index) => {
      if (!check(sub, value[index], `${path}[${index}]`, errors)) ok = false;
    });
    return ok;
  }
  // union：任意一个分支通过即可；都不通过时报最外层的问题
  for (const option of schema.union) {
    const scratch: ContentIssue[] = [];
    if (check(option, value, path, scratch)) return true;
  }
  return bad(errors, path, '不符合任何一种允许的结构');
}

function bad(errors: ContentIssue[], path: string, message: string): boolean {
  errors.push({ path, message });
  return false;
}
