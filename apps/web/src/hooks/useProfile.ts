import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import type { SessionPayload, UpdateProfileInput, UserDto } from '@ttb/shared';
import { errorMessageKey } from '@/api/client';
import { updateProfile as updateProfileRequest } from '@/api/auth.api';
import { ME_QUERY_KEY, useAuth } from '@/contexts/AuthContext';
import { useToast } from '@/contexts/ToastContext';

/**
 * S14 — the profile form. A successful save seeds `['me']` synchronously from the PATCH
 * response (so TopBar avatar, initials and DueDateChip timezone update in < 1 ms), propagates
 * cached UserSummary snapshots/timezone-sensitive views, then refreshes the session in the
 * background without letting a refresh failure mask a successful save.
 */
export function useUpdateProfile() {
  const queryClient = useQueryClient();
  const { refresh } = useAuth();
  const { enqueue } = useToast();
  const { t } = useTranslation();

  return useMutation<{ user: UserDto }, unknown, UpdateProfileInput>({
    mutationFn: (input) => updateProfileRequest(input),
    onSuccess: async (response) => {
      const updatedUser = response.user;
      // 1. Synchronous seed of session cache so TopBar/Avatar/DueDateChip update in < 1 ms and
      //    stay updated even if a follow-up GET /auth/me fails (PRD edge case).
      queryClient.setQueryData<SessionPayload | null>(ME_QUERY_KEY, (old) =>
        old ? { ...old, user: updatedUser } : old,
      );
      // 2. Propagate to cached queries carrying UserSummary snapshots / timezone-sensitive UI.
      void queryClient.invalidateQueries({ queryKey: ['board'] });
      void queryClient.invalidateQueries({ queryKey: ['task'] }); // also matches ['task', id, 'comments']
      void queryClient.invalidateQueries({ queryKey: ['search'] });
      void queryClient.invalidateQueries({
        predicate: (q) =>
          q.queryKey[0] === 'workspace' && q.queryKey[2] === 'members', // ['workspace', wsId, 'members']
      });
      // 3. Non-blocking session refresh from server for memberships/other fields; never let a
      //    refresh failure mask a successful save.
      try {
        await refresh();
      } catch {
        /* session cache already seeded from PATCH response */
      }
      void queryClient.invalidateQueries({ queryKey: ['me'] });
    },
    onError: (error) => enqueue({ severity: 'error', message: t(errorMessageKey(error)) }),
  });
}
