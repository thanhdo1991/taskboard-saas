import { Button, CircularProgress } from '@mui/material';
import { useTranslation } from 'react-i18next';
import { relativeTime } from '@ttb/shared';
import { Avatar } from '@/components/common/Avatar';
import { ErrorPanel } from '@/components/common/ErrorPanel';
import { useComments } from '@/hooks/useComments';
import { CommentComposer } from './CommentComposer';

/**
 * T-33 — chronological thread with relative timestamps, an empty state and cursor pagination.
 * The composer lives at the bottom so the newest comment is closest to it.
 */
export interface CommentThreadProps {
  taskId: string;
  canComment: boolean;
}

export function CommentThread({ taskId, canComment }: CommentThreadProps): JSX.Element {
  const { t } = useTranslation();
  const { comments, isLoading, isError, hasMore, loadMore, isLoadingMore, refetch } =
    useComments(taskId);

  return (
    <section aria-label={t('component.taskDrawer.comments')} className="flex flex-col gap-3">
      <h3 className="m-0 text-md font-semibold text-ink">{t('component.taskDrawer.comments')}</h3>

      {isError ? <ErrorPanel compact onRetry={() => void refetch()} /> : null}

      {isLoading ? (
        <div role="status" aria-busy="true" className="flex items-center gap-2">
          <CircularProgress size={16} aria-hidden="true" />
          <span className="text-sm text-ink-subtle">{t('common.loading')}</span>
        </div>
      ) : null}

      {!isLoading && !isError && comments.length === 0 ? (
        <p className="m-0 text-sm text-ink-subtle" data-testid="comments-empty">
          {t('component.comments.empty')}
        </p>
      ) : null}

      <ul className="m-0 flex list-none flex-col gap-3 p-0" data-testid="comment-list">
        {comments.map((comment) => {
          const time = relativeTime(comment.createdAt);
          return (
            <li key={comment.id} className="flex gap-2" data-testid="comment-item">
              <Avatar
                name={comment.author.displayName}
                color={comment.author.avatarColor}
                id={comment.author.id}
                size="sm"
              />
              <div className="min-w-0 flex-1">
                <p
                  className="m-0 text-sm text-ink"
                  aria-label={t('component.comments.author', {
                    name: comment.author.displayName,
                    time,
                  })}
                >
                  <span className="font-semibold">{comment.author.displayName}</span>{' '}
                  <span className="text-xs text-ink-subtle">{time}</span>
                </p>
                <p className="m-0 whitespace-pre-wrap break-words text-md text-ink">{comment.body}</p>
              </div>
            </li>
          );
        })}
      </ul>

      {hasMore ? (
        <Button size="small" onClick={() => void loadMore()} disabled={isLoadingMore}>
          {isLoadingMore ? t('common.loadingMore') : t('component.comments.loadMore')}
        </Button>
      ) : null}

      <CommentComposer taskId={taskId} canComment={canComment} />
    </section>
  );
}
