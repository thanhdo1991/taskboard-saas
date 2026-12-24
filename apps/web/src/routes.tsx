import { createBrowserRouter, Navigate, type RouteObject } from 'react-router-dom';
import { AppShell } from '@/components/layout/AppShell';
import {
  RequireAnonymous,
  RequireAuth,
  RequireNoWorkspace,
  RequireWorkspace,
} from '@/components/layout/RouteGuards';
import { useAuth } from '@/contexts/AuthContext';
import { resolveHomePath } from '@/lib/navigation';
import { AcceptInviteScreen } from '@/screens/AcceptInviteScreen';
import { BoardScreen } from '@/screens/BoardScreen';
import { ForgotPasswordScreen } from '@/screens/ForgotPasswordScreen';
import { MembersScreen } from '@/screens/MembersScreen';
import { NotFoundScreen } from '@/screens/NotFoundScreen';
import { ProfileScreen } from '@/screens/ProfileScreen';
import { ProjectListScreen } from '@/screens/ProjectListScreen';
import { ResetPasswordScreen } from '@/screens/ResetPasswordScreen';
import { SearchScreen } from '@/screens/SearchScreen';
import { SignInScreen } from '@/screens/SignInScreen';
import { SignUpScreen } from '@/screens/SignUpScreen';
import { VerifyEmailScreen } from '@/screens/VerifyEmailScreen';
import { WorkspaceGeneralScreen } from '@/screens/WorkspaceGeneralScreen';
import { WorkspaceOnboardingScreen } from '@/screens/WorkspaceOnboardingScreen';

/** `/` → the last workspace's project list, else onboarding (§5.1). */
function HomeRedirect(): JSX.Element {
  const { memberships, lastWorkspaceId } = useAuth();
  return <Navigate to={resolveHomePath(memberships, lastWorkspaceId)} replace />;
}

/**
 * §5.1 routing map. S1..S16 collapse into these routes; `*` is the single not-found page that
 * every 403/404 from the API ends up on.
 */
export const routes: RouteObject[] = [
  {
    path: '/signin',
    element: (
      <RequireAnonymous>
        <SignInScreen />
      </RequireAnonymous>
    ),
  },
  {
    path: '/signup',
    element: (
      <RequireAnonymous>
        <SignUpScreen />
      </RequireAnonymous>
    ),
  },
  {
    path: '/forgot-password',
    element: (
      <RequireAnonymous>
        <ForgotPasswordScreen />
      </RequireAnonymous>
    ),
  },
  {
    path: '/reset-password',
    element: (
      <RequireAnonymous>
        <ResetPasswordScreen />
      </RequireAnonymous>
    ),
  },
  { path: '/invites/:token', element: <AcceptInviteScreen /> },
  // FR-23: public on purpose — the link may be opened on another device with no session.
  { path: '/verify-email', element: <VerifyEmailScreen /> },
  {
    path: '/onboarding/workspace',
    element: (
      <RequireNoWorkspace>
        <WorkspaceOnboardingScreen />
      </RequireNoWorkspace>
    ),
  },
  {
    path: '/',
    element: (
      <RequireAuth>
        <HomeRedirect />
      </RequireAuth>
    ),
  },
  {
    path: '/settings/profile',
    element: (
      <RequireAuth>
        <ProfileScreen />
      </RequireAuth>
    ),
  },
  {
    path: '/w/:workspaceSlug',
    element: (
      <RequireWorkspace minRole="VIEWER">
        <AppShell />
      </RequireWorkspace>
    ),
    children: [
      { index: true, element: <Navigate to="projects" replace /> },
      { path: 'projects', element: <ProjectListScreen /> },
      { path: 'projects/:projectId/board', element: <BoardScreen /> },
      { path: 'search', element: <SearchScreen /> },
      {
        path: 'settings/members',
        element: (
          <RequireWorkspace minRole="ADMIN">
            <MembersScreen />
          </RequireWorkspace>
        ),
      },
      {
        path: 'settings/general',
        element: (
          <RequireWorkspace minRole="OWNER">
            <WorkspaceGeneralScreen />
          </RequireWorkspace>
        ),
      },
    ],
  },
  { path: '*', element: <NotFoundScreen /> },
];

export function createAppRouter(): ReturnType<typeof createBrowserRouter> {
  return createBrowserRouter(routes);
}

export const router = createAppRouter();
