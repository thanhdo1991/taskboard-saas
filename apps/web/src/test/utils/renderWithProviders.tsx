import { CssBaseline, ThemeProvider } from '@mui/material';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, type RenderOptions, type RenderResult } from '@testing-library/react';
import type { ReactElement, ReactNode } from 'react';
import { MemoryRouter, type MemoryRouterProps } from 'react-router-dom';
import type { MembershipDto, Role } from '@ttb/shared';
import { createQueryClient } from '@/api/queryClient';
import { LiveRegion } from '@/components/common/LiveRegion';
import { AuthProvider, ME_QUERY_KEY } from '@/contexts/AuthContext';
import { ToastProvider } from '@/contexts/ToastContext';
import { WorkspaceProvider } from '@/contexts/WorkspaceContext';
import '@/i18n';
import { theme } from '@/theme';
import { acmeMembership, betaMembership, sessionFixture } from '../fixtures';

/**
 * T-39 — renders any component inside the same provider composition as `App.tsx`:
 * Query → Theme → Toast → Auth (seeded with the fixture session) → Router → Workspace,
 * plus the two portalled live regions. Tests can override the active role, membership list,
 * router entries, or the whole QueryClient.
 */
export interface RenderWithProvidersOptions extends Omit<RenderOptions, 'wrapper'> {
  queryClient?: QueryClient;
  memberships?: MembershipDto[];
  membership?: MembershipDto;
  role?: Role;
  router?: MemoryRouterProps;
}

export interface RenderWithProvidersResult extends RenderResult {
  queryClient: QueryClient;
}

export function renderWithProviders(
  ui: ReactElement,
  options: RenderWithProvidersOptions = {},
): RenderWithProvidersResult {
  const {
    queryClient = createQueryClient(),
    memberships = sessionFixture.memberships,
    membership = acmeMembership,
    role,
    router = {},
    ...renderOptions
  } = options;

  // Seed the bootstrapped session so components calling useAuth() do not wait on /auth/me.
  queryClient.setQueryData(ME_QUERY_KEY, { ...sessionFixture, memberships });

  const activeMembership: MembershipDto =
    role && role !== membership.role ? { ...membership, role } : membership;

  function Wrapper({ children }: { children: ReactNode }): JSX.Element {
    return (
      <QueryClientProvider client={queryClient}>
        <ThemeProvider theme={theme}>
          <CssBaseline />
          <ToastProvider>
            <AuthProvider>
              <MemoryRouter {...router}>
                <WorkspaceProvider membership={activeMembership} memberships={memberships}>
                  {children}
                  <LiveRegion />
                </WorkspaceProvider>
              </MemoryRouter>
            </AuthProvider>
          </ToastProvider>
        </ThemeProvider>
      </QueryClientProvider>
    );
  }

  return { ...render(ui, { wrapper: Wrapper, ...renderOptions }), queryClient };
}

export { acmeMembership, betaMembership, sessionFixture };
