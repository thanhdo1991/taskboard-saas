import { describe, expect, it } from 'vitest';
import { hashOptions, hashPassword, needsRehash, parseHashParams, verifyPassword } from './password';

describe('argon2id password hashing', () => {
  it('produces an encoded argon2id hash that is not the plaintext', async () => {
    const hash = await hashPassword('Passw0rd!');
    expect(hash).not.toContain('Passw0rd!');
    expect(hash.startsWith('$argon2id$')).toBe(true);
  });

  it('uses the parameters from env', async () => {
    const hash = await hashPassword('Passw0rd!');
    const parsed = parseHashParams(hash);
    expect(parsed).not.toBeNull();
    expect(parsed?.algorithm).toBe('argon2id');
    expect(parsed?.memoryCost).toBe(hashOptions().memoryCost);
    expect(parsed?.timeCost).toBe(hashOptions().timeCost);
    expect(parsed?.parallelism).toBe(hashOptions().parallelism);
  });

  it('verifies the correct password and rejects a wrong one', async () => {
    const hash = await hashPassword('Passw0rd!');
    expect(await verifyPassword(hash, 'Passw0rd!')).toBe(true);
    expect(await verifyPassword(hash, 'passw0rd!')).toBe(false);
    expect(await verifyPassword(hash, '')).toBe(false);
  });

  it('produces a different hash for the same password (unique salt)', async () => {
    const first = await hashPassword('Passw0rd!');
    const second = await hashPassword('Passw0rd!');
    expect(first).not.toBe(second);
    expect(await verifyPassword(second, 'Passw0rd!')).toBe(true);
  });

  it('fails closed on a tampered or malformed hash', async () => {
    const hash = await hashPassword('Passw0rd!');
    const tampered = `${hash.slice(0, -4)}AAAA`;
    expect(await verifyPassword(tampered, 'Passw0rd!')).toBe(false);
    expect(await verifyPassword('not-a-hash', 'Passw0rd!')).toBe(false);
    expect(await verifyPassword('', 'Passw0rd!')).toBe(false);
  });

  it('needsRehash is false at the current parameters', async () => {
    const hash = await hashPassword('Passw0rd!');
    expect(needsRehash(hash)).toBe(false);
  });

  it('needsRehash is true when the parameters differ or the hash is unusable', () => {
    expect(needsRehash('$argon2id$v=19$m=4096,t=1,p=1$c2FsdA$aGFzaA')).toBe(true);
    expect(needsRehash('$argon2i$v=19$m=4096,t=1,p=1$c2FsdA$aGFzaA')).toBe(true);
    expect(needsRehash('garbage')).toBe(true);
  });

  it('parseHashParams rejects malformed input', () => {
    expect(parseHashParams('')).toBeNull();
    expect(parseHashParams('$argon2id$v=19$m=1,t=1$salt$hash')).toBeNull();
    expect(parseHashParams('$argon2id$v=19$m=1,t=1,p=1$salt')).toBeNull();
  });
});
