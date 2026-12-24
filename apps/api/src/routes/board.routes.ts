import { boardFiltersSchema, listColumnQuerySchema } from '@ttb/shared';
import type { FastifyInstance } from 'fastify';
import { ValidationError } from '../lib/errors';
import { parseWith, queryOf, timezoneOf } from '../lib/validate';
import { requireAuth, requireProject, withProject } from '../middleware/guards';
import * as boardService from '../services/boardService';

export default async function boardRoutes(app: FastifyInstance): Promise<void> {
  /** FR-12: four columns + counts + the first page of each. */
  app.get('/projects/:projectId/board', { preHandler: [withProject('VIEWER')] }, async (req) => {
    const project = requireProject(req);
    const auth = requireAuth(req);
    const filters = parseWith(boardFiltersSchema, queryOf(req));
    const user = await app.prisma.user.findUnique({
      where: { id: auth.userId },
      select: { timezone: true },
    });

    return {
      data: await boardService.getBoard(app.prisma, {
        projectId: project.id,
        projectName: project.name,
        filters,
        timezone: timezoneOf(user?.timezone),
      }),
    };
  });

  /** One filtered, paginated column — the "load more" endpoint (P1's list view reuses it). */
  app.get('/projects/:projectId/tasks', { preHandler: [withProject('VIEWER')] }, async (req) => {
    const project = requireProject(req);
    const auth = requireAuth(req);
    const query = parseWith(listColumnQuerySchema, queryOf(req));
    const user = await app.prisma.user.findUnique({
      where: { id: auth.userId },
      select: { timezone: true },
    });

    // `status` became optional in `listColumnQuerySchema` for the P2 list view; until the
    // list branch lands (PT2-21) a missing status is still the P0 400 VALIDATION_FAILED.
    if (!query.status) {
      throw new ValidationError({ issues: [{ path: 'status', message: 'Required' }] });
    }

    const page = await boardService.listColumnPage(app.prisma, {
      projectId: project.id,
      status: query.status,
      filters: {
        assigneeId: query.assigneeId,
        priority: query.priority,
        labelIds: query.labelIds,
        due: query.due,
      },
      timezone: timezoneOf(user?.timezone),
      cursor: query.cursor,
      limit: query.limit,
    });

    return { data: page.tasks, page: { nextCursor: page.nextCursor, limit: page.limit } };
  });
}
