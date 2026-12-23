import type {
  AcceptInviteResponse,
  CreateInviteInput,
  InviteCreateResponse,
  InviteDto,
  InvitePreviewDto,
  MemberDto,
  Role,
} from '@ttb/shared';
import { apiFetch, apiFetchVoid } from './client';

/** FR-20: readable by every member — it also feeds the assignee picker. */
export function listMembers(workspaceId: string): Promise<MemberDto[]> {
  return apiFetch<MemberDto[]>(`/workspaces/${workspaceId}/members`);
}

/** FR-07: role change. `LAST_OWNER` / `ROLE_NOT_ALLOWED` / `FORBIDDEN_ROLE` come back as 409/422/403. */
export async function updateMemberRole(
  workspaceId: string,
  userId: string,
  role: Role,
): Promise<MemberDto> {
  const result = await apiFetch<{ member: MemberDto }>(
    `/workspaces/${workspaceId}/members/${userId}`,
    { method: 'PATCH', body: { role } },
  );
  return result.member;
}

/** FR-07: removal also unassigns the member's tasks (server side). */
export function removeMember(workspaceId: string, userId: string): Promise<void> {
  return apiFetchVoid(`/workspaces/${workspaceId}/members/${userId}`, { method: 'DELETE' });
}

/** FR-04: pending invites (or all of them with `status=all`). */
export function listInvites(
  workspaceId: string,
  status: 'pending' | 'all' = 'pending',
): Promise<InviteDto[]> {
  return apiFetch<InviteDto[]>(`/workspaces/${workspaceId}/invites`, {
    query: { status: status === 'all' ? 'all' : undefined },
  });
}

/** FR-04: returns the invite plus the copyable link (`/invites/<raw token>`). */
export function createInvite(
  workspaceId: string,
  input: CreateInviteInput,
): Promise<InviteCreateResponse> {
  return apiFetch<InviteCreateResponse>(`/workspaces/${workspaceId}/invites`, {
    method: 'POST',
    body: input,
  });
}

/** FR-04: `INVITE_NOT_PENDING` when it was already accepted, revoked or expired. */
export async function revokeInvite(workspaceId: string, inviteId: string): Promise<InviteDto> {
  const result = await apiFetch<{ invite: InviteDto }>(
    `/workspaces/${workspaceId}/invites/${inviteId}/revoke`,
    { method: 'POST' },
  );
  return result.invite;
}

/** Public: resolves the token to `VALID | EXPIRED | USED | REVOKED` (404 when unknown). */
export function resolveInvite(token: string): Promise<InvitePreviewDto> {
  return apiFetch<InvitePreviewDto>(`/invites/${token}`);
}

/** FR-05: joins the workspace with the invite's role. */
export function acceptInvite(token: string): Promise<AcceptInviteResponse> {
  return apiFetch<AcceptInviteResponse>(`/invites/${token}/accept`, { method: 'POST' });
}
