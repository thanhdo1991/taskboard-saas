import type { Project, Task } from '@prisma/client';
import type { PrismaClient } from '@prisma/client';
import type { Role } from '@ttb/shared';

export interface AuthContext {
  userId: string;
  sessionId: string;
  csrfToken: string;
}

export interface MembershipContext {
  id: string;
  workspaceId: string;
  userId: string;
  role: Role;
  lastVisitedAt: Date | null;
}

declare module 'fastify' {
  interface FastifyInstance {
    prisma: PrismaClient;
    /** Resolved once in `buildServer` - the flag is never re-read from `env` per request (D1). */
    ttbConfig: { exposeEmailLinks: boolean };
  }

  interface FastifyRequest {
    /** Set by `authenticate` for every route outside the public allow-list. */
    auth: AuthContext | null;
    /** Set by `withWorkspace` / `withProject` / `withTask`. */
    membership: MembershipContext | null;
    workspaceId: string | null;
    /** Set by `withProject` (and `withTask`, which delegates). */
    project: Project | null;
    /** Set by `withTask`. */
    task: Task | null;
  }
}

export {};
