import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import type { UpdateProfileInput, UserDto } from '@ttb/shared';
import { errorMessageKey } from '@/api/client';
import { updateProfile as updateProfileRequest } from '@/api/auth.api';
import { useAuth } from '@/contexts/AuthContext';
import { useToast } from '@/contexts/ToastContext';

/**
 * S14 — the profile form. A successful save refetches `['me']` so the avatar in the top bar
 * (and the timezone used for "overdue") update immediately.
 */
export function useUpdateProfile() {
  const queryClient = useQueryClient();
  const { refresh } = useAuth();
  const { enqueue } = useToast();
  const { t } = useTranslation();

  return useMutation<{ user: UserDto }, unknown, UpdateProfileInput>({
    mutationFn: (input) => updateProfileRequest(input),
    onSuccess: async () => {
      await refresh();
      await queryClient.invalidateQueries({ queryKey: ['me'] });
    },
    onError: (error) => enqueue({ severity: 'error', message: t(errorMessageKey(error)) }),
  });
}
