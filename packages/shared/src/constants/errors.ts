/**
 * Error taxonomy — the single source for the API and the client (§10.5).
 * The client renders `error.<CODE>` from `i18n/en.json`, never the server's `message`.
 */

export const ERROR_CODES = Object.freeze([
  'VALIDATION_FAILED',
  'UNAUTHENTICATED',
  'INVALID_CREDENTIALS',
  'AUTH_LOCKED',
  'RATE_LIMITED',
  'CSRF_INVALID',
  'FORBIDDEN_ROLE',
  'ROLE_NOT_ALLOWED',
  'NOT_FOUND',
  'EMAIL_TAKEN',
  'ALREADY_MEMBER',
  'INVITE_EXISTS',
  'INVITE_NOT_PENDING',
  'INVITE_EXPIRED',
  'INVITE_USED',
  'INVITE_REVOKED',
  'INVITE_EMAIL_MISMATCH',
  'LAST_OWNER',
  'PROJECT_ARCHIVED',
  'LABEL_EXISTS',
  'LABEL_LIMIT_REACHED',
  'INVALID_ASSIGNEE',
  'NEIGHBOUR_INVALID',
  'RETENTION_EXPIRED',
  'CONFIRMATION_MISMATCH',
  'QUERY_TOO_SHORT',
  'CONFLICT',
  'INTERNAL_ERROR',
  // P2 (ARCHITECTURE-P2 §3.3) — appended at the end.
  'RESET_TOKEN_INVALID',
  'VERIFICATION_TOKEN_INVALID',
  'ATTACHMENT_TOO_LARGE',
  'ATTACHMENT_TYPE_NOT_ALLOWED',
  'ATTACHMENT_LIMIT_REACHED',
] as const);

export type ErrorCode = (typeof ERROR_CODES)[number];

export const DEFAULT_ERROR_MESSAGES: Readonly<Record<ErrorCode, string>> = Object.freeze({
  VALIDATION_FAILED: 'The request is invalid.',
  UNAUTHENTICATED: 'You must be signed in.',
  INVALID_CREDENTIALS: 'Email or password is incorrect.',
  AUTH_LOCKED: 'Too many failed sign-in attempts. Try again later.',
  RATE_LIMITED: 'Too many requests. Try again shortly.',
  CSRF_INVALID: 'Your session token is missing or invalid. Reload and try again.',
  FORBIDDEN_ROLE: 'Your role does not allow this action.',
  ROLE_NOT_ALLOWED: 'That role change is not allowed.',
  NOT_FOUND: 'Not found.',
  EMAIL_TAKEN: 'That email address is already registered.',
  ALREADY_MEMBER: 'That person is already a member of this workspace.',
  INVITE_EXISTS: 'A pending invite already exists for that email.',
  INVITE_NOT_PENDING: 'That invite is no longer pending.',
  INVITE_EXPIRED: 'This invite has expired.',
  INVITE_USED: 'This invite has already been used.',
  INVITE_REVOKED: 'This invite was revoked.',
  INVITE_EMAIL_MISMATCH: 'This invite was issued for a different email address.',
  LAST_OWNER: 'A workspace needs at least one owner.',
  PROJECT_ARCHIVED: 'This project is archived and read-only.',
  LABEL_EXISTS: 'A label with that name already exists.',
  LABEL_LIMIT_REACHED: 'A task can have at most 5 labels.',
  INVALID_ASSIGNEE: 'That assignee is not a member of this workspace.',
  NEIGHBOUR_INVALID: 'The target position is no longer valid. Please retry.',
  RETENTION_EXPIRED: 'This task is past its 30-day retention window.',
  CONFIRMATION_MISMATCH: 'The confirmation text does not match.',
  QUERY_TOO_SHORT: 'The search query is too short.',
  CONFLICT: 'The request conflicts with the current state of the data.',
  INTERNAL_ERROR: 'Something went wrong on our side.',
  RESET_TOKEN_INVALID: 'This reset link is invalid or has expired.',
  VERIFICATION_TOKEN_INVALID: 'This verification link is invalid or has expired.',
  ATTACHMENT_TOO_LARGE: 'That file is larger than the 10 MB limit.',
  ATTACHMENT_TYPE_NOT_ALLOWED: 'That file type is not allowed.',
  ATTACHMENT_LIMIT_REACHED: 'A task can have at most 10 attachments.',
});

export function defaultErrorMessage(code: ErrorCode): string {
  return DEFAULT_ERROR_MESSAGES[code] ?? DEFAULT_ERROR_MESSAGES.INTERNAL_ERROR;
}

export function isErrorCode(value: unknown): value is ErrorCode {
  return typeof value === 'string' && (ERROR_CODES as readonly string[]).includes(value);
}
