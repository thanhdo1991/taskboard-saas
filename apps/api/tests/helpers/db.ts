import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { PrismaClient } from '@prisma/client';

/**
 * Test-database helpers. These require a live PostgreSQL 16 (see README):
 *   docker compose up -d db
 *   DATABASE_URL_TEST=postgresql://ttb:ttb@localhost:5432/ttb_test npm run test:int -w apps/api
 */

const TABLES = [
  'notifications',
  'comment_mentions',
  'task_attachments',
  'project_wip_limits',
  'email_tokens',
  'activity_logs',
  'task_labels',
  'comments',
  'tasks',
  'labels',
  'invites',
  'memberships',
  'projects',
  'sessions',
  'workspaces',
  'rate_limit_counters',
  'users',
];

export function testDatabaseUrl(): string {
  return (
    process.env.DATABASE_URL_TEST ??
    process.env.DATABASE_URL ??
    'postgresql://ttb:ttb@localhost:5432/ttb_test'
  );
}

let cached: PrismaClient | null = null;

/** One client per test process (vitest runs the integration suite in a single fork). */
export function getTestPrisma(): PrismaClient {
  if (!cached) {
    cached = new PrismaClient({ datasources: { db: { url: testDatabaseUrl() } } });
  }
  return cached;
}

export async function disconnectTestPrisma(): Promise<void> {
  if (!cached) return;
  await cached.$disconnect();
  cached = null;
}

function isAlreadyExistsError(error: unknown): boolean {
  const message = String((error as Error)?.message ?? '');
  return (
    message.includes('already exists') ||
    message.includes('duplicate key value') ||
    message.includes('multiple primary keys')
  );
}

function stripComments(sql: string): string {
  return sql
    .split(/\r?\n/)
    .filter((line) => !line.trim().startsWith('--'))
    .join('\n');
}

/** Applied in order; both are idempotent thanks to the "already exists" guard below. */
const MIGRATIONS = ['0001_init', '0002_p2_account_notifications_attachments'];

/**
 * Applies every migration file statement by statement.
 * `$executeRawUnsafe` cannot take a multi-statement script, so each file is split on `;`
 * (the migrations contain no `;` inside string literals) and every statement is idempotent
 * thanks to the "already exists" guard.
 */
export async function runMigrations(client: PrismaClient = getTestPrisma()): Promise<void> {
  for (const dir of MIGRATIONS) {
    const file = resolve(__dirname, '..', '..', 'prisma', 'migrations', dir, 'migration.sql');
    const raw = readFileSync(file, 'utf8');
    const statements = stripComments(raw)
      .split(';')
      .map((statement) => statement.trim())
      .filter((statement) => statement.length > 0);

    for (const statement of statements) {
      try {
        await client.$executeRawUnsafe(statement);
      } catch (error) {
        if (!isAlreadyExistsError(error)) throw error;
      }
    }
  }
}

/** Empties every table. Safe to call between tests. */
export async function truncateAll(client: PrismaClient = getTestPrisma()): Promise<void> {
  await client.$executeRawUnsafe(
    `TRUNCATE TABLE ${TABLES.map((table) => `"${table}"`).join(', ')} RESTART IDENTITY CASCADE`,
  );
}

export interface Baseline {
  userId: string;
  workspaceId: string;
  projectId: string;
  email: string;
  password: string;
}

/**
 * A minimal, known-good baseline: one Owner, one workspace and its `General` project.
 * Integration tests usually build their own data through the API; this exists for the
 * tests that want to start from a non-empty database.
 */
export async function seedBaseline(
  client: PrismaClient = getTestPrisma(),
  options: { email?: string; password?: string } = {},
): Promise<Baseline> {
  const email = options.email ?? 'baseline@example.com';
  const password = options.password ?? 'Passw0rd!';

  const user = await client.user.create({
    data: {
      email,
      passwordHash: '$argon2id$v=19$m=8192,t=2,p=1$c2VlZHNhbHQ$0000000000000000000000000000000000000000000',
      displayName: 'Baseline Owner',
    },
  });

  const workspace = await client.workspace.create({
    data: {
      name: 'Baseline',
      slug: `baseline-${Date.now().toString(36)}`,
      createdById: user.id,
      updatedById: user.id,
    },
  });

  await client.membership.create({
    data: { workspaceId: workspace.id, userId: user.id, role: 'OWNER' },
  });

  const project = await client.project.create({
    data: {
      workspaceId: workspace.id,
      name: 'General',
      keyPrefix: 'GEN',
      createdById: user.id,
      updatedById: user.id,
    },
  });

  return { userId: user.id, workspaceId: workspace.id, projectId: project.id, email, password };
}
