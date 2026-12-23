import type {
  CommentCreateResponse,
  CommentDeleteResponse,
  CommentDto,
  CommentUpdateResponse,
  Paginated,
} from '@ttb/shared';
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

/** FR-33: author-only body edit; returns the updated `CommentDto`. */
export function updateComment(
  taskId: string,
  commentId: string,
  body: string,
): Promise<CommentUpdateResponse> {
  return apiFetch<CommentUpdateResponse>(`/tasks/${taskId}/comments/${commentId}`, {
    method: 'PATCH',
    body: { body },
  });
}

/** FR-33: soft delete; returns the redacted comment and the authoritative `commentCount`. */
export function deleteComment(taskId: string, commentId: string): Promise<CommentDeleteResponse> {
  return apiFetch<CommentDeleteResponse>(`/tasks/${taskId}/comments/${commentId}`, {
    method: 'DELETE',
  });
}
