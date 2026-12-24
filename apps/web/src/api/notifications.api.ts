import type { NotificationDto, Paginated, UnreadCountDto } from '@ttb/shared';
import { apiFetch, apiFetchPage, apiFetchVoid } from './client';

export interface NotificationPageParams {
  cursor?: string;
  limit?: number;
}

/** FR-24: the caller's notification centre in one workspace, newest first. */
export function listNotifications(
  workspaceId: string,
  params: NotificationPageParams = {},
): Promise<Paginated<NotificationDto>> {
  return apiFetchPage<NotificationDto>(`/workspaces/${workspaceId}/notifications`, {
    query: { cursor: params.cursor, limit: params.limit },
  });
}

/** FR-24: the badge poll target (also evaluates lazy due-soon rows server-side). */
export function getUnreadCount(workspaceId: string): Promise<UnreadCountDto> {
  return apiFetch<UnreadCountDto>(`/workspaces/${workspaceId}/notifications/unread-count`);
}

/** FR-24: idempotent; a foreign or unknown id answers 404. */
export function markNotificationRead(workspaceId: string, notificationId: string): Promise<void> {
  return apiFetchVoid(`/workspaces/${workspaceId}/notifications/${notificationId}/read`, {
    method: 'PATCH',
  });
}

/** FR-24: marks every unread row of the caller in this workspace. */
export function markAllNotificationsRead(workspaceId: string): Promise<void> {
  return apiFetchVoid(`/workspaces/${workspaceId}/notifications/read-all`, { method: 'POST' });
}
