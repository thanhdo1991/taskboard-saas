import { PrismaClient } from '@prisma/client';
import fp from 'fastify-plugin';
import type { FastifyInstance } from 'fastify';

export interface PrismaPluginOptions {
  /** Inject a client (tests). When omitted the plugin creates and owns one. */
  client?: PrismaClient;
}

/**
 * Decorates `app.prisma` and disconnects on close.
 * There is no in-memory state anywhere else in the app tier — everything that matters
 * lives in Postgres, so any number of instances can serve the same session (NFR-09).
 */
async function prismaPlugin(app: FastifyInstance, options: PrismaPluginOptions): Promise<void> {
  const owned = !options.client;
  const prisma =
    options.client ??
    new PrismaClient({
      log: app.log.level === 'silent' ? [] : [{ emit: 'event', level: 'warn' }, { emit: 'event', level: 'error' }],
    });

  app.decorate('prisma', prisma);

  if (!owned && app.log.level !== 'silent') {
    app.log.debug('prisma: using injected client');
  }

  app.addHook('onClose', async () => {
    if (owned) await prisma.$disconnect();
  });
}

export default fp(prismaPlugin, { name: 'ttb-prisma' });
