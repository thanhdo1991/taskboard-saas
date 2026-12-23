import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';

/** 32 random bytes, URL-safe — session tokens, CSRF tokens and invite tokens (§7.1). */
export function randomToken(bytes = 32): string {
  return randomBytes(bytes).toString('base64url');
}

/** 32 random bytes, hex — CSRF tokens and invite tokens are hex so they survive copy/paste. */
export function randomHex(bytes = 32): string {
  return randomBytes(bytes).toString('hex');
}

export function sha256Hex(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

/** Constant-time string comparison (CSRF check, token comparison). */
export function safeEqual(a: string, b: string): boolean {
  const left = Buffer.from(a, 'utf8');
  const right = Buffer.from(b, 'utf8');
  if (left.length !== right.length) return false;
  return timingSafeEqual(left, right);
}

/**
 * URL-safe slug for a workspace (§3.2): lowercase, ASCII, dashes.
 * `slugify('Acme Inc.')` → `'acme-inc'`
 */
export function slugify(name: string): string {
  const normalized = name
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  return normalized.length > 0 ? normalized : 'workspace';
}

/**
 * Task key prefix from a project name (§3.5): `General` → `GEN`, `Website` → `WEB`.
 * Uppercase A–Z/0–9, first 3 characters, padded to 3, first character forced to a letter,
 * `PRJ` as the fallback.
 */
export function keyPrefixFrom(name: string): string {
  const cleaned = name
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^A-Za-z0-9]/g, '')
    .toUpperCase();

  if (cleaned.length === 0) return 'PRJ';

  let prefix = cleaned.slice(0, 3);
  if (!/^[A-Z]/.test(prefix)) prefix = `P${prefix}`.slice(0, 3);
  if (prefix.length < 3) prefix = prefix.padEnd(3, 'X');
  return prefix.slice(0, 3);
}

/** Six-character suffix for a workspace slug so duplicate names never collide. */
export function slugSuffix(): string {
  return randomHex(3);
}
