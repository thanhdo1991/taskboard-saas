import { z } from 'zod';
import {
  WORKSPACE_DESC_MAX,
  WORKSPACE_NAME_MAX,
  WORKSPACE_SLUG_REGEX,
} from '../constants/limits';

export const workspaceNameSchema = z
  .string()
  .trim()
  .min(1, 'Workspace name is required')
  .max(WORKSPACE_NAME_MAX, `Workspace name must be ${WORKSPACE_NAME_MAX} characters or fewer`);

export const workspaceDescriptionSchema = z
  .string()
  .trim()
  .max(WORKSPACE_DESC_MAX, `Description must be ${WORKSPACE_DESC_MAX} characters or fewer`);

export const workspaceSlugSchema = z
  .string()
  .regex(WORKSPACE_SLUG_REGEX, 'Use lowercase letters, numbers and dashes');

export const createWorkspaceSchema = z.object({
  name: workspaceNameSchema,
  description: workspaceDescriptionSchema.optional(),
});
export type CreateWorkspaceInput = z.infer<typeof createWorkspaceSchema>;

export const updateWorkspaceSchema = z
  .object({
    name: workspaceNameSchema.optional(),
    description: workspaceDescriptionSchema.nullable().optional(),
  })
  .refine((value) => Object.keys(value).length > 0, { message: 'Nothing to update' });
export type UpdateWorkspaceInput = z.infer<typeof updateWorkspaceSchema>;

/** Deleting a workspace requires typing its name (FR-03 danger zone). */
export const deleteWorkspaceSchema = z.object({
  confirmName: z.string().trim().min(1, 'Type the workspace name to confirm'),
});
export type DeleteWorkspaceInput = z.infer<typeof deleteWorkspaceSchema>;
