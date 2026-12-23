import { Button, CircularProgress, TextField } from '@mui/material';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { TITLE_MAX, type TaskStatus } from '@ttb/shared';

/**
 * T-30 — inline "+ Add task" at the bottom of a column.
 * Enter saves, Shift+Enter inserts a newline, Esc cancels, and the button shows a pending
 * spinner while the optimistic card (placeholder key) is being confirmed by the server.
 */
export interface QuickAddCardProps {
  status: TaskStatus;
  pending: boolean;
  onCreate: (title: string) => void;
  /** Bumped by the board header's "New task" button to open this composer. */
  openSignal?: number;
}

export function QuickAddCard({
  status,
  pending,
  onCreate,
  openSignal,
}: QuickAddCardProps): JSX.Element {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState('');
  const inputRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    if (openSignal && openSignal > 0) setOpen(true);
  }, [openSignal]);

  useEffect(() => {
    if (!open) return undefined;
    const timer = window.setTimeout(() => inputRef.current?.focus(), 0);
    return () => window.clearTimeout(timer);
  }, [open]);

  const submit = (): void => {
    const trimmed = title.trim();
    if (!trimmed || pending) return;
    onCreate(trimmed);
    setTitle('');
  };

  if (!open) {
    return (
      <div className="px-2 pb-2">
        <button
          type="button"
          className="ttb-focusable w-full rounded-md px-2 py-1.5 text-left text-sm text-ink-muted hover:bg-surface-paper"
          onClick={() => setOpen(true)}
          data-testid={`quick-add-open-${status}`}
        >
          {t('component.boardColumn.addTask')}
        </button>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-2 px-2 pb-2" data-testid={`quick-add-${status}`}>
      <TextField
        inputRef={inputRef}
        multiline
        minRows={2}
        placeholder={t('component.quickAdd.placeholder')}
        value={title}
        onChange={(event) => setTitle(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Enter' && !event.shiftKey) {
            event.preventDefault();
            submit();
          }
          if (event.key === 'Escape') {
            event.preventDefault();
            event.stopPropagation();
            setOpen(false);
            setTitle('');
          }
        }}
        inputProps={{ 'aria-label': t('component.quickAdd.placeholder'), maxLength: TITLE_MAX }}
        fullWidth
      />
      <div className="flex items-center gap-2">
        <Button
          size="small"
          variant="contained"
          onClick={submit}
          disabled={pending || title.trim().length === 0}
          data-testid={`quick-add-submit-${status}`}
        >
          {pending ? t('component.quickAdd.pending') : t('component.quickAdd.submit')}
        </Button>
        <Button
          size="small"
          onClick={() => {
            setOpen(false);
            setTitle('');
          }}
        >
          {t('common.cancel')}
        </Button>
        {pending ? <CircularProgress size={16} aria-hidden="true" /> : null}
      </div>
      <p className="m-0 text-xs text-ink-subtle">{t('component.quickAdd.hint')}</p>
    </div>
  );
}
