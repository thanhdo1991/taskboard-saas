import type { NotificationDto, NotificationType, PaletteColor, UserSummary } from '@ttb/shared';
import {
  DUE_SOON_LOOKAHEAD_DAYS,
  DUE_SOON_MAX_PER_CALL,
  NOTIFICATION_PAGE_DEFAULT,
  NOTIFICATION_PAGE_MAX,
  addDaysToDateOnly,
  toDateOnly,
  toIsoUtc,
  todayInTimezone,
} from '@ttb/shared';
import type { Prisma, PrismaClient } from '@prisma/client';
import { NotFoundError } from '../lib/errors';
import type { Tx } from '../lib/transaction';

/**
 * FR-24 — the notification centre (ARCHITECTURE-P2 §5.2).
 *
 *   - `notify` is the single fan-out writer and is called **inside** the mutation
 *     transaction, so a rolled-back mutation leaves no notification behind. Self-suppression
 *     (`recipient === actor`) is enforced here, once, for every type.
 *   - `DUE_SOON` is created lazily on read (D6): no scheduler, no worker. A partial unique
 *     index on `(user_id, dedupe_key)` makes the insert idempotent via
 *     `createMany({ skipDuplicates: true })`.
 *   - Rows whose task is soft-deleted are filtered out of the list/count queries but kept in
 *     the table (D9), so a restored task brings its notifications back.
 */

export interface NotificationEvent {
  workspaceId: string;
  recipientUserId: string;
  actorUserId: string;
  type: Exclude<NotificationType, 'DUE_SOON'>;
  taskId?: string | null;
  commentId?: string | null;
  projectId?: string | null;
}

/** Fan-out writer. Called INSIDE the mutation transaction. Self-suppression is enforced here. */
export async function notify(tx: Tx, event: NotificationEvent): Promise<void> {
  if (event.recipientUserId === event.actorUserId) return;

  await tx.notification.create({
    data: {
      workspaceId: event.workspaceId,
      userId: event.recipientUserId,
      actorId: event.actorUserId,
      type: event.type,
      taskId: event.taskId ?? null,
      commentId: event.commentId ?? null,
      projectId: event.projectId ?? null,
    },
  });
}

const NOTIFICATION_INCLUDE = {
  actor: { select: { id: true, displayName: true, avatarColor: true } },
  task: {
    select: {
      id: true,
      key: true,
      title: true,
      deletedAt: true,
      projectId: true,
      project: { select: { name: true } },
    },
  },
} satisfies Prisma.NotificationInclude;

type NotificationRow = Prisma.NotificationGetPayload<{ include: typeof NOTIFICATION_INCLUDE }>;

function toUserSummary(user: {
  id: string;
  displayName: string;
  avatarColor: string;
}): UserSummary {
  return {
    id: user.id,
    displayName: user.displayName,
    avatarColor: user.avatarColor as PaletteColor,
  };
}

function toNotificationDto(row: NotificationRow): NotificationDto {
  // `taskId` is clickable only while the task row exists AND is live (AC7).
  const task = row.task && row.task.deletedAt === null ? row.task : null;

  return {
    id: row.id,
    type: row.type as NotificationType,
    actor: row.actor ? toUserSummary(row.actor) : null,
    taskId: task ? task.id : null,
    taskKey: task ? task.key : null,
    taskTitle: task ? task.title : null,
    projectId: row.projectId,
    projectName: row.task ? row.task.project.name : null,
    commentId: row.commentId,
    readAt: row.readAt ? toIsoUtc(row.readAt) : null,
    createdAt: toIsoUtc(row.createdAt),
  };
}

/**
 * FR-24 AC4 / D6 — creates the `DUE_SOON` rows for the caller's tasks due today or tomorrow
 * in **their** timezone. Deduped by `due_soon:<taskId>:<dueDate>`: a moved due date yields a
 * new key (and therefore a fresh notification), a completed or deleted task yields none.
 */
async function ensureDueSoon(
  prisma: PrismaClient,
  params: { workspaceId: string; userId: string; timezone: string },
): Promise<void> {
  const today = todayInTimezone(params.timezone);
  const tomorrow = addDaysToDateOnly(today, DUE_SOON_LOOKAHEAD_DAYS);

  const tasks = await prisma.task.findMany({
    where: {
      workspaceId: params.workspaceId,
      assigneeId: params.userId,
      deletedAt: null,
      status: { not: 'DONE' },
      dueDate: {
        in: [new Date(`${today}T00:00:00.000Z`), new Date(`${tomorrow}T00:00:00.000Z`)],
      },
    },
    select: { id: true, dueDate: true, projectId: true },
    orderBy: [{ dueDate: 'asc' }, { id: 'asc' }],
    take: DUE_SOON_MAX_PER_CALL,
  });

  if (tasks.length === 0) return;

  const rows: Prisma.NotificationCreateManyInput[] = [];
  for (const task of tasks) {
    if (!task.dueDate) continue;
    rows.push({
      workspaceId: params.workspaceId,
      userId: params.userId,
      actorId: null,
      type: 'DUE_SOON',
      taskId: task.id,
      commentId: null,
      projectId: task.projectId,
      dedupeKey: `due_soon:${task.id}:${toDateOnly(task.dueDate)}`,
    });
  }
  if (rows.length === 0) return;

  // One statement; `ON CONFLICT DO NOTHING` also covers the partial unique index (D6).
  await prisma.notification.createMany({ data: rows, skipDuplicates: true });
}

/** The shared visibility filter: rows whose task is soft-deleted are hidden, not deleted. */
function visibleWhere(workspaceId: string, userId: string): Prisma.NotificationWhereInput {
  return {
    workspaceId,
    userId,
    OR: [{ taskId: null }, { task: { deletedAt: null } }],
  };
}

export interface NotificationListResult {
  items: NotificationDto[];
  nextCursor: string | null;
  limit: number;
}

export async function list(
  prisma: PrismaClient,
  params: {
    workspaceId: string;
    userId: string;
    timezone: string;
    cursor?: string;
    limit?: number;
  },
): Promise<NotificationListResult> {
  await ensureDueSoon(prisma, params);

  const limit = Math.min(
    Math.max(params.limit ?? NOTIFICATION_PAGE_DEFAULT, 1),
    NOTIFICATION_PAGE_MAX,
  );

  const rows = await prisma.notification.findMany({
    where: visibleWhere(params.workspaceId, params.userId),
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    take: limit + 1,
    ...(params.cursor ? { cursor: { id: params.cursor }, skip: 1 } : {}),
    include: NOTIFICATION_INCLUDE,
  });

  const hasMore = rows.length > limit;
  const page = hasMore ? rows.slice(0, limit) : rows;
  const last = page[page.length - 1];

  return {
    items: page.map(toNotificationDto),
    nextCursor: hasMore && last ? last.id : null,
    limit,
  };
}

export async function unreadCount(
  prisma: PrismaClient,
  params: { workspaceId: string; userId: string; timezone: string },
): Promise<number> {
  await ensureDueSoon(prisma, params);

  return prisma.notification.count({
    where: { ...visibleWhere(params.workspaceId, params.userId), readAt: null },
  });
}

/** Idempotent: an already-read row is a no-op; a foreign or unknown id is a 404. */
export async function markRead(
  prisma: PrismaClient,
  params: { workspaceId: string; userId: string; notificationId: string },
): Promise<void> {
  const row = await prisma.notification.findFirst({
    where: { id: params.notificationId, workspaceId: params.workspaceId, userId: params.userId },
    select: { id: true, readAt: true },
  });
  if (!row) throw new NotFoundError();
  if (row.readAt !== null) return;

  await prisma.notification.update({
    where: { id: row.id },
    data: { readAt: new Date() },
  });
}

export async function markAllRead(
  prisma: PrismaClient,
  params: { workspaceId: string; userId: string },
): Promise<number> {
  const result = await prisma.notification.updateMany({
    where: { workspaceId: params.workspaceId, userId: params.userId, readAt: null },
    data: { readAt: new Date() },
  });
  return result.count;
}

export const notificationService = {
  notify,
  list,
  unreadCount,
  markRead,
  markAllRead,
};
