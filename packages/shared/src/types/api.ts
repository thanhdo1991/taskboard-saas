import type { ErrorCode } from '../constants/errors';
import type {
  ActivityEntityType,
  ActivityVerb,
  InviteResolutionState,
  InviteState,
  NotificationType,
  PaletteColor,
  Role,
  TaskPriority,
  TaskStatus,
} from '../constants/enums';

/** UUID string. */
export type Id = string;
/** ISO-8601 UTC instant, e.g. `2025-01-15T10:00:00.000Z` (§4.1). */
export type IsoDate = string;
/** Date-only string, e.g. `2025-01-15` (§4.1). */
export type DateOnly = string;

// ---------------------------------------------------------------------------
// Envelopes
// ---------------------------------------------------------------------------

export interface ApiErrorPayload {
  code: ErrorCode;
  message: string;
  details?: unknown;
}

/** The only shape an error response ever has (§4.1, §10.11). */
export interface ApiErrorBody {
  error: ApiErrorPayload;
}

/** Client-side error value thrown by `apiFetch`. */
export interface ApiError {
  code: ErrorCode;
  message: string;
  details?: unknown;
  status: number;
}

export interface ApiSuccess<T> {
  data: T;
}

export interface PageInfo {
  nextCursor: string | null;
  limit: number;
}

export interface Paginated<T> {
  data: T[];
  page: PageInfo;
}

export interface ValidationIssue {
  path: string;
  message: string;
}

export interface ValidationDetails {
  issues: ValidationIssue[];
}

// ---------------------------------------------------------------------------
// Auth / users
// ---------------------------------------------------------------------------

export interface UserSummary {
  id: Id;
  displayName: string;
  avatarColor: PaletteColor;
}

export interface UserDto {
  id: Id;
  email: string;
  displayName: string;
  avatarColor: PaletteColor;
  timezone: string;
  createdAt: IsoDate;
  lastSeenAt: IsoDate | null;
  /** FR-23 — null ⇒ the verification banner shows. Never gates any action. */
  emailVerifiedAt: IsoDate | null;
}

export interface MembershipDto {
  workspaceId: Id;
  workspaceName: string;
  workspaceSlug: string;
  role: Role;
  lastVisitedAt: IsoDate | null;
}

export interface MembershipSummary {
  id: Id;
  workspaceId: Id;
  userId: Id;
  role: Role;
  joinedAt: IsoDate;
}

/** Payload of `GET /auth/me` and `POST /auth/signin`. */
export interface SessionPayload {
  user: UserDto;
  memberships: MembershipDto[];
  lastWorkspaceId: Id | null;
}

export interface SignUpResponse {
  user: UserDto;
}

export interface CsrfResponse {
  csrfToken: string;
}

// ---------------------------------------------------------------------------
// Workspaces / members / invites
// ---------------------------------------------------------------------------

export interface WorkspaceDto {
  id: Id;
  name: string;
  slug: string;
  description: string | null;
  createdAt: IsoDate;
  updatedAt: IsoDate;
}

export interface WorkspaceDetailDto {
  workspace: WorkspaceDto;
  role: Role;
  memberCount: number;
  projectCount: number;
}

export interface WorkspaceCreateResponse {
  workspace: WorkspaceDto;
  membership: MembershipSummary;
  project: ProjectDto;
}

export interface MemberDto {
  userId: Id;
  displayName: string;
  email: string;
  avatarColor: PaletteColor;
  role: Role;
  joinedAt: IsoDate;
}

export interface InviteDto {
  id: Id;
  email: string;
  role: Role;
  expiresAt: IsoDate;
  state: InviteState;
  createdAt: IsoDate;
  invitedBy: UserSummary | null;
}

export interface InvitePreviewDto {
  state: InviteResolutionState;
  workspaceName?: string;
  role?: Role;
  inviterName?: string;
  email?: string;
  expiresAt?: IsoDate;
}

export interface InviteCreateResponse {
  invite: InviteDto;
  inviteUrl: string;
}

export interface AcceptInviteResponse {
  workspace: WorkspaceDto;
  membership: MembershipSummary;
}

// ---------------------------------------------------------------------------
// Projects / tasks / labels / comments
// ---------------------------------------------------------------------------

export interface ProjectDto {
  id: Id;
  name: string;
  description: string | null;
  color: PaletteColor;
  keyPrefix: string;
  taskCount: number;
  doneCount: number;
  archivedAt: IsoDate | null;
  createdAt?: IsoDate;
}

export interface ColumnDescriptor {
  status: TaskStatus;
  name: string;
  order: number;
}

export interface ProjectDetailDto {
  project: ProjectDto;
  columns: ColumnDescriptor[];
}

export interface LabelDto {
  id: Id;
  name: string;
  color: PaletteColor;
  usageCount?: number;
}

export interface TaskLabelDto {
  id: Id;
  name: string;
  color: PaletteColor;
}

/**
 * `assignees` is an **array of 0..1** in P0 — P2's multi-assignee work widens it to 0..n
 * without a client change (§11, FR-39).
 */
export interface TaskDto {
  id: Id;
  key: string;
  projectId: Id;
  projectName: string;
  title: string;
  description: string;
  status: TaskStatus;
  rank: string;
  priority: TaskPriority;
  dueDate: DateOnly | null;
  assignees: UserSummary[];
  labels: TaskLabelDto[];
  commentCount: number;
  createdAt: IsoDate;
  updatedAt: IsoDate;
  createdBy: UserSummary | null;
  updatedBy: UserSummary | null;
}

export interface BoardColumnDto {
  status: TaskStatus;
  name: string;
  order: number;
  count: number;
  tasks: TaskDto[];
  nextCursor: string | null;
  /** FR-28 — null ⇒ no limit configured. Always the whole column, never per lane. */
  wipLimit: number | null;
}

export interface BoardDto {
  projectId: Id;
  projectName: string;
  columns: BoardColumnDto[];
}

export interface CommentDto {
  id: Id;
  /** Always `''` when `deletedAt !== null` (server-enforced redaction). */
  body: string;
  author: UserSummary;
  createdAt: IsoDate;
  editedAt: IsoDate | null;
  /** Soft-delete placeholder marker. */
  deletedAt: IsoDate | null;
  /** FR-25 — resolved mentions, ordered by first appearance; `[]` when deleted. */
  mentions: UserSummary[];
}

export interface CommentCreateResponse {
  comment: CommentDto;
  commentCount: number;
}

export interface CommentUpdateResponse {
  comment: CommentDto;
}

export interface CommentDeleteResponse {
  /** Redacted comment: `body === ''` and `deletedAt` set. */
  comment: CommentDto;
  /** Authoritative `tasks.comment_count` after the decrement. */
  commentCount: number;
}

export interface ActivityChange {
  from: unknown;
  to: unknown;
}

export interface ActivityDto {
  id: Id;
  verb: ActivityVerb;
  entityType: ActivityEntityType;
  /** Null means "Former member"; never includes email. */
  actor: UserSummary | null;
  /** Non-null only when the task row exists and is live (safe to open in S10 drawer). */
  taskId: Id | null;
  /** e.g. `"GEN-12"`; resolved from task lookup or `changes.key.to` fallback. */
  taskKey: string | null;
  changes: Record<string, ActivityChange> | null;
  /** Null on all P0 rows; fallback for unknown verbs only. */
  summary: string | null;
  createdAt: IsoDate;
}

export interface SearchResultDto {
  id: Id;
  key: string;
  title: string;
  projectId: Id;
  projectName: string;
  status: TaskStatus;
  assignees: UserSummary[];
  dueDate: DateOnly | null;
}

export interface TaskResponse {
  task: TaskDto;
}

export interface LabelResponse {
  label: LabelDto;
}

export interface ProjectResponse {
  project: ProjectDto;
}

export interface WorkspaceResponse {
  workspace: WorkspaceDto;
}

export interface MemberResponse {
  member: MemberDto;
}

export interface InviteResponse {
  invite: InviteDto;
}

/** Board filter shape shared by the API query string and the client URL state (§5.1). */
export type DueFilter = 'overdue' | 'today' | 'week' | 'none';

export interface BoardFilters {
  assigneeId?: Id;
  priority?: TaskPriority;
  labelIds?: Id[];
  due?: DueFilter;
}

// ---------------------------------------------------------------------------
// P2 DTOs (ARCHITECTURE-P2 §3.4)
// ---------------------------------------------------------------------------

// ---- FR-22 / FR-23 ----

export interface ForgotPasswordResponse {
  ok: true;
  /** Present ONLY when `exposeEmailLinks` is on (dev/E2E). Absent in production. */
  devResetUrl?: string;
}

export interface EmailVerifyResponse {
  verified: true;
  user: UserDto;
}

// ---- FR-24 ----

export interface NotificationDto {
  id: Id;
  type: NotificationType;
  /** null for DUE_SOON and for rows whose actor was hard-deleted. Never includes email. */
  actor: UserSummary | null;
  /** Non-null only when the task row exists AND `deletedAt IS NULL` (clickable). */
  taskId: Id | null;
  /** e.g. `"GEN-12"`. */
  taskKey: string | null;
  taskTitle: string | null;
  projectId: Id | null;
  projectName: string | null;
  commentId: Id | null;
  readAt: IsoDate | null;
  createdAt: IsoDate;
}

export interface UnreadCountDto {
  unreadCount: number;
}

// ---- FR-27 ----

export interface AttachmentDto {
  id: Id;
  taskId: Id;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  uploadedBy: UserSummary;
  createdAt: IsoDate;
}

export interface AttachmentUploadResponse {
  attachment: AttachmentDto;
  attachmentCount: number;
}

export interface AttachmentDeleteResponse {
  attachmentCount: number;
}

// ---- FR-28 ----

export type WipLimitsDto = Record<TaskStatus, number | null>;

// ---- FR-31 ----

/** `total` is present only for cross-column (list) queries — see D18. */
export interface TaskListPageInfo extends PageInfo {
  total?: number;
}

export interface TaskListPage {
  data: TaskDto[];
  page: TaskListPageInfo;
}
