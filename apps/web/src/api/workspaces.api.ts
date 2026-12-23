import type {
  CreateWorkspaceInput,
  MembershipDto,
  UpdateWorkspaceInput,
  WorkspaceCreateResponse,
  WorkspaceDetailDto,
  WorkspaceDto,
} from '@ttb/shared';
import { apiFetch, apiFetchVoid } from './client';

/** FR-06: the caller's memberships, most recently visited first (drives the switcher). */
export function listWorkspaces(): Promise<MembershipDto[]> {
  return apiFetch<MembershipDto[]>('/workspaces');
}

/** FR-03: creates the workspace, the Owner membership and the `General` project in one call. */
export function createWorkspace(input: CreateWorkspaceInput): Promise<WorkspaceCreateResponse> {
  return apiFetch<WorkspaceCreateResponse>('/workspaces', { method: 'POST', body: input });
}

/** S13: workspace + role + counts. */
export function getWorkspace(workspaceId: string): Promise<WorkspaceDetailDto> {
  return apiFetch<WorkspaceDetailDto>(`/workspaces/${workspaceId}`);
}

/** Owner only. */
export async function updateWorkspace(
  workspaceId: string,
  input: UpdateWorkspaceInput,
): Promise<WorkspaceDto> {
  const result = await apiFetch<{ workspace: WorkspaceDto }>(`/workspaces/${workspaceId}`, {
    method: 'PATCH',
    body: input,
  });
  return result.workspace;
}

/** Owner only; `confirmName` must equal the workspace name (`CONFIRMATION_MISMATCH` otherwise). */
export function deleteWorkspace(workspaceId: string, confirmName: string): Promise<void> {
  return apiFetchVoid(`/workspaces/${workspaceId}`, {
    method: 'DELETE',
    body: { confirmName },
  });
}
