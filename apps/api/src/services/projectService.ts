import type {
  ColumnDescriptor,
  CreateProjectInput,
  PaletteColor,
  ProjectDetailDto,
  ProjectDto,
  UpdateProjectInput,
} from '@ttb/shared';
import { TASK_STATUS_LABELS, TASK_STATUSES, toIsoUtc } from '@ttb/shared';
import type { PrismaClient, Project } from '@prisma/client';
import { keyPrefixFrom, randomHex } from '../lib/crypto';
import { ConflictError } from '../lib/errors';
import { withTransaction } from '../lib/transaction';
import { record } from './activityService';

/** The four columns, in `TASK_STATUSES` order, described as data (§11 custom statuses). */
export function columnDescriptors(): ColumnDescriptor[] {
  return TASK_STATUSES.map((status, index) => ({
    status,
    name: TASK_STATUS_LABELS[status],
    order: index,
  }));
}

export function toProjectDto(project: Project, taskCount: number, doneCount: number): ProjectDto {
  return {
    id: project.id,
    name: project.name,
    description: project.description,
    color: project.color as PaletteColor,
    keyPrefix: project.keyPrefix,
    taskCount,
    doneCount,
    archivedAt: project.archivedAt ? toIsoUtc(project.archivedAt) : null,
    createdAt: toIsoUtc(project.createdAt),
  };
}

/**
 * Key prefix allocation (§3.5): base prefix from the name, then `2`..`9`, then a random
 * suffix. `projects_ws_prefix_uq` is the backstop; the caller retries on P2002.
 */
export function allocateKeyPrefix(name: string, taken: Set<string>): string {
  const base = keyPrefixFrom(name);
  if (!taken.has(base)) return base;

  for (let suffix = 2; suffix <= 9; suffix += 1) {
    const candidate = `${base}${suffix}`;
    if (!taken.has(candidate)) return candidate;
  }

  for (let attempt = 0; attempt < 20; attempt += 1) {
    const candidate = `${base.slice(0, 3)}${randomHex(1).toUpperCase()}`;
    if (!taken.has(candidate)) return candidate;
  }

  return `${base.slice(0, 4)}Z`;
}

/** A project is read-only once archived (FR-08). */
export function assertNotArchived(project: { archivedAt: Date | null }): void {
  if (project.archivedAt) throw new ConflictError('PROJECT_ARCHIVED');
}

export async function create(
  prisma: PrismaClient,
  workspaceId: string,
  actorId: string,
  input: CreateProjectInput,
): Promise<ProjectDto> {
  const project = await withTransaction(
    prisma,
    async (tx) => {
      const existing = await tx.project.findMany({
        where: { workspaceId },
        select: { keyPrefix: true },
      });
      const prefix = allocateKeyPrefix(
        input.name,
        new Set(existing.map((row) => row.keyPrefix)),
      );

      const created = await tx.project.create({
        data: {
          workspaceId,
          name: input.name,
          description: input.description ?? null,
          color: input.color ?? 'blue',
          keyPrefix: prefix,
          createdById: actorId,
          updatedById: actorId,
        },
      });

      await record(tx, {
        workspaceId,
        projectId: created.id,
        actorId,
        verb: 'project.created',
        entityType: 'project',
        entityId: created.id,
        changes: { name: { from: null, to: created.name }, keyPrefix: { from: null, to: prefix } },
      });

      return created;
    },
    { maxAttempts: 4 },
  );

  return toProjectDto(project, 0, 0);
}

export async function listWithCounts(
  prisma: PrismaClient,
  workspaceId: string,
  includeArchived = false,
): Promise<ProjectDto[]> {
  const projects = await prisma.project.findMany({
    where: {
      workspaceId,
      ...(includeArchived ? {} : { archivedAt: null }),
    },
    orderBy: [{ archivedAt: 'asc' }, { createdAt: 'asc' }],
  });
  if (projects.length === 0) return [];

  const grouped = await prisma.task.groupBy({
    by: ['projectId', 'status'],
    where: { workspaceId, deletedAt: null, projectId: { in: projects.map((p) => p.id) } },
    _count: { _all: true },
  });

  const totals = new Map<string, { taskCount: number; doneCount: number }>();
  for (const row of grouped) {
    const entry = totals.get(row.projectId) ?? { taskCount: 0, doneCount: 0 };
    entry.taskCount += row._count._all;
    if (row.status === 'DONE') entry.doneCount += row._count._all;
    totals.set(row.projectId, entry);
  }

  return projects.map((project) => {
    const counts = totals.get(project.id) ?? { taskCount: 0, doneCount: 0 };
    return toProjectDto(project, counts.taskCount, counts.doneCount);
  });
}

export async function get(
  prisma: PrismaClient,
  project: Project,
): Promise<ProjectDetailDto> {
  const grouped = await prisma.task.groupBy({
    by: ['status'],
    where: { projectId: project.id, deletedAt: null },
    _count: { _all: true },
  });
  let taskCount = 0;
  let doneCount = 0;
  for (const row of grouped) {
    taskCount += row._count._all;
    if (row.status === 'DONE') doneCount += row._count._all;
  }
  return { project: toProjectDto(project, taskCount, doneCount), columns: columnDescriptors() };
}

export async function update(
  prisma: PrismaClient,
  project: Project,
  actorId: string,
  input: UpdateProjectInput,
): Promise<ProjectDto> {
  assertNotArchived(project);

  const changes: Record<string, { from: unknown; to: unknown }> = {};
  const data: { name?: string; description?: string | null; color?: string; updatedById: string } = {
    updatedById: actorId,
  };

  if (input.name !== undefined && input.name !== project.name) {
    changes.name = { from: project.name, to: input.name };
    data.name = input.name;
  }
  if (input.description !== undefined && input.description !== project.description) {
    changes.description = { from: project.description, to: input.description };
    data.description = input.description;
  }
  if (input.color !== undefined && input.color !== project.color) {
    changes.color = { from: project.color, to: input.color };
    data.color = input.color;
  }

  const updated = await withTransaction(prisma, async (tx) => {
    const next = await tx.project.update({ where: { id: project.id }, data });
    if (Object.keys(changes).length > 0) {
      await record(tx, {
        workspaceId: project.workspaceId,
        projectId: project.id,
        actorId,
        verb: 'project.updated',
        entityType: 'project',
        entityId: project.id,
        changes,
      });
    }
    return next;
  });

  const counts = await prisma.task.groupBy({
    by: ['status'],
    where: { projectId: project.id, deletedAt: null },
    _count: { _all: true },
  });
  const taskCount = counts.reduce((total, row) => total + row._count._all, 0);
  const doneCount = counts.find((row) => row.status === 'DONE')?._count._all ?? 0;
  return toProjectDto(updated, taskCount, doneCount);
}

export async function archive(
  prisma: PrismaClient,
  project: Project,
  actorId: string,
): Promise<ProjectDto> {
  if (project.archivedAt) throw new ConflictError('PROJECT_ARCHIVED');

  const archived = await withTransaction(prisma, async (tx) => {
    const next = await tx.project.update({
      where: { id: project.id },
      data: { archivedAt: new Date(), updatedById: actorId },
    });
    await record(tx, {
      workspaceId: project.workspaceId,
      projectId: project.id,
      actorId,
      verb: 'project.archived',
      entityType: 'project',
      entityId: project.id,
    });
    return next;
  });

  return toProjectDto(archived, 0, 0);
}

export async function restore(
  prisma: PrismaClient,
  project: Project,
  actorId: string,
): Promise<ProjectDto> {
  const restored = await withTransaction(prisma, async (tx) => {
    const next = await tx.project.update({
      where: { id: project.id },
      data: { archivedAt: null, updatedById: actorId },
    });
    if (project.archivedAt) {
      await record(tx, {
        workspaceId: project.workspaceId,
        projectId: project.id,
        actorId,
        verb: 'project.restored',
        entityType: 'project',
        entityId: project.id,
      });
    }
    return next;
  });

  return toProjectDto(restored, 0, 0);
}

export const projectService = {
  create,
  listWithCounts,
  get,
  update,
  archive,
  restore,
  assertNotArchived,
  allocateKeyPrefix,
  columnDescriptors,
  toProjectDto,
};
