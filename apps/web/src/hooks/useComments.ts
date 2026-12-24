import {
  useInfiniteQuery,
  useMutation,
  useQueryClient,
  type InfiniteData,
  type QueryClient,
} from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import type {
  BoardDto,
  CommentCreateResponse,
  CommentDeleteResponse,
  CommentDto,
  CommentUpdateResponse,
  Paginated,
  TaskDto,
} from '@ttb/shared';
import { errorMessageKey, isApiError } from '@/api/client';
import {
  createComment as createCommentRequest,
  deleteComment as deleteCommentRequest,
  listComments,
  updateComment as updateCommentRequest,
} from '@/api/comments.api';
import { BOARD_MUTATION_KEY } from '@/api/queryClient';
import { useAuth } from '@/contexts/AuthContext';
import { useToast } from '@/contexts/ToastContext';
import { taskQueryKey } from './useTask';
import { patchTaskInBoard } from './useTaskMutations';

/**
 * FR-16 — the comment thread. Pages are appended with `useInfiniteQuery` (cursor = comment id);
 * posting is optimistic with a temp id, and the card's comment count is bumped in both the
 * drawer cache and every cached board.
 */

export function commentsQueryKey(taskId: string) {
  return ['task', taskId, 'comments'] as const;
}

export type CommentsData = InfiniteData<Paginated<CommentDto>, string | undefined>;

export function useComments(taskId: string | null | undefined) {
  const query = useInfiniteQuery({
    queryKey: commentsQueryKey(taskId ?? ''),
    queryFn: ({ pageParam }) => listComments(taskId as string, { cursor: pageParam }),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (lastPage) => lastPage.page.nextCursor ?? undefined,
    enabled: Boolean(taskId),
  });

  const comments: CommentDto[] = query.data?.pages.flatMap((page) => page.data) ?? [];

  return {
    comments,
    isLoading: query.isLoading,
    isError: query.isError,
    error: query.error,
    hasMore: Boolean(query.hasNextPage),
    loadMore: query.fetchNextPage,
    isLoadingMore: query.isFetchingNextPage,
    refetch: query.refetch,
  };
}

/**
 * FR-33 — pure cache transform: maps a matching comment across **all** pages while keeping
 * rows (soft-deleted comments stay as placeholders in their original slot), `pageParams`
 * and `nextCursor` intact.
 */
export function mapCommentsInPages(
  old: CommentsData | undefined,
  commentId: string,
  mapFn: (comment: CommentDto) => CommentDto,
): CommentsData | undefined {
  if (!old) return old;
  return {
    ...old,
    pages: old.pages.map((page) => ({
      ...page,
      data: page.data.map((comment) => (comment.id === commentId ? mapFn(comment) : comment)),
    })),
  };
}

/** Patches authoritative `commentCount` on `['task', taskId]` and every cached `['board']` variant. */
export function patchTaskCommentCount(
  queryClient: QueryClient,
  taskId: string,
  commentCount: number,
): void {
  queryClient.setQueryData<TaskDto>(taskQueryKey(taskId), (old) =>
    old ? { ...old, commentCount } : old,
  );
  queryClient.setQueriesData<BoardDto>({ queryKey: ['board'] }, (old) =>
    old ? patchTaskInBoard(old, taskId, { commentCount }) : old,
  );
}

export function useAddComment(taskId: string) {
  const queryClient = useQueryClient();
  const { enqueue } = useToast();
  const { t } = useTranslation();
  const { user } = useAuth();

  return useMutation<
    CommentCreateResponse,
    unknown,
    string,
    { previous: CommentsData | undefined; tempId: string }
  >({
    mutationKey: BOARD_MUTATION_KEY,
    mutationFn: (body) => createCommentRequest(taskId, body),
    onMutate: async (body) => {
      await queryClient.cancelQueries({ queryKey: commentsQueryKey(taskId) });
      const previous = queryClient.getQueryData<CommentsData>(commentsQueryKey(taskId));
      const tempId = `temp-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      const optimistic: CommentDto = {
        id: tempId,
        body,
        author: {
          id: user?.id ?? 'me',
          displayName: user?.displayName ?? '',
          avatarColor: user?.avatarColor ?? 'slate',
        },
        createdAt: new Date().toISOString(),
        editedAt: null,
        deletedAt: null,
        mentions: [],
      };

      queryClient.setQueryData<CommentsData>(commentsQueryKey(taskId), (old) => {
        if (!old) {
          return {
            pages: [{ data: [optimistic], page: { nextCursor: null, limit: 0 } }],
            pageParams: [undefined],
          };
        }
        const pages = old.pages.map((page, index) =>
          index === old.pages.length - 1 ? { ...page, data: [...page.data, optimistic] } : page,
        );
        return { ...old, pages };
      });

      return { previous, tempId };
    },
    onError: (error, _body, context) => {
      queryClient.setQueryData(commentsQueryKey(taskId), context?.previous);
      enqueue({ severity: 'error', message: t(errorMessageKey(error)) });
    },
    onSuccess: (response, _body, context) => {
      queryClient.setQueryData<CommentsData>(commentsQueryKey(taskId), (old) => {
        if (!old) return old;
        return {
          ...old,
          pages: old.pages.map((page) => ({
            ...page,
            data: page.data.map((comment) =>
              comment.id === context?.tempId ? response.comment : comment,
            ),
          })),
        };
      });
      queryClient.setQueryData<TaskDto>(taskQueryKey(taskId), (old) =>
        old ? { ...old, commentCount: response.commentCount } : old,
      );
      queryClient.setQueriesData<BoardDto>({ queryKey: ['board'] }, (old) =>
        old ? patchTaskInBoard(old, taskId, { commentCount: response.commentCount }) : old,
      );
    },
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: commentsQueryKey(taskId) });
    },
  });
}

/**
 * FR-33 — optimistic body edit with snapshot rollback on error and authoritative server
 * replacement on success. The editor's local draft is never held in this cache, so rollback
 * never loses typed text.
 */
export function useEditComment(taskId: string) {
  const queryClient = useQueryClient();
  const { enqueue } = useToast();
  const { t } = useTranslation();

  return useMutation<
    CommentUpdateResponse,
    unknown,
    { commentId: string; body: string },
    { previous: CommentsData | undefined }
  >({
    mutationKey: BOARD_MUTATION_KEY,
    mutationFn: ({ commentId, body }) => updateCommentRequest(taskId, commentId, body),
    onMutate: async ({ commentId, body }) => {
      await queryClient.cancelQueries({ queryKey: commentsQueryKey(taskId) });
      const previous = queryClient.getQueryData<CommentsData>(commentsQueryKey(taskId));
      const optimisticEditedAt = new Date().toISOString();
      queryClient.setQueryData<CommentsData>(commentsQueryKey(taskId), (old) =>
        mapCommentsInPages(old, commentId, (comment) => ({
          ...comment,
          body,
          editedAt: optimisticEditedAt,
        })),
      );
      return { previous };
    },
    onSuccess: (response) => {
      queryClient.setQueryData<CommentsData>(commentsQueryKey(taskId), (old) =>
        mapCommentsInPages(old, response.comment.id, () => response.comment),
      );
    },
    onError: (error, _variables, context) => {
      queryClient.setQueryData(commentsQueryKey(taskId), context?.previous);
      if (isApiError(error) && error.status === 404) {
        void queryClient.invalidateQueries({ queryKey: commentsQueryKey(taskId) });
      }
      enqueue({ severity: 'error', message: t(errorMessageKey(error)) });
    },
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: commentsQueryKey(taskId) });
    },
  });
}

/**
 * FR-33 — soft delete: optimistic placeholder in `onMutate` with rollback on error.
 * `commentCount` is NOT optimistically decremented — it is patched from the authoritative
 * server count in `onSuccess` so badges converge with zero flicker.
 */
export function useDeleteComment(taskId: string) {
  const queryClient = useQueryClient();
  const { enqueue } = useToast();
  const { t } = useTranslation();

  return useMutation<
    CommentDeleteResponse,
    unknown,
    { commentId: string },
    { previous: CommentsData | undefined }
  >({
    mutationKey: BOARD_MUTATION_KEY,
    mutationFn: ({ commentId }) => deleteCommentRequest(taskId, commentId),
    onMutate: async ({ commentId }) => {
      await queryClient.cancelQueries({ queryKey: commentsQueryKey(taskId) });
      const previous = queryClient.getQueryData<CommentsData>(commentsQueryKey(taskId));
      const deletedAt = new Date().toISOString();
      queryClient.setQueryData<CommentsData>(commentsQueryKey(taskId), (old) =>
        mapCommentsInPages(old, commentId, (comment) => ({ ...comment, body: '', deletedAt })),
      );
      return { previous };
    },
    onSuccess: (response) => {
      queryClient.setQueryData<CommentsData>(commentsQueryKey(taskId), (old) =>
        mapCommentsInPages(old, response.comment.id, () => response.comment),
      );
      patchTaskCommentCount(queryClient, taskId, response.commentCount);
    },
    onError: (error, _variables, context) => {
      queryClient.setQueryData(commentsQueryKey(taskId), context?.previous);
      enqueue({ severity: 'error', message: t(errorMessageKey(error)) });
    },
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: commentsQueryKey(taskId) });
    },
  });
}
