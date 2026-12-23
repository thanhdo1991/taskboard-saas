import {
  ACTIVITY_PAGE_DEFAULT,
  ACTIVITY_PAGE_MAX,
  TASK_KEY_REGEX,
  toIsoUtc,
  type ActivityChange,
  type ActivityDto,
  type ActivityEntityType,
  type ActivityVerb,
  type PaletteColor,
  type UserSummary,
} from '@ttb/shared';
import type { Prisma, PrismaClient } from '@prisma/client';
import type { Tx } from '../lib/transaction';

export interface ActivityEvent {
  workspaceId: string;
  projectId?: string | null;
  taskId?: string | null;
  actorId?: string | null;
  verb: ActivityVerb;
  entityType: ActivityEntityType;
  entityId: string;
  /** Field-level diff `{ field: { from, to } }` — never comment bodies or secrets (§7.7). */
  changes?: Record<string, { from: unknown; to: unknown }> | null;
  summary?: string | null;
}

/**
 * The **only** writer of `activity_logs` (§7.7). Always called inside the caller's
 * transaction, so an event exists if and only if the mutation committed.
 * There is no update or delete path anywhere in the codebase — the table is append-only.
 */
export async function record(tx: Tx, event: ActivityEvent): Promise<void> {
  const data: Prisma.ActivityLogUncheckedCreateInput = {
    workspaceId: event.workspaceId,
    projectId: event.projectId ?? null,
    taskId: event.taskId ?? null,
    actorId: event.actorId ?? null,
    verb: event.verb,
    entityType: event.entityType,
    entityId: event.entityId,
    summary: event.summary ?? null,
  };
  if (event.changes && Object.keys(event.changes).length > 0) {
    data.changes = event.changes as unknown as Prisma.InputJsonValue;
  }
  await tx.activityLog.create({ data });
}

export interface ActivityPageResult {
  items: ActivityDto[];
  nextCursor: string | null;
  limit: number;
}

const SENSITIVE_CHANGE_KEYS = new Set(['body', 'password', 'token', 'email']);

/** Strips comment bodies, secrets and emails from stored diffs before serializing. */
function toSafeChanges(value: Prisma.JsonValue | null): Record<string, ActivityChange> | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;

  const result: Record<string, ActivityChange> = {};
  for (const [key, entry] of Object.entries(value)) {
    if (SENSITIVE_CHANGE_KEYS.has(key)) continue;
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) continue;
    if (!('from' in entry || 'to' in entry)) continue;
    const pair = entry as { from?: unknown; to?: unknown };
    result[key] = { from: pair.from ?? null, to: pair.to ?? null };
  }
  return result;
}

function safeKeyFromChanges(changes: Record<string, ActivityChange> | null): string | null {
  const key = changes?.key?.to;
  return typeof key === 'string' && TASK_KEY_REGEX.test(key) ? key : null;
}

async function queryActivityPage(
  prisma: PrismaClient,
  where: Prisma.ActivityLogWhereInput,
  opts: { cursor?: string; limit?: number } = {},
): Promise<ActivityPageResult> {
  const limit = Math.min(Math.max(opts.limit ?? ACTIVITY_PAGE_DEFAULT, 1), ACTIVITY_PAGE_MAX);
  const rows = await prisma.activityLog.findMany({
    where,
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    take: limit + 1,
    ...(opts.cursor ? { cursor: { id: opts.cursor }, skip: 1 } : {}),
  });

  const hasMore = rows.length > limit;
  const page = hasMore ? rows.slice(0, limit) : rows;
  const last = page[page.length - 1];
  const nextCursor = hasMore && last ? last.id : null;

  const actorIds = [...new Set(page.map((row) => row.actorId).filter((id): id is string => Boolean(id)))];
  const taskIds = [...new Set(page.map((row) => row.taskId).filter((id): id is string => Boolean(id)))];

  const [actors, tasks] = await Promise.all([
    actorIds.length > 0
      ? prisma.user.findMany({
          where: { id: { in: actorIds } },
          select: { id: true, displayName: true, avatarColor: true },
        })
      : Promise.resolve([]),
    taskIds.length > 0
      ? prisma.task.findMany({
          where: { id: { in: taskIds } },
          select: { id: true, key: true, deletedAt: true },
        })
      : Promise.resolve([]),
  ]);

  const actorMap = new Map<string, UserSummary>(
    actors.map((user) => [
      user.id,
      { id: user.id, displayName: user.displayName, avatarColor: user.avatarColor as PaletteColor },
    ]),
  );
  const taskMap = new Map(tasks.map((task) => [task.id, task]));

  const items: ActivityDto[] = page.map((row) => {
    const changes = toSafeChanges(row.changes);
    const taskInfo = row.taskId ? taskMap.get(row.taskId) : undefined;
    return {
      id: row.id,
      verb: row.verb as ActivityVerb,
      entityType: row.entityType as ActivityEntityType,
      actor: row.actorId ? (actorMap.get(row.actorId) ?? null) : null,
      taskId: taskInfo && taskInfo.deletedAt === null ? row.taskId : null,
      taskKey: taskInfo?.key ?? safeKeyFromChanges(changes),
      changes,
      summary: row.summary,
      createdAt: toIsoUtc(row.createdAt),
    };
  });

  return { items, nextCursor, limit };
}

export function listForTask(
  prisma: PrismaClient,
  taskId: string,
  opts: { cursor?: string; limit?: number } = {},
): Promise<ActivityPageResult> {
  return queryActivityPage(prisma, { taskId }, opts);
}

export function listForProject(
  prisma: PrismaClient,
  projectId: string,
  opts: { cursor?: string; limit?: number } = {},
): Promise<ActivityPageResult> {
  return queryActivityPage(prisma, { projectId }, opts);
}

export const activityService = { record, listForTask, listForProject };
