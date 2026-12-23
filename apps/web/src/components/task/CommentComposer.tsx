import { Button, TextField } from '@mui/material';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { COMMENT_MAX } from '@ttb/shared';
import { useAddComment } from '@/hooks/useComments';

/**
 * T-33 — 5 000-character counter, submit disabled while empty or in flight, and a disabled
 * composer with an explanation for a Viewer (FR-20).
 */
export interface CommentComposerProps {
  taskId: string;
  canComment: boolean;
}

export function CommentComposer({ taskId, canComment }: CommentComposerProps): JSX.Element {
  const { t } = useTranslation();
  const [body, setBody] = useState('');
  const addComment = useAddComment(taskId);

  const trimmed = body.trim();
  const tooLong = body.length > COMMENT_MAX;

  const submit = (): void => {
    if (!canComment || trimmed.length === 0 || tooLong || addComment.isPending) return;
    addComment.mutate(trimmed, {
      onSuccess: () => setBody(''),
    });
  };

  return (
    <form
      className="flex flex-col gap-2"
      onSubmit={(event) => {
        event.preventDefault();
        submit();
      }}
    >
      <TextField
        multiline
        minRows={2}
        value={body}
        onChange={(event) => setBody(event.target.value)}
        disabled={!canComment}
        placeholder={t('component.comments.placeholder')}
        fullWidth
        error={tooLong}
        inputProps={{
          maxLength: COMMENT_MAX,
          'aria-label': t('component.comments.placeholder'),
          'data-testid': 'comment-input',
        }}
      />
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs text-ink-subtle" aria-live="polite" data-testid="comment-counter">
          {t('component.comments.counter', { count: body.length, max: COMMENT_MAX })}
        </span>
        <Button
          type="submit"
          size="small"
          variant="contained"
          disabled={!canComment || trimmed.length === 0 || tooLong || addComment.isPending}
          data-testid="comment-submit"
        >
          {addComment.isPending ? t('component.comments.pending') : t('component.comments.submit')}
        </Button>
      </div>
      {!canComment ? (
        <p className="m-0 text-xs text-ink-subtle">{t('component.comments.viewerDisabled')}</p>
      ) : null}
    </form>
  );
}
