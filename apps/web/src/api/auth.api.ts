import type {
  CsrfResponse,
  SessionPayload,
  SignInInput,
  SignUpInput,
  SignUpResponse,
  UpdateProfileInput,
  UserDto,
} from '@ttb/shared';
import { apiFetch, apiFetchVoid } from './client';

/** FR-01: creates the account and issues the session cookie (201 `{ data: { user } }`). */
export function signUp(input: SignUpInput): Promise<SignUpResponse> {
  return apiFetch<SignUpResponse>('/auth/signup', { method: 'POST', body: input });
}

/** FR-02: rotates the session on success; `AUTH_LOCKED` / `INVALID_CREDENTIALS` on failure. */
export function signIn(input: SignInInput): Promise<SessionPayload> {
  return apiFetch<SessionPayload>('/auth/signin', { method: 'POST', body: input });
}

/** FR-02: server-side invalidation — the cookie is cleared by the response. */
export function signOut(): Promise<void> {
  return apiFetchVoid('/auth/signout', { method: 'POST' });
}

/** Session bootstrap: 401 means "anonymous", which `AuthContext` turns into `null`. */
export function fetchMe(): Promise<SessionPayload> {
  return apiFetch<SessionPayload>('/auth/me');
}

/** The CSRF token as the server knows it (the cookie is the transport, this is the source). */
export function fetchCsrf(): Promise<CsrfResponse> {
  return apiFetch<CsrfResponse>('/auth/csrf');
}

/** S14: display name, avatar colour, timezone. */
export function updateProfile(input: UpdateProfileInput): Promise<{ user: UserDto }> {
  return apiFetch<{ user: UserDto }>('/auth/me', { method: 'PATCH', body: input });
}
