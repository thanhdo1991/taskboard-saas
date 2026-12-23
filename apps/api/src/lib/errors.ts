import { defaultErrorMessage, type ErrorCode } from '@ttb/shared';

/**
 * Error taxonomy (§7.11). Every failure the API can produce is one of these; the error
 * handler turns them into `{ error: { code, message, details? } }` (§4.1).
 */
export class AppError extends Error {
  readonly code: ErrorCode;
  readonly httpStatus: number;
  readonly details?: unknown;

  constructor(code: ErrorCode, httpStatus: number, message?: string, details?: unknown) {
    super(message ?? defaultErrorMessage(code));
    this.name = new.target.name;
    this.code = code;
    this.httpStatus = httpStatus;
    if (details !== undefined) this.details = details;
    Error.captureStackTrace?.(this, new.target);
  }

  /** The wire shape. */
  toBody(): { error: { code: ErrorCode; message: string; details?: unknown } } {
    return {
      error: {
        code: this.code,
        message: this.message,
        ...(this.details === undefined ? {} : { details: this.details }),
      },
    };
  }
}

export class ValidationError extends AppError {
  constructor(details?: unknown, message?: string) {
    super('VALIDATION_FAILED', 400, message, details);
  }
}

export class UnauthenticatedError extends AppError {
  constructor(
    code: 'UNAUTHENTICATED' | 'INVALID_CREDENTIALS' = 'UNAUTHENTICATED',
    message?: string,
  ) {
    super(code, 401, message);
  }
}

export class ForbiddenError extends AppError {
  constructor(code: 'FORBIDDEN_ROLE' | 'CSRF_INVALID' = 'FORBIDDEN_ROLE', message?: string) {
    super(code, 403, message);
  }
}

export class NotFoundError extends AppError {
  constructor(message?: string) {
    super('NOT_FOUND', 404, message);
  }
}

export class ConflictError extends AppError {
  constructor(code: ErrorCode, message?: string, details?: unknown) {
    super(code, 409, message, details);
  }
}

export class GoneError extends AppError {
  constructor(
    code: 'INVITE_EXPIRED' | 'INVITE_USED' | 'INVITE_REVOKED' | 'RETENTION_EXPIRED',
    message?: string,
  ) {
    super(code, 410, message);
  }
}

export class UnprocessableError extends AppError {
  constructor(
    code: 'ROLE_NOT_ALLOWED' | 'INVALID_ASSIGNEE' | 'NEIGHBOUR_INVALID',
    message?: string,
    details?: unknown,
  ) {
    super(code, 422, message, details);
  }
}

export class RateLimitError extends AppError {
  readonly retryAfterSec: number;

  constructor(
    code: 'RATE_LIMITED' | 'AUTH_LOCKED' = 'RATE_LIMITED',
    retryAfterSec = 60,
    message?: string,
  ) {
    super(code, 429, message);
    this.retryAfterSec = Math.max(1, Math.ceil(retryAfterSec));
  }
}

export function isAppError(error: unknown): error is AppError {
  return error instanceof AppError;
}
