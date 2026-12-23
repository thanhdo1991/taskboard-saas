import type { ReactNode } from 'react';
import { Navigate, useLocation, useParams, useSearchParams } from 'react-router-dom';
import { hasRole, type Role } from '@ttb/shared';
import { useAuth } from '@/contexts/AuthContext';
import { WorkspaceProvider } from '@/contexts/WorkspaceContext';
import { buildSignInPath, resolveHomePath, safeNextPath } from '@/lib/navigation';
import { FullPageLoader, NotFoundScreen } from '@/screens/NotFoundScreen';

/**
 * §5.1 route guards.
 *
 * - `RequireAuth` sends an anonymous visitor to `/signin?next=<path>` (US-02).
 * - `RequireAnonymous` bounces a signed-in visitor to `?next` (if safe) or their home board.
 * - `RequireWorkspace(minRole)` resolves `:workspaceSlug` against the memberships from `['me']`.
 *   A slug the caller is not a member of renders the **not-found** page (never a 403), and so
 *   does a member whose role is below `minRole` — the API would answer 403/404 either way, and
 *   the PRD collapses both into one page.
 * - `RequireNoWorkspace` keeps a user who already has a workspace out of onboarding, unless they
 *   explicitly asked for a new one (`?new=1` from the workspace switcher, FR-03).
 */

export function RequireAuth({ children }: { children: ReactNode }): JSX.Element {
  const { isAuthenticated, isLoading } = useAuth();
  const location = useLocation();

  if (isLoading) return <FullPageLoader />;
  if (!isAuthenticated) {
    return <Navigate to={buildSignInPath(`${location.pathname}${location.search}`)} replace />;
  }
  return <>{children}</>;
}

export function RequireAnonymous({ children }: { children: ReactNode }): JSX.Element {
  const { isAuthenticated, isLoading, memberships, lastWorkspaceId } = useAuth();
  const [searchParams] = useSearchParams();

  if (isLoading) return <FullPageLoader />;
  if (isAuthenticated) {
    // Honour `?next` (e.g. `/signup?next=/invites/<token>`) so the guard's redirect does not
    // override the screen's own post-auth navigation; safeNextPath blocks open redirects.
    return (
      <Navigate
        to={safeNextPath(searchParams.get('next')) ?? resolveHomePath(memberships, lastWorkspaceId)}
        replace
      />
    );
  }
  return <>{children}</>;
}

export function RequireNoWorkspace({ children }: { children: ReactNode }): JSX.Element {
  const { isAuthenticated, isLoading, memberships, lastWorkspaceId } = useAuth();
  const [searchParams] = useSearchParams();

  if (isLoading) return <FullPageLoader />;
  if (!isAuthenticated) return <Navigate to="/signin" replace />;

  const wantsNewWorkspace = searchParams.get('new') === '1';
  if (memberships.length > 0 && !wantsNewWorkspace) {
    return <Navigate to={resolveHomePath(memberships, lastWorkspaceId)} replace />;
  }
  return <>{children}</>;
}

export interface RequireWorkspaceProps {
  minRole: Role;
  children: ReactNode;
}

export function RequireWorkspace({ minRole, children }: RequireWorkspaceProps): JSX.Element {
  const { isAuthenticated, isLoading, memberships } = useAuth();
  const { workspaceSlug } = useParams<{ workspaceSlug: string }>();
  const location = useLocation();

  if (isLoading) return <FullPageLoader />;
  if (!isAuthenticated) {
    return <Navigate to={buildSignInPath(`${location.pathname}${location.search}`)} replace />;
  }

  const membership = memberships.find((item) => item.workspaceSlug === workspaceSlug);
  // Non-member and unknown slug are indistinguishable on purpose (FR-20: 404, not 403).
  if (!membership) return <NotFoundScreen />;
  if (!hasRole(membership.role, minRole)) return <NotFoundScreen />;

  return (
    <WorkspaceProvider membership={membership} memberships={memberships}>
      {children}
    </WorkspaceProvider>
  );
}
