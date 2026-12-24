import { z } from 'zod';
import { DISPLAY_NAME_MAX, EMAIL_MAX, PASSWORD_MAX, PASSWORD_MIN } from '../constants/limits';

/** Email is trimmed and lowercased at every boundary — the DB stores it lowercased (§3.2). */
export const emailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .min(1, 'Email is required')
  .max(EMAIL_MAX, 'Email is too long')
  .email('Enter a valid email address');

export const passwordSchema = z
  .string()
  .min(PASSWORD_MIN, `Password must be at least ${PASSWORD_MIN} characters`)
  .max(PASSWORD_MAX, 'Password is too long');

export const displayNameSchema = z
  .string()
  .trim()
  .min(1, 'Display name is required')
  .max(DISPLAY_NAME_MAX, 'Display name is too long');

export const signUpSchema = z.object({
  email: emailSchema,
  password: passwordSchema,
  displayName: displayNameSchema.optional(),
});
export type SignUpInput = z.infer<typeof signUpSchema>;

export const signInSchema = z.object({
  email: emailSchema,
  password: z.string().min(1, 'Password is required').max(PASSWORD_MAX),
});
export type SignInInput = z.infer<typeof signInSchema>;

export const updateProfileSchema = z
  .object({
    displayName: displayNameSchema.optional(),
    avatarColor: z
      .enum(['slate', 'red', 'amber', 'green', 'teal', 'blue', 'violet', 'pink'])
      .optional(),
    timezone: z
      .string()
      .min(1)
      .max(64)
      .refine((value) => {
        try {
          new Intl.DateTimeFormat('en-US', { timeZone: value });
          return true;
        } catch {
          return false;
        }
      }, 'Unknown timezone')
      .optional(),
  })
  .refine((value) => Object.keys(value).length > 0, { message: 'Nothing to update' });
export type UpdateProfileInput = z.infer<typeof updateProfileSchema>;

// ---------------------------------------------------------------------------
// P2 — FR-22 / FR-23 (ARCHITECTURE-P2 §3.5). Reuses `emailSchema` / `passwordSchema`.
// ---------------------------------------------------------------------------

export const forgotPasswordSchema = z.object({ email: emailSchema });
export type ForgotPasswordInput = z.infer<typeof forgotPasswordSchema>;

export const resetPasswordSchema = z.object({
  token: z.string().trim().min(16, 'Invalid reset link').max(256),
  password: passwordSchema,
});
export type ResetPasswordInput = z.infer<typeof resetPasswordSchema>;

export const verifyEmailSchema = z.object({
  token: z.string().trim().min(16, 'Invalid verification link').max(256),
});
export type VerifyEmailInput = z.infer<typeof verifyEmailSchema>;

export type PasswordStrength = 0 | 1 | 2 | 3 | 4;

/** Cheap, local-only strength hint (0–4) for the sign-up form. Never a server-side gate. */
export function passwordStrength(password: string): PasswordStrength {
  if (!password) return 0;
  let score = 0;
  if (password.length >= PASSWORD_MIN) score += 1;
  if (password.length >= 12) score += 1;
  if (/[a-z]/.test(password) && /[A-Z]/.test(password)) score += 1;
  if (/[0-9]/.test(password) && /[^A-Za-z0-9]/.test(password)) score += 1;
  return Math.min(score, 4) as PasswordStrength;
}
