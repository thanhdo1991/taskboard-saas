import type { ActivityEntityType, ActivityVerb } from '@ttb/shared';
import type { Prisma } from '@prisma/client';
import type { Tx } from '../lib/transaction';

export interface ActivityEvent {
  workspaceId: string;
  projectId?: string | null;
  taskId?: string | null;
  actorId?: string | null;
  verb: ActivityVerb;
  entityType: ActivityEntityType;
  entityId: string;
  /** Field-level diff `{ field: { from, to } }` — never comment bodies or secrets (§7.7). */
  changes?: Record<string, { from: unknown; to: unknown }> | null;
  summary?: string | null;
}

/**
 * The **only** writer of `activity_logs` (§7.7). Always called inside the caller's
 * transaction, so an event exists if and only if the mutation committed.
 * There is no update or delete path anywhere in the codebase — the table is append-only.
 */
export async function record(tx: Tx, event: ActivityEvent): Promise<void> {
  const data: Prisma.ActivityLogUncheckedCreateInput = {
    workspaceId: event.workspaceId,
    projectId: event.projectId ?? null,
    taskId: event.taskId ?? null,
    actorId: event.actorId ?? null,
    verb: event.verb,
    entityType: event.entityType,
    entityId: event.entityId,
    summary: event.summary ?? null,
  };
  if (event.changes && Object.keys(event.changes).length > 0) {
    data.changes = event.changes as unknown as Prisma.InputJsonValue;
  }
  await tx.activityLog.create({ data });
}

export const activityService = { record };
