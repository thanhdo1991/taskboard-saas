import type { ApiErrorBody, ErrorCode, PageInfo, Paginated } from '@ttb/shared';
import { isErrorCode } from '@ttb/shared';

/**
 * The only place the browser talks HTTP (§5.2).
 *
 * - `credentials: 'include'` so the `ttb_session` cookie rides along (same-origin in dev via
 *   the Vite proxy, §5.6).
 * - `X-CSRF-Token` is mirrored from the readable `ttb_csrf` cookie on every mutating verb
 *   (double-submit, §7.2).
 * - `{ data }` / `{ data, page }` envelopes are unwrapped here; `{ error }` becomes `ApiError`.
 */

export const API_BASE_URL: string =
  (import.meta.env.VITE_API_BASE_URL as string | undefined) ?? '/api/v1';

/** Readable cookie set by the API; its value is echoed in `X-CSRF-Token`. */
export const CSRF_COOKIE_NAME = 'ttb_csrf';

export type HttpMethod = 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';

/** `NETWORK` / `UNKNOWN` are client-only: the request never reached the API, or failed oddly. */
export type ClientErrorCode = ErrorCode | 'NETWORK' | 'UNKNOWN';

export interface ApiErrorInit {
  code: ClientErrorCode;
  status: number;
  message?: string;
  details?: unknown;
  /** Seconds from the `Retry-After` header on a 429 (§5.8: "toast with Retry-After seconds"). */
  retryAfterSec?: number;
}

/** Thrown by every `api/*` function on a non-2xx response. `code` drives the i18n message. */
export class ApiError extends Error {
  readonly code: ClientErrorCode;
  readonly status: number;
  readonly details?: unknown;
  readonly retryAfterSec?: number;

  constructor(init: ApiErrorInit) {
    super(init.message ?? init.code);
    this.name = 'ApiError';
    this.code = init.code;
    this.status = init.status;
    this.details = init.details;
    this.retryAfterSec = init.retryAfterSec;
    Object.setPrototypeOf(this, ApiError.prototype);
  }

  /** Validation issues, when the server sent `details.issues[]`. */
  get issues(): Array<{ path: string; message: string }> {
    const details = this.details as { issues?: Array<{ path?: unknown; message?: unknown }> } | undefined;
    if (!details || !Array.isArray(details.issues)) return [];
    return details.issues.map((issue) => ({
      path: typeof issue.path === 'string' ? issue.path : '',
      message: typeof issue.message === 'string' ? issue.message : '',
    }));
  }
}

export function isApiError(error: unknown): error is ApiError {
  return error instanceof ApiError;
}

/** The i18n key suffix for any thrown value: `error.<code>`. */
export function errorCodeOf(error: unknown): ClientErrorCode {
  if (isApiError(error)) return error.code;
  return 'UNKNOWN';
}

export function errorMessageKey(error: unknown): `error.${ClientErrorCode}` {
  return `error.${errorCodeOf(error)}` as `error.${ClientErrorCode}`;
}

// ---------------------------------------------------------------------------
// 401 handling (§5.8): the AuthContext registers a handler that clears the session
// and redirects to `/signin?next=<current path>`.
// ---------------------------------------------------------------------------

type UnauthorizedHandler = (error: ApiError) => void;

let unauthorizedHandler: UnauthorizedHandler | null = null;

export function setUnauthorizedHandler(handler: UnauthorizedHandler | null): void {
  unauthorizedHandler = handler;
}

/** Paths where a 401 is an expected answer (bootstrap, bad credentials) — never a redirect. */
function isAuthProbe(path: string): boolean {
  return path.startsWith('/auth/');
}

// ---------------------------------------------------------------------------
// Request plumbing
// ---------------------------------------------------------------------------

export type QueryValue = string | number | boolean | string[] | null | undefined;

export interface RequestOptions {
  method?: HttpMethod;
  body?: unknown;
  query?: Record<string, QueryValue>;
  signal?: AbortSignal;
}

export function readCookie(name: string): string | null {
  if (typeof document === 'undefined' || !document.cookie) return null;
  const prefix = `${name}=`;
  const row = document.cookie.split(';').find((part) => part.trim().startsWith(prefix));
  if (!row) return null;
  const raw = row.trim().slice(prefix.length);
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
}

export function buildQueryString(query?: Record<string, QueryValue>): string {
  if (!query) return '';
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (value === undefined || value === null || value === '') continue;
    if (Array.isArray(value)) {
      if (value.length === 0) continue;
      params.set(key, value.join(','));
    } else {
      params.set(key, String(value));
    }
  }
  const serialised = params.toString();
  return serialised ? `?${serialised}` : '';
}

const STATUS_FALLBACK_CODES: Record<number, ClientErrorCode> = {
  400: 'VALIDATION_FAILED',
  401: 'UNAUTHENTICATED',
  403: 'FORBIDDEN_ROLE',
  404: 'NOT_FOUND',
  409: 'CONFLICT',
  410: 'NOT_FOUND',
  415: 'VALIDATION_FAILED',
  422: 'ROLE_NOT_ALLOWED',
  429: 'RATE_LIMITED',
};

function toApiError(status: number, payload: unknown, retryAfterHeader?: string | null): ApiError {
  const retryAfterSec = retryAfterHeader ? Number.parseInt(retryAfterHeader, 10) : undefined;
  const safeRetryAfter =
    retryAfterSec !== undefined && Number.isFinite(retryAfterSec) ? retryAfterSec : undefined;

  const body = payload as Partial<ApiErrorBody> | null;
  const envelope = body && typeof body === 'object' ? body.error : undefined;
  if (envelope && typeof envelope.code === 'string') {
    const code: ClientErrorCode = isErrorCode(envelope.code) ? envelope.code : 'INTERNAL_ERROR';
    return new ApiError({
      code,
      status,
      message: typeof envelope.message === 'string' ? envelope.message : code,
      details: envelope.details,
      retryAfterSec: safeRetryAfter,
    });
  }
  return new ApiError({
    code: STATUS_FALLBACK_CODES[status] ?? (status >= 500 ? 'INTERNAL_ERROR' : 'UNKNOWN'),
    status,
    retryAfterSec: safeRetryAfter,
  });
}

function isAbortError(error: unknown): boolean {
  return error instanceof DOMException && error.name === 'AbortError';
}

async function parseBody(response: Response): Promise<unknown> {
  const text = await response.text();
  if (!text) return null;
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return null;
  }
}

async function request<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const method = options.method ?? 'GET';
  const url = `${API_BASE_URL}${path}${buildQueryString(options.query)}`;

  const headers: Record<string, string> = { Accept: 'application/json' };
  let body: string | undefined;
  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
    body = JSON.stringify(options.body);
  }
  if (method !== 'GET') {
    const csrfToken = readCookie(CSRF_COOKIE_NAME);
    if (csrfToken) headers['X-CSRF-Token'] = csrfToken;
  }

  let response: Response;
  try {
    response = await fetch(url, {
      method,
      headers,
      body,
      credentials: 'include',
      signal: options.signal,
    });
  } catch (error) {
    if (isAbortError(error)) throw error;
    throw new ApiError({ code: 'NETWORK', status: 0, message: 'Network request failed' });
  }

  if (response.status === 204) return undefined as T;

  const payload = await parseBody(response);

  if (!response.ok) {
    const apiError = toApiError(response.status, payload, response.headers.get('retry-after'));
    if (apiError.status === 401 && !isAuthProbe(path)) {
      unauthorizedHandler?.(apiError);
    }
    throw apiError;
  }

  return payload as T;
}

/** `GET /x` → `{ data }` → the unwrapped `data`. */
export async function apiFetch<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const payload = await request<{ data: T } | null>(path, options);
  return (payload?.data ?? null) as T;
}

/** `GET /x` → `{ data, page }` → `{ data, page }` (§10.11). */
export async function apiFetchPage<T>(
  path: string,
  options: RequestOptions = {},
): Promise<Paginated<T>> {
  const payload = await request<{ data: T[]; page: PageInfo } | null>(path, options);
  return {
    data: payload?.data ?? [],
    page: payload?.page ?? { nextCursor: null, limit: 0 },
  };
}

/** For `204 No Content` endpoints (sign-out, delete, remove, revoke). */
export async function apiFetchVoid(path: string, options: RequestOptions = {}): Promise<void> {
  await request<undefined>(path, options);
}
