import type {
  CreateTaskInput,
  MoveTaskInput,
  PaletteColor,
  TaskDto,
  TaskLabelDto,
  UpdateTaskInput,
  UserSummary,
} from '@ttb/shared';
import {
  TASK_STATUSES,
  formatTaskKey,
  rankAfter,
  rankBetween,
  rebalanceRanks,
  toDateOnly,
  toIsoUtc,
} from '@ttb/shared';
import type { Prisma, PrismaClient, Project, Task, TaskStatus } from '@prisma/client';
import { RETENTION_MS } from '../env';
import { GoneError, NotFoundError, UnprocessableError } from '../lib/errors';
import { withTransaction, type Tx } from '../lib/transaction';
import { record } from './activityService';
import { replaceTaskLabels } from './labelService';
import { notify } from './notificationService';
import { assertNotArchived } from './projectService';

/** Every task read goes through this include so the DTO shape is uniform. */
export const taskInclude = {
  assignee: { select: { id: true, displayName: true, avatarColor: true } },
  createdBy: { select: { id: true, displayName: true, avatarColor: true } },
  updatedBy: { select: { id: true, displayName: true, avatarColor: true } },
  project: { select: { id: true, name: true } },
  labels: {
    include: { label: { select: { id: true, name: true, color: true, deletedAt: true } } },
  },
} satisfies Prisma.TaskInclude;

export type TaskWithRelations = Prisma.TaskGetPayload<{ include: typeof taskInclude }>;

function toUserSummary(
  user: { id: string; displayName: string; avatarColor: string } | null,
): UserSummary | null {
  if (!user) return null;
  return {
    id: user.id,
    displayName: user.displayName,
    avatarColor: user.avatarColor as PaletteColor,
  };
}

/** `Task → TaskDto` (§4.2). `assignees` is an array of 0..1 in P0. */
export function mapTask(task: TaskWithRelations): TaskDto {
  const assignee = toUserSummary(task.assignee);
  const labels: TaskLabelDto[] = task.labels
    .filter((taskLabel) => taskLabel.label.deletedAt === null)
    .map((taskLabel) => ({
      id: taskLabel.label.id,
      name: taskLabel.label.name,
      color: taskLabel.label.color as PaletteColor,
    }));

  return {
    id: task.id,
    key: task.key,
    projectId: task.projectId,
    projectName: task.project.name,
    title: task.title,
    description: task.description,
    status: task.status,
    rank: task.rank,
    priority: task.priority,
    dueDate: task.dueDate ? toDateOnly(task.dueDate) : null,
    assignees: assignee ? [assignee] : [],
    labels,
    commentCount: task.commentCount,
    createdAt: toIsoUtc(task.createdAt),
    updatedAt: toIsoUtc(task.updatedAt),
    createdBy: toUserSummary(task.createdBy),
    updatedBy: toUserSummary(task.updatedBy),
  };
}

export async function getById(prisma: PrismaClient, taskId: string): Promise<TaskDto> {
  const task = await prisma.task.findFirst({
    where: { id: taskId, deletedAt: null },
    include: taskInclude,
  });
  if (!task) throw new NotFoundError();
  return mapTask(task);
}

/** `tasks.key_number` allocator (§3.5): the row lock on `projects` serialises concurrent creates. */
async function allocateKeyNumber(tx: Tx, projectId: string): Promise<number> {
  const rows = await tx.$queryRaw<Array<{ task_counter: number }>>`
    UPDATE projects SET task_counter = task_counter + 1
    WHERE id = ${projectId}::uuid
    RETURNING task_counter
  `;
  const value = rows[0]?.task_counter;
  if (value === undefined) throw new NotFoundError();
  return Number(value);
}

async function assertAssignee(tx: Tx, workspaceId: string, userId: string): Promise<void> {
  const membership = await tx.membership.findUnique({
    where: { workspaceId_userId: { workspaceId, userId } },
    select: { id: true },
  });
  if (!membership) throw new UnprocessableError('INVALID_ASSIGNEE');
}

async function lastRankInColumn(
  tx: Tx,
  projectId: string,
  status: TaskStatus,
  excludeTaskId?: string,
): Promise<string | null> {
  const last = await tx.task.findFirst({
    where: {
      projectId,
      status,
      deletedAt: null,
      ...(excludeTaskId ? { id: { not: excludeTaskId } } : {}),
    },
    orderBy: { rank: 'desc' },
    select: { rank: true },
  });
  return last?.rank ?? null;
}

export interface CreateTaskParams {
  project: Project;
  actorId: string;
  input: CreateTaskInput;
}

/** FR-09 / FR-11: key allocation, append to the target column, labels, activity — one transaction. */
export async function create(prisma: PrismaClient, params: CreateTaskParams): Promise<TaskDto> {
  const { project, actorId, input } = params;
  assertNotArchived(project);

  const status: TaskStatus = input.status ?? 'TODO';

  const created = await withTransaction(
    prisma,
    async (tx) => {
      const keyNumber = await allocateKeyNumber(tx, project.id);
      const key = formatTaskKey(project.keyPrefix, keyNumber);

      if (input.assigneeId) await assertAssignee(tx, project.workspaceId, input.assigneeId);

      const rank = rankAfter(await lastRankInColumn(tx, project.id, status));

      const task = await tx.task.create({
        data: {
          workspaceId: project.workspaceId,
          projectId: project.id,
          keyNumber,
          key,
          title: input.title,
          description: input.description ?? '',
          status,
          rank,
          priority: input.priority ?? 'NONE',
          dueDate: input.dueDate ? new Date(`${input.dueDate}T00:00:00.000Z`) : null,
          assigneeId: input.assigneeId ?? null,
          createdById: actorId,
          updatedById: actorId,
        },
      });

      // FR-24: `ASSIGNED` fan-out inside the same transaction (self-assignment is suppressed
      // by `notify`), so a rolled-back create leaves no notification behind.
      if (task.assigneeId) {
        await notify(tx, {
          workspaceId: project.workspaceId,
          recipientUserId: task.assigneeId,
          actorUserId: actorId,
          type: 'ASSIGNED',
          taskId: task.id,
          projectId: project.id,
        });
      }

      if (input.labelIds && input.labelIds.length > 0) {
        await replaceTaskLabels(tx, {
          taskId: task.id,
          workspaceId: project.workspaceId,
          labelIds: input.labelIds,
          actorId,
        });
      }

      await record(tx, {
        workspaceId: project.workspaceId,
        projectId: project.id,
        taskId: task.id,
        actorId,
        verb: 'task.created',
        entityType: 'task',
        entityId: task.id,
        changes: { title: { from: null, to: task.title }, key: { from: null, to: key } },
      });

      return task;
    },
    { maxAttempts: 3 },
  );

  return getById(prisma, created.id);
}

export interface UpdateTaskParams {
  task: Task;
  project: Project;
  actorId: string;
  input: UpdateTaskInput;
}

/**
 * FR-10: inline field edit. The field diff becomes the activity `changes` payload; a status
 * change through PATCH appends the card to the end of the target column (§T-15).
 */
export async function update(prisma: PrismaClient, params: UpdateTaskParams): Promise<TaskDto> {
  const { task, project, actorId, input } = params;

  await withTransaction(
    prisma,
    async (tx) => {
      await tx.$queryRaw`SELECT id FROM tasks WHERE id = ${task.id}::uuid FOR UPDATE`;
      assertNotArchived(project);

      const current = await tx.task.findUnique({ where: { id: task.id } });
      if (!current || current.deletedAt) throw new NotFoundError();

      const changes: Record<string, { from: unknown; to: unknown }> = {};
      const data: Prisma.TaskUncheckedUpdateInput = { updatedById: actorId };

      if (input.title !== undefined && input.title !== current.title) {
        changes.title = { from: current.title, to: input.title };
        data.title = input.title;
      }
      if (input.description !== undefined && input.description !== current.description) {
        changes.description = { from: current.description, to: input.description };
        data.description = input.description;
      }
      if (input.priority !== undefined && input.priority !== current.priority) {
        changes.priority = { from: current.priority, to: input.priority };
        data.priority = input.priority;
      }
      if (input.dueDate !== undefined) {
        const nextDue = input.dueDate ? new Date(`${input.dueDate}T00:00:00.000Z`) : null;
        const currentDue = current.dueDate ? toDateOnly(current.dueDate) : null;
        if (input.dueDate !== currentDue) {
          changes.dueDate = { from: currentDue, to: input.dueDate };
          data.dueDate = nextDue;
        }
      }
      if (input.assigneeId !== undefined && input.assigneeId !== current.assigneeId) {
        if (input.assigneeId) await assertAssignee(tx, project.workspaceId, input.assigneeId);
        changes.assigneeId = { from: current.assigneeId, to: input.assigneeId };
        data.assigneeId = input.assigneeId;
        // FR-24: notify the new assignee only; unassigning creates nothing.
        if (input.assigneeId) {
          await notify(tx, {
            workspaceId: project.workspaceId,
            recipientUserId: input.assigneeId,
            actorUserId: actorId,
            type: 'ASSIGNED',
            taskId: task.id,
            projectId: project.id,
          });
        }
      }
      if (input.status !== undefined && input.status !== current.status) {
        changes.status = { from: current.status, to: input.status };
        data.status = input.status;
        data.rank = rankAfter(await lastRankInColumn(tx, project.id, input.status, task.id));
      }

      await tx.task.update({ where: { id: task.id }, data });

      if (input.labelIds !== undefined) {
        await replaceTaskLabels(tx, {
          taskId: task.id,
          workspaceId: project.workspaceId,
          labelIds: input.labelIds,
          actorId,
        });
        changes.labelIds = {
          from: null,
          to: input.labelIds,
        };
      }

      if (Object.keys(changes).length > 0) {
        await record(tx, {
          workspaceId: project.workspaceId,
          projectId: project.id,
          taskId: task.id,
          actorId,
          verb: 'task.updated',
          entityType: 'task',
          entityId: task.id,
          changes,
        });
      }
    },
    { maxAttempts: 3 },
  );

  return getById(prisma, task.id);
}

export interface MoveTaskParams {
  task: Task;
  project: Project;
  actorId: string;
  input: MoveTaskInput;
}

/**
 * Rebalances the target column's ranks evenly and returns the key for the moved card.
 * Two-phase rewrite: temporary unique ranks first, so the partial unique index never sees a
 * transient collision.
 */
async function rebalanceColumn(
  tx: Tx,
  projectId: string,
  status: TaskStatus,
  movingTaskId: string,
  lower: string | null,
  upper: string | null,
): Promise<string> {
  const live = await tx.task.findMany({
    where: { projectId, status, deletedAt: null, id: { not: movingTaskId } },
    orderBy: { rank: 'asc' },
    select: { id: true, rank: true },
  });

  let index = 0;
  if (lower !== null) index = live.filter((row) => row.rank <= lower).length;
  else if (upper !== null) index = live.filter((row) => row.rank < upper).length;

  const keys = rebalanceRanks(live.length + 1);

  await tx.$executeRaw`
    UPDATE tasks SET rank = 'tmp-' || id::text
    WHERE project_id = ${projectId}::uuid
      AND status = ${status}::"TaskStatus"
      AND deleted_at IS NULL
      AND id <> ${movingTaskId}::uuid
  `;

  for (let i = 0; i < live.length; i += 1) {
    const row = live[i];
    if (!row) continue;
    const key = i < index ? keys[i] : keys[i + 1];
    if (!key) continue;
    await tx.task.update({ where: { id: row.id }, data: { rank: key } });
  }

  return keys[index] ?? rankAfter(lower);
}

/**
 * FR-13 / FR-14 / US-18 — the reorder algorithm of §3.4, steps 1–7.
 *
 * The client sends neighbours, never a rank. A `FOR UPDATE` lock on the project row
 * serialises every ordering write for that project, which is what makes two concurrent
 * reorders converge to one total order with no duplicates and no lost cards (NFR-05).
 */
export async function move(prisma: PrismaClient, params: MoveTaskParams): Promise<TaskDto> {
  const { task, project, actorId, input } = params;
  const targetStatus: TaskStatus = input.status;

  await withTransaction(
    prisma,
    async (tx) => {
      await tx.$queryRaw`SELECT id FROM projects WHERE id = ${project.id}::uuid FOR UPDATE`;
      assertNotArchived(project);

      const current = await tx.task.findUnique({ where: { id: task.id } });
      if (!current || current.deletedAt) throw new NotFoundError();

      let lower: string | null = null;
      let upper: string | null = null;

      if (input.afterTaskId && input.afterTaskId !== task.id) {
        const after = await tx.task.findFirst({
          where: {
            id: input.afterTaskId,
            projectId: project.id,
            status: targetStatus,
            deletedAt: null,
          },
          select: { rank: true },
        });
        if (after) lower = after.rank;
      }

      if (input.beforeTaskId && input.beforeTaskId !== task.id) {
        const before = await tx.task.findFirst({
          where: {
            id: input.beforeTaskId,
            projectId: project.id,
            status: targetStatus,
            deletedAt: null,
          },
          select: { rank: true },
        });
        if (before) upper = before.rank;
      }

      // Stale or inverted neighbours: land at the end of the target column instead of failing.
      if (lower !== null && upper !== null && lower >= upper) {
        lower = null;
        upper = null;
      }
      if (lower === null && upper === null) {
        lower = await lastRankInColumn(tx, project.id, targetStatus, task.id);
      }

      let newRank = rankBetween(lower, upper);
      if (newRank === null) {
        newRank = await rebalanceColumn(tx, project.id, targetStatus, task.id, lower, upper);
      }

      await tx.task.update({
        where: { id: task.id },
        data: { status: targetStatus, rank: newRank, updatedById: actorId },
      });

      const changes: Record<string, { from: unknown; to: unknown }> = {
        rank: { from: current.rank, to: newRank },
      };
      if (current.status !== targetStatus) {
        changes.status = { from: current.status, to: targetStatus };
      }

      await record(tx, {
        workspaceId: project.workspaceId,
        projectId: project.id,
        taskId: task.id,
        actorId,
        verb: 'task.moved',
        entityType: 'task',
        entityId: task.id,
        changes,
      });
    },
    { maxAttempts: 3 },
  );

  return getById(prisma, task.id);
}

/** FR-19: soft delete. The row survives for `RETENTION_DAYS`; every read filters it out. */
export async function softDelete(
  prisma: PrismaClient,
  params: { task: Task; project: Project; actorId: string },
): Promise<void> {
  const { task, project, actorId } = params;

  await withTransaction(prisma, async (tx) => {
    await tx.task.update({
      where: { id: task.id },
      data: { deletedAt: new Date(), deletedById: actorId, updatedById: actorId },
    });

    await record(tx, {
      workspaceId: project.workspaceId,
      projectId: project.id,
      taskId: task.id,
      actorId,
      verb: 'task.deleted',
      entityType: 'task',
      entityId: task.id,
      changes: { deletedAt: { from: null, to: new Date().toISOString() } },
    });
  });
}

/** Admin-only undo inside the retention window (410 past it). */
export async function restore(
  prisma: PrismaClient,
  params: { taskId: string; actorId: string },
): Promise<TaskDto> {
  const { taskId, actorId } = params;

  const task = await prisma.task.findUnique({ where: { id: taskId } });
  if (!task) throw new NotFoundError();
  if (task.deletedAt === null) return getById(prisma, taskId);

  if (Date.now() - task.deletedAt.getTime() > RETENTION_MS) {
    throw new GoneError('RETENTION_EXPIRED');
  }

  const project = await prisma.project.findUnique({ where: { id: task.projectId } });
  if (!project) throw new NotFoundError();

  await withTransaction(prisma, async (tx) => {
    // The old rank may now belong to another card — re-append to the end of the column.
    const rank = rankAfter(await lastRankInColumn(tx, task.projectId, task.status, task.id));
    await tx.task.update({
      where: { id: task.id },
      data: { deletedAt: null, deletedById: null, rank, updatedById: actorId },
    });

    await record(tx, {
      workspaceId: project.workspaceId,
      projectId: project.id,
      taskId: task.id,
      actorId,
      verb: 'task.restored',
      entityType: 'task',
      entityId: task.id,
      changes: { deletedAt: { from: task.deletedAt?.toISOString() ?? null, to: null } },
    });
  });

  return getById(prisma, taskId);
}

/** `true` when `status` is one of the four ordered values — used by the board builder. */
export function assertStatusOrder(): readonly TaskStatus[] {
  return TASK_STATUSES as readonly TaskStatus[];
}

export const taskService = {
  create,
  getById,
  update,
  move,
  softDelete,
  restore,
  mapTask,
  taskInclude,
};
