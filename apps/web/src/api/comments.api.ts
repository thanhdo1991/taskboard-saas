import type { CommentCreateResponse, CommentDto, Paginated } from '@ttb/shared';
import { apiFetch, apiFetchPage } from './client';

export interface CommentPageParams {
  cursor?: string;
  limit?: number;
}

/** FR-16: chronological, cursor-paginated on the comment id. */
export function listComments(
  taskId: string,
  params: CommentPageParams = {},
): Promise<Paginated<CommentDto>> {
  return apiFetchPage<CommentDto>(`/tasks/${taskId}/comments`, {
    query: { cursor: params.cursor, limit: params.limit },
  });
}

/** FR-16: returns the comment plus the task's new comment count. */
export function createComment(taskId: string, body: string): Promise<CommentCreateResponse> {
  return apiFetch<CommentCreateResponse>(`/tasks/${taskId}/comments`, {
    method: 'POST',
    body: { body },
  });
}
