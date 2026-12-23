import { describe, expect, it } from 'vitest';
import { ROLES } from '../constants/enums';
import {
  CAPABILITIES,
  ROLE_RANK,
  can,
  canInviteWithRole,
  canManageMember,
  hasRole,
  type Capability,
} from './permissions';

describe('role hierarchy', () => {
  it('ranks VIEWER < MEMBER < ADMIN < OWNER', () => {
    expect(ROLE_RANK.VIEWER).toBeLessThan(ROLE_RANK.MEMBER);
    expect(ROLE_RANK.MEMBER).toBeLessThan(ROLE_RANK.ADMIN);
    expect(ROLE_RANK.ADMIN).toBeLessThan(ROLE_RANK.OWNER);
  });

  it('hasRole treats the minimum as a floor', () => {
    expect(hasRole('OWNER', 'VIEWER')).toBe(true);
    expect(hasRole('ADMIN', 'MEMBER')).toBe(true);
    expect(hasRole('MEMBER', 'ADMIN')).toBe(false);
    expect(hasRole('VIEWER', 'MEMBER')).toBe(false);
    expect(hasRole('MEMBER', 'MEMBER')).toBe(true);
  });
});

/**
 * The FR-20 table, row by row, as `[capability, [owner, admin, member, viewer]]`.
 * | Capability                                        | Owner | Admin | Member | Viewer |
 */
describe('FR-20 capability matrix', () => {
  const matrix: Array<[Capability, [boolean, boolean, boolean, boolean]]> = [
    ['workspace:view', [true, true, true, true]],
    ['workspace:update', [true, false, false, false]],
    ['workspace:delete', [true, false, false, false]],
    ['workspace:transfer', [true, false, false, false]],
    ['member:list', [true, true, true, true]],
    ['member:invite', [true, true, false, false]],
    ['invite:revoke', [true, true, false, false]],
    ['member:role', [true, true, false, false]],
    ['member:remove', [true, true, false, false]],
    ['project:create', [true, true, true, false]],
    ['project:update', [true, true, false, false]],
    ['project:archive', [true, true, false, false]],
    ['project:restore', [true, true, false, false]],
    ['task:view', [true, true, true, true]],
    ['task:create', [true, true, true, false]],
    ['task:update', [true, true, true, false]],
    ['task:delete', [true, true, true, false]],
    ['task:move', [true, true, true, false]],
    ['task:restore', [true, true, false, false]],
    ['comment:create', [true, true, true, false]],
    ['label:manage', [true, true, false, false]],
    ['search:run', [true, true, true, true]],
  ];

  it('covers every declared capability exactly once', () => {
    expect(new Set(matrix.map((row) => row[0])).size).toBe(Object.keys(CAPABILITIES).length);
  });

  it.each(matrix)('%s matches the FR-20 column', (capability, allowed) => {
    const [owner, admin, member, viewer] = allowed;
    expect(can('OWNER', capability)).toBe(owner);
    expect(can('ADMIN', capability)).toBe(admin);
    expect(can('MEMBER', capability)).toBe(member);
    expect(can('VIEWER', capability)).toBe(viewer);
  });

  it('a Viewer can read but cannot mutate anything', () => {
    const reads: Capability[] = ['workspace:view', 'member:list', 'task:view', 'search:run'];
    const writes: Capability[] = [
      'workspace:update',
      'workspace:delete',
      'member:invite',
      'member:role',
      'member:remove',
      'project:create',
      'project:update',
      'task:create',
      'task:update',
      'task:delete',
      'task:move',
      'task:restore',
      'comment:create',
      'label:manage',
    ];
    for (const capability of reads) expect(can('VIEWER', capability)).toBe(true);
    for (const capability of writes) expect(can('VIEWER', capability)).toBe(false);
  });

  it('only an Owner may delete the workspace or transfer ownership', () => {
    for (const role of ROLES) {
      const expected = role === 'OWNER';
      expect(can(role, 'workspace:delete')).toBe(expected);
      expect(can(role, 'workspace:transfer')).toBe(expected);
    }
  });

  it('an unknown role has no capabilities', () => {
    expect(can(null, 'task:view')).toBe(false);
    expect(can(undefined, 'task:view')).toBe(false);
  });
});

describe('rules the hierarchy cannot express', () => {
  it('an Admin may not change an Owner', () => {
    expect(canManageMember('ADMIN', 'OWNER')).toEqual({ allowed: false, code: 'ROLE_NOT_ALLOWED' });
    expect(canManageMember('ADMIN', 'OWNER', 'MEMBER')).toEqual({
      allowed: false,
      code: 'ROLE_NOT_ALLOWED',
    });
  });

  it('an Admin may not promote anyone to Owner', () => {
    expect(canManageMember('ADMIN', 'MEMBER', 'OWNER')).toEqual({
      allowed: false,
      code: 'ROLE_NOT_ALLOWED',
    });
  });

  it('an Admin may manage Members and Viewers', () => {
    expect(canManageMember('ADMIN', 'MEMBER').allowed).toBe(true);
    expect(canManageMember('ADMIN', 'VIEWER', 'MEMBER').allowed).toBe(true);
  });

  it('a Member or Viewer may not manage members at all', () => {
    expect(canManageMember('MEMBER', 'VIEWER')).toEqual({ allowed: false, code: 'FORBIDDEN_ROLE' });
    expect(canManageMember('VIEWER', 'VIEWER')).toEqual({ allowed: false, code: 'FORBIDDEN_ROLE' });
  });

  it('an Owner may promote another member to Owner (ownership transfer)', () => {
    expect(canManageMember('OWNER', 'MEMBER', 'OWNER')).toEqual({ allowed: true });
    expect(canManageMember('OWNER', 'OWNER', 'MEMBER')).toEqual({ allowed: true });
  });

  it('only an Owner may invite with the Owner role', () => {
    expect(canInviteWithRole('OWNER', 'OWNER')).toBe(true);
    expect(canInviteWithRole('ADMIN', 'OWNER')).toBe(false);
    expect(canInviteWithRole('ADMIN', 'MEMBER')).toBe(true);
    expect(canInviteWithRole('MEMBER', 'VIEWER')).toBe(false);
  });
});
