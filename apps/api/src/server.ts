import { randomUUID } from 'node:crypto';
import Fastify, { type FastifyInstance, type FastifyServerOptions } from 'fastify';
import { env } from './env';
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

  await app.register(prismaPlugin, options.prisma ? { client: options.prisma } : {});
  await app.register(requestContextPlugin);
  await app.register(errorHandlerPlugin);
  await app.register(securityPlugin);

  await app.register(
    async (api) => {
      await registerRoutes(api);
    },
    { prefix: '/api/v1' },
  );

  return app;
}

export default buildServer;
