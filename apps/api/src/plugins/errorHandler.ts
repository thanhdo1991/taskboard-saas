import { Prisma } from '@prisma/client';
import { defaultErrorMessage } from '@ttb/shared';
import fp from 'fastify-plugin';
import type { FastifyError, FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { ZodError } from 'zod';
import { AppError, RateLimitError, ValidationError } from '../lib/errors';
import { toIssues } from '../lib/validate';

interface HttpishError extends FastifyError {
  statusCode?: number;
}

/**
 * Single error boundary (§7.11):
 *   AppError  → itself
 *   ZodError  → 400 VALIDATION_FAILED
 *   Prisma    → P2002 409 CONFLICT, P2025 404 NOT_FOUND
 *   anything  → 500 INTERNAL_ERROR, generic message, stack logged
 */
async function errorHandlerPlugin(app: FastifyInstance): Promise<void> {
  app.setErrorHandler((error: unknown, req: FastifyRequest, reply: FastifyReply) => {
    // --- application errors -------------------------------------------------
    if (error instanceof RateLimitError) {
      reply.header('retry-after', String(error.retryAfterSec));
      return reply.status(error.httpStatus).send(error.toBody());
    }
    if (error instanceof AppError) {
      if (error.httpStatus >= 500) req.log.error({ err: error }, 'application error');
      else req.log.warn({ code: error.code, status: error.httpStatus }, error.message);
      return reply.status(error.httpStatus).send(error.toBody());
    }

    // --- validation ---------------------------------------------------------
    if (error instanceof ZodError) {
      return reply.status(400).send(new ValidationError({ issues: toIssues(error) }).toBody());
    }

    // --- prisma -------------------------------------------------------------
    if (error instanceof Prisma.PrismaClientKnownRequestError) {
      if (error.code === 'P2002') {
        const target = error.meta?.target;
        return reply.status(409).send({
          error: {
            code: 'CONFLICT',
            message: defaultErrorMessage('CONFLICT'),
            details: target ? { target } : undefined,
          },
        });
      }
      if (error.code === 'P2025') {
        return reply.status(404).send({
          error: { code: 'NOT_FOUND', message: defaultErrorMessage('NOT_FOUND') },
        });
      }
      req.log.error({ err: error, prismaCode: error.code }, 'prisma request error');
      return reply.status(500).send({
        error: { code: 'INTERNAL_ERROR', message: defaultErrorMessage('INTERNAL_ERROR') },
      });
    }

    // --- fastify's own 4xx (bad JSON, wrong content type, payload too large) --
    const httpish = error as HttpishError;
    const statusCode = typeof httpish?.statusCode === 'number' ? httpish.statusCode : 500;
    if (statusCode >= 400 && statusCode < 500) {
      req.log.warn({ err: httpish, statusCode }, 'request rejected');
      return reply.status(statusCode).send({
        error: {
          code: 'VALIDATION_FAILED',
          message: httpish.message || defaultErrorMessage('VALIDATION_FAILED'),
        },
      });
    }

    // --- fallback -----------------------------------------------------------
    req.log.error({ err: error }, 'unhandled error');
    return reply.status(500).send({
      error: { code: 'INTERNAL_ERROR', message: defaultErrorMessage('INTERNAL_ERROR') },
    });
  });

  app.setNotFoundHandler((req: FastifyRequest, reply: FastifyReply) => {
    req.log.warn({ method: req.method, url: req.url }, 'route not found');
    return reply.status(404).send({
      error: { code: 'NOT_FOUND', message: defaultErrorMessage('NOT_FOUND') },
    });
  });
}

export default fp(errorHandlerPlugin, { name: 'ttb-error-handler' });
