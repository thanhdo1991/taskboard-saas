import { Alert, AlertTitle, Button } from '@mui/material';
import { useTranslation } from 'react-i18next';

/**
 * Route-level query error panel with a retry (§5.8). The board keeps its last-good cache and
 * renders this above the columns instead of replacing them.
 */
export interface ErrorPanelProps {
  title?: string;
  message?: string;
  onRetry?: () => void;
  compact?: boolean;
}

export function ErrorPanel({ title, message, onRetry, compact = false }: ErrorPanelProps): JSX.Element {
  const { t } = useTranslation();
  return (
    <Alert
      severity="error"
      role="alert"
      action={
        onRetry ? (
          <Button color="inherit" size="small" onClick={onRetry}>
            {t('component.errorPanel.retry')}
          </Button>
        ) : undefined
      }
      className={compact ? 'my-2' : 'my-4'}
    >
      {compact ? null : <AlertTitle>{title ?? t('component.errorPanel.title')}</AlertTitle>}
      {message ?? t('component.errorPanel.body')}
    </Alert>
  );
}
