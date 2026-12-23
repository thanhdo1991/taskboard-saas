import type { CreateLabelInput, LabelDto, UpdateLabelInput } from '@ttb/shared';
import { apiFetch, apiFetchVoid } from './client';

/** FR-15: every member reads the workspace label list (also feeds the filter bar). */
export function listLabels(workspaceId: string): Promise<LabelDto[]> {
  return apiFetch<LabelDto[]>(`/workspaces/${workspaceId}/labels`);
}

/** Admin+ (§12 item 2: the documented default). */
export async function createLabel(workspaceId: string, input: CreateLabelInput): Promise<LabelDto> {
  const result = await apiFetch<{ label: LabelDto }>(`/workspaces/${workspaceId}/labels`, {
    method: 'POST',
    body: input,
  });
  return result.label;
}

export async function updateLabel(labelId: string, input: UpdateLabelInput): Promise<LabelDto> {
  const result = await apiFetch<{ label: LabelDto }>(`/labels/${labelId}`, {
    method: 'PATCH',
    body: input,
  });
  return result.label;
}

/** Soft delete + detach from every task (server side). */
export function deleteLabel(labelId: string): Promise<void> {
  return apiFetchVoid(`/labels/${labelId}`, { method: 'DELETE' });
}
