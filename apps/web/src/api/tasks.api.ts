import type {
  BoardDto,
  BoardFilters,
  CreateTaskInput,
  MoveTaskInput,
  Paginated,
  TaskDto,
  TaskStatus,
  UpdateTaskInput,
} from '@ttb/shared';
import { apiFetch, apiFetchPage, apiFetchVoid, type QueryValue } from './client';

/** The wire names the API validates with `boardFiltersSchema` (§4.2). */
export function filterQuery(filters: BoardFilters): Record<string, QueryValue> {
  return {
    assigneeId: filters.assigneeId,
    priority: filters.priority,
    labelIds: filters.labelIds && filters.labelIds.length > 0 ? filters.labelIds : undefined,
    due: filters.due,
  };
}

/** FR-09: the key is allocated by the server inside the transaction — never sent by the client. */
export async function createTask(projectId: string, input: CreateTaskInput): Promise<TaskDto> {
  const result = await apiFetch<{ task: TaskDto }>(`/projects/${projectId}/tasks`, {
    method: 'POST',
    body: input,
  });
  return result.task;
}

/** Drawer data (S10). */
export async function getTask(taskId: string): Promise<TaskDto> {
  const result = await apiFetch<{ task: TaskDto }>(`/tasks/${taskId}`);
  return result.task;
}

/** FR-10: partial update; the server diffs the fields into the activity log. */
export async function updateTask(taskId: string, input: UpdateTaskInput): Promise<TaskDto> {
  const result = await apiFetch<{ task: TaskDto }>(`/tasks/${taskId}`, {
    method: 'PATCH',
    body: input,
  });
  return result.task;
}

/** FR-13 / FR-14: neighbours only, never a rank (§3.4). */
export async function moveTask(taskId: string, input: MoveTaskInput): Promise<TaskDto> {
  const result = await apiFetch<{ task: TaskDto }>(`/tasks/${taskId}/move`, {
    method: 'POST',
    body: {
      status: input.status,
      beforeTaskId: input.beforeTaskId ?? null,
      afterTaskId: input.afterTaskId ?? null,
    },
  });
  return result.task;
}

/** FR-19: soft delete — the task disappears from the board, the row survives 30 days. */
export function deleteTask(taskId: string): Promise<void> {
  return apiFetchVoid(`/tasks/${taskId}`, { method: 'DELETE' });
}

/** Undo inside the retention window (Admin+). */
export async function restoreTask(taskId: string): Promise<TaskDto> {
  const result = await apiFetch<{ task: TaskDto }>(`/tasks/${taskId}/restore`, { method: 'POST' });
  return result.task;
}

/**
 * FR-12: every column the server describes, its count and its first page.
 * FR-32: forward TanStack Query's `AbortSignal` so `cancelQueries` aborts an in-flight poll.
 */
export function getBoard(
  projectId: string,
  filters: BoardFilters,
  options: { signal?: AbortSignal } = {},
): Promise<BoardDto> {
  return apiFetch<BoardDto>(`/projects/${projectId}/board`, {
    query: filterQuery(filters),
    signal: options.signal,
  });
}

export interface ColumnPageParams {
  status: TaskStatus;
  filters: BoardFilters;
  cursor?: string;
  limit?: number;
}

/** FR-12 "Load more": one filtered column, cursor = the last card's rank. */
export function listColumnPage(
  projectId: string,
  params: ColumnPageParams,
): Promise<Paginated<TaskDto>> {
  return apiFetchPage<TaskDto>(`/projects/${projectId}/tasks`, {
    query: {
      ...filterQuery(params.filters),
      status: params.status,
      cursor: params.cursor,
      limit: params.limit,
    },
  });
}
