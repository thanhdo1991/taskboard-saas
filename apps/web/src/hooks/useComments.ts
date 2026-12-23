import {
  useInfiniteQuery,
  useMutation,
  useQueryClient,
  type InfiniteData,
} from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import type { BoardDto, CommentCreateResponse, CommentDto, Paginated, TaskDto } from '@ttb/shared';
import { errorMessageKey } from '@/api/client';
import { createComment as createCommentRequest, listComments } from '@/api/comments.api';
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

type CommentsData = InfiniteData<Paginated<CommentDto>, string | undefined>;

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
      };

      queryClient.setQueryData<CommentsData>(commentsQueryKey(taskId), (old) => {
        if (!old) {
          return { pages: [{ data: [optimistic], page: { nextCursor: null, limit: 0 } }], pageParams: [undefined] };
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
