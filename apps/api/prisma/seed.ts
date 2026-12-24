import {
  DEFAULT_AVATAR_COLOR,
  TASK_PRIORITIES,
  TASK_STATUSES,
  formatTaskKey,
  rankAfter,
  type TaskPriority,
  type TaskStatus,
} from '@ttb/shared';
import { PrismaClient, type Role } from '@prisma/client';
import { keyPrefixFrom, randomHex, sha256Hex } from '../src/lib/crypto';
import { hashPassword } from '../src/lib/password';

/**
 * Deterministic, idempotent-by-truncation dataset (§7.12).
 * Used by E2E, the NFR-02 measurement and manual QA.
 *
 * 6 users · 2 workspaces · 3 projects in Acme · 200 tasks · 8 labels · 40 comments · 2 invites
 */

const PASSWORD = 'Passw0rd!';

interface SeedUser {
  email: string;
  displayName: string;
  avatarColor: string;
  timezone: string;
}

const USERS: SeedUser[] = [
  { email: 'owner@example.com', displayName: 'Priya Owner', avatarColor: 'violet', timezone: 'UTC' },
  { email: 'admin@example.com', displayName: 'Alex Admin', avatarColor: 'blue', timezone: 'UTC' },
  { email: 'member@example.com', displayName: 'Linh Member', avatarColor: 'teal', timezone: 'Asia/Ho_Chi_Minh' },
  { email: 'viewer@example.com', displayName: 'Victor Viewer', avatarColor: 'slate', timezone: 'UTC' },
  { email: 'dev@example.com', displayName: 'Dev Nguyen', avatarColor: 'green', timezone: 'Asia/Ho_Chi_Minh' },
  { email: 'design@example.com', displayName: 'Mai Design', avatarColor: 'pink', timezone: 'UTC' },
];

const LABELS: Array<{ name: string; color: string }> = [
  { name: 'design', color: 'violet' },
  { name: 'backend', color: 'blue' },
  { name: 'frontend', color: 'teal' },
  { name: 'bug', color: 'red' },
  { name: 'urgent', color: 'amber' },
  { name: 'research', color: 'green' },
  { name: 'docs', color: 'slate' },
  { name: 'release', color: 'pink' },
];

const TITLE_PREFIXES = [
  'Fix',
  'Add',
  'Refactor',
  'Document',
  'Investigate',
  'Ship',
  'Polish',
  'Audit',
  'Design',
  'Optimise',
];

const TITLE_SUBJECTS = [
  'login redirect',
  'board column scroll',
  'invite email copy',
  'task drawer focus trap',
  'session expiry edge case',
  'label filter chips',
  'comment composer counter',
  'drag rollback toast',
  'keyboard move announcement',
  'search result ordering',
  'workspace switcher',
  'project archive state',
  'member role select',
  'due date chip colours',
  'rate limit headers',
  'audit log writer',
  'rank rebalance path',
  'seed script',
  'empty state copy',
  'load more cursor',
];

/** Tiny deterministic PRNG so the dataset is identical on every run. */
function makeRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 0xffffffff;
  };
}

async function truncateEverything(prisma: PrismaClient): Promise<void> {
  // P2 tables first — they reference the tables below.
  await prisma.notification.deleteMany();
  await prisma.commentMention.deleteMany();
  await prisma.taskAttachment.deleteMany();
  await prisma.projectWipLimit.deleteMany();
  await prisma.emailToken.deleteMany();
  await prisma.activityLog.deleteMany();
  await prisma.taskLabel.deleteMany();
  await prisma.comment.deleteMany();
  await prisma.task.deleteMany();
  await prisma.label.deleteMany();
  await prisma.invite.deleteMany();
  await prisma.membership.deleteMany();
  await prisma.project.deleteMany();
  await prisma.session.deleteMany();
  await prisma.workspace.deleteMany();
  await prisma.rateLimitCounter.deleteMany();
  await prisma.user.deleteMany();
}

async function main(): Promise<void> {
  const prisma = new PrismaClient();
  const random = makeRandom(20250115);

  try {
    await truncateEverything(prisma);

    const passwordHash = await hashPassword(PASSWORD);

    const users = new Map<string, { id: string }>();
    for (const seedUser of USERS) {
      const created = await prisma.user.create({
        data: {
          email: seedUser.email,
          passwordHash,
          displayName: seedUser.displayName,
          avatarColor: seedUser.avatarColor || DEFAULT_AVATAR_COLOR,
          timezone: seedUser.timezone,
          // D4: seeded accounts are trusted, so the verification banner never shows in QA/E2E.
          emailVerifiedAt: new Date(),
        },
        select: { id: true },
      });
      users.set(seedUser.email, created);
    }

    const owner = users.get('owner@example.com')!;
    const admin = users.get('admin@example.com')!;
    const member = users.get('member@example.com')!;
    const viewer = users.get('viewer@example.com')!;
    const dev = users.get('dev@example.com')!;
    const design = users.get('design@example.com')!;

    const acme = await prisma.workspace.create({
      data: {
        name: 'Acme',
        slug: 'acme',
        description: 'Acme product team',
        createdById: owner.id,
        updatedById: owner.id,
      },
    });

    const beta = await prisma.workspace.create({
      data: {
        name: 'Beta',
        slug: 'beta',
        description: 'Beta workspace',
        createdById: owner.id,
        updatedById: owner.id,
      },
    });

    const acmeMembers: Array<{ userId: string; role: Role; visited?: Date }> = [
      { userId: owner.id, role: 'OWNER', visited: new Date() },
      { userId: admin.id, role: 'ADMIN' },
      { userId: member.id, role: 'MEMBER', visited: new Date(Date.now() - 3600_000) },
      { userId: viewer.id, role: 'VIEWER' },
      { userId: dev.id, role: 'MEMBER' },
      { userId: design.id, role: 'MEMBER' },
    ];
    for (const entry of acmeMembers) {
      await prisma.membership.create({
        data: {
          workspaceId: acme.id,
          userId: entry.userId,
          role: entry.role,
          invitedById: owner.id,
          lastVisitedAt: entry.visited ?? null,
        },
      });
    }
    await prisma.membership.create({
      data: { workspaceId: beta.id, userId: owner.id, role: 'OWNER', lastVisitedAt: null },
    });
    await prisma.membership.create({
      data: { workspaceId: beta.id, userId: member.id, role: 'MEMBER', lastVisitedAt: null },
    });

    const labels = [];
    for (const label of LABELS) {
      labels.push(
        await prisma.label.create({
          data: {
            workspaceId: acme.id,
            name: label.name,
            color: label.color,
            createdById: admin.id,
            updatedById: admin.id,
          },
        }),
      );
    }

    const projectSpecs: Array<{ workspaceId: string; name: string; color: string; tasks: number }> = [
      { workspaceId: acme.id, name: 'General', color: 'blue', tasks: 90 },
      { workspaceId: acme.id, name: 'Website', color: 'teal', tasks: 60 },
      { workspaceId: acme.id, name: 'Mobile', color: 'violet', tasks: 50 },
    ];

    const assignees = [owner.id, admin.id, member.id, dev.id, design.id];
    const allTasks: Array<{ id: string; workspaceId: string; projectId: string }> = [];
    let created = 0;

    for (const spec of projectSpecs) {
      const prefix = keyPrefixFrom(spec.name);
      const project = await prisma.project.create({
        data: {
          workspaceId: spec.workspaceId,
          name: spec.name,
          color: spec.color,
          keyPrefix: prefix,
          taskCounter: spec.tasks,
          createdById: owner.id,
          updatedById: owner.id,
        },
      });

      // FR-28: WIP limits on the General project so QA and the NFR-02 re-measurement exercise
      // the chip (the seed puts ~22 tasks in IN_PROGRESS and ~21 in IN_REVIEW, so both render
      // "over"). TODO/DONE get no row — no limit means no chip.
      if (spec.name === 'General') {
        await prisma.projectWipLimit.createMany({
          data: [
            { projectId: project.id, status: 'IN_PROGRESS', limit: 5 },
            { projectId: project.id, status: 'IN_REVIEW', limit: 5 },
          ],
        });
      }

      // One rank chain per (project, status) — the board only ever compares within a column.
      const lastRank = new Map<TaskStatus, string | null>();

      for (let i = 0; i < spec.tasks; i += 1) {
        const status = TASK_STATUSES[Math.floor(random() * TASK_STATUSES.length)] as TaskStatus;
        const priority = TASK_PRIORITIES[
          Math.floor(random() * TASK_PRIORITIES.length)
        ] as TaskPriority;
        const title = `${TITLE_PREFIXES[Math.floor(random() * TITLE_PREFIXES.length)]} ${
          TITLE_SUBJECTS[Math.floor(random() * TITLE_SUBJECTS.length)]
        } #${i + 1}`;
        const rank = rankAfter(lastRank.get(status) ?? null);
        lastRank.set(status, rank);
        const keyNumber = i + 1;

        const task = await prisma.task.create({
          data: {
            workspaceId: spec.workspaceId,
            projectId: project.id,
            keyNumber,
            key: formatTaskKey(prefix, keyNumber),
            title,
            description: `Seeded task ${keyNumber} for ${spec.name}.`,
            status,
            rank,
            priority,
            assigneeId: random() > 0.3 ? assignees[Math.floor(random() * assignees.length)] : null,
            dueDate:
              random() > 0.6
                ? new Date(Date.now() + Math.floor(random() * 21 - 7) * 86400_000)
                : null,
            createdById: owner.id,
            updatedById: admin.id,
          },
          select: { id: true, workspaceId: true, projectId: true },
        });
        allTasks.push(task);
        created += 1;

        // Attach 0–2 labels.
        if (random() > 0.5) {
          const labelCount = random() > 0.7 ? 2 : 1;
          for (let l = 0; l < labelCount; l += 1) {
            const label = labels[Math.floor(random() * labels.length)]!;
            await prisma.taskLabel.upsert({
              where: { taskId_labelId: { taskId: task.id, labelId: label.id } },
              create: { taskId: task.id, labelId: label.id, createdById: admin.id },
              update: {},
            });
          }
        }
      }
    }

    // ~40 comments spread across the first 40 tasks.
    const commenters = [owner.id, admin.id, member.id, dev.id, design.id];
    for (let i = 0; i < 40 && i < allTasks.length; i += 1) {
      const task = allTasks[i]!;
      await prisma.comment.create({
        data: {
          taskId: task.id,
          workspaceId: task.workspaceId,
          authorId: commenters[i % commenters.length]!,
          body: `Seed comment ${i + 1} — looks good, let's keep it moving.`,
        },
      });
      await prisma.task.update({
        where: { id: task.id },
        data: { commentCount: { increment: 1 } },
      });
    }

    // 2 pending invites: one live, one already expired.
    await prisma.invite.create({
      data: {
        workspaceId: acme.id,
        email: 'newcomer@example.com',
        role: 'MEMBER',
        tokenHash: sha256Hex('seed-invite-live'),
        status: 'PENDING',
        expiresAt: new Date(Date.now() + 7 * 86400_000),
        invitedById: admin.id,
      },
    });
    await prisma.invite.create({
      data: {
        workspaceId: acme.id,
        email: 'expired@example.com',
        role: 'VIEWER',
        tokenHash: sha256Hex('seed-invite-expired'),
        status: 'PENDING',
        expiresAt: new Date(Date.now() - 86400_000),
        invitedById: admin.id,
      },
    });

    // Seed a small activity trail so the append-only table is never empty in QA.
    await prisma.activityLog.create({
      data: {
        workspaceId: acme.id,
        projectId: null,
        taskId: null,
        actorId: owner.id,
        verb: 'workspace.created',
        entityType: 'workspace',
        entityId: acme.id,
        changes: { name: { from: null, to: acme.name } },
      },
    });

    console.info(
      `[seed] users=${USERS.length} workspaces=2 projects=${projectSpecs.length} tasks=${created} labels=${labels.length} comments=40 invites=2 notifications=0 attachments=0 wipLimits=2`,
    );
  } finally {
    await prisma.$disconnect();
  }
}

void main().catch((error: unknown) => {
  console.error('[seed] failed', error);
  process.exit(1);
});

export { PASSWORD, randomHex as seedRandomHex };
