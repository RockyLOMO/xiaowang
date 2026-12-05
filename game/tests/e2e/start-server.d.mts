import type { ChildProcess } from 'node:child_process';

export const repoRoot: string;
export const defaultDist: string;
export const dataDirFor: (port: number) => string;
export function startServer(port: number, dist?: string, extraEnv?: Record<string, string>): ChildProcess;
export function killServer(port: number): boolean;
export function waitForHealth(port: number, timeoutMs?: number): Promise<void>;
