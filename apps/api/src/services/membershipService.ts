import type { MemberDto, PaletteColor, Role } from '@ttb/shared';
import { canManageMember, toIsoUtc } from '@ttb/shared';
import type { Membership, PrismaClient, User } from '@prisma/client';
import { ConflictError, ForbiddenError, NotFoundError, UnprocessableError } from '../lib/errors';
import { withTransaction, type Tx } from '../lib/transaction';
import { record } from './activityService';

export function toMemberDto(membership: Membership, user: User): MemberDto {
  return {
    userId: user.id,
    displayName: user.displayName,
    email: user.email,
    avatarColor: user.avatarColor as PaletteColor,
    role: membership.role as Role,
    joinedAt: toIsoUtc(membership.joinedAt),
  };
}

/**
 * Locks the current Owner rows for the workspace and returns their ids.
 *
 * `SELECT count(*) … FOR UPDATE` is rejected by PostgreSQL (aggregates cannot be locked),
 * so we lock the rows and count them in JS — same serialisation, same guarantee (§4.3).
 */
async function lockOwnerIds(tx: Tx, workspaceId: string): Promise<string[]> {
  const rows = await tx.$queryRaw<Array<{ id: string }>>`
    SELECT id FROM memberships
    WHERE workspace_id = ${workspaceId}::uuid AND role = 'OWNER'
    FOR UPDATE
  `;
  return rows.map((row) => row.id);
}

export async function countOwners(prisma: PrismaClient, workspaceId: string): Promise<number> {
  return prisma.membership.count({ where: { workspaceId, role: 'OWNER' } });
}

/** Any member may read the member list — it also powers the assignee picker. */
export async function list(prisma: PrismaClient, workspaceId: string): Promise<MemberDto[]> {
  const memberships = await prisma.membership.findMany({
    where: { workspaceId },
    include: { user: true },
    orderBy: [{ role: 'asc' }, { joinedAt: 'asc' }],
  });
  return memberships.map((membership) => toMemberDto(membership, membership.user));
}

export interface ChangeRoleParams {
  workspaceId: string;
  targetUserId: string;
  role: Role;
  actorId: string;
  actorRole: Role;
}

/** FR-07: Admin+ may change roles; an Admin may not touch an Owner; the last Owner is protected. */
export async function changeRole(
  prisma: PrismaClient,
  params: ChangeRoleParams,
): Promise<MemberDto> {
  const { workspaceId, targetUserId, role, actorId, actorRole } = params;

  const target = await prisma.membership.findUnique({
    where: { workspaceId_userId: { workspaceId, userId: targetUserId } },
    include: { user: true },
  });
  if (!target) throw new NotFoundError();

  const permission = canManageMember(actorRole, target.role as Role, role);
  if (!permission.allowed) {
    throw permission.code === 'FORBIDDEN_ROLE'
      ? new ForbiddenError('FORBIDDEN_ROLE')
      : new UnprocessableError('ROLE_NOT_ALLOWED');
  }

  if (target.role === role) return toMemberDto(target, target.user);

  const updated = await withTransaction(prisma, async (tx) => {
    if (target.role === 'OWNER' && role !== 'OWNER') {
      const owners = await lockOwnerIds(tx, workspaceId);
      if (owners.length <= 1) throw new ConflictError('LAST_OWNER');
    }

    const next = await tx.membership.update({
      where: { id: target.id },
      data: { role },
    });

    await record(tx, {
      workspaceId,
      actorId,
      verb: 'member.role_changed',
      entityType: 'membership',
      entityId: target.id,
      changes: { role: { from: target.role, to: role }, userId: { from: null, to: targetUserId } },
    });

    return next;
  });

  return toMemberDto(updated, target.user);
}

export interface RemoveMemberParams {
  workspaceId: string;
  targetUserId: string;
  actorId: string;
  actorRole: Role;
}

/**
 * FR-07: removing a member keeps their tasks and marks them unassigned (§3.3).
 * Both the unassignment and the membership delete happen in one transaction.
 */
export async function removeMember(
  prisma: PrismaClient,
  params: RemoveMemberParams,
): Promise<void> {
  const { workspaceId, targetUserId, actorId, actorRole } = params;

  const target = await prisma.membership.findUnique({
    where: { workspaceId_userId: { workspaceId, userId: targetUserId } },
  });
  if (!target) throw new NotFoundError();

  const permission = canManageMember(actorRole, target.role as Role);
  if (!permission.allowed) {
    throw permission.code === 'FORBIDDEN_ROLE'
      ? new ForbiddenError('FORBIDDEN_ROLE')
      : new UnprocessableError('ROLE_NOT_ALLOWED');
  }

  await withTransaction(prisma, async (tx) => {
    if (target.role === 'OWNER') {
      const owners = await lockOwnerIds(tx, workspaceId);
      if (owners.length <= 1) throw new ConflictError('LAST_OWNER');
    }

    const unassigned = await tx.task.updateMany({
      where: { workspaceId, assigneeId: targetUserId, deletedAt: null },
      data: { assigneeId: null, updatedById: actorId },
    });

    await tx.membership.delete({ where: { id: target.id } });

    await record(tx, {
      workspaceId,
      actorId,
      verb: 'member.removed',
      entityType: 'membership',
      entityId: target.id,
      changes: {
        userId: { from: targetUserId, to: null },
        role: { from: target.role, to: null },
        unassignedTasks: { from: null, to: unassigned.count },
      },
    });
  });
}

export const membershipService = {
  list,
  changeRole,
  removeMember,
  countOwners,
  toMemberDto,
};
