import { useQuery } from '@tanstack/react-query';
import { SEARCH_MIN, type SearchResultDto } from '@ttb/shared';
import { searchTasks } from '@/api/search.api';

/**
 * FR-18 — `['search', workspaceId, q]`. Disabled below the 2-character minimum so typing one
 * letter never fires a request the API would reject with `QUERY_TOO_SHORT`.
 */
export function searchQueryKey(workspaceId: string, query: string) {
  return ['search', workspaceId, query] as const;
}

export function useTaskSearch(workspaceId: string, query: string) {
  const trimmed = query.trim();
  return useQuery<SearchResultDto[]>({
    queryKey: searchQueryKey(workspaceId, trimmed),
    queryFn: () => searchTasks(workspaceId, trimmed),
    enabled: Boolean(workspaceId) && trimmed.length >= SEARCH_MIN,
  });
}
