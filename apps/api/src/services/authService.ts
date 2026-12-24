import type {
  MembershipDto,
  PaletteColor,
  SessionPayload,
  SignInInput,
  SignUpInput,
  UserDto,
} from '@ttb/shared';
import { toIsoUtc } from '@ttb/shared';
import type { PrismaClient, Session, User } from '@prisma/client';
import { env, SESSION_IDLE_MS } from '../env';
import { randomHex, randomToken, sha256Hex } from '../lib/crypto';
import { ConflictError, RateLimitError, UnauthenticatedError } from '../lib/errors';
import { hashPassword, needsRehash, verifyPassword } from '../lib/password';
import { withTransaction, type Tx } from '../lib/transaction';
import { rateLimitService, secondsUntil } from './rateLimitService';

export interface SessionMeta {
  ip?: string | null;
  userAgent?: string | null;
}

export interface SessionBundle {
  session: Session;
  rawToken: string;
  csrfToken: string;
}

export interface SignInResult extends SessionPayload {
  session: Session;
  rawToken: string;
  csrfToken: string;
}

export function toUserDto(user: User): UserDto {
  return {
    id: user.id,
    email: user.email,
    displayName: user.displayName,
    avatarColor: user.avatarColor as PaletteColor,
    timezone: user.timezone,
    createdAt: toIsoUtc(user.createdAt),
    lastSeenAt: user.lastSeenAt ? toIsoUtc(user.lastSeenAt) : null,
    // FR-23 — null until the address is verified; never gates an action.
    emailVerifiedAt: user.emailVerifiedAt ? toIsoUtc(user.emailVerifiedAt) : null,
  };
}

/** Account lockout counter key — the email is hashed so the table holds no PII (§7.4). */
export function loginAccountKey(email: string): string {
  return `login:acct:${sha256Hex(email.toLowerCase())}`;
}

export function authIpKey(ip: string): string {
  return `auth:ip:${ip}`;
}

/**
 * Creates a session row. Only `sha256(token)` is persisted — the raw token lives in the
 * cookie and nowhere else (§7.1).
 */
export async function createSession(
  tx: Tx,
  userId: string,
  meta: SessionMeta = {},
): Promise<SessionBundle> {
  const rawToken = randomToken(32);
  const csrfToken = randomHex(32);
  const now = new Date();
  const session = await tx.session.create({
    data: {
      userId,
      tokenHash: sha256Hex(rawToken),
      csrfToken,
      createdAt: now,
      lastUsedAt: now,
      expiresAt: new Date(now.getTime() + SESSION_IDLE_MS),
      ip: meta.ip ? meta.ip.slice(0, 64) : null,
      userAgent: meta.userAgent ? meta.userAgent.slice(0, 255) : null,
    },
  });
  return { session, rawToken, csrfToken };
}

export async function buildSessionPayload(
  prisma: PrismaClient,
  user: User,
): Promise<SessionPayload> {
  const memberships = await prisma.membership.findMany({
    where: { userId: user.id },
    include: { workspace: { select: { id: true, name: true, slug: true } } },
    orderBy: { joinedAt: 'asc' },
  });

  const mapped: MembershipDto[] = memberships.map((membership) => ({
    workspaceId: membership.workspaceId,
    workspaceName: membership.workspace.name,
    workspaceSlug: membership.workspace.slug,
    role: membership.role,
    lastVisitedAt: membership.lastVisitedAt ? toIsoUtc(membership.lastVisitedAt) : null,
  }));

  // "Remembers the last workspace" (FR-06): the most recently visited membership wins.
  const mostRecent = [...memberships]
    .filter((membership) => membership.lastVisitedAt !== null)
    .sort(
      (a, b) =>
        (b.lastVisitedAt?.getTime() ?? 0) - (a.lastVisitedAt?.getTime() ?? 0),
    )[0];

  return {
    user: toUserDto(user),
    memberships: mapped,
    lastWorkspaceId: mostRecent?.workspaceId ?? mapped[0]?.workspaceId ?? null,
  };
}

/**
 * FR-01 sign-up. Creates the account and an authenticated session in one transaction.
 * The default display name is the email local part (§3.2).
 */
export async function signUp(
  prisma: PrismaClient,
  input: SignUpInput,
  meta: SessionMeta = {},
): Promise<{ user: User; session: Session; rawToken: string; csrfToken: string }> {
  const email = input.email.toLowerCase();

  const existing = await prisma.user.findUnique({ where: { email }, select: { id: true } });
  if (existing) throw new ConflictError('EMAIL_TAKEN');

  const passwordHash = await hashPassword(input.password);
  const displayName = input.displayName?.trim() || email.split('@')[0] || 'Member';

  try {
    return await withTransaction(
      prisma,
      async (tx) => {
        const user = await tx.user.create({
          data: { email, passwordHash, displayName },
        });
        const bundle = await createSession(tx, user.id, meta);
        return { user, ...bundle };
      },
      { retryOn: [] },
    );
  } catch (error) {
    if ((error as { code?: string }).code === 'P2002') throw new ConflictError('EMAIL_TAKEN');
    throw error;
  }
}

/**
 * FR-01 sign-in with the lockout path of §6(b):
 *   1. if the account already has `LOGIN_FAIL_LIMIT` failures in the window → 429 AUTH_LOCKED
 *   2. wrong email or password → count a failure and return **one generic** 401
 *   3. success → rotate the session (new row, old one revoked), clear the failure counter
 */
export async function signIn(
  prisma: PrismaClient,
  input: SignInInput,
  meta: SessionMeta = {},
  previousToken?: string | null,
): Promise<SignInResult> {
  const email = input.email.toLowerCase();
  const accountKey = loginAccountKey(email);
  const windowSec = env.LOGIN_FAIL_WINDOW_MIN * 60;

  const lockout = await rateLimitService.peek(prisma, accountKey, windowSec, env.LOGIN_FAIL_LIMIT);
  if (!lockout.allowed) {
    throw new RateLimitError('AUTH_LOCKED', secondsUntil(lockout.resetAt));
  }

  const user = await prisma.user.findUnique({ where: { email } });
  const passwordOk = user ? await verifyPassword(user.passwordHash, input.password) : false;

  if (!user || !passwordOk) {
    await rateLimitService.hit(prisma, accountKey, windowSec, env.LOGIN_FAIL_LIMIT);
    throw new UnauthenticatedError('INVALID_CREDENTIALS');
  }

  const rehash = needsRehash(user.passwordHash);
  const freshHash = rehash ? await hashPassword(input.password) : null;

  const result = await withTransaction(prisma, async (tx) => {
    // Rotation: any session referenced by the presented cookie is revoked (fixation defence).
    if (previousToken) {
      await tx.session.updateMany({
        where: { tokenHash: sha256Hex(previousToken), revokedAt: null },
        data: { revokedAt: new Date() },
      });
    }
    const bundle = await createSession(tx, user.id, meta);
    const updated = await tx.user.update({
      where: { id: user.id },
      data: {
        lastSeenAt: new Date(),
        ...(freshHash ? { passwordHash: freshHash } : {}),
      },
    });
    return { user: updated, ...bundle };
  });

  await rateLimitService.reset(prisma, accountKey);

  const payload = await buildSessionPayload(prisma, result.user);
  return {
    ...payload,
    session: result.session,
    rawToken: result.rawToken,
    csrfToken: result.csrfToken,
  };
}

/** FR-02: server-side invalidation. The row is kept (revoked) for audit. */
export async function signOut(prisma: PrismaClient, sessionId: string): Promise<void> {
  await prisma.session.updateMany({
    where: { id: sessionId, revokedAt: null },
    data: { revokedAt: new Date() },
  });
}

export async function getMe(prisma: PrismaClient, userId: string): Promise<SessionPayload> {
  const user = await prisma.user.findUnique({ where: { id: userId } });
  if (!user) throw new UnauthenticatedError();
  return buildSessionPayload(prisma, user);
}

/** Profile settings (S14): display name, avatar colour, timezone. */
export async function updateProfile(
  prisma: PrismaClient,
  userId: string,
  input: { displayName?: string; avatarColor?: string; timezone?: string },
): Promise<UserDto> {
  const user = await prisma.user.update({
    where: { id: userId },
    data: {
      ...(input.displayName ? { displayName: input.displayName } : {}),
      ...(input.avatarColor ? { avatarColor: input.avatarColor } : {}),
      ...(input.timezone ? { timezone: input.timezone } : {}),
    },
  });
  return toUserDto(user);
}

export const authService = {
  signUp,
  signIn,
  signOut,
  getMe,
  updateProfile,
  buildSessionPayload,
  createSession,
  toUserDto,
  loginAccountKey,
  authIpKey,
};
