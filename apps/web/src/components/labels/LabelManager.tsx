import DeleteIcon from '@mui/icons-material/Delete';
import {
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  IconButton,
  MenuItem,
  Select,
  TextField,
} from '@mui/material';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { LabelDto, PaletteColor } from '@ttb/shared';
import { LABEL_NAME_MAX, PALETTE, THEME_TOKENS } from '@ttb/shared';
import { ConfirmDialog } from '@/components/common/ConfirmDialog';
import { useWorkspace } from '@/contexts/WorkspaceContext';
import { useLabelMutations, useWorkspaceLabels } from '@/hooks/useLabels';

/**
 * T-32 — workspace label CRUD: create, rename, recolour and delete (with a confirmation).
 * Admin+ only: the entry point is hidden for everyone else and the API refuses regardless.
 */
export interface LabelManagerProps {
  open: boolean;
  onClose: () => void;
}

export function LabelManager({ open, onClose }: LabelManagerProps): JSX.Element {
  const { t } = useTranslation();
  const { workspaceId } = useWorkspace();
  const { data: labels = [] } = useWorkspaceLabels(workspaceId);
  const { createLabel, updateLabel, deleteLabel } = useLabelMutations(workspaceId);

  const [newName, setNewName] = useState('');
  const [newColor, setNewColor] = useState<PaletteColor>('slate');
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [pendingDelete, setPendingDelete] = useState<LabelDto | null>(null);

  const create = (): void => {
    const trimmed = newName.trim();
    if (!trimmed) return;
    createLabel.mutate(
      { name: trimmed, color: newColor },
      {
        onSuccess: () => {
          setNewName('');
          setNewColor('slate');
        },
      },
    );
  };

  const commitName = (label: LabelDto): void => {
    const draft = (drafts[label.id] ?? label.name).trim();
    if (!draft || draft === label.name) {
      setDrafts((previous) => {
        const next = { ...previous };
        delete next[label.id];
        return next;
      });
      return;
    }
    updateLabel.mutate({ labelId: label.id, input: { name: draft } });
  };

  return (
    <>
      <Dialog open={open} onClose={onClose} fullWidth maxWidth="sm" aria-labelledby="label-manager-title">
        <DialogTitle id="label-manager-title">{t('component.labelManager.title')}</DialogTitle>
        <DialogContent className="flex flex-col gap-4">
          <div className="flex flex-wrap items-end gap-2">
            <TextField
              label={t('component.labelManager.newLabel')}
              value={newName}
              onChange={(event) => setNewName(event.target.value)}
              inputProps={{ maxLength: LABEL_NAME_MAX, 'aria-label': t('component.labelManager.name') }}
              className="min-w-[180px] flex-1"
            />
            <Select
              value={newColor}
              onChange={(event) => setNewColor(event.target.value as PaletteColor)}
              inputProps={{ 'aria-label': t('component.labelManager.color') }}
              className="min-w-[120px]"
            >
              {PALETTE.map((option) => (
                <MenuItem key={option} value={option}>
                  {t(`common.color.${option}`)}
                </MenuItem>
              ))}
            </Select>
            <Button
              variant="contained"
              onClick={create}
              disabled={newName.trim().length === 0 || createLabel.isPending}
              data-testid="label-create-button"
            >
              {t('component.labelManager.create')}
            </Button>
          </div>

          {labels.length === 0 ? (
            <p className="m-0 text-sm text-ink-subtle">{t('component.labelManager.empty')}</p>
          ) : (
            <ul className="m-0 flex list-none flex-col gap-2 p-0" data-testid="label-list">
              {labels.map((label) => {
                const value = drafts[label.id] ?? label.name;
                return (
                  <li key={label.id} className="flex items-center gap-2">
                    <span
                      aria-hidden="true"
                      className="inline-block h-3 w-3 shrink-0 rounded-full"
                      style={{ backgroundColor: THEME_TOKENS.palette[label.color].main }}
                    />
                    <TextField
                      value={value}
                      onChange={(event) =>
                        setDrafts((previous) => ({ ...previous, [label.id]: event.target.value }))
                      }
                      onBlur={() => commitName(label)}
                      inputProps={{
                        maxLength: LABEL_NAME_MAX,
                        'aria-label': t('component.labelManager.nameFor', { name: label.name }),
                      }}
                      className="min-w-[160px] flex-1"
                    />
                    <Select
                      value={label.color}
                      onChange={(event) =>
                        updateLabel.mutate({
                          labelId: label.id,
                          input: { color: event.target.value as PaletteColor },
                        })
                      }
                      inputProps={{
                        'aria-label': t('component.labelManager.colorFor', { name: label.name }),
                      }}
                      className="min-w-[110px]"
                    >
                      {PALETTE.map((option) => (
                        <MenuItem key={option} value={option}>
                          {t(`common.color.${option}`)}
                        </MenuItem>
                      ))}
                    </Select>
                    <IconButton
                      size="small"
                      aria-label={t('component.labelManager.deleteFor', { name: label.name })}
                      onClick={() => setPendingDelete(label)}
                    >
                      <DeleteIcon fontSize="small" />
                    </IconButton>
                  </li>
                );
              })}
            </ul>
          )}
        </DialogContent>
        <DialogActions>
          <Button onClick={onClose}>{t('component.labelManager.close')}</Button>
        </DialogActions>
      </Dialog>

      <ConfirmDialog
        open={pendingDelete !== null}
        title={t('component.labelManager.deleteConfirmTitle')}
        description={t('component.labelManager.deleteConfirmBody', { name: pendingDelete?.name ?? '' })}
        confirmLabel={t('component.labelManager.delete')}
        destructive
        pending={deleteLabel.isPending}
        onConfirm={() => {
          if (!pendingDelete) return;
          deleteLabel.mutate({ labelId: pendingDelete.id }, { onSuccess: () => setPendingDelete(null) });
        }}
        onClose={() => setPendingDelete(null)}
      />
    </>
  );
}
