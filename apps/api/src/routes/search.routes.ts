import { SEARCH_LIMIT_DEFAULT, SEARCH_LIMIT_MAX, SEARCH_MIN } from '@ttb/shared';
import type { FastifyInstance } from 'fastify';
import { AppError } from '../lib/errors';
import { queryOf } from '../lib/validate';
import { requireAuth, requireMembership, withWorkspace } from '../middleware/guards';
import { rateLimit } from '../plugins/rateLimit';
import * as searchService from '../services/searchService';

export default async function searchRoutes(app: FastifyInstance): Promise<void> {
  const searchLimit = rateLimit({
    key: (req) => `search:user:${requireAuth(req).userId}`,
    windowSec: 60,
    limit: 60,
  });

  /** FR-18: substring search on title + description, workspace-scoped. */
  app.get(
    '/workspaces/:workspaceId/search/tasks',
    { preHandler: [withWorkspace('VIEWER'), searchLimit] },
    async (req) => {
      const membership = requireMembership(req);
      const query = queryOf(req);
      const q = typeof query.q === 'string' ? query.q.trim() : '';

      if (q.length < SEARCH_MIN) {
        throw new AppError('QUERY_TOO_SHORT', 400);
      }

      const requestedLimit = Number.parseInt(String(query.limit ?? ''), 10);
      const limit = Number.isFinite(requestedLimit)
        ? Math.min(Math.max(requestedLimit, 1), SEARCH_LIMIT_MAX)
        : SEARCH_LIMIT_DEFAULT;

      return {
        data: await searchService.searchTasks(app.prisma, membership.workspaceId, q, limit),
      };
    },
  );
}
