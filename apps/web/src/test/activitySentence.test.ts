import { describe, expect, it } from 'vitest';
import { ACTIVITY_VERBS, type ActivityDto } from '@ttb/shared';
import type { TFunction } from 'i18next';
import i18n from '@/i18n';
import {
  UUID_RE,
  formatActivitySentence,
  type ActivityLookups,
} from '@/lib/activitySentence';
import { formatInstantInTimezone } from '@/lib/datetime';

const t: TFunction = i18n.t.bind(i18n);

const MEMBER_ID = '11111111-1111-4111-8111-111111111111';
const UNKNOWN_UUID = '99999999-9999-4999-8999-999999999999';
const LABEL_1 = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const LABEL_2 = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const LABEL_3 = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const LABEL_4 = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';

const lookups: ActivityLookups = {
  memberNames: new Map([[MEMBER_ID, 'Marco Rossi']]),
  labelNames: new Map([
    [LABEL_1, 'Bug'],
    [LABEL_2, 'Design'],
    [LABEL_3, 'Backend'],
    [LABEL_4, 'Urgent'],
  ]),
};

function entry(partial: Partial<ActivityDto> = {}): ActivityDto {
  return {
    id: 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',
    verb: 'task.created',
    entityType: 'task',
    actor: { id: MEMBER_ID, displayName: 'Marco Rossi', avatarColor: 'blue' },
    taskId: MEMBER_ID,
    taskKey: 'GEN-12',
    changes: null,
    summary: null,
    createdAt: '2025-01-06T10:00:00.000Z',
    ...partial,
  };
}

const REALISTIC_CHANGES: Record<string, ActivityDto['changes']> = {
  'workspace.created': { name: { from: null, to: 'Acme' } },
  'workspace.updated': { description: { from: null, to: 'New description' } },
  'member.added': { userId: { from: null, to: UNKNOWN_UUID } },
  'member.role_changed': { role: { from: 'MEMBER', to: 'ADMIN' } },
  'member.removed': { userId: { from: UNKNOWN_UUID, to: null } },
  'invite.created': { email: { from: null, to: 'invitee@example.com' } },
  'invite.revoked': { email: { from: 'invitee@example.com', to: null } },
  'invite.accepted': { email: { from: 'invitee@example.com', to: null } },
  'project.created': { name: { from: null, to: 'Roadmap' }, keyPrefix: { from: null, to: 'GEN' } },
  'project.updated': { description: { from: 'old text', to: 'new text' } },
  'project.archived': null,
  'project.restored': null,
  'task.created': { title: { from: null, to: 'Fix login' }, key: { from: null, to: 'GEN-12' } },
  'task.updated': { priority: { from: 'LOW', to: 'HIGH' } },
  'task.moved': { status: { from: 'TODO', to: 'IN_PROGRESS' } },
  'task.deleted': { deletedAt: { from: null, to: '2025-01-06T10:00:00.000Z' } },
  'task.restored': { deletedAt: { from: '2025-01-06T10:00:00.000Z', to: null } },
  'comment.created': null,
};

describe('formatActivitySentence', () => {
  // P2 (FR-27) appended `attachment.added` / `attachment.removed`: 18 -> 20 verbs.
  // The two attachment sentences get their dedicated copy in PT2-33 (Batch 9); until then they
  // render the generic fallback, which still satisfies every safety assertion below.
  it('covers all 20 ACTIVITY_VERBS with grammatical copy and zero raw keys, UUIDs or secrets', () => {
    expect(ACTIVITY_VERBS).toHaveLength(20);
    for (const verb of ACTIVITY_VERBS) {
      const sentence = formatActivitySentence(
        entry({
          verb,
          changes: {
            ...(REALISTIC_CHANGES[verb] ?? {}),
            body: { from: null, to: 'TOP_SECRET_COMMENT_BODY' },
            password: { from: 'secretpw', to: 'newsecretpw' },
            token: { from: 'tok_secret', to: 'tok_secret2' },
            email: { from: null, to: 'secret-email@example.com' },
          },
        }),
        t,
        lookups,
      );
      expect(sentence, verb).toBeTruthy();
      expect(sentence, verb).not.toContain('component.activity.');
      expect(sentence, verb).not.toContain('common.');
      expect(sentence, verb).not.toMatch(UUID_RE);
      expect(sentence, verb).not.toContain(UNKNOWN_UUID);
      expect(sentence, verb).not.toContain('TOP_SECRET_COMMENT_BODY');
      expect(sentence, verb).not.toContain('secret');
      expect(sentence, verb).not.toContain('@example.com');
    }
  });

  it('formats task.moved status transitions vs rank-only reorders without rank values', () => {
    expect(
      formatActivitySentence(
        entry({
          verb: 'task.moved',
          actor: { id: MEMBER_ID, displayName: 'Linh', avatarColor: 'teal' },
          changes: { status: { from: 'IN_PROGRESS', to: 'IN_REVIEW' } },
        }),
        t,
        lookups,
      ),
    ).toBe('Linh moved GEN-12 from In Progress to In Review');

    const reordered = formatActivitySentence(
      entry({ verb: 'task.moved', changes: { rank: { from: 'a0', to: 'a0V' } } }),
      t,
      lookups,
    );
    expect(reordered).toBe('Marco Rossi reordered GEN-12');
    expect(reordered).not.toContain('a0V');

    // Invalid status enum falls back to reordered rather than interpolating raw values.
    expect(
      formatActivitySentence(
        entry({ verb: 'task.moved', changes: { status: { from: 'TODO', to: 'ARCHIVED' } } }),
        t,
        lookups,
      ),
    ).toBe('Marco Rossi reordered GEN-12');
  });

  it('joins task.updated clauses in fixed order with a cap of 3 and +N more fields suffix', () => {
    const one = formatActivitySentence(
      entry({ verb: 'task.updated', changes: { priority: { from: 'LOW', to: 'HIGH' } } }),
      t,
      lookups,
    );
    expect(one).toBe('Marco Rossi changed priority from Low to High on GEN-12');

    const priorityNone = formatActivitySentence(
      entry({ verb: 'task.updated', changes: { priority: { from: 'LOW', to: 'NONE' } } }),
      t,
      lookups,
    );
    expect(priorityNone).toBe('Marco Rossi changed priority from Low to None on GEN-12');

    const two = formatActivitySentence(
      entry({
        verb: 'task.updated',
        changes: {
          priority: { from: 'LOW', to: 'HIGH' },
          status: { from: 'TODO', to: 'DONE' },
        },
      }),
      t,
      lookups,
    );
    // Fixed order puts status before priority.
    expect(two).toBe(
      'Marco Rossi changed status from Todo to Done and changed priority from Low to High on GEN-12',
    );

    const four = formatActivitySentence(
      entry({
        verb: 'task.updated',
        changes: {
          description: { from: '', to: 'long secret body' },
          title: { from: 'a', to: 'b' },
          status: { from: 'TODO', to: 'DONE' },
          priority: { from: 'LOW', to: 'HIGH' },
        },
      }),
      t,
      lookups,
    );
    expect(four).toBe(
      'Marco Rossi changed status from Todo to Done, changed priority from Low to High and changed the title and 1 more field on GEN-12',
    );
    expect(four).not.toContain('description');
    expect(four).not.toContain('long secret body');

    const five = formatActivitySentence(
      entry({
        verb: 'task.updated',
        changes: {
          status: { from: 'TODO', to: 'DONE' },
          priority: { from: 'LOW', to: 'HIGH' },
          title: { from: 'a', to: 'b' },
          description: { from: 'a', to: 'b' },
          assigneeId: { from: null, to: MEMBER_ID },
        },
      }),
      t,
      lookups,
    );
    expect(five).toContain('and 2 more fields');

    expect(
      formatActivitySentence(entry({ verb: 'task.updated', changes: {} }), t, lookups),
    ).toBe('Marco Rossi updated GEN-12');
    expect(
      formatActivitySentence(
        entry({
          verb: 'task.updated',
          changes: { status: { from: 'BAD', to: 'TODO' } },
        }),
        t,
        lookups,
      ),
    ).toBe('Marco Rossi updated the status on GEN-12');
  });

  it('resolves assignee/label IDs safely and falls back to generic phrases without UUIDs', () => {
    const resolvedAssignee = formatActivitySentence(
      entry({ verb: 'task.updated', changes: { assigneeId: { from: null, to: MEMBER_ID } } }),
      t,
      lookups,
    );
    expect(resolvedAssignee).toBe('Marco Rossi assigned to Marco Rossi on GEN-12');

    const unassigned = formatActivitySentence(
      entry({ verb: 'task.updated', changes: { assigneeId: { from: MEMBER_ID, to: null } } }),
      t,
      lookups,
    );
    expect(unassigned).toBe('Marco Rossi unassigned on GEN-12');

    const unresolvedAssignee = formatActivitySentence(
      entry({ verb: 'task.updated', changes: { assigneeId: { from: null, to: UNKNOWN_UUID } } }),
      t,
      lookups,
    );
    expect(unresolvedAssignee).toBe('Marco Rossi changed the assignee on GEN-12');
    expect(unresolvedAssignee).not.toContain(UNKNOWN_UUID);

    const partialLabels = formatActivitySentence(
      entry({
        verb: 'task.updated',
        changes: { labelIds: { from: [], to: [LABEL_1, UNKNOWN_UUID] } },
      }),
      t,
      lookups,
    );
    expect(partialLabels).toBe('Marco Rossi updated the labels on GEN-12');
    expect(partialLabels).not.toContain(UNKNOWN_UUID);

    const clearedLabels = formatActivitySentence(
      entry({ verb: 'task.updated', changes: { labelIds: { from: [LABEL_1], to: [] } } }),
      t,
      lookups,
    );
    expect(clearedLabels).toBe('Marco Rossi cleared the labels on GEN-12');

    const manyLabels = formatActivitySentence(
      entry({
        verb: 'task.updated',
        changes: { labelIds: { from: [], to: [LABEL_1, LABEL_2, LABEL_3, LABEL_4] } },
      }),
      t,
      lookups,
    );
    expect(manyLabels).toBe(
      'Marco Rossi set labels to Bug, Design, Backend +1 more label on GEN-12',
    );
  });

  it('formats date-only due dates without timezone shifting and handles cleared/invalid values', () => {
    expect(
      formatActivitySentence(
        entry({ verb: 'task.updated', changes: { dueDate: { from: null, to: '2025-02-01' } } }),
        t,
        lookups,
      ),
    ).toBe('Marco Rossi set the due date to Feb 1, 2025 on GEN-12');

    expect(
      formatActivitySentence(
        entry({ verb: 'task.updated', changes: { dueDate: { from: '2025-02-01', to: null } } }),
        t,
        lookups,
      ),
    ).toBe('Marco Rossi cleared the due date on GEN-12');

    expect(
      formatActivitySentence(
        entry({
          verb: 'task.updated',
          changes: { dueDate: { from: '2025-02-01', to: '2025-03-10' } },
        }),
        t,
        lookups,
      ),
    ).toBe('Marco Rossi changed the due date from Feb 1, 2025 to Mar 10, 2025 on GEN-12');

    expect(
      formatActivitySentence(
        entry({ verb: 'task.updated', changes: { dueDate: { from: null, to: 'tomorrow!' } } }),
        t,
        lookups,
      ),
    ).toBe('Marco Rossi updated the due date on GEN-12');
  });

  it('handles deleted/former-member actor, missing taskKey and never renders comment bodies', () => {
    expect(
      formatActivitySentence(
        entry({ verb: 'comment.created', actor: null, changes: null }),
        t,
        lookups,
      ),
    ).toBe('Former member commented on GEN-12');

    const deletedRef = formatActivitySentence(
      entry({ verb: 'comment.created', taskKey: null, taskId: null, changes: null }),
      t,
      lookups,
    );
    expect(deletedRef).toBe('Marco Rossi commented on a deleted task');

    const strayBody = formatActivitySentence(
      entry({
        verb: 'comment.created',
        changes: { body: { from: null, to: 'stray body text' } },
        summary: 'summary with stray body text',
      }),
      t,
      lookups,
    );
    expect(strayBody).toBe('Marco Rossi commented on GEN-12');
  });

  it('handles member.role_changed and project.created safe variants', () => {
    expect(
      formatActivitySentence(
        entry({ verb: 'member.role_changed', changes: { role: { from: 'MEMBER', to: 'ADMIN' } } }),
        t,
        lookups,
      ),
    ).toBe("Marco Rossi changed a member's role to Admin");

    const badRole = formatActivitySentence(
      entry({
        verb: 'member.role_changed',
        changes: { role: { from: 'MEMBER', to: 'SUPER_ADMIN' } },
      }),
      t,
      lookups,
    );
    expect(badRole).toBe("Marco Rossi changed a member's role");

    expect(
      formatActivitySentence(
        entry({ verb: 'project.created', changes: { name: { from: null, to: 'Q1 Plan' } } }),
        t,
        lookups,
      ),
    ).toBe('Marco Rossi created project Q1 Plan');

    expect(
      formatActivitySentence(
        entry({ verb: 'project.created', changes: { name: { from: null, to: UNKNOWN_UUID } } }),
        t,
        lookups,
      ),
    ).toBe('Marco Rossi created the project');
  });

  it('uses clean summary for unknown verbs only when safe, else generic fallback', () => {
    const clean = formatActivitySentence(
      entry({ verb: 'unknown.future_verb' as ActivityDto['verb'], summary: 'Migrated legacy board' }),
      t,
      lookups,
    );
    expect(clean).toBe('Migrated legacy board');

    for (const badSummary of [null, `uuid ${UNKNOWN_UUID} leaked`, 'x'.repeat(121)]) {
      expect(
        formatActivitySentence(
          entry({ verb: 'unknown.future_verb' as ActivityDto['verb'], summary: badSummary }),
          t,
          lookups,
        ),
      ).toBe('Marco Rossi made a change');
    }
  });
});

describe('formatInstantInTimezone', () => {
  const iso = '2025-01-06T10:00:00.000Z';

  it('formats in the requested zone and falls back to UTC on an invalid zone', () => {
    const hcm = formatInstantInTimezone(iso, 'Asia/Ho_Chi_Minh');
    const utc = formatInstantInTimezone(iso, 'UTC');
    expect(hcm).toBe(
      new Intl.DateTimeFormat('en-US', {
        timeZone: 'Asia/Ho_Chi_Minh',
        dateStyle: 'medium',
        timeStyle: 'short',
      }).format(new Date(iso)),
    );
    expect(hcm).not.toBe(utc);
    expect(formatInstantInTimezone(iso, 'Mars/Phobos')).toBe(utc);
    expect(formatInstantInTimezone(iso, undefined)).toBe(utc);
    expect(formatInstantInTimezone('not-a-date', 'UTC')).toBe('');
  });
});
