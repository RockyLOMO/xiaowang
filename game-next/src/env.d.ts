/// <reference types="vite/client" />

/**
 * 由 vite.config.ts 的 define 注入：开发服务器和测试构建为 true，正式构建为 false。
 * 正式构建里它是字面量 false，调试桥相关代码会被整体剔除（见 src/app/debugSnapshot.ts）。
 */
declare const __XW_DEBUG__: boolean;
