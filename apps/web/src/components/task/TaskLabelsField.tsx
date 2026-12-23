import { Autocomplete, TextField } from '@mui/material';
import type { SyntheticEvent } from 'react';
import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { LabelDto, TaskDto } from '@ttb/shared';
import { LABELS_PER_TASK, LABEL_NAME_MAX } from '@ttb/shared';
import { LabelChip } from '@/components/common/Chips';
import { useToast } from '@/contexts/ToastContext';
import { useWorkspace } from '@/contexts/WorkspaceContext';
import { useLabelMutations, useWorkspaceLabels } from '@/hooks/useLabels';
import { useTaskMutations } from '@/hooks/useTaskMutations';

/**
 * T-32 — multi-select capped at 5 (the same cap the API enforces), removable chips and inline
 * creation: typing a name that does not exist yet offers "Create “name”".
 */

interface LabelOption extends LabelDto {
  isNew?: boolean;
}

export interface TaskLabelsFieldProps {
  task: TaskDto;
  projectId: string;
  canEdit: boolean;
}

export function TaskLabelsField({ task, projectId, canEdit }: TaskLabelsFieldProps): JSX.Element {
  const { t } = useTranslation();
  const { workspaceId } = useWorkspace();
  const { data: labels = [] } = useWorkspaceLabels(workspaceId);
  const { createLabel } = useLabelMutations(workspaceId);
  const { patchField } = useTaskMutations(projectId);
  const { enqueue } = useToast();
  const [inputValue, setInputValue] = useState('');

  const selected = useMemo<LabelOption[]>(
    () => task.labels.map((label) => ({ id: label.id, name: label.name, color: label.color })),
    [task.labels],
  );

  const options = useMemo<LabelOption[]>(() => {
    const base: LabelOption[] = labels.map((label) => ({
      id: label.id,
      name: label.name,
      color: label.color,
    }));
    const query = inputValue.trim();
    if (query.length > 0 && !base.some((label) => label.name.toLowerCase() === query.toLowerCase())) {
      base.push({ id: `new:${query}`, name: query, color: 'slate', isNew: true });
    }
    return base;
  }, [labels, inputValue]);

  const applyLabels = (next: LabelOption[]): void => {
    const real = next.filter((label) => !label.isNew);
    if (real.length > LABELS_PER_TASK) {
      enqueue({ severity: 'error', message: t('error.LABEL_LIMIT_REACHED') });
      return;
    }
    patchField.mutate({
      taskId: task.id,
      input: { labelIds: real.map((label) => label.id) },
      patch: { labels: real.map((label) => ({ id: label.id, name: label.name, color: label.color })) },
    });
  };

  const handleChange = async (value: LabelOption[]): Promise<void> => {
    const pending = value.filter((option) => option.isNew);
    if (pending.length === 0) {
      applyLabels(value);
      setInputValue('');
      return;
    }

    const created: LabelOption[] = [];
    for (const option of pending) {
      try {
        const label = await createLabel.mutateAsync({ name: option.name, color: option.color });
        created.push({ id: label.id, name: label.name, color: label.color });
      } catch {
        // `useLabelMutations` already toasted the failure; keep the rest of the selection.
      }
    }

    const existing = value.filter((option) => !option.isNew);
    const next = [...existing, ...created];
    setInputValue('');
    if (next.length > 0) applyLabels(next);
  };

  return (
    <Autocomplete<LabelOption, true, false, false>
      multiple
      disabled={!canEdit}
      options={options}
      value={selected}
      inputValue={inputValue}
      onInputChange={(_event, value) => setInputValue(value)}
      getOptionLabel={(option) => option.name}
      isOptionEqualToValue={(a, b) => a.id === b.id}
      filterOptions={(all, state) => {
        const query = state.inputValue.trim().toLowerCase();
        if (!query) return all;
        return all.filter((option) => option.name.toLowerCase().includes(query));
      }}
      onChange={(_event, value) => {
        void handleChange(value);
      }}
      renderInput={(params) => (
        <TextField
          {...params}
          label={t('component.taskDrawer.labels')}
          placeholder={selected.length === 0 ? t('component.taskLabels.placeholder') : ''}
          inputProps={{ ...params.inputProps, maxLength: LABEL_NAME_MAX }}
        />
      )}
      renderTags={(value, getTagProps) =>
        value.map((option, index) => {
          const tagProps = getTagProps({ index });
          return (
            <LabelChip
              key={option.id}
              label={option}
              onDelete={() => tagProps.onDelete?.({} as SyntheticEvent)}
              deleteLabel={t('component.taskLabels.remove', { name: option.name })}
            />
          );
        })
      }
      renderOption={(props, option) => (
        <li {...props} key={option.id}>
          {option.isNew
            ? t('component.taskLabels.createOption', { name: option.name })
            : option.name}
        </li>
      )}
      fullWidth
      data-testid="task-labels-field"
    />
  );
}
