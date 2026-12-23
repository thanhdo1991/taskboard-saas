import { useTranslation } from 'react-i18next';
import { ConfirmDialog } from '@/components/common/ConfirmDialog';

/** T-31 — soft delete with a confirmation on top of the shared `ConfirmDialog` (FR-19). */
export interface DeleteTaskDialogProps {
  open: boolean;
  taskKey: string;
  pending: boolean;
  onConfirm: () => void;
  onClose: () => void;
}

export function DeleteTaskDialog({
  open,
  taskKey,
  pending,
  onConfirm,
  onClose,
}: DeleteTaskDialogProps): JSX.Element {
  const { t } = useTranslation();
  return (
    <ConfirmDialog
      open={open}
      title={t('component.deleteTask.title')}
      description={t('component.deleteTask.body', { key: taskKey })}
      confirmLabel={t('component.deleteTask.confirm')}
      destructive
      pending={pending}
      onConfirm={onConfirm}
      onClose={onClose}
    />
  );
}
