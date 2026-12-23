import { useMemo } from 'react';
import type { Capability, Role } from '@ttb/shared';
import { can as canDo, canManageMember, hasRole } from '@ttb/shared';
import { useWorkspaceOptional } from '@/contexts/WorkspaceContext';

/**
 * FR-20 — the UI half of the permission matrix. `can()` reads `CAPABILITIES` from
 * `@ttb/shared`, the same table the API guards enforce, so a hidden control and a refused
 * request can never disagree.
 */

export interface Permissions {
  role: Role | null;
  can: (capability: Capability) => boolean;
  /** `VIEWER` — the read-only banner and the disabled controls key off this. */
  isViewer: boolean;
  isMember: boolean;
  isAdmin: boolean;
  isOwner: boolean;
  /** Admin may not touch an Owner; only an Owner may grant the Owner role (§10.3). */
  canManageRole: (targetRole: Role, nextRole?: Role) => { allowed: boolean; code?: string };
}

export function buildPermissions(role: Role | null): Permissions {
  return {
    role,
    can: (capability: Capability) => (role ? canDo(role, capability) : false),
    isViewer: role === 'VIEWER',
    isMember: role ? hasRole(role, 'MEMBER') : false,
    isAdmin: role ? hasRole(role, 'ADMIN') : false,
    isOwner: role === 'OWNER',
    canManageRole: (targetRole: Role, nextRole?: Role) =>
      role ? canManageMember(role, targetRole, nextRole) : { allowed: false, code: 'FORBIDDEN_ROLE' },
  };
}

/** Inside a workspace route: the active role. */
export function usePermissions(): Permissions {
  const workspace = useWorkspaceOptional();
  const role = workspace?.role ?? null;
  return useMemo(() => buildPermissions(role), [role]);
}
