import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import type { CreateLabelInput, LabelDto, UpdateLabelInput } from '@ttb/shared';
import { errorMessageKey } from '@/api/client';
import { BOARD_MUTATION_KEY } from '@/api/queryClient';
import {
  createLabel as createLabelRequest,
  deleteLabel as deleteLabelRequest,
  listLabels,
  updateLabel as updateLabelRequest,
} from '@/api/labels.api';
import { useToast } from '@/contexts/ToastContext';

/**
 * FR-15 — workspace labels. Every mutation invalidates `['workspace', wsId, 'labels']`, the
 * boards (`['board', …]`) and the open drawer (`['task', …]`) so a renamed or deleted label
 * disappears from chips, cards and the filter bar at once.
 */

export function labelsQueryKey(workspaceId: string) {
  return ['workspace', workspaceId, 'labels'] as const;
}

export function useWorkspaceLabels(workspaceId: string) {
  return useQuery<LabelDto[]>({
    queryKey: labelsQueryKey(workspaceId),
    queryFn: () => listLabels(workspaceId),
    enabled: Boolean(workspaceId),
  });
}

export function useLabelMutations(workspaceId: string) {
  const queryClient = useQueryClient();
  const { enqueue } = useToast();
  const { t } = useTranslation();

  const invalidate = useCallback(() => {
    void queryClient.invalidateQueries({ queryKey: ['workspace', workspaceId, 'labels'] });
    void queryClient.invalidateQueries({ queryKey: ['board'] });
    void queryClient.invalidateQueries({ queryKey: ['task'] });
  }, [queryClient, workspaceId]);

  const createLabel = useMutation<LabelDto, unknown, CreateLabelInput>({
    mutationKey: BOARD_MUTATION_KEY,
    mutationFn: (input) => createLabelRequest(workspaceId, input),
    onSuccess: invalidate,
    onError: (error) => enqueue({ severity: 'error', message: t(errorMessageKey(error)) }),
  });

  const updateLabel = useMutation<LabelDto, unknown, { labelId: string; input: UpdateLabelInput }>({
    mutationKey: BOARD_MUTATION_KEY,
    mutationFn: ({ labelId, input }) => updateLabelRequest(labelId, input),
    onSuccess: invalidate,
    onError: (error) => enqueue({ severity: 'error', message: t(errorMessageKey(error)) }),
  });

  const deleteLabel = useMutation<void, unknown, { labelId: string }>({
    mutationKey: BOARD_MUTATION_KEY,
    mutationFn: ({ labelId }) => deleteLabelRequest(labelId),
    onSuccess: invalidate,
    onError: (error) => enqueue({ severity: 'error', message: t(errorMessageKey(error)) }),
  });

  return { createLabel, updateLabel, deleteLabel };
}
