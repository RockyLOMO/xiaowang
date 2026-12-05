import type { Server } from 'node:https';
import type { ChildProcess } from 'node:child_process';
import { join } from 'node:path';

/** 找不到 OpenSSL 时返回 null（用例据此跳过，并如实记为未验证） */
export function findOpenSsl(): string | null;
export function ensureCertificate(certDir: string): { key: string; cert: string };
/** 证书公钥的 SPKI 指纹（base64 的 SHA-256），给 `--ignore-certificate-errors-spki-list` 用 */
export function spkiFingerprint(certPath: string): string;
export function startHttpsProxy(listenPort: number, backendPort: number, certDir: string): Server;
