/** Shared numeric limits. Imported by the API boundary, the zod schemas and the UI. */

export const TITLE_MAX = 140;
export const DESC_MAX = 20_000;
export const COMMENT_MAX = 5_000;
export const LABELS_PER_TASK = 5;
export const BOARD_PAGE = 50;
export const BOARD_PAGE_MAX = 100;
export const INVITE_TTL_DAYS = 7;
export const SEARCH_MIN = 2;
export const SEARCH_LIMIT_DEFAULT = 20;
export const SEARCH_LIMIT_MAX = 50;
export const ACTIVITY_PAGE_DEFAULT = 30;
export const ACTIVITY_PAGE_MAX = 50;
/** 15 s default board poll cadence; hard PRD ceiling is ≤ 30 000 ms. */
export const BOARD_POLL_INTERVAL_MS = 15_000;

export const WORKSPACE_NAME_MAX = 80;
export const WORKSPACE_DESC_MAX = 500;
export const PROJECT_NAME_MAX = 80;
export const PROJECT_DESC_MAX = 500;
export const LABEL_NAME_MAX = 30;
export const DISPLAY_NAME_MAX = 80;

export const PASSWORD_MIN = 8;
export const PASSWORD_MAX = 200;
export const EMAIL_MAX = 254;

export const KEY_PREFIX_MIN = 2;
export const KEY_PREFIX_MAX = 5;

export const DEFAULT_PROJECT_NAME = 'General';
export const DEFAULT_PROJECT_COLOR = 'blue';
export const DEFAULT_AVATAR_COLOR = 'slate';
export const DEFAULT_TIMEZONE = 'UTC';

/** §10.4 — e.g. `GEN-12`, `WEB-3`. */
export const TASK_KEY_REGEX = /^[A-Z][A-Z0-9]{1,4}-[1-9][0-9]*$/;
/** Slug shape produced by `slugify()`: lowercase, digits and dashes. */
export const WORKSPACE_SLUG_REGEX = /^[a-z0-9][a-z0-9-]{1,62}$/;

// ---------------------------------------------------------------------------
// P2 (FR-22 … FR-28) — ARCHITECTURE-P2 §3.1
// ---------------------------------------------------------------------------

// FR-22 / FR-23 — account recovery & verification
export const PASSWORD_RESET_TTL_MIN = 30;
export const EMAIL_VERIFICATION_TTL_H = 24;
export const RESET_ACCOUNT_LIMIT_PER_HOUR = 3; // per submitted email (known or unknown)
export const VERIFY_RESEND_PER_HOUR = 3; // per user

// FR-24 — notification centre
export const NOTIFICATION_PAGE_DEFAULT = 20;
export const NOTIFICATION_PAGE_MAX = 50;
export const NOTIFICATION_RETENTION_DAYS = 90;
export const NOTIFICATION_POLL_INTERVAL_MS = 30_000;
export const DUE_SOON_LOOKAHEAD_DAYS = 1;
export const DUE_SOON_MAX_PER_CALL = 50;

// FR-25 — mentions
export const MENTIONS_PER_COMMENT = 10;

// FR-27 — attachments
export const ATTACHMENT_MAX_BYTES = 10 * 1024 * 1024;
export const ATTACHMENTS_PER_TASK = 10;
export const ATTACHMENT_FILE_NAME_MAX = 255;

// FR-28 — WIP limits
export const WIP_LIMIT_MIN = 1;
export const WIP_LIMIT_MAX = 999;
