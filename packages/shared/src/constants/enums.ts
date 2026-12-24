/**
 * Wire-format enums. Uppercase snake case in both the database and JSON — there is no
 * mapping layer (ARCHITECTURE §10.2). Arrays are frozen and their order is meaningful
 * (TASK_STATUSES *is* the column order on the board).
 */

export const TASK_STATUSES = Object.freeze([
  'TODO',
  'IN_PROGRESS',
  'IN_REVIEW',
  'DONE',
] as const);
export type TaskStatus = (typeof TASK_STATUSES)[number];

export const TASK_PRIORITIES = Object.freeze([
  'NONE',
  'LOW',
  'MEDIUM',
  'HIGH',
  'URGENT',
] as const);
export type TaskPriority = (typeof TASK_PRIORITIES)[number];

export const ROLES = Object.freeze(['OWNER', 'ADMIN', 'MEMBER', 'VIEWER'] as const);
export type Role = (typeof ROLES)[number];

export const INVITE_STATUSES = Object.freeze(['PENDING', 'ACCEPTED', 'REVOKED'] as const);
export type InviteStatus = (typeof INVITE_STATUSES)[number];

/** `EXPIRED` is derived at read time from `expires_at`; it is never stored (§3.2). */
export const INVITE_STATES = Object.freeze([
  'PENDING',
  'ACCEPTED',
  'REVOKED',
  'EXPIRED',
] as const);
export type InviteState = (typeof INVITE_STATES)[number];

/** Public invite preview states returned by `GET /invites/:token` (§4.2). */
export const INVITE_RESOLUTION_STATES = Object.freeze([
  'VALID',
  'EXPIRED',
  'USED',
  'REVOKED',
] as const);
export type InviteResolutionState = (typeof INVITE_RESOLUTION_STATES)[number];

/** Token names only — never hex — in the database and the API (§10.6). */
export const PALETTE = Object.freeze([
  'slate',
  'red',
  'amber',
  'green',
  'teal',
  'blue',
  'violet',
  'pink',
] as const);
export type PaletteColor = (typeof PALETTE)[number];

/** FR-22 / FR-23 — `email_tokens.purpose`. Kept as text + CHECK so it extends without a migration (D3). */
export const EMAIL_TOKEN_PURPOSES = Object.freeze([
  'PASSWORD_RESET',
  'EMAIL_VERIFICATION',
] as const);
export type EmailTokenPurpose = (typeof EMAIL_TOKEN_PURPOSES)[number];

/** FR-24 — `notifications.type`. Kept as text + CHECK (D3). */
export const NOTIFICATION_TYPES = Object.freeze([
  'ASSIGNED',
  'COMMENT_ON_MY_TASK',
  'MENTIONED',
  'DUE_SOON',
] as const);
export type NotificationType = (typeof NOTIFICATION_TYPES)[number];

/** FR-29: `?group=` values. Absent/unrecognised = no grouping. */
export const BOARD_GROUP_VALUES = Object.freeze(['assignee', 'priority'] as const);
export type BoardGroup = (typeof BOARD_GROUP_VALUES)[number];

/** FR-31: `?sort=` values. `board` is the default and means "column order, then rank". */
export const TASK_SORTS = Object.freeze(['board', 'due', 'priority', 'title', 'key'] as const);
export type TaskSort = (typeof TASK_SORTS)[number];

export const SORT_DIRS = Object.freeze(['asc', 'desc'] as const);
export type SortDir = (typeof SORT_DIRS)[number];

/** Fixed activity verb list (§7.6). Stored as text so P1 can add verbs without a migration. */
export const ACTIVITY_VERBS = Object.freeze([
  'workspace.created',
  'workspace.updated',
  'member.added',
  'member.role_changed',
  'member.removed',
  'invite.created',
  'invite.revoked',
  'invite.accepted',
  'project.created',
  'project.updated',
  'project.archived',
  'project.restored',
  'task.created',
  'task.updated',
  'task.moved',
  'task.deleted',
  'task.restored',
  'comment.created',
  // FR-27 — appended; the order of the list above is untouched.
  'attachment.added',
  'attachment.removed',
] as const);
export type ActivityVerb = (typeof ACTIVITY_VERBS)[number];

export const ACTIVITY_ENTITY_TYPES = Object.freeze([
  'task',
  'project',
  'membership',
  'invite',
  'workspace',
  'comment',
  // FR-27 — appended.
  'attachment',
] as const);
export type ActivityEntityType = (typeof ACTIVITY_ENTITY_TYPES)[number];

/** Human labels (English). UI copy lives in `i18n/en.json`; these are for logs, seeds and emails. */
export const TASK_STATUS_LABELS: Readonly<Record<TaskStatus, string>> = Object.freeze({
  TODO: 'Todo',
  IN_PROGRESS: 'In Progress',
  IN_REVIEW: 'In Review',
  DONE: 'Done',
});

export const TASK_PRIORITY_LABELS: Readonly<Record<TaskPriority, string>> = Object.freeze({
  NONE: 'None',
  LOW: 'Low',
  MEDIUM: 'Medium',
  HIGH: 'High',
  URGENT: 'Urgent',
});

export const ROLE_LABELS: Readonly<Record<Role, string>> = Object.freeze({
  OWNER: 'Owner',
  ADMIN: 'Admin',
  MEMBER: 'Member',
  VIEWER: 'Viewer',
});

export const PALETTE_LABELS: Readonly<Record<PaletteColor, string>> = Object.freeze({
  slate: 'Slate',
  red: 'Red',
  amber: 'Amber',
  green: 'Green',
  teal: 'Teal',
  blue: 'Blue',
  violet: 'Violet',
  pink: 'Pink',
});

export function isTaskStatus(value: unknown): value is TaskStatus {
  return typeof value === 'string' && (TASK_STATUSES as readonly string[]).includes(value);
}

export function isTaskPriority(value: unknown): value is TaskPriority {
  return typeof value === 'string' && (TASK_PRIORITIES as readonly string[]).includes(value);
}

export function isRole(value: unknown): value is Role {
  return typeof value === 'string' && (ROLES as readonly string[]).includes(value);
}

export function isPaletteColor(value: unknown): value is PaletteColor {
  return typeof value === 'string' && (PALETTE as readonly string[]).includes(value);
}
