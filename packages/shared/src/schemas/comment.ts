import { z } from 'zod';
import { COMMENT_MAX } from '../constants/limits';

/** Non-empty after trimming, at most 5 000 characters (FR-16). */
export const commentBodySchema = z
  .string()
  .trim()
  .min(1, 'Write something before posting')
  .max(COMMENT_MAX, `Comments are limited to ${COMMENT_MAX} characters`);

export const createCommentSchema = z.object({
  body: commentBodySchema,
});
export type CreateCommentInput = z.infer<typeof createCommentSchema>;

export const updateCommentSchema = z.object({
  body: commentBodySchema,
});
export type UpdateCommentInput = z.infer<typeof updateCommentSchema>;

export const commentListQuerySchema = z.object({
  cursor: z.preprocess(
    (value) => (value === '' || value === null || value === undefined ? undefined : value),
    z.string().min(1).max(256).optional(),
  ),
  limit: z.preprocess(
    (value) => (value === '' || value === null || value === undefined ? undefined : value),
    z.coerce.number().int().min(1).max(100).optional(),
  ),
});
export type CommentListQuery = z.infer<typeof commentListQuerySchema>;
