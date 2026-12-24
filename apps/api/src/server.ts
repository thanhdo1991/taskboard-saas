import { randomUUID } from 'node:crypto';
import multipart from '@fastify/multipart';
import { ATTACHMENT_MAX_BYTES } from '@ttb/shared';
import Fastify, { type FastifyInstance, type FastifyServerOptions } from 'fastify';
import { EXPOSE_EMAIL_LINKS, env } from './env';
import errorHandlerPlugin from './plugins/errorHandler';
import prismaPlugin from './plugins/prisma';
import requestContextPlugin from './plugins/requestContext';
import securityPlugin from './plugins/security';
import { registerRoutes } from './routes';

export interface BuildServerOptions {
  /** `false` silences the logger (tests). Defaults to off in `NODE_ENV=test`. */
  logger?: boolean;
  /** Inject a Prisma client (tests that count queries). The plugin owns it when omitted. */
  prisma?: import('@prisma/client').PrismaClient;
  /**
   * FR-22/FR-23 dev link surfacing. Defaults to the resolved `EXPOSE_EMAIL_LINKS` env value;
   * tests pass `false` to assert the 202 body is byte-identical without a `devResetUrl` (D1).
   */
  exposeEmailLinks?: boolean;
}

/**
 * Builds the Fastify instance: plugins in order, then every route under `/api/v1`.
 *
 * Order matters:
 *   1. prisma        — decorates `app.prisma`
 *   2. requestContext — correlation id + one log line per request
 *   3. errorHandler  — the single `{ error: { code, message, details? } }` boundary
 *   4. security      — cookie / cors / helmet
 *   5. routes        — authenticate → json-only → csrf → guards → handler
 */
export async function buildServer(options: BuildServerOptions = {}): Promise<FastifyInstance> {
  const enableLogger = options.logger ?? env.NODE_ENV !== 'test';
  const exposeEmailLinks = options.exposeEmailLinks ?? EXPOSE_EMAIL_LINKS;

  const loggerOptions = {
    level: env.LOG_LEVEL,
    redact: {
      paths: [
        'req.headers.cookie',
        'req.headers.authorization',
        'res.headers["set-cookie"]',
        '*.password',
        '*.passwordHash',
        '*.password_hash',
        '*.token',
        '*.csrfToken',
        '*.devResetUrl',
        'req.query.token',
      ],
      censor: '[redacted]',
    },
    ...(env.NODE_ENV === 'development'
      ? {
          transport: {
            target: 'pino-pretty',
            options: { colorize: true, translateTime: 'HH:MM:ss.l', ignore: 'pid,hostname' },
          },
        }
      : {}),
  } as FastifyServerOptions['logger'];

  const app = Fastify({
    logger: enableLogger ? loggerOptions : false,
    genReqId: (req) => {
      const header = req.headers['x-request-id'];
      if (typeof header === 'string' && header.length > 0 && header.length <= 128) return header;
      return randomUUID();
    },
    disableRequestLogging: true,
    bodyLimit: 1024 * 1024,
    trustProxy: true,
  });

  app.decorate('ttbConfig', { exposeEmailLinks });

  await app.register(prismaPlugin, options.prisma ? { client: options.prisma } : {});
  await app.register(requestContextPlugin);
  await app.register(errorHandlerPlugin);
  await app.register(securityPlugin);

  // FR-27: the multipart parser is registered once, app-wide. `fastify-plugin` breaks
  // encapsulation, so the real gate is the path-scoped hook in `plugins/security.ts` (D12).
  await app.register(multipart, {
    limits: { fileSize: ATTACHMENT_MAX_BYTES, files: 1, parts: 2 },
  });

  await app.register(
    async (api) => {
      await registerRoutes(api);
    },
    { prefix: '/api/v1' },
  );

  return app;
}

export default buildServer;
