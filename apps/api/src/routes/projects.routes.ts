import { createProjectSchema, projectListQuerySchema, updateProjectSchema } from '@ttb/shared';
import type { FastifyInstance } from 'fastify';
import { parseWith, queryOf } from '../lib/validate';
import {
  requireAuth,
  requireMembership,
  requireProject,
  withProject,
  withWorkspace,
} from '../middleware/guards';
import * as projectService from '../services/projectService';

export default async function projectsRoutes(app: FastifyInstance): Promise<void> {
  /** FR-08: list with task/done counts. */
  app.get('/workspaces/:workspaceId/projects', { preHandler: [withWorkspace('VIEWER')] }, async (req) => {
    const membership = requireMembership(req);
    const query = parseWith(projectListQuerySchema, queryOf(req));
    return {
      data: await projectService.listWithCounts(
        app.prisma,
        membership.workspaceId,
        query.includeArchived,
      ),
    };
  });

  /** Any Member may create a project (FR-20 matrix). */
  app.post('/workspaces/:workspaceId/projects', { preHandler: [withWorkspace('MEMBER')] }, async (req, reply) => {
    const membership = requireMembership(req);
    const auth = requireAuth(req);
    const input = parseWith(createProjectSchema, req.body);
    const project = await projectService.create(
      app.prisma,
      membership.workspaceId,
      auth.userId,
      input,
    );
    return reply.status(201).send({ data: { project } });
  });

  app.get('/projects/:projectId', { preHandler: [withProject('VIEWER')] }, async (req) => {
    const project = requireProject(req);
    return { data: await projectService.get(app.prisma, project) };
  });

  app.patch('/projects/:projectId', { preHandler: [withProject('ADMIN')] }, async (req) => {
    const project = requireProject(req);
    const auth = requireAuth(req);
    const input = parseWith(updateProjectSchema, req.body);
    return { data: { project: await projectService.update(app.prisma, project, auth.userId, input) } };
  });

  app.post('/projects/:projectId/archive', { preHandler: [withProject('ADMIN')] }, async (req) => {
    const project = requireProject(req);
    const auth = requireAuth(req);
    return { data: { project: await projectService.archive(app.prisma, project, auth.userId) } };
  });

  app.post('/projects/:projectId/restore', { preHandler: [withProject('ADMIN')] }, async (req) => {
    const project = requireProject(req);
    const auth = requireAuth(req);
    return { data: { project: await projectService.restore(app.prisma, project, auth.userId) } };
  });
}
