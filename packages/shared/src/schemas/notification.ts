import { z } from 'zod';
import { NOTIFICATION_PAGE_DEFAULT, NOTIFICATION_PAGE_MAX } from '../constants/limits';

const emptyToUndefined = (value: unknown): unknown =>
  value === '' || value === null || value === undefined ? undefined : value;

/** FR-24 — query string of `GET /workspaces/:workspaceId/notifications` (ARCHITECTURE-P2 §3.5). */
export const notificationListQuerySchema = z.object({
  cursor: z.preprocess(emptyToUndefined, z.string().min(1).max(256).optional()),
  limit: z.preprocess(
    emptyToUndefined,
    z.coerce.number().int().min(1).max(NOTIFICATION_PAGE_MAX).default(NOTIFICATION_PAGE_DEFAULT),
  ),
});
export type NotificationListQuery = z.infer<typeof notificationListQuerySchema>;
