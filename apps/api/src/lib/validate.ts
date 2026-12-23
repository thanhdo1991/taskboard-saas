import type { ValidationIssue } from '@ttb/shared';
import { ZodError, type ZodTypeAny, type z } from 'zod';
import { ValidationError } from './errors';

/** Maps zod issues onto the `details.issues[]` shape the client expects (§4.1). */
export function toIssues(error: ZodError): ValidationIssue[] {
  return error.issues.map((issue) => ({
    path: issue.path.join('.'),
    message: issue.message,
  }));
}

/**
 * Parses at the boundary and throws a 400 `VALIDATION_FAILED` carrying `details.issues`.
 * Services receive already-parsed, typed input (§7.5).
 */
export function parseWith<T extends ZodTypeAny>(schema: T, data: unknown): z.infer<T> {
  const result = schema.safeParse(data);
  if (!result.success) throw new ValidationError({ issues: toIssues(result.error) });
  return result.data;
}

/** Same as `parseWith` but treats `undefined` as `{}` — for endpoints with an optional body. */
export function parseOptionalBody<T extends ZodTypeAny>(schema: T, data: unknown): z.infer<T> {
  return parseWith(schema, data ?? {});
}

/** Reads a path parameter without fighting Fastify's generic types. */
export function routeParam(req: { params?: unknown }, name: string): string {
  const params = (req.params ?? {}) as Record<string, unknown>;
  const value = params[name];
  return typeof value === 'string' ? value : '';
}

/** Reads the query object as a plain record (zod coerces the string values). */
export function queryOf(req: { query?: unknown }): Record<string, unknown> {
  return (req.query ?? {}) as Record<string, unknown>;
}

/** The user's timezone drives due-date filters (§10.8); unknown users fall back to UTC. */
export function timezoneOf(timezone: string | null | undefined): string {
  return timezone && timezone.length > 0 ? timezone : 'UTC';
}
