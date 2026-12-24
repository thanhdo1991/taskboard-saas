import { NOTIFICATION_RETENTION_DAYS } from '@ttb/shared';
import { PrismaClient } from '@prisma/client';
import { env, RETENTION_MS } from '../env';
import { rateLimitService } from '../services/rateLimitService';

export interface PurgeResult {
  tasks: number;
  comments: number;
  labels: number;
  sessions: number;
  rateWindows: number;
  /** FR-24 (PQ9): notifications older than 90 days. */
  notifications: number;
}

/**
 * Daily retention job (§7.9).
 *
 *   - hard-deletes tasks soft-deleted more than `RETENTION_DAYS` ago
 *     (cascades comments + task_labels; `activity_logs.task_id` becomes NULL and the event survives)
 *   - hard-deletes comments/labels past retention
 *   - prunes expired/revoked sessions
 *   - prunes rate-limit windows older than one day
 *   - FR-24 (PQ9): hard-deletes notifications older than 90 days
 *
 * Exposed as `npm run job:purge`; the deployment scheduler can also import it.
 */
export async function purgeSoftDeleted(
  prisma: PrismaClient,
  now: Date = new Date(),
): Promise<PurgeResult> {
  const cutoff = new Date(now.getTime() - RETENTION_MS);
  const oneDayAgo = new Date(now.getTime() - 24 * 60 * 60 * 1000);

  const tasks = await prisma.task.deleteMany({ where: { deletedAt: { lt: cutoff } } });
  const comments = await prisma.comment.deleteMany({ where: { deletedAt: { lt: cutoff } } });
  const labels = await prisma.label.deleteMany({ where: { deletedAt: { lt: cutoff } } });

  const sessions = await prisma.session.deleteMany({
    where: {
      OR: [{ expiresAt: { lt: now } }, { revokedAt: { lt: cutoff } }],
    },
  });

  const rateWindows = await rateLimitService.pruneWindows(prisma, oneDayAgo);

  // FR-24 (PQ9): the notification centre keeps 90 days. Counts only - never a payload.
  const ninetyDaysAgo = new Date(now.getTime() - NOTIFICATION_RETENTION_DAYS * 86_400_000);
  const notifications = await prisma.notification.deleteMany({
    where: { createdAt: { lt: ninetyDaysAgo } },
  });

  return {
    tasks: tasks.count,
    comments: comments.count,
    labels: labels.count,
    sessions: sessions.count,
    rateWindows,
    notifications: notifications.count,
  };
}

/** CLI entrypoint: `npm run job:purge`. */
async function run(): Promise<void> {
  const prisma = new PrismaClient();
  try {
    const result = await purgeSoftDeleted(prisma);
    console.info(
      `[purge] retention=${env.RETENTION_DAYS}d tasks=${result.tasks} comments=${result.comments} labels=${result.labels} sessions=${result.sessions} rateWindows=${result.rateWindows} notifications=${result.notifications}`,
    );
  } finally {
    await prisma.$disconnect();
  }
}

if (require.main === module) {
  run().catch((error: unknown) => {
    console.error('[purge] failed', error);
    process.exit(1);
  });
}
