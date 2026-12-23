import { Button } from '@mui/material';
import { useTranslation } from 'react-i18next';

/** Empty state with a single call to action (per column, project list, search). */
export interface EmptyStateProps {
  title: string;
  description?: string;
  actionLabel?: string;
  onAction?: () => void;
  compact?: boolean;
}

export function EmptyState({
  title,
  description,
  actionLabel,
  onAction,
  compact = false,
}: EmptyStateProps): JSX.Element {
  const { t } = useTranslation();
  return (
    <div
      className={[
        'flex flex-col items-center justify-center gap-2 rounded-lg border border-dashed border-surface-border text-center',
        compact ? 'px-3 py-4' : 'px-6 py-10',
      ].join(' ')}
    >
      <p className="m-0 text-md font-semibold text-ink">{title || t('component.emptyState.defaultTitle')}</p>
      {description ? <p className="m-0 max-w-prose text-sm text-ink-muted">{description}</p> : null}
      {actionLabel && onAction ? (
        <Button size="small" variant="outlined" onClick={onAction} className="mt-1">
          {actionLabel}
        </Button>
      ) : null}
    </div>
  );
}
