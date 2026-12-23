import type { Role } from '../constants/enums';

/**
 * The FR-20 permission matrix as data (§7.6).
 * The API guards and the UI's `usePermissions().can()` read the same table, so
 * "the button is hidden" and "the endpoint refuses" cannot disagree.
 */

export const ROLE_RANK: Readonly<Record<Role, number>> = Object.freeze({
  VIEWER: 1,
  MEMBER: 2,
  ADMIN: 3,
  OWNER: 4,
});

/** Minimum role required to act. */
export type Capability =
  // workspace
  | 'workspace:view'
  | 'workspace:update'
  | 'workspace:delete'
  | 'workspace:transfer'
  // members & invites
  | 'member:list'
  | 'member:invite'
  | 'invite:revoke'
  | 'member:role'
  | 'member:remove'
  // projects
  | 'project:create'
  | 'project:update'
  | 'project:archive'
  | 'project:restore'
  // tasks
  | 'task:view'
  | 'task:create'
  | 'task:update'
  | 'task:delete'
  | 'task:move'
  | 'task:restore'
  // collaboration
  | 'comment:create'
  | 'label:manage'
  | 'search:run';

export const CAPABILITIES: Readonly<Record<Capability, Role>> = Object.freeze({
  'workspace:view': 'VIEWER',
  'workspace:update': 'OWNER',
  'workspace:delete': 'OWNER',
  'workspace:transfer': 'OWNER',

  'member:list': 'VIEWER',
  'member:invite': 'ADMIN',
  'invite:revoke': 'ADMIN',
  'member:role': 'ADMIN',
  'member:remove': 'ADMIN',

  'project:create': 'MEMBER',
  'project:update': 'ADMIN',
  'project:archive': 'ADMIN',
  'project:restore': 'ADMIN',

  'task:view': 'VIEWER',
  'task:create': 'MEMBER',
  'task:update': 'MEMBER',
  'task:delete': 'MEMBER',
  'task:move': 'MEMBER',
  'task:restore': 'ADMIN',

  'comment:create': 'MEMBER',
  'label:manage': 'ADMIN',
  'search:run': 'VIEWER',
});

/** `hasRole('ADMIN', 'MEMBER') === true` — `min` is a floor, not an exact match. */
export function hasRole(role: Role, min: Role): boolean {
  return (ROLE_RANK[role] ?? 0) >= (ROLE_RANK[min] ?? Number.POSITIVE_INFINITY);
}

export function can(role: Role | null | undefined, capability: Capability): boolean {
  if (!role) return false;
  return hasRole(role, CAPABILITIES[capability]);
}

/**
 * Rules the hierarchy cannot express (§10.3):
 * - an Admin may not change the role of, or remove, an Owner;
 * - the last Owner cannot be demoted or removed;
 * - only an Owner may grant the Owner role.
 */
export function canManageMember(
  actorRole: Role,
  targetRole: Role,
  nextRole?: Role,
): { allowed: boolean; code?: 'FORBIDDEN_ROLE' | 'ROLE_NOT_ALLOWED' } {
  if (actorRole === 'OWNER') return { allowed: true };
  if (actorRole !== 'ADMIN') return { allowed: false, code: 'FORBIDDEN_ROLE' };
  if (targetRole === 'OWNER') return { allowed: false, code: 'ROLE_NOT_ALLOWED' };
  if (nextRole === 'OWNER') return { allowed: false, code: 'ROLE_NOT_ALLOWED' };
  return { allowed: true };
}

export function canInviteWithRole(actorRole: Role, inviteRole: Role): boolean {
  if (inviteRole === 'OWNER') return actorRole === 'OWNER';
  return hasRole(actorRole, 'ADMIN');
}

export const ROLE_ORDER: readonly Role[] = Object.freeze(['OWNER', 'ADMIN', 'MEMBER', 'VIEWER']);
