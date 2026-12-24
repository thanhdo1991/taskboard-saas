import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { z } from 'zod';

/**
 * Minimal `.env` loader (no extra dependency, no CLI flag to remember).
 * Real environment variables always win; `.env` only fills the gaps.
 */
function loadDotEnvFile(): void {
  if (process.env.NODE_ENV === 'test' || process.env.TTB_SKIP_DOTENV === '1') return;
  try {
    const file = resolve(__dirname, '..', '.env');
    if (!existsSync(file)) return;
    for (const line of readFileSync(file, 'utf8').split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      const separator = trimmed.indexOf('=');
      if (separator === -1) continue;
      const key = trimmed.slice(0, separator).trim();
      let value = trimmed.slice(separator + 1).trim();
      if (
        (value.startsWith('"') && value.endsWith('"')) ||
        (value.startsWith("'") && value.endsWith("'"))
      ) {
        value = value.slice(1, -1);
      }
      if (key && process.env[key] === undefined) process.env[key] = value;
    }
  } catch {
    // A malformed .env must not crash the process — the zod parse below reports what matters.
  }
}

const booleanish = z.enum(['true', 'false']).default('false').transform((v) => v === 'true');

export const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(3001),
  LOG_LEVEL: z
    .enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'])
    .default('debug'),
  DATABASE_URL: z.string().min(1, 'DATABASE_URL is required (postgresql://user:pass@host:5432/db)'),
  DATABASE_URL_TEST: z.string().min(1).optional(),
  WEB_ORIGIN: z.string().url().default('http://localhost:5173'),
  COOKIE_SECURE: booleanish,
  SESSION_IDLE_DAYS: z.coerce.number().int().min(1).max(365).default(7),
  SESSION_TOUCH_THRESHOLD_MIN: z.coerce.number().int().min(0).max(1440).default(60),
  ARGON2_MEMORY_KIB: z.coerce.number().int().min(8).default(19456),
  ARGON2_TIME_COST: z.coerce.number().int().min(2).default(2),
  ARGON2_PARALLELISM: z.coerce.number().int().min(1).default(1),
  RATE_LIMIT_AUTH_PER_MIN: z.coerce.number().int().min(1).default(10),
  LOGIN_FAIL_LIMIT: z.coerce.number().int().min(1).default(5),
  LOGIN_FAIL_WINDOW_MIN: z.coerce.number().int().min(1).default(15),
  RETENTION_DAYS: z.coerce.number().int().min(1).default(30),
  EMAIL_TRANSPORT: z.enum(['console', 'smtp', 'none']).default('console'),
  // --- P2 (ARCHITECTURE-P2 §5.7) ---
  /** FR-22/FR-23 dev link surfacing. Resolved below: unset ⇒ NODE_ENV !== 'production'. */
  EXPOSE_EMAIL_LINKS: z.enum(['true', 'false']).optional(),
  /** FR-27 attachment blobs. `resolve(__dirname,'..','var','uploads')` from src/ and dist/. */
  UPLOADS_DIR: z.string().min(1).default(resolve(__dirname, '..', 'var', 'uploads')),
  /** FR-22 — the only env-overridable new limit (E2E runs from one IP). */
  RATE_LIMIT_RESET_IP_PER_15MIN: z.coerce.number().int().min(1).default(10),
});

export type Env = z.infer<typeof envSchema>;

/** `EXPOSE_EMAIL_LINKS` resolved once: unset means "on everywhere except production" (D1). */
function resolveExposeEmailLinks(data: Env): boolean {
  if (data.EXPOSE_EMAIL_LINKS === undefined) return data.NODE_ENV !== 'production';
  return data.EXPOSE_EMAIL_LINKS === 'true';
}

function parseEnv(): Env {
  loadDotEnvFile();
  const parsed = envSchema.safeParse(process.env);
  if (!parsed.success) {
    const issues = parsed.error.issues
      .map((issue) => `  - ${issue.path.join('.') || '(root)'}: ${issue.message}`)
      .join('\n');
    // Fail fast and readably — never boot with a silent `undefined` (§7.5).
    throw new Error(`Invalid environment configuration:\n${issues}`);
  }
  // D1: exposing reset/verification links in a production response is a takeover vector.
  if (parsed.data.NODE_ENV === 'production' && resolveExposeEmailLinks(parsed.data)) {
    throw new Error(
      'Invalid environment configuration:\n' +
        '  - EXPOSE_EMAIL_LINKS: must be false in production ' +
        '(it would return password-reset and verification links in API responses)',
    );
  }
  return parsed.data;
}

export const env: Env = parseEnv();

/** Resolved flag — read from the Fastify instance (`app.ttbConfig`) inside request handlers. */
export const EXPOSE_EMAIL_LINKS: boolean = resolveExposeEmailLinks(env);
/** Absolute root of the local attachment storage (FR-27). */
export const UPLOADS_DIR: string = env.UPLOADS_DIR;

export const isTest = env.NODE_ENV === 'test';
export const isProduction = env.NODE_ENV === 'production';

/** Session idle lifetime in milliseconds (FR-01: 7 days). */
export const SESSION_IDLE_MS = env.SESSION_IDLE_DAYS * 24 * 60 * 60 * 1000;
/** Sliding-expiry write suppression window (§7.1). */
export const SESSION_TOUCH_MS = env.SESSION_TOUCH_THRESHOLD_MIN * 60 * 1000;
export const RETENTION_MS = env.RETENTION_DAYS * 24 * 60 * 60 * 1000;
