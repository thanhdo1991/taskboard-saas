import { createContext, useContext, useMemo, type ReactNode } from 'react';
import type { MembershipDto, Role } from '@ttb/shared';
import { can, type Capability } from '@ttb/shared';

/**
 * §5.3 — the active workspace: the `:workspaceSlug` param resolved against the memberships
 * from `['me']`. `can()` reads the same `CAPABILITIES` table the API guards use (FR-20), so a
 * hidden button and a refused request can never disagree.
 *
 * The membership is resolved once by `RequireWorkspace` and handed down, which is also what
 * makes a non-member land on the not-found page instead of a 403.
 */

export interface WorkspaceContextValue {
  workspaceId: string;
  workspaceName: string;
  slug: string;
  role: Role;
  membership: MembershipDto;
  memberships: MembershipDto[];
  can: (capability: Capability) => boolean;
}

const WorkspaceContext = createContext<WorkspaceContextValue | null>(null);

export interface WorkspaceProviderProps {
  membership: MembershipDto;
  memberships: MembershipDto[];
  children: ReactNode;
}

export function WorkspaceProvider({
  membership,
  memberships,
  children,
}: WorkspaceProviderProps): JSX.Element {
  const value = useMemo<WorkspaceContextValue>(
    () => ({
      workspaceId: membership.workspaceId,
      workspaceName: membership.workspaceName,
      slug: membership.workspaceSlug,
      role: membership.role,
      membership,
      memberships,
      can: (capability: Capability) => can(membership.role, capability),
    }),
    [membership, memberships],
  );

  return <WorkspaceContext.Provider value={value}>{children}</WorkspaceContext.Provider>;
}

export function useWorkspace(): WorkspaceContextValue {
  const context = useContext(WorkspaceContext);
  if (!context) {
    throw new Error('useWorkspace must be used inside <WorkspaceProvider>.');
  }
  return context;
}

export function useWorkspaceOptional(): WorkspaceContextValue | null {
  return useContext(WorkspaceContext);
}
