/** 已实现的题目生成器 ID。委托模板的 generator 字段只能取这里的值，content:check 会核对。 */
export const GENERATOR_IDS = ['salon.outfit', 'bakery.count'] as const;
export type GeneratorId = (typeof GENERATOR_IDS)[number];
