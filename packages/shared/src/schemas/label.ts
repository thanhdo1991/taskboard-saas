import { z } from 'zod';
import { PALETTE } from '../constants/enums';
import { LABEL_NAME_MAX } from '../constants/limits';

export const labelNameSchema = z
  .string()
  .trim()
  .min(1, 'Label name is required')
  .max(LABEL_NAME_MAX, `Label name must be ${LABEL_NAME_MAX} characters or fewer`);

export const labelColorSchema = z.enum(PALETTE);

export const createLabelSchema = z.object({
  name: labelNameSchema,
  color: labelColorSchema.default('slate'),
});
export type CreateLabelInput = z.infer<typeof createLabelSchema>;

export const updateLabelSchema = z
  .object({
    name: labelNameSchema.optional(),
    color: labelColorSchema.optional(),
  })
  .refine((value) => Object.keys(value).length > 0, { message: 'Nothing to update' });
export type UpdateLabelInput = z.infer<typeof updateLabelSchema>;

/** Re-exported so callers do not have to reach into `schemas/task` for the ≤ 5 rule. */
export { labelIdsSchema } from './task';
