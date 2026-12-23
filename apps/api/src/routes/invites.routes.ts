import { createInviteSchema, inviteListQuerySchema } from '@ttb/shared';
import type { FastifyInstance } from 'fastify';
import { parseWith, queryOf, routeParam } from '../lib/validate';
import { requireAuth, requireMembership, withWorkspace } from '../middleware/guards';
import * as inviteService from '../services/inviteService';

export default async function invitesRoutes(app: FastifyInstance): Promise<void> {
  /** FR-04: create an invite and return the copyable link. */
  app.post('/workspaces/:workspaceId/invites', { preHandler: [withWorkspace('ADMIN')] }, async (req, reply) => {
    const membership = requireMembership(req);
    const auth = requireAuth(req);
    const input = parseWith(createInviteSchema, req.body);
    const data = await inviteService.create(app.prisma, {
      workspaceId: membership.workspaceId,
      actorId: auth.userId,
      actorRole: membership.role,
      email: input.email,
      role: input.role,
    });
    return reply.status(201).send({ data });
  });

  app.get('/workspaces/:workspaceId/invites', { preHandler: [withWorkspace('ADMIN')] }, async (req) => {
    const membership = requireMembership(req);
    const query = parseWith(inviteListQuerySchema, queryOf(req));
    return {
      data: await inviteService.listPending(app.prisma, membership.workspaceId, query.status === 'all'),
    };
  });

  app.post('/workspaces/:workspaceId/invites/:inviteId/revoke', { preHandler: [withWorkspace('ADMIN')] }, async (req) => {
    const membership = requireMembership(req);
    const auth = requireAuth(req);
    const invite = await inviteService.revoke(app.prisma, {
      workspaceId: membership.workspaceId,
      inviteId: routeParam(req, 'inviteId'),
      actorId: auth.userId,
    });
    return { data: { invite } };
  });

  /** Public preview (S4): works with no session — `authenticate` allow-lists GET /invites/:token. */
  app.get('/invites/:token', async (req) => {
    return { data: await inviteService.resolveByToken(app.prisma, routeParam(req, 'token')) };
  });

  /** FR-05: requires a session; the invitee joins with the invite's role. */
  app.post('/invites/:token/accept', async (req) => {
    const auth = requireAuth(req);
    const data = await inviteService.accept(app.prisma, routeParam(req, 'token'), auth.userId);
    return { data };
  });
}
