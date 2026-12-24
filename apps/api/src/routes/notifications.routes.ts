import { notificationListQuerySchema } from '@ttb/shared';
import type { FastifyInstance } from 'fastify';
import { parseWith, queryOf, routeParam, timezoneOf } from '../lib/validate';
import { requireAuth, requireWorkspaceId, withWorkspace } from '../middleware/guards';
import * as notificationService from '../services/notificationService';

/**
 * FR-24 — the notification centre (ARCHITECTURE-P2 §4.1).
 *
 * All four routes are workspace-scoped with `withWorkspace('VIEWER')`, so every role may read
 * its own notifications and a non-member gets **404** (never 403 — no existence leak).
 * Every row is addressed by `(id, workspaceId, userId)`: another user's notification id is
 * indistinguishable from a missing one (404).
 */
export default async function notificationsRoutes(app: FastifyInstance): Promise<void> {
  /** FR-24 AC1: `createdAt DESC, id DESC`, cursor-paginated, lazy `DUE_SOON` created first. */
  app.get(
    '/workspaces/:workspaceId/notifications',
    { preHandler: [withWorkspace('VIEWER')] },
    async (req) => {
      const auth = requireAuth(req);
      const query = parseWith(notificationListQuerySchema, queryOf(req));
      const user = await app.prisma.user.findUnique({
        where: { id: auth.userId },
        select: { timezone: true },
      });

      const result = await notificationService.list(app.prisma, {
        workspaceId: requireWorkspaceId(req),
        userId: auth.userId,
        timezone: timezoneOf(user?.timezone),
        cursor: query.cursor,
        limit: query.limit,
      });

      return { data: result.items, page: { nextCursor: result.nextCursor, limit: result.limit } };
    },
  );

  /** FR-24 AC3: the badge poll target — the same visibility filter and the same lazy due-soon. */
  app.get(
    '/workspaces/:workspaceId/notifications/unread-count',
    { preHandler: [withWorkspace('VIEWER')] },
    async (req) => {
      const auth = requireAuth(req);
      const user = await app.prisma.user.findUnique({
        where: { id: auth.userId },
        select: { timezone: true },
      });

      const unreadCount = await notificationService.unreadCount(app.prisma, {
        workspaceId: requireWorkspaceId(req),
        userId: auth.userId,
        timezone: timezoneOf(user?.timezone),
      });

      return { data: { unreadCount } };
    },
  );

  /** FR-24 AC9: idempotent 204; a foreign, other-workspace or unknown id is 404. */
  app.patch(
    '/workspaces/:workspaceId/notifications/:notificationId/read',
    { preHandler: [withWorkspace('VIEWER')] },
    async (req, reply) => {
      const auth = requireAuth(req);
      await notificationService.markRead(app.prisma, {
        workspaceId: requireWorkspaceId(req),
        userId: auth.userId,
        notificationId: routeParam(req, 'notificationId'),
      });
      return reply.status(204).send();
    },
  );

  /** FR-24 AC9: marks every unread row of the caller in this workspace. */
  app.post(
    '/workspaces/:workspaceId/notifications/read-all',
    { preHandler: [withWorkspace('VIEWER')] },
    async (req, reply) => {
      const auth = requireAuth(req);
      await notificationService.markAllRead(app.prisma, {
        workspaceId: requireWorkspaceId(req),
        userId: auth.userId,
      });
      return reply.status(204).send();
    },
  );
}
