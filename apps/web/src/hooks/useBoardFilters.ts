import { useCallback, useMemo } from 'react';
import { useSearchParams } from 'react-router-dom';
import type { BoardFilters, DueFilter, TaskPriority } from '@ttb/shared';
import { TASK_PRIORITIES, isTaskPriority } from '@ttb/shared';

/**
 * §5.1 / FR-17 — board filter state lives in the URL, not in React state: refresh keeps the
 * filters, links are shareable and the back button works.
 *
 *   /w/acme/projects/<id>/board?assignee=<uuid>&priority=HIGH&labels=<uuid>,<uuid>&due=overdue
 *
 * Defaults are omitted from the URL. `task` (the open drawer) and any other parameter are
 * preserved by every setter.
 */

export const FILTER_PARAMS = ['assignee', 'priority', 'labels', 'due'] as const;
export type FilterParam = (typeof FILTER_PARAMS)[number];

const DUE_FILTERS: readonly DueFilter[] = ['overdue', 'today', 'week', 'none'];

export interface BoardFilterState {
  assignee?: string;
  priority?: TaskPriority;
  labels: string[];
  due?: DueFilter;
}

export interface BoardFiltersApi {
  /** URL-shaped state (what the controls show). */
  state: BoardFilterState;
  /** API-shaped filters (what `useBoard` sends). */
  filters: BoardFilters;
  hasFilters: boolean;
  setAssignee: (value: string | null) => void;
  setPriority: (value: TaskPriority | null) => void;
  setLabels: (value: string[]) => void;
  setDue: (value: DueFilter | null) => void;
  clearAll: () => void;
}

function isDueFilter(value: unknown): value is DueFilter {
  return typeof value === 'string' && (DUE_FILTERS as readonly string[]).includes(value);
}

export function parseBoardFilters(params: URLSearchParams): BoardFilterState {
  const assignee = params.get('assignee') ?? '';
  const priority = params.get('priority') ?? '';
  const labels = (params.get('labels') ?? '')
    .split(',')
    .map((part) => part.trim())
    .filter((part) => part.length > 0);
  const due = params.get('due') ?? '';

  const state: BoardFilterState = { labels };
  if (assignee) state.assignee = assignee;
  if (isTaskPriority(priority) && (TASK_PRIORITIES as readonly string[]).includes(priority)) {
    state.priority = priority;
  }
  if (isDueFilter(due)) state.due = due;
  return state;
}

export function useBoardFilters(): BoardFiltersApi {
  const [searchParams, setSearchParams] = useSearchParams();

  const state = useMemo(() => parseBoardFilters(searchParams), [searchParams]);

  const filters = useMemo<BoardFilters>(
    () => ({
      assigneeId: state.assignee,
      priority: state.priority,
      labelIds: state.labels.length > 0 ? state.labels : undefined,
      due: state.due,
    }),
    [state],
  );

  const setParam = useCallback(
    (key: FilterParam, value: string | null) => {
      setSearchParams(
        (previous) => {
          const next = new URLSearchParams(previous);
          if (value === null || value === '') next.delete(key);
          else next.set(key, value);
          return next;
        },
        { replace: true },
      );
    },
    [setSearchParams],
  );

  const setAssignee = useCallback(
    (value: string | null) => setParam('assignee', value),
    [setParam],
  );

  const setPriority = useCallback(
    (value: TaskPriority | null) => setParam('priority', value),
    [setParam],
  );

  const setLabels = useCallback(
    (value: string[]) => setParam('labels', value.length > 0 ? value.join(',') : null),
    [setParam],
  );

  const setDue = useCallback((value: DueFilter | null) => setParam('due', value), [setParam]);

  const clearAll = useCallback(() => {
    setSearchParams(
      (previous) => {
        const next = new URLSearchParams(previous);
        for (const key of FILTER_PARAMS) next.delete(key);
        return next;
      },
      { replace: true },
    );
  }, [setSearchParams]);

  const hasFilters = Boolean(state.assignee || state.priority || state.due || state.labels.length > 0);

  return useMemo<BoardFiltersApi>(
    () => ({
      state,
      filters,
      hasFilters,
      setAssignee,
      setPriority,
      setLabels,
      setDue,
      clearAll,
    }),
    [state, filters, hasFilters, setAssignee, setPriority, setLabels, setDue, clearAll],
  );
}
