import argon2 from 'argon2';
import { env } from '../env';

export interface PasswordHashOptions {
  memoryCost: number;
  timeCost: number;
  parallelism: number;
}

/** argon2id parameters, all three tunable from env so they can be raised later (§7.3). */
export function hashOptions(): PasswordHashOptions {
  return {
    memoryCost: env.ARGON2_MEMORY_KIB,
    timeCost: env.ARGON2_TIME_COST,
    parallelism: env.ARGON2_PARALLELISM,
  };
}

export async function hashPassword(plain: string): Promise<string> {
  return argon2.hash(plain, { type: argon2.argon2id, ...hashOptions() });
}

/**
 * Verifies a password against an encoded argon2id hash.
 * Never throws: a malformed hash is simply "not a match".
 */
export async function verifyPassword(hash: string, plain: string): Promise<boolean> {
  if (!hash || !plain) return false;
  try {
    return await argon2.verify(hash, plain);
  } catch {
    return false;
  }
}

export interface ParsedHash {
  algorithm: string;
  version: number;
  memoryCost: number;
  timeCost: number;
  parallelism: number;
}

/** `$argon2id$v=19$m=19456,t=2,p=1$<salt>$<hash>` → its parameters. */
export function parseHashParams(hash: string): ParsedHash | null {
  const parts = hash.split('$');
  if (parts.length < 6) return null;
  const algorithm = parts[1] ?? '';
  const versionPart = parts[2] ?? '';
  const paramsPart = parts[3] ?? '';
  if (algorithm !== 'argon2id' || !versionPart.startsWith('v=')) return null;

  const params = new Map<string, number>();
  for (const pair of paramsPart.split(',')) {
    const [key, value] = pair.split('=');
    if (!key || value === undefined) continue;
    params.set(key, Number.parseInt(value, 10));
  }
  const memoryCost = params.get('m');
  const timeCost = params.get('t');
  const parallelism = params.get('p');
  if (memoryCost === undefined || timeCost === undefined || parallelism === undefined) return null;

  return {
    algorithm,
    version: Number.parseInt(versionPart.slice(2), 10),
    memoryCost,
    timeCost,
    parallelism,
  };
}

/** `true` when the stored hash was produced with weaker parameters than we use today. */
export function needsRehash(hash: string): boolean {
  const parsed = parseHashParams(hash);
  if (!parsed) return true;
  const current = hashOptions();
  return (
    parsed.memoryCost !== current.memoryCost ||
    parsed.timeCost !== current.timeCost ||
    parsed.parallelism !== current.parallelism
  );
}
