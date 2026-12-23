import { z } from 'zod';
import { ROLES } from '../constants/enums';
import { emailSchema } from './auth';

export const inviteRoleSchema = z.enum(ROLES);

export const createInviteSchema = z.object({
  email: emailSchema,
  role: inviteRoleSchema,
});
export type CreateInviteInput = z.infer<typeof createInviteSchema>;

/** `GET /workspaces/:id/invites?status=pending|all` */
export const inviteListQuerySchema = z.object({
  status: z.enum(['pending', 'all']).optional(),
});
export type InviteListQuery = z.infer<typeof inviteListQuerySchema>;

/** The accept endpoint takes no body; an empty object is accepted and ignored. */
export const acceptInviteSchema = z.object({}).strict().optional();
export type AcceptInviteInput = z.infer<typeof acceptInviteSchema>;
