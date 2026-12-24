import MoreVertIcon from '@mui/icons-material/MoreVert';
import {
  Button,
  CircularProgress,
  IconButton,
  ListItemText,
  Menu,
  MenuItem,
  TextField,
} from '@mui/material';
import { useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { COMMENT_MAX, commentBodySchema, relativeTime, type CommentDto } from '@ttb/shared';
import { isApiError } from '@/api/client';
import { Avatar } from '@/components/common/Avatar';
import { ConfirmDialog } from '@/components/common/ConfirmDialog';
import { ErrorPanel } from '@/components/common/ErrorPanel';
import { useAuth } from '@/contexts/AuthContext';
import { useComments, useDeleteComment, useEditComment } from '@/hooks/useComments';
import { useMentionAutocomplete } from '@/hooks/useMentionAutocomplete';
import { usePermissions } from '@/hooks/usePermissions';
import { formatInstantInTimezone } from '@/lib/datetime';
import { CommentComposer } from './CommentComposer';
import { MentionPicker } from './MentionPicker';
import { MentionText } from './MentionText';

/**
 * T-33 — chronological thread with relative timestamps, an empty state and cursor pagination,
 * plus FR-33 author edit, author/Owner/Admin delete and soft-deleted placeholders.
 * The composer lives at the bottom so the newest comment is closest to it.
 */
export interface CommentThreadProps {
  taskId: string;
  canComment: boolean;
}

export function CommentThread({ taskId, canComment }: CommentThreadProps): JSX.Element {
  const { t } = useTranslation();
  const { user } = useAuth();
  const permissions = usePermissions();
  const { comments, isLoading, isError, hasMore, loadMore, isLoadingMore, refetch } =
    useComments(taskId);
  const editMutation = useEditComment(taskId);
  const deleteMutation = useDeleteComment(taskId);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [draft, setDraft] = useState('');
  const [editError, setEditError] = useState<string | null>(null);
  const [menuState, setMenuState] = useState<{
    anchor: HTMLElement;
    commentId: string;
  } | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const triggerRefs = useRef(new Map<string, HTMLButtonElement>());
  const editorRef = useRef<HTMLTextAreaElement | null>(null);
  // FR-25 — the inline editor gets the same mention picker as the composer. The P1 edit /
  // delete / Esc / focus logic below is untouched; the picker only claims keys while it is open.
  const mentions = useMentionAutocomplete({ value: draft, onChange: setDraft, inputRef: editorRef });

  // MUI <Menu> closes on Edit, and its focus restoration can race with `autoFocus` on the
  // inline textarea in real browsers (leaving focus on the "Comment actions" trigger so Esc
  // bubbles up to the TaskDrawer). `disableRestoreFocus` on <Menu> removes the competing
  // restoration; this deferred focus guarantees the editor owns focus once the menu closes.
  useEffect(() => {
    if (!editingId) return;
    if (typeof requestAnimationFrame !== 'function') {
      editorRef.current?.focus();
      return;
    }
    const frame = requestAnimationFrame(() => editorRef.current?.focus());
    return () => cancelAnimationFrame(frame);
  }, [editingId]);

  const restoreTriggerFocus = (commentId: string): void => {
    const focus = (): void => {
      triggerRefs.current.get(commentId)?.focus();
    };
    focus();
    if (typeof requestAnimationFrame === 'function') requestAnimationFrame(focus);
  };

  const startEdit = (comment: CommentDto): void => {
    setEditingId(comment.id);
    setDraft(comment.body);
    setEditError(null);
  };

  const closeEditor = (commentId: string): void => {
    setEditingId(null);
    setEditError(null);
    restoreTriggerFocus(commentId);
  };

  const saveEdit = async (comment: CommentDto): Promise<void> => {
    if (!commentBodySchema.safeParse(draft).success || editMutation.isPending) return;
    try {
      await editMutation.mutateAsync({ commentId: comment.id, body: draft.trim() });
      closeEditor(comment.id);
    } catch (error) {
      // The hook already rolled back the cached body and toasted the error code. Keep the
      // local draft so the user never loses typed text; 404 means it was deleted elsewhere.
      if (isApiError(error) && error.status === 404) {
        closeEditor(comment.id);
      } else {
        setEditError(t('component.comments.saveError'));
      }
    }
  };

  const menuComment = menuState
    ? comments.find((comment) => comment.id === menuState.commentId)
    : undefined;
  const menuIsAuthor = Boolean(menuComment && menuComment.author.id === user?.id);
  const menuCanEdit = Boolean(menuComment && canComment && menuIsAuthor && menuComment.deletedAt === null);
  const menuCanDelete = Boolean(menuComment && canComment && (menuIsAuthor || permissions.isAdmin));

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
          if (comment.deletedAt !== null) {
            return (
              <li key={comment.id} data-testid="comment-deleted" className="flex gap-2">
                <p className="m-0 text-sm italic text-ink-subtle">
                  {t('component.comments.deletedPlaceholder')}
                </p>
              </li>
            );
          }

          const isAuthor = comment.author.id === user?.id;
          const canEditThis = canComment && isAuthor;
          // `isAdmin` uses `hasRole(role, 'ADMIN')` so it includes both ADMIN and OWNER.
          const canDeleteThis = canComment && (isAuthor || permissions.isAdmin);
          const showActions =
            !comment.id.startsWith('temp-') && (canEditThis || canDeleteThis);
          const isEditing = editingId === comment.id;
          const draftValid = commentBodySchema.safeParse(draft).success;
          const inlineMessage = !draftValid
            ? t('component.comments.invalidBody', { max: COMMENT_MAX })
            : editError;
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
                <div className="flex items-start justify-between gap-2">
                  <p
                    className="m-0 text-sm text-ink"
                    aria-label={t('component.comments.author', {
                      name: comment.author.displayName,
                      time,
                    })}
                  >
                    <span className="font-semibold">{comment.author.displayName}</span>{' '}
                    <time
                      dateTime={comment.createdAt}
                      title={formatInstantInTimezone(comment.createdAt, user?.timezone)}
                      className="text-xs text-ink-subtle"
                      data-testid={`comment-time-${comment.id}`}
                    >
                      {time}
                    </time>
                    {comment.editedAt !== null ? (
                      <>
                        {' '}
                        <span className="text-xs text-ink-subtle" data-testid="comment-edited">
                          {t('component.comments.edited')}
                        </span>
                      </>
                    ) : null}
                  </p>
                  {showActions ? (
                    <IconButton
                      size="small"
                      aria-label={t('component.comments.actionsLabel')}
                      aria-haspopup="menu"
                      aria-expanded={menuState?.commentId === comment.id}
                      ref={(node: HTMLButtonElement | null) => {
                        if (node) triggerRefs.current.set(comment.id, node);
                        else triggerRefs.current.delete(comment.id);
                      }}
                      data-testid={`comment-actions-${comment.id}`}
                      onClick={(event) => {
                        setMenuState({ anchor: event.currentTarget, commentId: comment.id });
                      }}
                    >
                      <MoreVertIcon fontSize="small" />
                    </IconButton>
                  ) : null}
                </div>

                {isEditing ? (
                  <div className="relative mt-1 flex flex-col gap-2">
                    <TextField
                      multiline
                      minRows={2}
                      fullWidth
                      size="small"
                      autoFocus
                      inputRef={editorRef}
                      value={draft}
                      onChange={(event) => {
                        mentions.onValueChange(
                          event.target.value,
                          event.target.selectionStart ?? event.target.value.length,
                        );
                        if (editError) setEditError(null);
                      }}
                      onSelect={(event) => {
                        const element = event.target as HTMLTextAreaElement;
                        mentions.onCaretMove(element.value, element.selectionStart ?? 0);
                      }}
                      error={Boolean(inlineMessage)}
                      helperText={
                        inlineMessage ?? `${draft.length} / ${COMMENT_MAX}`
                      }
                      onKeyDown={(event: ReactKeyboardEvent<HTMLDivElement>) => {
                        if (mentions.onKeyDown(event)) return;
                        if (event.key === 'Escape') {
                          event.stopPropagation();
                          event.preventDefault();
                          closeEditor(comment.id);
                        }
                      }}
                      inputProps={{
                        'aria-label': t('component.comments.editLabel'),
                        'data-testid': `comment-edit-input-${comment.id}`,
                        role: 'combobox',
                        'aria-expanded': mentions.open,
                        'aria-controls': mentions.open ? mentions.listboxId : undefined,
                        'aria-activedescendant': mentions.activeOptionId,
                        'aria-autocomplete': 'list',
                      }}
                    />
                    {mentions.open ? (
                      <MentionPicker
                        id={mentions.listboxId}
                        members={mentions.candidates}
                        query={draft}
                        activeIndex={mentions.activeIndex}
                        onPick={mentions.pick}
                        onActiveIndexChange={mentions.setActiveIndex}
                      />
                    ) : null}
                    <div className="flex items-center justify-between gap-2">
                      {editMutation.isPending ? (
                        <span className="inline-flex items-center gap-1 text-xs text-ink-subtle">
                          <CircularProgress size={14} aria-hidden="true" />
                          {t('component.comments.editedSaving')}
                        </span>
                      ) : null}
                      <div className="ml-auto flex items-center gap-1">
                        <Button
                          type="button"
                          size="small"
                          onClick={() => closeEditor(comment.id)}
                          disabled={editMutation.isPending}
                          data-testid={`comment-cancel-${comment.id}`}
                        >
                          {t('common.cancel')}
                        </Button>
                        <Button
                          type="button"
                          size="small"
                          variant="contained"
                          onClick={() => void saveEdit(comment)}
                          disabled={!draftValid || editMutation.isPending}
                          data-testid={`comment-save-${comment.id}`}
                        >
                          {t('common.save')}
                        </Button>
                      </div>
                    </div>
                  </div>
                ) : (
                  <MentionText body={comment.body} mentions={comment.mentions} />
                )}
              </div>
            </li>
          );
        })}
      </ul>

      <Menu
        anchorEl={menuState?.anchor ?? null}
        open={Boolean(menuState)}
        onClose={() => {
          // `disableRestoreFocus` stops MUI from clobbering the inline editor's focus on Edit,
          // so Escape / click-away on the menu itself must restore trigger focus explicitly.
          // Edit and Delete MenuItem clicks call setMenuState(null) directly (not onClose).
          const id = menuState?.commentId;
          setMenuState(null);
          if (id) restoreTriggerFocus(id);
        }}
        disableRestoreFocus
      >
        {menuCanEdit ? (
          <MenuItem
            onClick={() => {
              const target = menuComment;
              setMenuState(null);
              if (target) startEdit(target);
            }}
          >
            <ListItemText>{t('common.edit')}</ListItemText>
          </MenuItem>
        ) : null}
        {menuCanDelete ? (
          <MenuItem
            onClick={() => {
              const targetId = menuState?.commentId;
              setMenuState(null);
              if (targetId) setDeletingId(targetId);
            }}
          >
            <ListItemText>{t('common.delete')}</ListItemText>
          </MenuItem>
        ) : null}
      </Menu>

      <ConfirmDialog
        open={Boolean(deletingId)}
        title={t('component.comments.deleteTitle')}
        description={t('component.comments.deleteBody')}
        confirmLabel={t('common.delete')}
        destructive
        pending={deleteMutation.isPending}
        onClose={() => {
          if (!deleteMutation.isPending) setDeletingId(null);
        }}
        onConfirm={() => {
          if (!deletingId || deleteMutation.isPending) return;
          deleteMutation.mutate(
            { commentId: deletingId },
            { onSuccess: () => setDeletingId(null) },
          );
        }}
      />

      {hasMore ? (
        <Button size="small" onClick={() => void loadMore()} disabled={isLoadingMore}>
          {isLoadingMore ? t('common.loadingMore') : t('component.comments.loadMore')}
        </Button>
      ) : null}

      <CommentComposer taskId={taskId} canComment={canComment} />
    </section>
  );
}
