import type {
  CommentCreateResponse,
  CommentDeleteResponse,
  CommentDto,
  CommentUpdateResponse,
  PaletteColor,
  Role,
  UserSummary,
} from '@ttb/shared';
import { MENTIONS_PER_COMMENT, resolveMentions, toIsoUtc } from '@ttb/shared';
import type { PrismaClient, Task } from '@prisma/client';
import { ForbiddenError, NotFoundError } from '../lib/errors';
import { withTransaction, type Tx } from '../lib/transaction';
import { record } from './activityService';
import { notify } from './notificationService';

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

/** A `comment_mentions` row joined with the mentioned user (FR-25). */
export interface MentionRow {
  mentionedUserId: string;
  user: { id: string; displayName: string; avatarColor: string };
}

/**
 * FR-25: the single choke point for `CommentDto.mentions` — a soft-deleted comment always
 * returns `[]`, whatever rows exist in `comment_mentions`.
 */
export function toCommentDto(comment: {
  id: string;
  body: string;
  createdAt: Date;
  editedAt: Date | null;
  deletedAt: Date | null;
  author: { id: string; displayName: string; avatarColor: string };
  mentions?: MentionRow[];
}): CommentDto {
  const deleted = comment.deletedAt !== null;
  return {
    id: comment.id,
    body: deleted ? '' : comment.body,
    author: toUserSummary(comment.author),
    createdAt: toIsoUtc(comment.createdAt),
    editedAt: comment.editedAt ? toIsoUtc(comment.editedAt) : null,
    deletedAt: deleted ? toIsoUtc(comment.deletedAt as Date) : null,
    mentions: deleted ? [] : (comment.mentions ?? []).map((mention) => toUserSummary(mention.user)),
  };
}

export interface CommentPage {
  comments: CommentDto[];
  nextCursor: string | null;
  limit: number;
}

const AUTHOR_SELECT = { select: { id: true, displayName: true, avatarColor: true } } as const;
const AUTHOR_INCLUDE = { author: AUTHOR_SELECT } as const;
/** Ordered by `position` — `created_at` is identical for every row of one `createMany` (D20). */
const MENTIONS_INCLUDE = {
  mentions: {
    include: { user: { select: { id: true, displayName: true, avatarColor: true } } },
    orderBy: { position: 'asc' },
  },
} as const;

/** FR-16: chronological, cursor-paginated on the comment id. */
export async function list(
  prisma: PrismaClient,
  taskId: string,
  options: { cursor?: string; limit?: number } = {},
): Promise<CommentPage> {
  const limit = Math.min(Math.max(options.limit ?? COMMENT_PAGE, 1), 100);

  const rows = await prisma.comment.findMany({
    where: { taskId },
    include: { ...AUTHOR_INCLUDE, ...MENTIONS_INCLUDE },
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

interface ResolvedMentions {
  matches: Array<{ userId: string; displayName: string }>;
  /** `userId → { id, displayName, avatarColor }` so the DTO needs no extra query. */
  byId: Map<string, { id: string; displayName: string; avatarColor: string }>;
}

/**
 * FR-25 — resolves `@Display Name` against the workspace membership (never against a
 * client-supplied id list) with the shared scanner. The actor is excluded, so a self-mention
 * produces no row and a self-name can never shadow another member.
 */
async function resolveCommentMentions(
  tx: Tx,
  workspaceId: string,
  body: string,
  actorId: string,
): Promise<ResolvedMentions> {
  const members = await tx.membership.findMany({
    where: { workspaceId },
    select: { userId: true, user: { select: { displayName: true, avatarColor: true } } },
  });

  const matches = resolveMentions(
    body,
    members.map((member) => ({
      userId: member.userId,
      displayName: member.user.displayName,
    })),
    { limit: MENTIONS_PER_COMMENT, excludeUserId: actorId },
  );

  const byId = new Map(
    members.map((member) => [
      member.userId,
      {
        id: member.userId,
        displayName: member.user.displayName,
        avatarColor: member.user.avatarColor,
      },
    ]),
  );

  return { matches, byId };
}

function mentionRows(
  matches: ResolvedMentions['matches'],
  byId: ResolvedMentions['byId'],
): MentionRow[] {
  const rows: MentionRow[] = [];
  for (const match of matches) {
    const user = byId.get(match.userId);
    if (!user) continue;
    rows.push({ mentionedUserId: match.userId, user });
  }
  return rows;
}

/**
 * FR-16: insert the comment, bump `tasks.comment_count`, resolve mentions, fan out the
 * notifications and write the activity row in one transaction.
 * **The body is never copied into `changes`** (NFR-07).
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
      include: AUTHOR_INCLUDE,
    });

    const updated = await tx.task.update({
      where: { id: task.id },
      data: { commentCount: { increment: 1 } },
      select: { commentCount: true },
    });

    // FR-25: resolve mentions, persist them in first-appearance order, notify each mention.
    const { matches, byId } = await resolveCommentMentions(tx, task.workspaceId, body, actorId);

    if (matches.length > 0) {
      await tx.commentMention.createMany({
        data: matches.map((match, index) => ({
          commentId: comment.id,
          mentionedUserId: match.userId,
          position: index,
        })),
        skipDuplicates: true,
      });
    }

    for (const match of matches) {
      await notify(tx, {
        workspaceId: task.workspaceId,
        recipientUserId: match.userId,
        actorUserId: actorId,
        type: 'MENTIONED',
        taskId: task.id,
        commentId: comment.id,
        projectId: task.projectId,
      });
    }

    // FR-24 AC7 / D8: a mention supersedes COMMENT_ON_MY_TASK for the same recipient.
    const mentionedIds = new Set(matches.map((match) => match.userId));
    if (task.assigneeId && !mentionedIds.has(task.assigneeId)) {
      await notify(tx, {
        workspaceId: task.workspaceId,
        recipientUserId: task.assigneeId,
        actorUserId: actorId,
        type: 'COMMENT_ON_MY_TASK',
        taskId: task.id,
        commentId: comment.id,
        projectId: task.projectId,
      });
    }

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

    return {
      comment: toCommentDto({ ...comment, mentions: mentionRows(matches, byId) }),
      commentCount: updated.commentCount,
    };
  });
}

/**
 * FR-33: author-only edit (even Owner/Admin cannot edit someone else's comment).
 * Conditional `updateMany` prevents editing a row deleted concurrently. No activity row.
 *
 * FR-25 (D11): the mention set is recomputed from the new body; **only newly added** users are
 * notified, a set that stays identical notifies nobody, and a removed mention never retracts
 * a notification that was already sent.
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

    const existingRows = await tx.commentMention.findMany({
      where: { commentId: existing.id },
      select: { mentionedUserId: true, position: true },
      orderBy: { position: 'asc' },
    });
    const existingIds = new Set(existingRows.map((row) => row.mentionedUserId));

    const { matches } = await resolveCommentMentions(tx, task.workspaceId, body, actorId);
    const added = matches.filter((match) => !existingIds.has(match.userId));

    // The join rows are rewritten whenever the set **or** the first-appearance order changed,
    // so an edit that reorders `@A @B` → `@B @A` reports the new order in the DTO (AC5).
    // A body edit that leaves both untouched writes no mention row at all.
    const unchanged =
      existingRows.length === matches.length &&
      existingRows.every((row, index) => row.mentionedUserId === matches[index]?.userId);

    if (!unchanged) {
      await tx.commentMention.deleteMany({ where: { commentId: existing.id } });
      if (matches.length > 0) {
        await tx.commentMention.createMany({
          data: matches.map((match, index) => ({
            commentId: existing.id,
            mentionedUserId: match.userId,
            position: index,
          })),
          skipDuplicates: true,
        });
      }
    }

    for (const match of added) {
      await notify(tx, {
        workspaceId: task.workspaceId,
        recipientUserId: match.userId,
        actorUserId: actorId,
        type: 'MENTIONED',
        taskId: task.id,
        commentId: existing.id,
        projectId: task.projectId,
      });
    }

    const fresh = await tx.comment.findUniqueOrThrow({
      where: { id: existing.id },
      include: { ...AUTHOR_INCLUDE, ...MENTIONS_INCLUDE },
    });
    return { comment: toCommentDto(fresh) };
  });
}

/**
 * FR-33: soft delete by the author or an Owner/Admin, decrementing `commentCount` in the
 * same transaction. Deleted rows stay in place and never have their body serialized.
 * FR-25: the DTO returns `mentions: []`; the mention rows stay and no notification is retracted.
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
