import { z } from 'zod';
import { PALETTE } from '../constants/enums';
import { PROJECT_DESC_MAX, PROJECT_NAME_MAX } from '../constants/limits';

export const projectNameSchema = z
  .string()
  .trim()
  .min(1, 'Project name is required')
  .max(PROJECT_NAME_MAX, `Project name must be ${PROJECT_NAME_MAX} characters or fewer`);

export const projectDescriptionSchema = z
  .string()
  .trim()
  .max(PROJECT_DESC_MAX, `Description must be ${PROJECT_DESC_MAX} characters or fewer`);

export const projectColorSchema = z.enum(PALETTE);

export const createProjectSchema = z.object({
  name: projectNameSchema,
  description: projectDescriptionSchema.optional(),
  color: projectColorSchema.optional(),
});
export type CreateProjectInput = z.infer<typeof createProjectSchema>;

export const updateProjectSchema = z
  .object({
    name: projectNameSchema.optional(),
    description: projectDescriptionSchema.nullable().optional(),
    color: projectColorSchema.optional(),
  })
  .refine((value) => Object.keys(value).length > 0, { message: 'Nothing to update' });
export type UpdateProjectInput = z.infer<typeof updateProjectSchema>;

export const projectListQuerySchema = z.object({
  includeArchived: z
    .union([z.boolean(), z.enum(['true', 'false', '1', '0'])])
    .optional()
    .transform((value) => value === true || value === 'true' || value === '1'),
});
export type ProjectListQuery = z.infer<typeof projectListQuerySchema>;
