import type {
  CreateProjectInput,
  ProjectDetailDto,
  ProjectDto,
  UpdateProjectInput,
} from '@ttb/shared';
import { apiFetch } from './client';

/** FR-08: list with `taskCount` / `doneCount`; archived projects are opt-in. */
export function listProjects(workspaceId: string, includeArchived = false): Promise<ProjectDto[]> {
  return apiFetch<ProjectDto[]>(`/workspaces/${workspaceId}/projects`, {
    query: { includeArchived: includeArchived ? 'true' : undefined },
  });
}

/** Any Member may create a project (FR-20 matrix). */
export async function createProject(
  workspaceId: string,
  input: CreateProjectInput,
): Promise<ProjectDto> {
  const result = await apiFetch<{ project: ProjectDto }>(`/workspaces/${workspaceId}/projects`, {
    method: 'POST',
    body: input,
  });
  return result.project;
}

/** The project plus the column descriptors the board renders from (§5.1). */
export function getProject(projectId: string): Promise<ProjectDetailDto> {
  return apiFetch<ProjectDetailDto>(`/projects/${projectId}`);
}

export async function updateProject(
  projectId: string,
  input: UpdateProjectInput,
): Promise<ProjectDto> {
  const result = await apiFetch<{ project: ProjectDto }>(`/projects/${projectId}`, {
    method: 'PATCH',
    body: input,
  });
  return result.project;
}

export async function archiveProject(projectId: string): Promise<ProjectDto> {
  const result = await apiFetch<{ project: ProjectDto }>(`/projects/${projectId}/archive`, {
    method: 'POST',
  });
  return result.project;
}

export async function restoreProject(projectId: string): Promise<ProjectDto> {
  const result = await apiFetch<{ project: ProjectDto }>(`/projects/${projectId}/restore`, {
    method: 'POST',
  });
  return result.project;
}
