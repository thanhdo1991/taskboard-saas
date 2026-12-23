import { QueryClient } from '@tanstack/react-query';
import { isApiError } from './client';

/**
 * §5.3 — server data lives in the TanStack Query cache.
 * `staleTime: 30s`, `retry: 1`, `refetchOnWindowFocus: false` (the board is mutated by the
 * user; P1 polling adds `refetchInterval`, §11). A 4xx is never retried: the answer will not
 * change, and a 401 must reach the unauthorized handler immediately.
 */
export function createQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: 30_000,
        retry: (failureCount, error) => {
          if (isApiError(error) && error.status >= 400 && error.status < 500) return false;
          return failureCount < 1;
        },
        refetchOnWindowFocus: false,
        refetchOnReconnect: true,
      },
      mutations: {
        retry: 0,
      },
    },
  });
}

/** The application-wide client. Tests build their own via `renderWithProviders`. */
export const queryClient = createQueryClient();

/**
 * Tags every board-affecting local mutation so FR-32 polling can skip a tick while any of
 * them is in flight via `queryClient.isMutating({ mutationKey: BOARD_MUTATION_KEY })`.
 */
export const BOARD_MUTATION_KEY = ['board-mutation'] as const;
