import type { CommentCreateResponse, CommentDto, PaletteColor, UserSummary } from '@ttb/shared';
import { toIsoUtc } from '@ttb/shared';
import type { PrismaClient, Task } from '@prisma/client';
import { withTransaction } from '../lib/transaction';
import { record } from './activityService';

export const COMMENT_PAGE = 50;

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

export function toCommentDto(comment: {
  id: string;
  body: string;
  createdAt: Date;
  editedAt: Date | null;
  author: { id: string; displayName: string; avatarColor: string };
}): CommentDto {
  return {
    id: comment.id,
    body: comment.body,
    author: toUserSummary(comment.author),
    createdAt: toIsoUtc(comment.createdAt),
    editedAt: comment.editedAt ? toIsoUtc(comment.editedAt) : null,
  };
}

export interface CommentPage {
  comments: CommentDto[];
  nextCursor: string | null;
  limit: number;
}

/** FR-16: chronological, cursor-paginated on the comment id. */
export async function list(
  prisma: PrismaClient,
  taskId: string,
  options: { cursor?: string; limit?: number } = {},
): Promise<CommentPage> {
  const limit = Math.min(Math.max(options.limit ?? COMMENT_PAGE, 1), 100);

  const rows = await prisma.comment.findMany({
    where: { taskId, deletedAt: null },
    include: { author: { select: { id: true, displayName: true, avatarColor: true } } },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    take: limit + 1,
    ...(options.cursor ? { cursor: { id: options.cursor }, skip: 1 } : {}),
  });

  const hasMore = rows.length > limit;
  const page = hasMore ? rows.slice(0, limit) : rows;
  const last = page[page.length - 1];

  return {
    comments: page.map(toCommentDto),
    nextCursor: hasMore && last ? last.id : null,
    limit,
  };
}

/**
 * FR-16: insert the comment, bump `tasks.comment_count` and write the activity row in one
 * transaction. **The body is never copied into `changes`** (NFR-07).
 */
export async function create(
  prisma: PrismaClient,
  params: { task: Task; actorId: string; body: string },
): Promise<CommentCreateResponse> {
  const { task, actorId, body } = params;

  return withTransaction(prisma, async (tx) => {
    const comment = await tx.comment.create({
      data: {
        taskId: task.id,
        workspaceId: task.workspaceId,
        authorId: actorId,
        body,
      },
      include: { author: { select: { id: true, displayName: true, avatarColor: true } } },
    });

    const updated = await tx.task.update({
      where: { id: task.id },
      data: { commentCount: { increment: 1 } },
      select: { commentCount: true },
    });

    await record(tx, {
      workspaceId: task.workspaceId,
      projectId: task.projectId,
      taskId: task.id,
      actorId,
      verb: 'comment.created',
      entityType: 'comment',
      entityId: comment.id,
      changes: null,
    });

    return { comment: toCommentDto(comment), commentCount: updated.commentCount };
  });
}

export const commentService = { list, create, toCommentDto };
