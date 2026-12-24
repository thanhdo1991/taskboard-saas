import type { FastifyInstance } from 'fastify';
import { createAuthenticateHook } from '../middleware/authenticate';
import { csrfGuard, requireJsonContentType } from '../plugins/security';
import activityRoutes from './activity.routes';
import authRoutes from './auth.routes';
import boardRoutes from './board.routes';
import commentsRoutes from './comments.routes';
import invitesRoutes from './invites.routes';
import labelsRoutes from './labels.routes';
import membersRoutes from './members.routes';
import notificationsRoutes from './notifications.routes';
import projectsRoutes from './projects.routes';
import searchRoutes from './search.routes';
import tasksRoutes from './tasks.routes';
import workspacesRoutes from './workspaces.routes';

/**
 * Mounts every module under the `/api/v1` prefix that `server.ts` applies.
 *
 * The hook order *is* the guard chain (§4.3):
 *   onRequest: authenticate (session cookie → req.auth, public allow-list)
 *   onRequest: requireJsonContentType (415 for form posts)
 *   preHandler: csrfGuard (X-CSRF-Token must match sessions.csrf_token)
 *   preHandler: withWorkspace / withProject / withTask (membership → role → object)
 */
export async function registerRoutes(app: FastifyInstance): Promise<void> {
  app.get('/health', async () => ({ data: { ok: true } }));

  await app.register(async (scope) => {
    scope.addHook('onRequest', createAuthenticateHook(scope));
    scope.addHook('onRequest', requireJsonContentType);
    scope.addHook('preHandler', csrfGuard);

    await scope.register(authRoutes);
    await scope.register(workspacesRoutes);
    await scope.register(membersRoutes);
    await scope.register(invitesRoutes);
    await scope.register(projectsRoutes);
    await scope.register(tasksRoutes);
    await scope.register(boardRoutes);
    await scope.register(labelsRoutes);
    await scope.register(commentsRoutes);
    await scope.register(activityRoutes);
    await scope.register(notificationsRoutes);
    await scope.register(searchRoutes);
  });
}

export default registerRoutes;
