import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import type {
  AcceptInviteResponse,
  CreateInviteInput,
  InviteCreateResponse,
  InviteDto,
  InvitePreviewDto,
  MemberDto,
  Role,
} from '@ttb/shared';
import { errorMessageKey } from '@/api/client';
import {
  acceptInvite as acceptInviteRequest,
  createInvite as createInviteRequest,
  listInvites,
  listMembers,
  removeMember as removeMemberRequest,
  resolveInvite,
  revokeInvite as revokeInviteRequest,
  updateMemberRole as updateMemberRoleRequest,
} from '@/api/members.api';
import { useAuth } from '@/contexts/AuthContext';
import { useToast } from '@/contexts/ToastContext';

/**
 * FR-04 / FR-05 / FR-07 — members and invites. These hooks exist so that no component ever
 * reaches into `api/*` directly (§5.2); the member list is also what feeds the assignee
 * pickers on the filter bar and in the task drawer.
 */

export function membersQueryKey(workspaceId: string) {
  return ['workspace', workspaceId, 'members'] as const;
}

/**
 * Invite links are only known at creation time — `invites` stores a hash of the token, never
 * the token itself (§7.2), so the list endpoint cannot return the URL. This in-memory map is
 * what the "Copy link" action in `PendingInvites` reads; it is intentionally lost on reload.
 */
const inviteLinks = new Map<string, string>();

export function getInviteLink(inviteId: string): string | null {
  return inviteLinks.get(inviteId) ?? null;
}

export function invitesQueryKey(workspaceId: string) {
  return ['workspace', workspaceId, 'invites'] as const;
}

export function useMembers(workspaceId: string) {
  return useQuery<MemberDto[]>({
    queryKey: membersQueryKey(workspaceId),
    queryFn: () => listMembers(workspaceId),
    enabled: Boolean(workspaceId),
  });
}

export function useInvites(workspaceId: string) {
  return useQuery<InviteDto[]>({
    queryKey: invitesQueryKey(workspaceId),
    queryFn: () => listInvites(workspaceId, 'pending'),
    enabled: Boolean(workspaceId),
  });
}

export function useMemberMutations(workspaceId: string) {
  const queryClient = useQueryClient();
  const { enqueue } = useToast();
  const { t } = useTranslation();

  const invalidateMembers = useCallback(() => {
    void queryClient.invalidateQueries({ queryKey: membersQueryKey(workspaceId) });
    // The assignee picker reads the member list; the board holds assignee snapshots.
    void queryClient.invalidateQueries({ queryKey: ['board'] });
  }, [queryClient, workspaceId]);

  const invalidateInvites = useCallback(() => {
    void queryClient.invalidateQueries({ queryKey: invitesQueryKey(workspaceId) });
  }, [queryClient, workspaceId]);

  const changeRole = useMutation<MemberDto, unknown, { userId: string; role: Role }>({
    mutationFn: ({ userId, role }) => updateMemberRoleRequest(workspaceId, userId, role),
    onSuccess: invalidateMembers,
    onError: (error) => enqueue({ severity: 'error', message: t(errorMessageKey(error)) }),
  });

  const removeMember = useMutation<void, unknown, { userId: string }>({
    mutationFn: ({ userId }) => removeMemberRequest(workspaceId, userId),
    onSuccess: invalidateMembers,
    onError: (error) => enqueue({ severity: 'error', message: t(errorMessageKey(error)) }),
  });

  const createInvite = useMutation<InviteCreateResponse, unknown, CreateInviteInput>({
    mutationFn: (input) => createInviteRequest(workspaceId, input),
    onSuccess: (result) => {
      // The raw token exists only in this response (the server stores a hash), so remember the
      // link for as long as the page lives — that is what "Copy link" in the pending list uses.
      inviteLinks.set(result.invite.id, result.inviteUrl);
      invalidateInvites();
    },
    onError: (error) => enqueue({ severity: 'error', message: t(errorMessageKey(error)) }),
  });

  const revokeInvite = useMutation<InviteDto, unknown, { inviteId: string }>({
    mutationFn: ({ inviteId }) => revokeInviteRequest(workspaceId, inviteId),
    onSuccess: invalidateInvites,
    onError: (error) => enqueue({ severity: 'error', message: t(errorMessageKey(error)) }),
  });

  return { changeRole, removeMember, createInvite, revokeInvite };
}

// ---------------------------------------------------------------------------
// Public invite resolution (S4). The token is the only credential here.
// ---------------------------------------------------------------------------

export function invitePreviewQueryKey(token: string) {
  return ['invite', token] as const;
}

/** `VALID | EXPIRED | USED | REVOKED`, or a 404 when the token is unknown. */
export function useInvitePreview(token: string | undefined) {
  return useQuery<InvitePreviewDto>({
    queryKey: invitePreviewQueryKey(token ?? ''),
    queryFn: () => resolveInvite(token as string),
    enabled: Boolean(token),
    retry: false,
  });
}

/** FR-05: on success the membership list is refetched so the new workspace shows up at once. */
export function useAcceptInvite(token: string | undefined) {
  const queryClient = useQueryClient();
  const { refresh } = useAuth();

  return useMutation<AcceptInviteResponse, unknown, void>({
    mutationFn: () => acceptInviteRequest(token as string),
    onSuccess: async () => {
      await refresh();
      void queryClient.invalidateQueries({ queryKey: ['invite'] });
    },
  });
}
