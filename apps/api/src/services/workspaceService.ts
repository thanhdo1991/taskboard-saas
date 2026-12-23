import type {
  MembershipDto,
  MembershipSummary,
  UpdateWorkspaceInput,
  WorkspaceCreateResponse,
  WorkspaceDetailDto,
  WorkspaceDto,
} from '@ttb/shared';
import {
  DEFAULT_PROJECT_COLOR,
  DEFAULT_PROJECT_NAME,
  toIsoUtc,
  type CreateWorkspaceInput,
  type Role,
} from '@ttb/shared';
import type { Membership, PrismaClient, Workspace } from '@prisma/client';
import { keyPrefixFrom, slugify, slugSuffix } from '../lib/crypto';
import { AppError, NotFoundError } from '../lib/errors';
import { withTransaction } from '../lib/transaction';
import { record } from './activityService';
import { toProjectDto } from './projectService';

export function toWorkspaceDto(workspace: Workspace): WorkspaceDto {
  return {
    id: workspace.id,
    name: workspace.name,
    slug: workspace.slug,
    description: workspace.description,
    createdAt: toIsoUtc(workspace.createdAt),
    updatedAt: toIsoUtc(workspace.updatedAt),
  };
}

export function toMembershipSummary(membership: Membership): MembershipSummary {
  return {
    id: membership.id,
    workspaceId: membership.workspaceId,
    userId: membership.userId,
    role: membership.role as Role,
    joinedAt: toIsoUtc(membership.joinedAt),
  };
}

async function allocateSlug(prisma: PrismaClient, name: string): Promise<string> {
  const base = slugify(name);
  let slug = `${base}-${slugSuffix()}`;
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const existing = await prisma.workspace.findUnique({ where: { slug }, select: { id: true } });
    if (!existing) return slug;
    slug = `${base}-${slugSuffix()}`;
  }
  return slug;
}

/**
 * FR-03 / US-04: workspace + Owner membership + the default `General` project, all in one
 * transaction, plus the `workspace.created` activity event (§6(c)).
 */
export async function createWorkspace(
  prisma: PrismaClient,
  userId: string,
  input: CreateWorkspaceInput,
): Promise<WorkspaceCreateResponse> {
  const slug = await allocateSlug(prisma, input.name);

  return withTransaction(prisma, async (tx) => {
    const workspace = await tx.workspace.create({
      data: {
        name: input.name,
        description: input.description ?? null,
        slug,
        createdById: userId,
        updatedById: userId,
      },
    });

    const now = new Date();
    const membership = await tx.membership.create({
      data: {
        workspaceId: workspace.id,
        userId,
        role: 'OWNER',
        joinedAt: now,
        lastVisitedAt: now,
      },
    });

    const project = await tx.project.create({
      data: {
        workspaceId: workspace.id,
        name: DEFAULT_PROJECT_NAME,
        color: DEFAULT_PROJECT_COLOR,
        keyPrefix: keyPrefixFrom(DEFAULT_PROJECT_NAME),
        createdById: userId,
        updatedById: userId,
      },
    });

    await record(tx, {
      workspaceId: workspace.id,
      actorId: userId,
      verb: 'workspace.created',
      entityType: 'workspace',
      entityId: workspace.id,
      changes: { name: { from: null, to: workspace.name } },
    });

    return {
      workspace: toWorkspaceDto(workspace),
      membership: toMembershipSummary(membership),
      project: toProjectDto(project, 0, 0),
    };
  });
}

/**
 * Switcher payload (FR-06): only the caller's memberships, most recently visited first.
 * Uses the same `MembershipDto` shape as `GET /auth/me` so the client has one type for both.
 */
export async function listForUser(
  prisma: PrismaClient,
  userId: string,
): Promise<MembershipDto[]> {
  const memberships = await prisma.membership.findMany({
    where: { userId },
    include: { workspace: { select: { id: true, name: true, slug: true } } },
    orderBy: { joinedAt: 'asc' },
  });

  return memberships
    .map((membership) => ({
      workspaceId: membership.workspaceId,
      workspaceName: membership.workspace.name,
      workspaceSlug: membership.workspace.slug,
      role: membership.role as Role,
      lastVisitedAt: membership.lastVisitedAt ? toIsoUtc(membership.lastVisitedAt) : null,
    }))
    .sort((a, b) => {
      const left = a.lastVisitedAt ? Date.parse(a.lastVisitedAt) : 0;
      const right = b.lastVisitedAt ? Date.parse(b.lastVisitedAt) : 0;
      return right - left;
    });
}

export async function getDetail(
  prisma: PrismaClient,
  workspaceId: string,
  role: Role,
): Promise<WorkspaceDetailDto> {
  const workspace = await prisma.workspace.findUnique({ where: { id: workspaceId } });
  if (!workspace) throw new NotFoundError();

  const [memberCount, projectCount] = await Promise.all([
    prisma.membership.count({ where: { workspaceId } }),
    prisma.project.count({ where: { workspaceId } }),
  ]);

  return { workspace: toWorkspaceDto(workspace), role, memberCount, projectCount };
}

export async function update(
  prisma: PrismaClient,
  workspace: Workspace,
  actorId: string,
  input: UpdateWorkspaceInput,
): Promise<WorkspaceDto> {
  const changes: Record<string, { from: unknown; to: unknown }> = {};
  const data: { name?: string; description?: string | null; updatedById: string } = {
    updatedById: actorId,
  };

  if (input.name !== undefined && input.name !== workspace.name) {
    changes.name = { from: workspace.name, to: input.name };
    data.name = input.name;
  }
  if (input.description !== undefined && input.description !== workspace.description) {
    changes.description = { from: workspace.description, to: input.description };
    data.description = input.description;
  }

  const updated = await withTransaction(prisma, async (tx) => {
    const next = await tx.workspace.update({ where: { id: workspace.id }, data });
    if (Object.keys(changes).length > 0) {
      await record(tx, {
        workspaceId: workspace.id,
        actorId,
        verb: 'workspace.updated',
        entityType: 'workspace',
        entityId: workspace.id,
        changes,
      });
    }
    return next;
  });

  return toWorkspaceDto(updated);
}

/**
 * Owner-only, and only with the workspace name typed out (danger zone, FR-03).
 * The cascade rules of §3.3 do the rest.
 */
export async function remove(
  prisma: PrismaClient,
  workspace: Workspace,
  confirmName: string,
): Promise<void> {
  if (confirmName.trim() !== workspace.name) {
    throw new AppError('CONFIRMATION_MISMATCH', 400);
  }
  await prisma.workspace.delete({ where: { id: workspace.id } });
}

export const workspaceService = {
  createWorkspace,
  listForUser,
  getDetail,
  update,
  remove,
  toWorkspaceDto,
  toMembershipSummary,
};
