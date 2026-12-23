import { updateMemberRoleSchema } from '@ttb/shared';
import type { FastifyInstance } from 'fastify';
import { parseWith, routeParam } from '../lib/validate';
import { requireAuth, requireMembership, withWorkspace } from '../middleware/guards';
import * as membershipService from '../services/membershipService';

export default async function membersRoutes(app: FastifyInstance): Promise<void> {
  /** Readable by every member — it also feeds the assignee picker. */
  app.get('/workspaces/:workspaceId/members', { preHandler: [withWorkspace('VIEWER')] }, async (req) => {
    const membership = requireMembership(req);
    return { data: await membershipService.list(app.prisma, membership.workspaceId) };
  });

  /** FR-07: role change with the Admin/Owner and last-Owner rules. */
  app.patch('/workspaces/:workspaceId/members/:userId', { preHandler: [withWorkspace('ADMIN')] }, async (req) => {
    const membership = requireMembership(req);
    const auth = requireAuth(req);
    const input = parseWith(updateMemberRoleSchema, req.body);
    const member = await membershipService.changeRole(app.prisma, {
      workspaceId: membership.workspaceId,
      targetUserId: routeParam(req, 'userId'),
      role: input.role,
      actorId: auth.userId,
      actorRole: membership.role,
    });
    return { data: { member } };
  });

  app.delete('/workspaces/:workspaceId/members/:userId', { preHandler: [withWorkspace('ADMIN')] }, async (req, reply) => {
    const membership = requireMembership(req);
    const auth = requireAuth(req);
    await membershipService.removeMember(app.prisma, {
      workspaceId: membership.workspaceId,
      targetUserId: routeParam(req, 'userId'),
      actorId: auth.userId,
      actorRole: membership.role,
    });
    return reply.status(204).send();
  });
}
