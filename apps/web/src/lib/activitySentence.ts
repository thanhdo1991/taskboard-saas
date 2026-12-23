import {
  formatDateOnly,
  isRole,
  isTaskPriority,
  isTaskStatus,
  type ActivityChange,
  type ActivityDto,
} from '@ttb/shared';
import type { TFunction } from 'i18next';

export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Unanchored variant so UUIDs embedded inside strings (summaries, names) are also caught. */
const UUID_SUBSTRING_RE = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;

export interface ActivityLookups {
  memberNames: ReadonlyMap<string, string>;
  labelNames: ReadonlyMap<string, string>;
}

const CLAUSE_FIELD_ORDER = [
  'status',
  'assigneeId',
  'priority',
  'dueDate',
  'labelIds',
  'title',
  'description',
] as const;

const MAX_CLAUSES = 3;
const MAX_LISTED_LABELS = 3;
const MAX_SUMMARY_LENGTH = 120;

const DATE_ONLY_RE = /^\d{4}-\d{2}-\d{2}$/;

function isDateOnly(value: unknown): value is string {
  return typeof value === 'string' && DATE_ONLY_RE.test(value);
}

function statusLabel(value: unknown, t: TFunction): string | null {
  return isTaskStatus(value) ? t(`common.status.${value}`) : null;
}

function priorityLabel(value: unknown, t: TFunction): string | null {
  if (!isTaskPriority(value)) return null;
  return value === 'NONE' ? t('common.none') : t(`common.priority.${value}`);
}

function buildClause(
  field: (typeof CLAUSE_FIELD_ORDER)[number],
  changes: Record<string, ActivityChange>,
  lookups: ActivityLookups,
  t: TFunction,
): string | null {
  const change = changes[field];
  if (!change || typeof change !== 'object') return null;

  switch (field) {
    case 'status': {
      const from = statusLabel(change.from, t);
      const to = statusLabel(change.to, t);
      return from && to
        ? t('component.activity.fields.statusChanged', { from, to })
        : t('component.activity.fields.statusGeneric');
    }
    case 'assigneeId': {
      const to = change.to;
      if (to === null) return t('component.activity.fields.assigneeCleared');
      if (typeof to === 'string') {
        const name = lookups.memberNames.get(to);
        if (name && name.trim().length > 0) {
          return t('component.activity.fields.assigneeSet', { name });
        }
      }
      return t('component.activity.fields.assigneeGeneric');
    }
    case 'priority': {
      const from = priorityLabel(change.from, t);
      const to = priorityLabel(change.to, t);
      return from && to
        ? t('component.activity.fields.priorityChanged', { from, to })
        : t('component.activity.fields.priorityGeneric');
    }
    case 'dueDate': {
      const from = change.from;
      const to = change.to;
      if (isDateOnly(to) && (from === null || from === undefined)) {
        return t('component.activity.fields.dueDateSet', { to: formatDateOnly(to) });
      }
      if (to === null && isDateOnly(from)) {
        return t('component.activity.fields.dueDateCleared');
      }
      if (isDateOnly(from) && isDateOnly(to)) {
        return t('component.activity.fields.dueDateChanged', {
          from: formatDateOnly(from),
          to: formatDateOnly(to),
        });
      }
      return t('component.activity.fields.dueDateGeneric');
    }
    case 'labelIds': {
      const to = change.to;
      if (!Array.isArray(to) || !to.every((id) => typeof id === 'string')) {
        return t('component.activity.fields.labelsGeneric');
      }
      if (to.length === 0) return t('component.activity.fields.labelsCleared');
      const names = (to as unknown[]).map((id) =>
        typeof id === 'string' ? lookups.labelNames.get(id) : undefined,
      );
      if (names.every((name): name is string => Boolean(name && name.trim().length > 0))) {
        const resolved = names.filter((name): name is string => Boolean(name));
        const shown = resolved.slice(0, MAX_LISTED_LABELS);
        const extra = resolved.length - shown.length;
        const joined = shown.join(t('component.activity.listSeparator'));
        const labels =
          extra > 0 ? `${joined} ${t('component.activity.moreLabels', { count: extra })}` : joined;
        return t('component.activity.fields.labelsSet', { labels });
      }
      return t('component.activity.fields.labelsGeneric');
    }
    case 'title':
      return t('component.activity.fields.titleChanged');
    case 'description':
      return t('component.activity.fields.descriptionChanged');
    default:
      return null;
  }
}

function joinClauses(clauses: string[], t: TFunction): string {
  if (clauses.length <= 1) return clauses[0] ?? '';
  if (clauses.length === 2) {
    return `${clauses[0]}${t('component.activity.joinAnd')}${clauses[1]}`;
  }
  return `${clauses[0]}${t('component.activity.joinComma')}${clauses[1]}${t('component.activity.joinAnd')}${clauses[2]}`;
}

/**
 * FR-26 — pure sentence formatter built from `verb` + `changes` + `summary` (never rendered
 * from `summary` for known verbs, never interpolates bodies, emails, UUID ids or `rank`).
 * All strings come from `en.json` via `t` (NFR-06); zero React imports.
 */
export function formatActivitySentence(
  entry: ActivityDto,
  t: TFunction,
  lookups: ActivityLookups,
): string {
  const actor = entry.actor?.displayName ?? t('component.activity.formerMember');
  const taskRef = entry.taskKey ?? t('component.activity.deletedTask');
  const changes = entry.changes ?? undefined;
  const verb: string = String(entry.verb);

  switch (verb) {
    case 'workspace.created':
      return t('component.activity.verbs.workspace.created', { actor });
    case 'workspace.updated':
      return t('component.activity.verbs.workspace.updated', { actor });
    case 'member.added':
      return t('component.activity.verbs.member.added', { actor });
    case 'member.role_changed': {
      const to = changes?.role?.to;
      if (isRole(to)) {
        return t('component.activity.verbs.member.role_changed', {
          actor,
          role: t(`common.role.${to}`),
        });
      }
      return t('component.activity.verbs.member.roleChangedGeneric', { actor });
    }
    case 'member.removed':
      return t('component.activity.verbs.member.removed', { actor });
    case 'invite.created':
      return t('component.activity.verbs.invite.created', { actor });
    case 'invite.revoked':
      return t('component.activity.verbs.invite.revoked', { actor });
    case 'invite.accepted':
      return t('component.activity.verbs.invite.accepted', { actor });
    case 'project.created': {
      const name = changes?.name?.to;
      if (
        typeof name === 'string' &&
        name.trim().length > 0 &&
        name.length <= 80 &&
        !UUID_SUBSTRING_RE.test(name)
      ) {
        return t('component.activity.verbs.project.createdWithName', { actor, name });
      }
      return t('component.activity.verbs.project.created', { actor });
    }
    case 'project.updated':
      return t('component.activity.verbs.project.updated', { actor });
    case 'project.archived':
      return t('component.activity.verbs.project.archived', { actor });
    case 'project.restored':
      return t('component.activity.verbs.project.restored', { actor });
    case 'task.created':
      return t('component.activity.verbs.task.created', { actor, task: taskRef });
    case 'task.updated': {
      const rawChanges = changes ?? {};
      const clauses: string[] = [];
      for (const field of CLAUSE_FIELD_ORDER) {
        if (!Object.prototype.hasOwnProperty.call(rawChanges, field)) continue;
        const clause = buildClause(field, rawChanges, lookups, t);
        if (clause) clauses.push(clause);
      }
      if (clauses.length === 0) {
        return t('component.activity.verbs.task.updatedGeneric', { actor, task: taskRef });
      }
      const shown = clauses.slice(0, MAX_CLAUSES);
      const remaining = clauses.length - shown.length;
      let details = joinClauses(shown, t);
      if (remaining > 0) {
        details += ` ${t('component.activity.moreFields', { count: remaining })}`;
      }
      return t('component.activity.verbs.task.updated', { actor, task: taskRef, details });
    }
    case 'task.moved': {
      const status = changes?.status;
      const from = status ? statusLabel(status.from, t) : null;
      const to = status ? statusLabel(status.to, t) : null;
      if (from && to) {
        return t('component.activity.verbs.task.moved', { actor, task: taskRef, from, to });
      }
      return t('component.activity.verbs.task.reordered', { actor, task: taskRef });
    }
    case 'task.deleted':
      return t('component.activity.verbs.task.deleted', { actor, task: taskRef });
    case 'task.restored':
      return t('component.activity.verbs.task.restored', { actor, task: taskRef });
    case 'comment.created':
      return t('component.activity.verbs.comment.created', { actor, task: taskRef });
    default: {
      const summary = entry.summary;
      if (
        typeof summary === 'string' &&
        summary.trim().length > 0 &&
        summary.length <= MAX_SUMMARY_LENGTH &&
        !UUID_SUBSTRING_RE.test(summary)
      ) {
        return summary;
      }
      return t('component.activity.fallback', { actor });
    }
  }
}
