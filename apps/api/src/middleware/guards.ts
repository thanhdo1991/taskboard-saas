import { hasRole, type Role } from '@ttb/shared';
import type { PrismaClient, Project, Task } from '@prisma/client';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { ForbiddenError, NotFoundError, UnauthenticatedError } from '../lib/errors';
import type { AuthContext, MembershipContext } from '../types/fastify';

export function requireAuth(req: FastifyRequest): AuthContext {
  if (!req.auth) throw new UnauthenticatedError();
  return req.auth;
}

/** The guard chain always populates these before the handler runs. */
export function requireMembership(req: FastifyRequest): MembershipContext {
  if (!req.membership) throw new NotFoundError();
  return req.membership;
}

export function requireProject(req: FastifyRequest): Project {
  if (!req.project) throw new NotFoundError();
  return req.project;
}

export function requireTask(req: FastifyRequest): Task {
  if (!req.task) throw new NotFoundError();
  return req.task;
}

export function requireWorkspaceId(req: FastifyRequest): string {
  if (!req.workspaceId) throw new NotFoundError();
  return req.workspaceId;
}

function pathParam(req: FastifyRequest, name: string): string {
  const params = (req.params ?? {}) as Record<string, string | undefined>;
  return params[name] ?? '';
}

/** `lastVisitedAt` drives the workspace switcher's "remember last workspace" (FR-06). */
const VISIT_TOUCH_MS = 5 * 60 * 1000;

async function touchLastVisited(req: FastifyRequest, membership: MembershipContext): Promise<void> {
  const now = Date.now();
  if (membership.lastVisitedAt && now - membership.lastVisitedAt.getTime() < VISIT_TOUCH_MS) return;
  try {
    await req.server.prisma.membership.update({
      where: { id: membership.id },
      data: { lastVisitedAt: new Date(now) },
    });
  } catch {
    // A bookkeeping write must never fail a read.
  }
}

/**
 * Resolves the caller's membership for `workspaceId` and enforces the minimum role.
 * A non-member is **404**, never 403 — no existence leak, no enumeration (FR-20, §4.3).
 */
async function resolveMembership(
  req: FastifyRequest,
  workspaceId: string,
  minRole: Role,
): Promise<MembershipContext> {
  const auth = requireAuth(req);
  if (!workspaceId) throw new NotFoundError();

  const membership = await req.server.prisma.membership.findUnique({
    where: { workspaceId_userId: { workspaceId, userId: auth.userId } },
  });

  if (!membership) throw new NotFoundError();
  if (!hasRole(membership.role as Role, minRole)) throw new ForbiddenError('FORBIDDEN_ROLE');

  const context: MembershipContext = {
    id: membership.id,
    workspaceId: membership.workspaceId,
    userId: membership.userId,
    role: membership.role as Role,
    lastVisitedAt: membership.lastVisitedAt,
  };
  req.membership = context;
  req.workspaceId = membership.workspaceId;
  await touchLastVisited(req, context);
  return context;
}

/** Guard for `:workspaceId` routes. */
export function withWorkspace(minRole: Role) {
  return async function workspaceGuard(req: FastifyRequest, _reply: FastifyReply): Promise<void> {
    await resolveMembership(req, pathParam(req, 'workspaceId'), minRole);
  };
}

/**
 * Guard for `:projectId` routes: the project is loaded first, then its workspace decides
 * the role — never a client-supplied workspace id (NFR-01 "per-object, not per-route").
 */
export function withProject(minRole: Role) {
  return async function projectGuard(req: FastifyRequest, _reply: FastifyReply): Promise<void> {
    const projectId = pathParam(req, 'projectId');
    if (!projectId) throw new NotFoundError();

    const project = await req.server.prisma.project.findUnique({ where: { id: projectId } });
    if (!project) throw new NotFoundError();

    await resolveMembership(req, project.workspaceId, minRole);
    req.project = project;
  };
}

/** Guard for `:taskId` routes: task → project → workspace → membership. */
export function withTask(minRole: Role, options: { includeDeleted?: boolean } = {}) {
  return async function taskGuard(req: FastifyRequest, _reply: FastifyReply): Promise<void> {
    const taskId = pathParam(req, 'taskId');
    if (!taskId) throw new NotFoundError();

    const task = await req.server.prisma.task.findFirst({
      where: { id: taskId, ...(options.includeDeleted ? {} : { deletedAt: null }) },
    });
    if (!task) throw new NotFoundError();

    const project = await req.server.prisma.project.findUnique({ where: { id: task.projectId } });
    if (!project) throw new NotFoundError();

    await resolveMembership(req, project.workspaceId, minRole);
    req.project = project;
    req.task = task;
  };
}

/**
 * Membership + role check for a resource whose workspace is only known after loading the
 * object (labels, comments). Same 404-for-non-members rule as the guard chain.
 */
export async function assertWorkspaceRole(
  prisma: PrismaClient,
  workspaceId: string,
  userId: string,
  minRole: Role,
): Promise<Role> {
  const membership = await prisma.membership.findUnique({
    where: { workspaceId_userId: { workspaceId, userId } },
  });
  if (!membership) throw new NotFoundError();
  if (!hasRole(membership.role as Role, minRole)) throw new ForbiddenError('FORBIDDEN_ROLE');
  return membership.role as Role;
}

/** Guard for routes that carry `workspaceId` in the body instead of the path. */
export function withWorkspaceFromBody(minRole: Role) {
  return async function workspaceBodyGuard(req: FastifyRequest, _reply: FastifyReply): Promise<void> {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const workspaceId = typeof body.workspaceId === 'string' ? body.workspaceId : '';
    await resolveMembership(req, workspaceId, minRole);
  };
}
