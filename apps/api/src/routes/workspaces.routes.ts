import {
  createWorkspaceSchema,
  deleteWorkspaceSchema,
  updateWorkspaceSchema,
} from '@ttb/shared';
import type { FastifyInstance } from 'fastify';
import { NotFoundError } from '../lib/errors';
import { parseWith } from '../lib/validate';
import { requireAuth, requireMembership, withWorkspace } from '../middleware/guards';
import * as workspaceService from '../services/workspaceService';

export default async function workspacesRoutes(app: FastifyInstance): Promise<void> {
  /** FR-03: workspace + Owner membership + `General` project in one transaction. */
  app.post('/workspaces', async (req, reply) => {
    const auth = requireAuth(req);
    const input = parseWith(createWorkspaceSchema, req.body);
    const data = await workspaceService.createWorkspace(app.prisma, auth.userId, input);
    return reply.status(201).send({ data });
  });

  /** FR-06: the switcher only ever sees the caller's memberships. */
  app.get('/workspaces', async (req) => {
    const auth = requireAuth(req);
    return { data: await workspaceService.listForUser(app.prisma, auth.userId) };
  });

  app.get('/workspaces/:workspaceId', { preHandler: [withWorkspace('VIEWER')] }, async (req) => {
    const membership = requireMembership(req);
    return {
      data: await workspaceService.getDetail(app.prisma, membership.workspaceId, membership.role),
    };
  });

  app.patch('/workspaces/:workspaceId', { preHandler: [withWorkspace('OWNER')] }, async (req) => {
    const membership = requireMembership(req);
    const auth = requireAuth(req);
    const workspace = await app.prisma.workspace.findUnique({
      where: { id: membership.workspaceId },
    });
    if (!workspace) throw new NotFoundError();
    const input = parseWith(updateWorkspaceSchema, req.body);
    return { data: { workspace: await workspaceService.update(app.prisma, workspace, auth.userId, input) } };
  });

  app.delete('/workspaces/:workspaceId', { preHandler: [withWorkspace('OWNER')] }, async (req, reply) => {
    const membership = requireMembership(req);
    const workspace = await app.prisma.workspace.findUnique({
      where: { id: membership.workspaceId },
    });
    if (!workspace) throw new NotFoundError();
    const input = parseWith(deleteWorkspaceSchema, req.body);
    await workspaceService.remove(app.prisma, workspace, input.confirmName);
    return reply.status(204).send();
  });
}
