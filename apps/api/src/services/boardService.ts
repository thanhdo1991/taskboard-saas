import type { BoardColumnDto, BoardDto, BoardFilters, TaskDto } from '@ttb/shared';
import {
  BOARD_PAGE,
  TASK_STATUS_LABELS,
  TASK_STATUSES,
  addDaysToDateOnly,
  todayInTimezone,
} from '@ttb/shared';
import type { Prisma, PrismaClient, TaskStatus } from '@prisma/client';
import { mapTask, taskInclude } from './taskService';

/**
 * One filter builder for the board and for `listColumnPage` (§T-17).
 * Semantics (FR-17): AND across filter types, OR within a type.
 */
export function buildTaskWhere(
  projectId: string,
  filters: BoardFilters,
  timezone: string,
): Prisma.TaskWhereInput {
  const where: Prisma.TaskWhereInput = { projectId, deletedAt: null };

  if (filters.assigneeId) where.assigneeId = filters.assigneeId;
  if (filters.priority) where.priority = filters.priority;

  if (filters.labelIds && filters.labelIds.length > 0) {
    // OR within the type: a task matches if it carries any of the selected labels.
    where.labels = {
      some: { labelId: { in: filters.labelIds }, label: { deletedAt: null } },
    };
  }

  if (filters.due) {
    const today = todayInTimezone(timezone);
    const todayUtc = new Date(`${today}T00:00:00.000Z`);
    switch (filters.due) {
      case 'none':
        where.dueDate = null;
        break;
      case 'overdue':
        where.dueDate = { lt: todayUtc };
        break;
      case 'today':
        where.dueDate = todayUtc;
        break;
      case 'week':
        where.dueDate = {
          gte: todayUtc,
          lte: new Date(`${addDaysToDateOnly(today, 7)}T00:00:00.000Z`),
        };
        break;
    }
  }

  return where;
}

export interface BoardParams {
  projectId: string;
  projectName: string;
  filters: BoardFilters;
  timezone: string;
  limit?: number;
}

/**
 * FR-12: four columns in `TASK_STATUSES` order, each with its total count, the first page
 * ordered by rank and a `nextCursor` when there is more.
 * Query budget: 1 grouped count + 1 query per column = 5 (the test asserts ≤ 8).
 */
export async function getBoard(prisma: PrismaClient, params: BoardParams): Promise<BoardDto> {
  const { projectId, projectName, filters, timezone } = params;
  const limit = Math.min(Math.max(params.limit ?? BOARD_PAGE, 1), 100);
  const where = buildTaskWhere(projectId, filters, timezone);

  const grouped = await prisma.task.groupBy({
    by: ['status'],
    where,
    _count: { _all: true },
  });
  const counts = new Map<string, number>(
    grouped.map((row) => [row.status, row._count._all]),
  );

  const columns: BoardColumnDto[] = [];
  for (let index = 0; index < TASK_STATUSES.length; index += 1) {
    const status = TASK_STATUSES[index] as TaskStatus;
    const tasks = await prisma.task.findMany({
      where: { ...where, status },
      include: taskInclude,
      orderBy: { rank: 'asc' },
      take: limit,
    });
    const count = counts.get(status) ?? 0;
    const lastTask = tasks[tasks.length - 1];

    columns.push({
      status,
      name: TASK_STATUS_LABELS[status],
      order: index,
      count,
      tasks: tasks.map(mapTask),
      nextCursor: count > tasks.length && lastTask ? lastTask.rank : null,
      // FR-28: filled by the WIP-limit lookup in PT2-20; no limits exist until then.
      wipLimit: null,
    });
  }

  return { projectId, projectName, columns };
}

export interface ColumnPageParams {
  projectId: string;
  status: TaskStatus;
  filters: BoardFilters;
  timezone: string;
  cursor?: string;
  limit?: number;
}

export interface ColumnPage {
  tasks: TaskDto[];
  nextCursor: string | null;
  limit: number;
}

/** "Load more" for one column. The cursor is the last card's `rank` (§4.1). */
export async function listColumnPage(
  prisma: PrismaClient,
  params: ColumnPageParams,
): Promise<ColumnPage> {
  const limit = Math.min(Math.max(params.limit ?? BOARD_PAGE, 1), 100);
  const where = buildTaskWhere(params.projectId, params.filters, params.timezone);
  const rows = await prisma.task.findMany({
    where: {
      ...where,
      status: params.status,
      ...(params.cursor ? { rank: { gt: params.cursor } } : {}),
    },
    include: taskInclude,
    orderBy: { rank: 'asc' },
    take: limit + 1,
  });

  const hasMore = rows.length > limit;
  const page = hasMore ? rows.slice(0, limit) : rows;
  const lastTask = page[page.length - 1];

  return {
    tasks: page.map(mapTask),
    nextCursor: hasMore && lastTask ? lastTask.rank : null,
    limit,
  };
}

export const boardService = { getBoard, listColumnPage, buildTaskWhere };
