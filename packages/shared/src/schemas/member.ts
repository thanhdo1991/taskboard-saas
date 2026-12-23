import { z } from 'zod';
import { ROLES } from '../constants/enums';

export const updateMemberRoleSchema = z.object({
  role: z.enum(ROLES),
});
export type UpdateMemberRoleInput = z.infer<typeof updateMemberRoleSchema>;

/** Member list has no pagination in P0 — a workspace is a team, not a directory. */
export const memberListQuerySchema = z.object({}).optional();
export type MemberListQuery = z.infer<typeof memberListQuerySchema>;
