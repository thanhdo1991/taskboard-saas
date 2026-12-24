import type {
  CommentCreateResponse,
  CommentDeleteResponse,
  CommentDto,
  CommentUpdateResponse,
  PaletteColor,
  Role,
  UserSummary,
} from '@ttb/shared';
import { toIsoUtc } from '@ttb/shared';
import type { PrismaClient, Task } from '@prisma/client';
import { ForbiddenError, NotFoundError } from '../lib/errors';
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
  deletedAt: Date | null;
  author: { id: string; displayName: string; avatarColor: string };
}): CommentDto {
  const deleted = comment.deletedAt !== null;
  return {
    id: comment.id,
    body: deleted ? '' : comment.body,
    author: toUserSummary(comment.author),
    createdAt: toIsoUtc(comment.createdAt),
    editedAt: comment.editedAt ? toIsoUtc(comment.editedAt) : null,
    deletedAt: deleted ? toIsoUtc(comment.deletedAt as Date) : null,
    // FR-25: filled from `comment_mentions` in PT2-11; empty until then.
    mentions: [],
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
    where: { taskId },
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

const AUTHOR_INCLUDE = { author: { select: { id: true, displayName: true, avatarColor: true } } } as const;

/**
 * FR-33: author-only edit (even Owner/Admin cannot edit someone else's comment).
 * Conditional `updateMany` prevents editing a row deleted concurrently. No activity row.
 */
export async function update(
  prisma: PrismaClient,
  params: { task: Task; commentId: string; actorId: string; role: Role; body: string },
): Promise<CommentUpdateResponse> {
  const { task, commentId, actorId, body } = params;

  return withTransaction(prisma, async (tx) => {
    const existing = await tx.comment.findFirst({
      where: { id: commentId, taskId: task.id, workspaceId: task.workspaceId },
    });
    if (!existing || existing.deletedAt) throw new NotFoundError();
    if (existing.authorId !== actorId) throw new ForbiddenError('FORBIDDEN_ROLE');

    const updated = await tx.comment.updateMany({
      where: { id: existing.id, deletedAt: null },
      data: { body, editedAt: new Date() },
    });
    if (updated.count === 0) throw new NotFoundError();

    const fresh = await tx.comment.findUniqueOrThrow({
      where: { id: existing.id },
      include: AUTHOR_INCLUDE,
    });
    return { comment: toCommentDto(fresh) };
  });
}

/**
 * FR-33: soft delete by the author or an Owner/Admin, decrementing `commentCount` in the
 * same transaction. Deleted rows stay in place and never have their body serialized.
 */
export async function remove(
  prisma: PrismaClient,
  params: { task: Task; commentId: string; actorId: string; role: Role },
): Promise<CommentDeleteResponse> {
  const { task, commentId, actorId, role } = params;

  return withTransaction(prisma, async (tx) => {
    const existing = await tx.comment.findFirst({
      where: { id: commentId, taskId: task.id, workspaceId: task.workspaceId },
      include: AUTHOR_INCLUDE,
    });
    if (!existing || existing.deletedAt) throw new NotFoundError();
    if (existing.authorId !== actorId && role !== 'OWNER' && role !== 'ADMIN') {
      throw new ForbiddenError('FORBIDDEN_ROLE');
    }

    const now = new Date();
    const deleted = await tx.comment.updateMany({
      where: { id: existing.id, deletedAt: null },
      data: { deletedAt: now },
    });
    if (deleted.count === 0) throw new NotFoundError();

    const updatedTask = await tx.task.update({
      where: { id: task.id },
      data: { commentCount: { decrement: 1 } },
      select: { commentCount: true },
    });

    return {
      comment: toCommentDto({ ...existing, deletedAt: now }),
      commentCount: updatedTask.commentCount,
    };
  });
}

export const commentService = { list, create, update, remove, toCommentDto };
