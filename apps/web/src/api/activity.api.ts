import type { ActivityDto, Paginated } from '@ttb/shared';
import { apiFetchPage } from './client';

export interface ActivityPageParams {
  cursor?: string;
  limit?: number;
}

/** FR-26: task drawer activity feed, newest first. */
export function listTaskActivity(
  taskId: string,
  params: ActivityPageParams = {},
): Promise<Paginated<ActivityDto>> {
  return apiFetchPage<ActivityDto>(`/tasks/${taskId}/activity`, {
    query: { cursor: params.cursor, limit: params.limit },
  });
}

/** FR-26: project activity panel feed, newest first. */
export function listProjectActivity(
  projectId: string,
  params: ActivityPageParams = {},
): Promise<Paginated<ActivityDto>> {
  return apiFetchPage<ActivityDto>(`/projects/${projectId}/activity`, {
    query: { cursor: params.cursor, limit: params.limit },
  });
}
