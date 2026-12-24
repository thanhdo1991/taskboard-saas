import { z } from 'zod';
import { SORT_DIRS, TASK_PRIORITIES, TASK_SORTS, TASK_STATUSES } from '../constants/enums';
import { BOARD_PAGE_MAX, DESC_MAX, TITLE_MAX } from '../constants/limits';

/** Schema fragments are reused by the optimistic inline editors (§5.7). */
export const titleSchema = z
  .string()
  .trim()
  .min(1, 'Title is required')
  .max(TITLE_MAX, `Title must be ${TITLE_MAX} characters or fewer`);

export const descriptionSchema = z
  .string()
  .max(DESC_MAX, `Description must be ${DESC_MAX} characters or fewer`);

export const dueDateSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Use the YYYY-MM-DD format');

/**
 * Wire schema for a task's label IDs. The ≤ 5 labels per task rule is NOT enforced here so
 * that an over-limit request reaches `labelService.replaceTaskLabels` inside the task mutation
 * transaction, which returns the spec'd 409 `LABEL_LIMIT_REACHED` (§3 / §4). The web form
 * enforces the same cap client-side for UX.
 */
export const labelIdsSchema = z
  .array(z.string().uuid('Invalid label id'))
  .transform((ids) => Array.from(new Set(ids)));

export const createTaskSchema = z.object({
  title: titleSchema,
  description: descriptionSchema.optional(),
  status: z.enum(TASK_STATUSES).optional(),
  priority: z.enum(TASK_PRIORITIES).optional(),
  assigneeId: z.string().uuid('Invalid assignee').nullable().optional(),
  dueDate: dueDateSchema.nullable().optional(),
  labelIds: labelIdsSchema.optional(),
});
export type CreateTaskInput = z.infer<typeof createTaskSchema>;

export const updateTaskSchema = z
  .object({
    title: titleSchema.optional(),
    description: descriptionSchema.optional(),
    status: z.enum(TASK_STATUSES).optional(),
    priority: z.enum(TASK_PRIORITIES).optional(),
    assigneeId: z.string().uuid('Invalid assignee').nullable().optional(),
    dueDate: dueDateSchema.nullable().optional(),
    labelIds: labelIdsSchema.optional(),
  })
  .refine((value) => Object.keys(value).length > 0, { message: 'Nothing to update' });
export type UpdateTaskInput = z.infer<typeof updateTaskSchema>;

/** The client never sends a rank — only the neighbours it dropped between (§3.4). */
export const moveTaskSchema = z.object({
  status: z.enum(TASK_STATUSES),
  beforeTaskId: z.string().uuid('Invalid neighbour').nullable().optional(),
  afterTaskId: z.string().uuid('Invalid neighbour').nullable().optional(),
});
export type MoveTaskInput = z.infer<typeof moveTaskSchema>;

const emptyToUndefined = (value: unknown): unknown =>
  value === '' || value === null || value === undefined ? undefined : value;

const csvToArray = (value: unknown): unknown => {
  if (value === '' || value === null || value === undefined) return undefined;
  if (Array.isArray(value)) return value;
  if (typeof value === 'string') {
    return value
      .split(',')
      .map((part) => part.trim())
      .filter((part) => part.length > 0);
  }
  return value;
};

export const dueFilterSchema = z.enum(['overdue', 'today', 'week', 'none']);
export type DueFilterValue = z.infer<typeof dueFilterSchema>;

export const boardFiltersSchema = z.object({
  assigneeId: z.preprocess(emptyToUndefined, z.string().uuid('Invalid assignee filter').optional()),
  priority: z.preprocess(emptyToUndefined, z.enum(TASK_PRIORITIES).optional()),
  labelIds: z.preprocess(csvToArray, z.array(z.string().uuid('Invalid label filter')).max(20).optional()),
  due: z.preprocess(emptyToUndefined, dueFilterSchema.optional()),
});
export type BoardFiltersInput = z.infer<typeof boardFiltersSchema>;

/**
 * FR-09 / FR-31: the column query. Extended **in place** for P2 — `status` is now optional so
 * the same endpoint serves the cross-column list view, `sort`/`dir` carry the list order and
 * the cursor ceiling is 512 for the base64 keyset payload (ARCHITECTURE-P2 §3.5).
 */
export const listColumnQuerySchema = boardFiltersSchema.extend({
  status: z.preprocess(emptyToUndefined, z.enum(TASK_STATUSES).optional()),
  sort: z.preprocess(emptyToUndefined, z.enum(TASK_SORTS).optional()),
  dir: z.preprocess(emptyToUndefined, z.enum(SORT_DIRS).optional()),
  cursor: z.preprocess(emptyToUndefined, z.string().min(1).max(512).optional()),
  limit: z.preprocess(
    emptyToUndefined,
    z.coerce.number().int().min(1).max(BOARD_PAGE_MAX).optional(),
  ),
});
export type ListColumnQuery = z.infer<typeof listColumnQuerySchema>;
