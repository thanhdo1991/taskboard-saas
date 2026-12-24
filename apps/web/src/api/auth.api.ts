import type {
  CsrfResponse,
  EmailVerifyResponse,
  ForgotPasswordResponse,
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

/**
 * FR-22: always answers 202 with the same body, whether or not the account exists — the
 * response must never reveal whether an address is registered. `devResetUrl` is present only
 * when the server runs with `EXPOSE_EMAIL_LINKS` on (dev/E2E).
 */
export function forgotPassword(email: string): Promise<ForgotPasswordResponse> {
  return apiFetch<ForgotPasswordResponse>('/auth/password/forgot', {
    method: 'POST',
    body: { email },
  });
}

/** FR-22: `RESET_TOKEN_INVALID` (400) for an unknown, used or expired token. */
export function resetPassword(token: string, password: string): Promise<{ ok: true }> {
  return apiFetch<{ ok: true }>('/auth/password/reset', {
    method: 'POST',
    body: { token, password },
  });
}

/**
 * FR-23: consumes the single-use token. `VERIFICATION_TOKEN_INVALID` (400) for an unknown,
 * used or expired token; a fresh token for an already-verified account still answers 200.
 */
export function verifyEmail(token: string): Promise<EmailVerifyResponse> {
  return apiFetch<EmailVerifyResponse>('/auth/email/verify', {
    method: 'POST',
    body: { token },
  });
}

/** FR-23: 202 even when the account is already verified (no account-existence leak). */
export function resendVerification(): Promise<{ ok: true }> {
  return apiFetch<{ ok: true }>('/auth/email/resend', { method: 'POST' });
}
