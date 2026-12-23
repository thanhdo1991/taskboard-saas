import { z } from 'zod';
import { ACTIVITY_PAGE_DEFAULT, ACTIVITY_PAGE_MAX } from '../constants/limits';

const emptyToUndefined = (value: unknown): unknown =>
  value === '' || value === null || value === undefined ? undefined : value;

export const activityListQuerySchema = z.object({
  cursor: z.preprocess(emptyToUndefined, z.string().min(1).max(256).optional()),
  limit: z.preprocess(
    emptyToUndefined,
    z.coerce.number().int().min(1).max(ACTIVITY_PAGE_MAX).default(ACTIVITY_PAGE_DEFAULT),
  ),
});
export type ActivityListQuery = z.infer<typeof activityListQuerySchema>;
