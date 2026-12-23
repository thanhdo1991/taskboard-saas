import { useMutation, useQuery, useQueryClient, type QueryKey } from '@tanstack/react-query';
import { useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import type { CreateProjectInput, ProjectDto, UpdateProjectInput } from '@ttb/shared';
import { errorMessageKey } from '@/api/client';
import {
  archiveProject as archiveProjectRequest,
  createProject as createProjectRequest,
  getProject,
  listProjects,
  restoreProject as restoreProjectRequest,
  updateProject as updateProjectRequest,
} from '@/api/projects.api';
import { useToast } from '@/contexts/ToastContext';

/**
 * FR-08 — the project list (`['projects', workspaceId, includeArchived]`) and its mutations.
 * Archive/restore are optimistic: the card moves between the two lists immediately and the
 * snapshot restores it if the server refuses.
 */

export function projectsQueryKey(workspaceId: string, includeArchived: boolean): QueryKey {
  return ['projects', workspaceId, includeArchived];
}

export function useProjects(workspaceId: string, includeArchived = false) {
  return useQuery<ProjectDto[]>({
    queryKey: projectsQueryKey(workspaceId, includeArchived),
    queryFn: () => listProjects(workspaceId, includeArchived),
    enabled: Boolean(workspaceId),
  });
}

/** `['project', projectId]` — the board header reads the archived flag from here. */
export function useProject(projectId: string) {
  return useQuery({
    queryKey: ['project', projectId] as const,
    queryFn: () => getProject(projectId),
    enabled: Boolean(projectId),
  });
}

/** Applies an `archivedAt` change to every cached project list of the workspace. */
export function applyArchiveToList(
  projects: ProjectDto[] | undefined,
  projectId: string,
  archivedAt: string | null,
  includeArchived: boolean,
): ProjectDto[] | undefined {
  if (!projects) return projects;
  return projects
    .map((project) => (project.id === projectId ? { ...project, archivedAt } : project))
    .filter((project) => includeArchived || project.archivedAt === null);
}

export function useProjectMutations(workspaceId: string) {
  const queryClient = useQueryClient();
  const { enqueue } = useToast();
  const { t } = useTranslation();

  const invalidateLists = useCallback(() => {
    void queryClient.invalidateQueries({ queryKey: ['projects', workspaceId] });
    void queryClient.invalidateQueries({ queryKey: ['project'] });
  }, [queryClient, workspaceId]);

  const createProject = useMutation<ProjectDto, unknown, CreateProjectInput>({
    mutationFn: (input) => createProjectRequest(workspaceId, input),
    onSuccess: () => {
      invalidateLists();
    },
    onError: (error) => {
      enqueue({ severity: 'error', message: t(errorMessageKey(error)) });
    },
  });

  const updateProject = useMutation<
    ProjectDto,
    unknown,
    { projectId: string; input: UpdateProjectInput }
  >({
    mutationFn: ({ projectId, input }) => updateProjectRequest(projectId, input),
    onSuccess: () => {
      invalidateLists();
    },
    onError: (error) => {
      enqueue({ severity: 'error', message: t(errorMessageKey(error)) });
    },
  });

  const setArchived = useMutation<
    ProjectDto,
    unknown,
    { projectId: string; archived: boolean },
    { previous: Array<[QueryKey, ProjectDto[] | undefined]> }
  >({
    mutationFn: ({ projectId, archived }) =>
      archived ? archiveProjectRequest(projectId) : restoreProjectRequest(projectId),
    onMutate: async ({ projectId, archived }) => {
      await queryClient.cancelQueries({ queryKey: ['projects', workspaceId] });
      const previous = queryClient.getQueriesData<ProjectDto[]>({
        queryKey: ['projects', workspaceId],
      });
      const archivedAt = archived ? new Date().toISOString() : null;
      for (const [key, data] of previous) {
        const includeArchived = Boolean((key as unknown[])[2]);
        queryClient.setQueryData(
          key,
          applyArchiveToList(data, projectId, archivedAt, includeArchived),
        );
      }
      return { previous };
    },
    onError: (error, _variables, context) => {
      if (context?.previous) {
        for (const [key, data] of context.previous) queryClient.setQueryData(key, data);
      }
      enqueue({ severity: 'error', message: t(errorMessageKey(error)) });
    },
    onSettled: () => {
      invalidateLists();
    },
  });

  return { createProject, updateProject, setArchived };
}
