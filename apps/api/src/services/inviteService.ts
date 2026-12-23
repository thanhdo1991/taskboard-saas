import type {
  AcceptInviteResponse,
  InviteCreateResponse,
  InviteDto,
  InvitePreviewDto,
  InviteResolutionState,
  InviteState,
  PaletteColor,
  Role,
  UserSummary,
} from '@ttb/shared';
import { INVITE_TTL_DAYS, canInviteWithRole, toIsoUtc } from '@ttb/shared';
import type { Invite, PrismaClient } from '@prisma/client';
import { env } from '../env';
import { randomHex, sha256Hex } from '../lib/crypto';
import {
  ConflictError,
  GoneError,
  NotFoundError,
  UnprocessableError,
} from '../lib/errors';
import { withTransaction } from '../lib/transaction';
import { record } from './activityService';
import { buildInviteEmail, emailService } from './email';
import { toMembershipSummary, toWorkspaceDto } from './workspaceService';

/** Expiry is computed, never stored (§3.2). */
export function derivedState(invite: Invite, now: Date = new Date()): InviteState {
  if (invite.status === 'ACCEPTED') return 'ACCEPTED';
  if (invite.status === 'REVOKED') return 'REVOKED';
  return invite.expiresAt.getTime() <= now.getTime() ? 'EXPIRED' : 'PENDING';
}

function toUserSummary(user: { id: string; displayName: string; avatarColor: string } | null): UserSummary | null {
  if (!user) return null;
  return {
    id: user.id,
    displayName: user.displayName,
    avatarColor: user.avatarColor as PaletteColor,
  };
}

export function toInviteDto(invite: Invite, invitedBy: UserSummary | null): InviteDto {
  return {
    id: invite.id,
    email: invite.email,
    role: invite.role as Role,
    expiresAt: toIsoUtc(invite.expiresAt),
    state: derivedState(invite),
    createdAt: toIsoUtc(invite.createdAt),
    invitedBy,
  };
}

export interface CreateInviteParams {
  workspaceId: string;
  actorId: string;
  actorRole: Role;
  email: string;
  role: Role;
}

/**
 * FR-04: single-use token, stored only as a SHA-256 hash, 7-day expiry, copyable link.
 * Email is best-effort — the link is returned in the response either way (PRD Q6).
 */
export async function create(
  prisma: PrismaClient,
  params: CreateInviteParams,
): Promise<InviteCreateResponse> {
  const { workspaceId, actorId, actorRole, role } = params;
  const email = params.email.toLowerCase();

  if (!canInviteWithRole(actorRole, role)) {
    throw new UnprocessableError('ROLE_NOT_ALLOWED');
  }

  const existingUser = await prisma.user.findUnique({ where: { email }, select: { id: true } });
  if (existingUser) {
    const membership = await prisma.membership.findUnique({
      where: { workspaceId_userId: { workspaceId, userId: existingUser.id } },
      select: { id: true },
    });
    if (membership) throw new ConflictError('ALREADY_MEMBER');
  }

  const pending = await prisma.invite.findFirst({
    where: { workspaceId, email, status: 'PENDING', expiresAt: { gt: new Date() } },
    select: { id: true },
  });
  if (pending) throw new ConflictError('INVITE_EXISTS');

  const rawToken = randomHex(32);
  const expiresAt = new Date(Date.now() + INVITE_TTL_DAYS * 24 * 60 * 60 * 1000);

  const { invite, workspaceName, inviter } = await withTransaction(prisma, async (tx) => {
    const workspace = await tx.workspace.findUnique({ where: { id: workspaceId } });
    if (!workspace) throw new NotFoundError();

    const created = await tx.invite.create({
      data: {
        workspaceId,
        email,
        role,
        tokenHash: sha256Hex(rawToken),
        status: 'PENDING',
        expiresAt,
        invitedById: actorId,
      },
    });

    await record(tx, {
      workspaceId,
      actorId,
      verb: 'invite.created',
      entityType: 'invite',
      entityId: created.id,
      changes: { email: { from: null, to: email }, role: { from: null, to: role } },
    });

    const actor = await tx.user.findUnique({ where: { id: actorId } });
    return { invite: created, workspaceName: workspace.name, inviter: actor };
  });

  const inviteUrl = `${env.WEB_ORIGIN}/invites/${rawToken}`;

  if (inviter) {
    try {
      await emailService.sendInvite(
        buildInviteEmail({
          to: email,
          workspaceName,
          inviterName: inviter.displayName,
          role,
          inviteUrl,
        }),
      );
    } catch {
      // Email is never allowed to block an invite (§1.2).
    }
  }

  return { invite: toInviteDto(invite, toUserSummary(inviter)), inviteUrl };
}

/** Pending invites list for the admin screen (FR-04). */
export async function listPending(
  prisma: PrismaClient,
  workspaceId: string,
  includeAll = false,
): Promise<InviteDto[]> {
  const invites = await prisma.invite.findMany({
    where: { workspaceId, ...(includeAll ? {} : { status: 'PENDING' }) },
    orderBy: { createdAt: 'desc' },
  });
  if (invites.length === 0) return [];

  const inviterIds = Array.from(new Set(invites.map((invite) => invite.invitedById)));
  const inviters = await prisma.user.findMany({
    where: { id: { in: inviterIds } },
    select: { id: true, displayName: true, avatarColor: true },
  });
  const inviterMap = new Map(inviters.map((user) => [user.id, toUserSummary(user)]));

  return invites.map((invite) => toInviteDto(invite, inviterMap.get(invite.invitedById) ?? null));
}

export async function revoke(
  prisma: PrismaClient,
  params: { workspaceId: string; inviteId: string; actorId: string },
): Promise<InviteDto> {
  const { workspaceId, inviteId, actorId } = params;

  const invite = await prisma.invite.findFirst({ where: { id: inviteId, workspaceId } });
  if (!invite) throw new NotFoundError();
  if (invite.status !== 'PENDING') throw new ConflictError('INVITE_NOT_PENDING');

  const updated = await withTransaction(prisma, async (tx) => {
    const next = await tx.invite.update({
      where: { id: invite.id },
      data: { status: 'REVOKED', revokedAt: new Date(), revokedById: actorId },
    });
    await record(tx, {
      workspaceId,
      actorId,
      verb: 'invite.revoked',
      entityType: 'invite',
      entityId: invite.id,
      changes: { status: { from: 'PENDING', to: 'REVOKED' } },
    });
    return next;
  });

  const inviter = await prisma.user.findUnique({
    where: { id: updated.invitedById },
    select: { id: true, displayName: true, avatarColor: true },
  });

  return toInviteDto(updated, toUserSummary(inviter));
}

/**
 * Public invite preview (S4). Distinguishes the four states the PRD asks for:
 * `VALID | EXPIRED | USED | REVOKED` (FR-04).
 */
export async function resolveByToken(
  prisma: PrismaClient,
  rawToken: string,
): Promise<InvitePreviewDto> {
  const invite = await prisma.invite.findUnique({
    where: { tokenHash: sha256Hex(rawToken) },
    include: { workspace: { select: { name: true } } },
  });
  if (!invite) throw new NotFoundError();

  let state: InviteResolutionState;
  if (invite.status === 'ACCEPTED') state = 'USED';
  else if (invite.status === 'REVOKED') state = 'REVOKED';
  else if (invite.expiresAt.getTime() <= Date.now()) state = 'EXPIRED';
  else state = 'VALID';

  if (state !== 'VALID') return { state };

  const inviter = await prisma.user.findUnique({
    where: { id: invite.invitedById },
    select: { displayName: true },
  });

  return {
    state,
    workspaceName: invite.workspace.name,
    role: invite.role as Role,
    inviterName: inviter?.displayName,
    email: invite.email,
    expiresAt: toIsoUtc(invite.expiresAt),
  };
}

/**
 * FR-05: joins the workspace with the invite's role. Runs under `FOR UPDATE` on the invite
 * row so a double-click cannot accept twice (the second call sees `ACCEPTED` → 410).
 */
export async function accept(
  prisma: PrismaClient,
  rawToken: string,
  userId: string,
): Promise<AcceptInviteResponse> {
  return withTransaction(prisma, async (tx) => {
    const locked = await tx.$queryRaw<Array<{ id: string }>>`
      SELECT id FROM invites WHERE token_hash = ${sha256Hex(rawToken)} FOR UPDATE
    `;
    const inviteId = locked[0]?.id;
    if (!inviteId) throw new NotFoundError();

    const invite = await tx.invite.findUnique({
      where: { id: inviteId },
      include: { workspace: true },
    });
    if (!invite) throw new NotFoundError();

    if (invite.status === 'ACCEPTED') throw new GoneError('INVITE_USED');
    if (invite.status === 'REVOKED') throw new GoneError('INVITE_REVOKED');
    if (invite.expiresAt.getTime() <= Date.now()) throw new GoneError('INVITE_EXPIRED');

    const user = await tx.user.findUnique({ where: { id: userId } });
    if (!user) throw new NotFoundError();
    if (user.email.toLowerCase() !== invite.email.toLowerCase()) {
      throw new ConflictError('INVITE_EMAIL_MISMATCH');
    }

    const existing = await tx.membership.findUnique({
      where: { workspaceId_userId: { workspaceId: invite.workspaceId, userId } },
    });

    const membership =
      existing ??
      (await tx.membership.create({
        data: {
          workspaceId: invite.workspaceId,
          userId,
          role: invite.role,
          invitedById: invite.invitedById,
          lastVisitedAt: new Date(),
        },
      }));

    await tx.invite.update({
      where: { id: invite.id },
      data: { status: 'ACCEPTED', acceptedAt: new Date(), acceptedById: userId },
    });

    await record(tx, {
      workspaceId: invite.workspaceId,
      actorId: userId,
      verb: 'invite.accepted',
      entityType: 'invite',
      entityId: invite.id,
      changes: { role: { from: null, to: invite.role }, email: { from: null, to: invite.email } },
    });

    if (!existing) {
      await record(tx, {
        workspaceId: invite.workspaceId,
        actorId: userId,
        verb: 'member.added',
        entityType: 'membership',
        entityId: membership.id,
        changes: { role: { from: null, to: invite.role } },
      });
    }

    return {
      workspace: toWorkspaceDto(invite.workspace),
      membership: toMembershipSummary(membership),
    };
  });
}

export const inviteService = {
  create,
  listPending,
  revoke,
  resolveByToken,
  accept,
  derivedState,
  toInviteDto,
};
