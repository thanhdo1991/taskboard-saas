import type { MembershipDto } from '@ttb/shared';

/**
 * Route helpers shared by the guards, the not-found screen and the workspace switcher.
 * Kept out of `RouteGuards.tsx` so the guards can render `NotFoundScreen` without a cycle.
 */

/** Most recently visited first (FR-06). */
export function sortMembershipsByRecency(memberships: MembershipDto[]): MembershipDto[] {
  return [...memberships].sort((a, b) => {
    const left = a.lastVisitedAt ? Date.parse(a.lastVisitedAt) : 0;
    const right = b.lastVisitedAt ? Date.parse(b.lastVisitedAt) : 0;
    return right - left;
  });
}

/**
 * Where `/` lands: the last workspace's project list, else onboarding (§5.1).
 */
export function resolveHomePath(
  memberships: MembershipDto[],
  lastWorkspaceId: string | null,
): string {
  const preferred =
    memberships.find((membership) => membership.workspaceId === lastWorkspaceId) ??
    sortMembershipsByRecency(memberships)[0];
  return preferred ? `/w/${preferred.workspaceSlug}/projects` : '/onboarding/workspace';
}

/** US-02: `/signin?next=<encoded path>` so the intended destination survives the detour. */
export function buildSignInPath(next: string): string {
  if (!next || next === '/') return '/signin';
  return `/signin?next=${encodeURIComponent(next)}`;
}

/** Only same-origin, path-absolute targets are honoured after sign-in (no open redirect). */
export function safeNextPath(next: string | null | undefined): string | null {
  if (!next) return null;
  if (!next.startsWith('/') || next.startsWith('//')) return null;
  if (next.startsWith('/signin') || next.startsWith('/signup')) return null;
  return next;
}
