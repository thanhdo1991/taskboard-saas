import { commentListQuerySchema, createCommentSchema, updateCommentSchema } from '@ttb/shared';
import type { FastifyInstance } from 'fastify';
import { parseWith, queryOf, routeParam } from '../lib/validate';
import {
  requireAuth,
  requireMembership,
  requireTask,
  withTask,
} from '../middleware/guards';
import * as commentService from '../services/commentService';

export default async function commentsRoutes(app: FastifyInstance): Promise<void> {
  /** FR-16: Viewer may read. */
  app.get('/tasks/:taskId/comments', { preHandler: [withTask('VIEWER')] }, async (req) => {
    const task = requireTask(req);
    const query = parseWith(commentListQuerySchema, queryOf(req));
    const page = await commentService.list(app.prisma, task.id, {
      cursor: query.cursor,
      limit: query.limit,
    });
    return { data: page.comments, page: { nextCursor: page.nextCursor, limit: page.limit } };
  });

  /** FR-16: Owner/Admin/Member may comment; Viewer is refused by the guard (403). */
  app.post('/tasks/:taskId/comments', { preHandler: [withTask('MEMBER')] }, async (req, reply) => {
    const task = requireTask(req);
    const auth = requireAuth(req);
    const input = parseWith(createCommentSchema, req.body);
    const data = await commentService.create(app.prisma, {
      task,
      actorId: auth.userId,
      body: input.body,
    });
    return reply.status(201).send({ data });
  });

  /** FR-33: author-only edit; archived-project parity with POST (no assertNotArchived). */
  app.patch('/tasks/:taskId/comments/:commentId', { preHandler: [withTask('MEMBER')] }, async (req) => {
    const task = requireTask(req);
    const actorId = requireAuth(req).userId;
    const role = requireMembership(req).role;
    const input = parseWith(updateCommentSchema, req.body);
    const data = await commentService.update(app.prisma, {
      task,
      commentId: routeParam(req, 'commentId'),
      actorId,
      role,
      body: input.body,
    });
    return { data };
  });

  /** FR-33: author or Owner/Admin soft delete; archived-project parity with POST. */
  app.delete(
    '/tasks/:taskId/comments/:commentId',
    { preHandler: [withTask('MEMBER')] },
    async (req) => {
      const task = requireTask(req);
      const actorId = requireAuth(req).userId;
      const role = requireMembership(req).role;
      const data = await commentService.remove(app.prisma, {
        task,
        commentId: routeParam(req, 'commentId'),
        actorId,
        role,
      });
      return { data };
    },
  );
}
