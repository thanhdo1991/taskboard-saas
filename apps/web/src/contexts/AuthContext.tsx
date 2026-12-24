import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  type ReactNode,
} from 'react';
import type {
  MembershipDto,
  SessionPayload,
  SignInInput,
  SignUpInput,
  UserDto,
} from '@ttb/shared';
import {
  fetchMe,
  signIn as signInRequest,
  signOut as signOutRequest,
  signUp as signUpRequest,
} from '@/api/auth.api';
import { isApiError, setUnauthorizedHandler } from '@/api/client';
import { clearVerifyBannerDismissed } from '@/hooks/useVerification';

/**
 * FR-02 / §5.3 — the session, backed by the `['me']` query.
 * `null` data means "anonymous"; `undefined` means "still bootstrapping".
 * A 401 anywhere in the app clears this cache and sends the user to `/signin?next=<path>`.
 */

export interface AuthContextValue {
  user: UserDto | null;
  memberships: MembershipDto[];
  lastWorkspaceId: string | null;
  isLoading: boolean;
  isAuthenticated: boolean;
  signIn: (input: SignInInput) => Promise<SessionPayload>;
  signUp: (input: SignUpInput) => Promise<{ user: UserDto }>;
  signOut: () => Promise<void>;
  refresh: () => Promise<void>;
}

export const ME_QUERY_KEY = ['me'] as const;

const AuthContext = createContext<AuthContextValue | null>(null);

async function loadSession(): Promise<SessionPayload | null> {
  try {
    return await fetchMe();
  } catch (error) {
    // 401 is the expected answer for an anonymous visitor, not a failure to retry.
    if (isApiError(error) && error.status === 401) return null;
    throw error;
  }
}

/** US-02: remember where the user was going, then come back to it after signing in. */
export function redirectToSignIn(): void {
  if (typeof window === 'undefined') return;
  const { pathname, search } = window.location;
  if (pathname.startsWith('/signin') || pathname.startsWith('/signup')) return;
  const next = encodeURIComponent(`${pathname}${search}`);
  try {
    window.location.assign(`/signin?next=${next}`);
  } catch {
    // jsdom does not implement navigation; the query cache has already been cleared.
  }
}

export function AuthProvider({ children }: { children: ReactNode }): JSX.Element {
  const queryClient = useQueryClient();

  const meQuery = useQuery<SessionPayload | null>({
    queryKey: ME_QUERY_KEY,
    queryFn: loadSession,
    retry: false,
    staleTime: 5 * 60_000,
  });

  useEffect(() => {
    setUnauthorizedHandler(() => {
      queryClient.setQueryData(ME_QUERY_KEY, null);
      redirectToSignIn();
    });
    return () => setUnauthorizedHandler(null);
  }, [queryClient]);

  const signIn = useCallback(
    async (input: SignInInput): Promise<SessionPayload> => {
      const payload = await signInRequest(input);
      queryClient.setQueryData(ME_QUERY_KEY, payload);
      return payload;
    },
    [queryClient],
  );

  const signUp = useCallback(
    async (input: SignUpInput): Promise<{ user: UserDto }> => {
      const result = await signUpRequest(input);
      // Sign-up issues a session, so the bootstrap query now has an answer.
      await queryClient.invalidateQueries({ queryKey: ME_QUERY_KEY });
      return result;
    },
    [queryClient],
  );

  const signOut = useCallback(async (): Promise<void> => {
    try {
      await signOutRequest();
    } finally {
      queryClient.removeQueries();
      queryClient.setQueryData(ME_QUERY_KEY, null);
      // FR-23: a dismissed verification banner comes back after a fresh sign-in.
      clearVerifyBannerDismissed();
    }
  }, [queryClient]);

  const refresh = useCallback(async (): Promise<void> => {
    await meQuery.refetch();
  }, [meQuery]);

  const session = meQuery.data ?? null;

  const value = useMemo<AuthContextValue>(
    () => ({
      user: session?.user ?? null,
      memberships: session?.memberships ?? [],
      lastWorkspaceId: session?.lastWorkspaceId ?? null,
      isLoading: meQuery.isLoading,
      isAuthenticated: session !== null,
      signIn,
      signUp,
      signOut,
      refresh,
    }),
    [session, meQuery.isLoading, signIn, signUp, signOut, refresh],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used inside <AuthProvider>.');
  }
  return context;
}
