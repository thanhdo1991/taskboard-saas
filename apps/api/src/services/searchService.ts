import type { PaletteColor, SearchResultDto, UserSummary } from '@ttb/shared';
import { SEARCH_LIMIT_DEFAULT, toDateOnly } from '@ttb/shared';
import type { PrismaClient } from '@prisma/client';

/**
 * FR-18: case-insensitive substring match on title **and** description, scoped to the
 * workspace, soft-deleted tasks excluded. Tasks in archived projects are still found.
 * The `pg_trgm` GIN indexes back the `ILIKE '%q%'` predicate.
 */
export async function searchTasks(
  prisma: PrismaClient,
  workspaceId: string,
  query: string,
  limit: number = SEARCH_LIMIT_DEFAULT,
): Promise<SearchResultDto[]> {
  const rows = await prisma.task.findMany({
    where: {
      workspaceId,
      deletedAt: null,
      OR: [
        { title: { contains: query, mode: 'insensitive' } },
        { description: { contains: query, mode: 'insensitive' } },
      ],
    },
    include: {
      project: { select: { id: true, name: true } },
      assignee: { select: { id: true, displayName: true, avatarColor: true } },
    },
    orderBy: { updatedAt: 'desc' },
    take: Math.min(Math.max(limit, 1), 50),
  });

  return rows.map((task) => {
    const assignees: UserSummary[] = task.assignee
      ? [
          {
            id: task.assignee.id,
            displayName: task.assignee.displayName,
            avatarColor: task.assignee.avatarColor as PaletteColor,
          },
        ]
      : [];

    return {
      id: task.id,
      key: task.key,
      title: task.title,
      projectId: task.projectId,
      projectName: task.project.name,
      status: task.status,
      assignees,
      dueDate: task.dueDate ? toDateOnly(task.dueDate) : null,
    };
  });
}

export const searchService = { searchTasks };
