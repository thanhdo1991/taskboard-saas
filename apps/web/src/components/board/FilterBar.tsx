import { Autocomplete, Button, MenuItem, TextField } from '@mui/material';
import { useCallback, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import type { DueFilter, LabelDto, TaskPriority } from '@ttb/shared';
import { TASK_PRIORITIES } from '@ttb/shared';
import { useWorkspace } from '@/contexts/WorkspaceContext';
import { useBoardFilters } from '@/hooks/useBoardFilters';
import { useWorkspaceLabels } from '@/hooks/useLabels';
import { useMembers } from '@/hooks/useMembers';
import { FilterChips, type FilterChipItem } from './FilterChips';

/**
 * FR-17 — assignee / priority / label / due filters. Every control has a visible label, the
 * active filters are removable chips and the result count is announced politely.
 * All state lives in the URL (see `useBoardFilters`), so a refresh keeps the filters.
 */

const DUE_OPTIONS: readonly DueFilter[] = ['overdue', 'today', 'week', 'none'];

export interface FilterBarProps {
  /** Sum of the column counts returned by the board query. */
  resultCount: number;
}

export function FilterBar({ resultCount }: FilterBarProps): JSX.Element {
  const { t } = useTranslation();
  const { workspaceId } = useWorkspace();
  const api = useBoardFilters();
  const { state } = api;
  const { data: members = [] } = useMembers(workspaceId);
  const { data: labels = [] } = useWorkspaceLabels(workspaceId);

  const selectedLabels = useMemo(
    () => labels.filter((label) => state.labels.includes(label.id)),
    [labels, state.labels],
  );

  const dueLabel = useCallback(
    (value: DueFilter): string => {
      if (value === 'overdue') return t('component.filterBar.dueOverdue');
      if (value === 'today') return t('component.filterBar.dueToday');
      if (value === 'week') return t('component.filterBar.dueWeek');
      return t('component.filterBar.dueNone');
    },
    [t],
  );

  const chips = useMemo<FilterChipItem[]>(() => {
    const items: FilterChipItem[] = [];

    if (state.assignee) {
      const member = members.find((candidate) => candidate.userId === state.assignee);
      items.push({
        key: 'assignee',
        label: t('component.filterBar.chipAssignee', { name: member?.displayName ?? state.assignee }),
        onRemove: () => api.setAssignee(null),
      });
    }
    if (state.priority) {
      items.push({
        key: 'priority',
        label: t('component.filterBar.chipPriority', {
          priority: t(`common.priority.${state.priority}`),
        }),
        onRemove: () => api.setPriority(null),
      });
    }
    if (state.due) {
      items.push({
        key: 'due',
        label: t('component.filterBar.chipDue', { due: dueLabel(state.due) }),
        onRemove: () => api.setDue(null),
      });
    }
    for (const labelId of state.labels) {
      const label: LabelDto | undefined = labels.find((candidate) => candidate.id === labelId);
      items.push({
        key: `label-${labelId}`,
        label: t('component.filterBar.chipLabel', { label: label?.name ?? labelId }),
        onRemove: () => api.setLabels(state.labels.filter((id) => id !== labelId)),
      });
    }
    return items;
  }, [state, members, labels, api, t, dueLabel]);

  return (
    <section
      aria-label={t('component.filterBar.filtersLabel')}
      className="flex flex-col gap-2 border-b border-surface-border bg-surface-paper px-4 py-3"
    >
      <div className="flex flex-wrap items-end gap-3">
        <TextField
          select
          label={t('component.filterBar.assignee')}
          value={state.assignee ?? ''}
          onChange={(event) => api.setAssignee(event.target.value === '' ? null : event.target.value)}
          className="min-w-[180px]"
          SelectProps={{ native: false }}
        >
          <MenuItem value="">{t('component.filterBar.any')}</MenuItem>
          {members.map((member) => (
            <MenuItem key={member.userId} value={member.userId}>
              {member.displayName}
            </MenuItem>
          ))}
        </TextField>

        <TextField
          select
          label={t('component.filterBar.priority')}
          value={state.priority ?? ''}
          onChange={(event) =>
            api.setPriority((event.target.value || null) as TaskPriority | null)
          }
          className="min-w-[160px]"
        >
          <MenuItem value="">{t('component.filterBar.anyPriority')}</MenuItem>
          {TASK_PRIORITIES.filter((priority) => priority !== 'NONE').map((priority) => (
            <MenuItem key={priority} value={priority}>
              {t(`common.priority.${priority}`)}
            </MenuItem>
          ))}
        </TextField>

        <Autocomplete<LabelDto, true, false, false>
          multiple
          options={labels}
          value={selectedLabels}
          getOptionLabel={(option) => option.name}
          isOptionEqualToValue={(a, b) => a.id === b.id}
          onChange={(_event, value) => api.setLabels(value.map((label) => label.id))}
          renderInput={(params) => (
            <TextField {...params} label={t('component.filterBar.labels')} />
          )}
          className="min-w-[220px]"
          size="small"
        />

        <TextField
          select
          label={t('component.filterBar.due')}
          value={state.due ?? ''}
          onChange={(event) => api.setDue((event.target.value || null) as DueFilter | null)}
          className="min-w-[160px]"
        >
          <MenuItem value="">{t('component.filterBar.anyDue')}</MenuItem>
          {DUE_OPTIONS.map((option) => (
            <MenuItem key={option} value={option}>
              {dueLabel(option)}
            </MenuItem>
          ))}
        </TextField>

        <div className="ml-auto flex items-center gap-3">
          <p aria-live="polite" className="m-0 text-sm text-ink-muted" data-testid="filter-result-count">
            {t('a11y.resultCount', { count: resultCount })}
          </p>
          {api.hasFilters ? (
            <Button size="small" onClick={api.clearAll} data-testid="filter-clear-all">
              {t('component.filterBar.clearAll')}
            </Button>
          ) : null}
        </div>
      </div>

      <FilterChips items={chips} />
    </section>
  );
}
