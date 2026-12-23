import { activityListQuerySchema } from '@ttb/shared';
import type { FastifyInstance } from 'fastify';
import { parseWith, queryOf } from '../lib/validate';
import {
  requireProject,
  requireTask,
  withProject,
  withTask,
} from '../middleware/guards';
import { listForProject, listForTask } from '../services/activityService';

export default async function activityRoutes(app: FastifyInstance): Promise<void> {
  /** FR-26: task feed, readable by all four roles including Viewer. */
  app.get('/tasks/:taskId/activity', { preHandler: [withTask('VIEWER')] }, async (req) => {
    const task = requireTask(req);
    const query = parseWith(activityListQuerySchema, queryOf(req));
    const result = await listForTask(app.prisma, task.id, {
      cursor: query.cursor,
      limit: query.limit,
    });
    return { data: result.items, page: { nextCursor: result.nextCursor, limit: result.limit } };
  });

  /** FR-26: project feed (excludes `project_id IS NULL` workspace/member/invite rows). */
  app.get('/projects/:projectId/activity', { preHandler: [withProject('VIEWER')] }, async (req) => {
    const project = requireProject(req);
    const query = parseWith(activityListQuerySchema, queryOf(req));
    const result = await listForProject(app.prisma, project.id, {
      cursor: query.cursor,
      limit: query.limit,
    });
    return { data: result.items, page: { nextCursor: result.nextCursor, limit: result.limit } };
  });
}
