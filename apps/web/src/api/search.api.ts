import type { SearchResultDto } from '@ttb/shared';
import { apiFetch } from './client';

/** FR-18: substring match on title + description, scoped to the workspace. */
export function searchTasks(
  workspaceId: string,
  query: string,
  limit?: number,
): Promise<SearchResultDto[]> {
  return apiFetch<SearchResultDto[]>(`/workspaces/${workspaceId}/search/tasks`, {
    query: { q: query, limit },
  });
}
