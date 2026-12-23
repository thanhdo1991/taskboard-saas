import { createLabelSchema, updateLabelSchema } from '@ttb/shared';
import type { FastifyInstance } from 'fastify';
import { NotFoundError } from '../lib/errors';
import { parseWith, routeParam } from '../lib/validate';
import {
  assertWorkspaceRole,
  requireAuth,
  requireMembership,
  withWorkspace,
} from '../middleware/guards';
import * as labelService from '../services/labelService';

export default async function labelsRoutes(app: FastifyInstance): Promise<void> {
  /** FR-15: every member reads the workspace labels. */
  app.get('/workspaces/:workspaceId/labels', { preHandler: [withWorkspace('VIEWER')] }, async (req) => {
    const membership = requireMembership(req);
    return { data: await labelService.list(app.prisma, membership.workspaceId) };
  });

  /** Admin+ manages labels (§12 item 2: no FR-20 row, Admin is the documented default). */
  app.post('/workspaces/:workspaceId/labels', { preHandler: [withWorkspace('ADMIN')] }, async (req, reply) => {
    const membership = requireMembership(req);
    const auth = requireAuth(req);
    const input = parseWith(createLabelSchema, req.body);
    const label = await labelService.create(app.prisma, membership.workspaceId, auth.userId, input);
    return reply.status(201).send({ data: { label } });
  });

  app.patch('/labels/:labelId', async (req) => {
    const auth = requireAuth(req);
    const label = await app.prisma.label.findFirst({
      where: { id: routeParam(req, 'labelId'), deletedAt: null },
    });
    if (!label) throw new NotFoundError();
    await assertWorkspaceRole(app.prisma, label.workspaceId, auth.userId, 'ADMIN');
    const input = parseWith(updateLabelSchema, req.body);
    return { data: { label: await labelService.update(app.prisma, label, auth.userId, input) } };
  });

  app.delete('/labels/:labelId', async (req, reply) => {
    const auth = requireAuth(req);
    const label = await app.prisma.label.findFirst({
      where: { id: routeParam(req, 'labelId'), deletedAt: null },
    });
    if (!label) throw new NotFoundError();
    await assertWorkspaceRole(app.prisma, label.workspaceId, auth.userId, 'ADMIN');
    await labelService.softDelete(app.prisma, label);
    return reply.status(204).send();
  });
}
