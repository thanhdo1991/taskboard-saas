import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import type {
  CreateWorkspaceInput,
  UpdateWorkspaceInput,
  WorkspaceCreateResponse,
  WorkspaceDetailDto,
} from '@ttb/shared';
import { errorMessageKey } from '@/api/client';
import {
  createWorkspace as createWorkspaceRequest,
  deleteWorkspace as deleteWorkspaceRequest,
  getWorkspace,
  updateWorkspace as updateWorkspaceRequest,
} from '@/api/workspaces.api';
import { useAuth } from '@/contexts/AuthContext';
import { useToast } from '@/contexts/ToastContext';

/**
 * FR-03 — workspace creation (S5 onboarding), the settings detail (S13) and the two Owner-only
 * mutations. Creating a workspace changes the caller's memberships, so `['me']` is refreshed
 * before the screen navigates into the new workspace.
 */

export function workspaceDetailQueryKey(workspaceId: string) {
  return ['workspace', workspaceId] as const;
}

export function useWorkspaceDetail(workspaceId: string) {
  return useQuery<WorkspaceDetailDto>({
    queryKey: workspaceDetailQueryKey(workspaceId),
    queryFn: () => getWorkspace(workspaceId),
    enabled: Boolean(workspaceId),
  });
}

export interface UseCreateWorkspaceOptions {
  /**
   * Invoked synchronously at the start of `onSuccess`, before `['me']` is refreshed. Lets the
   * caller navigate to the new board first so `RequireNoWorkspace` is unmounted before the
   * refreshed membership could trigger a redirect to `/w/:slug/projects`.
   */
  onCreated?: (result: WorkspaceCreateResponse) => void;
}

export function useCreateWorkspace(options: UseCreateWorkspaceOptions = {}) {
  const queryClient = useQueryClient();
  const { refresh } = useAuth();
  const { onCreated } = options;

  return useMutation<WorkspaceCreateResponse, unknown, CreateWorkspaceInput>({
    mutationFn: (input) => createWorkspaceRequest(input),
    onSuccess: async (result) => {
      // Leave `/onboarding/workspace` before refreshing `['me']`: the new membership would make
      // RequireNoWorkspace bounce to `/w/:slug/projects` and win the race to the General board.
      onCreated?.(result);
      // The General project is already known: seed the list so the project screen has no flash.
      queryClient.setQueryData(['projects', result.workspace.id, false], [result.project]);
      await refresh();
    },
  });
}

export function useUpdateWorkspace(workspaceId: string) {
  const queryClient = useQueryClient();
  const { enqueue } = useToast();
  const { t } = useTranslation();

  return useMutation<unknown, unknown, UpdateWorkspaceInput>({
    mutationFn: (input) => updateWorkspaceRequest(workspaceId, input),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: workspaceDetailQueryKey(workspaceId) });
      void queryClient.invalidateQueries({ queryKey: ['me'] });
    },
    onError: (error) => enqueue({ severity: 'error', message: t(errorMessageKey(error)) }),
  });
}

export function useDeleteWorkspace(workspaceId: string) {
  const queryClient = useQueryClient();
  const { refresh } = useAuth();

  return useMutation<void, unknown, string>({
    mutationFn: (confirmName) => deleteWorkspaceRequest(workspaceId, confirmName),
    onSuccess: async () => {
      await refresh();
      queryClient.removeQueries({ queryKey: workspaceDetailQueryKey(workspaceId) });
      queryClient.removeQueries({ queryKey: ['projects', workspaceId] });
    },
  });
}
