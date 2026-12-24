import type {
  ActivityDto,
  AttachmentDto,
  BoardDto,
  CommentDto,
  LabelDto,
  MemberDto,
  MembershipDto,
  NotificationDto,
  SessionPayload,
  TaskDto,
  UserDto,
} from '@ttb/shared';

/** Deterministic fixtures shared by the component tests. All ids are valid UUIDs. */

export const USER_ID = '11111111-1111-4111-8111-111111111111';
export const OTHER_USER_ID = '22222222-2222-4222-8222-222222222222';
export const WORKSPACE_ID = '33333333-3333-4333-8333-333333333333';
export const OTHER_WORKSPACE_ID = '44444444-4444-4444-8444-444444444444';
export const PROJECT_ID = '55555555-5555-4555-8555-555555555555';
export const TASK_ID = '66666666-6666-4666-8666-666666666666';
export const SECOND_TASK_ID = '77777777-7777-4777-8777-777777777777';
export const LABEL_ID = '88888888-8888-4888-8888-888888888888';

export const userFixture: UserDto = {
  id: USER_ID,
  email: 'owner@example.com',
  displayName: 'Ada Lovelace',
  avatarColor: 'violet',
  timezone: 'UTC',
  createdAt: '2025-01-01T09:00:00.000Z',
  lastSeenAt: '2025-01-02T09:00:00.000Z',
  // FR-23 (P2): the fixture user is verified, so the verification banner never shows by default.
  emailVerifiedAt: '2025-01-01T09:00:00.000Z',
};

export const acmeMembership: MembershipDto = {
  workspaceId: WORKSPACE_ID,
  workspaceName: 'Acme',
  workspaceSlug: 'acme',
  role: 'OWNER',
  lastVisitedAt: '2025-01-02T09:00:00.000Z',
};

export const betaMembership: MembershipDto = {
  workspaceId: OTHER_WORKSPACE_ID,
  workspaceName: 'Beta',
  workspaceSlug: 'beta',
  role: 'VIEWER',
  lastVisitedAt: '2025-01-01T09:00:00.000Z',
};

export const sessionFixture: SessionPayload = {
  user: userFixture,
  memberships: [acmeMembership, betaMembership],
  lastWorkspaceId: WORKSPACE_ID,
};

export const membersFixture: MemberDto[] = [
  {
    userId: USER_ID,
    displayName: 'Ada Lovelace',
    email: 'owner@example.com',
    avatarColor: 'violet',
    role: 'OWNER',
    joinedAt: '2025-01-01T09:00:00.000Z',
  },
  {
    userId: OTHER_USER_ID,
    displayName: 'Linh Tran',
    email: 'linh@example.com',
    avatarColor: 'teal',
    role: 'MEMBER',
    joinedAt: '2025-01-01T10:00:00.000Z',
  },
];

export const labelsFixture: LabelDto[] = [
  { id: LABEL_ID, name: 'bug', color: 'red', usageCount: 2 },
  { id: '99999999-9999-4999-8999-999999999999', name: 'design', color: 'blue', usageCount: 1 },
];

export const taskFixture: TaskDto = {
  id: TASK_ID,
  key: 'GEN-12',
  projectId: PROJECT_ID,
  projectName: 'General',
  title: 'Fix login redirect',
  description: 'The redirect drops the query string.',
  status: 'IN_PROGRESS',
  rank: 'a0',
  priority: 'HIGH',
  dueDate: '2025-02-01',
  assignees: [{ id: OTHER_USER_ID, displayName: 'Linh Tran', avatarColor: 'teal' }],
  labels: [{ id: LABEL_ID, name: 'bug', color: 'red' }],
  commentCount: 2,
  createdAt: '2025-01-05T09:00:00.000Z',
  updatedAt: '2025-01-06T09:00:00.000Z',
  createdBy: { id: USER_ID, displayName: 'Ada Lovelace', avatarColor: 'violet' },
  updatedBy: { id: USER_ID, displayName: 'Ada Lovelace', avatarColor: 'violet' },
};

export const secondTaskFixture: TaskDto = {
  ...taskFixture,
  id: SECOND_TASK_ID,
  key: 'GEN-13',
  title: 'Write the release notes',
  status: 'TODO',
  rank: 'a1',
  priority: 'LOW',
  dueDate: null,
  labels: [],
  commentCount: 0,
};

export const boardFixture: BoardDto = {
  projectId: PROJECT_ID,
  projectName: 'General',
  columns: [
    {
      status: 'TODO',
      name: 'Todo',
      order: 0,
      count: 1,
      tasks: [secondTaskFixture],
      nextCursor: null,
      wipLimit: null,
    },
    {
      status: 'IN_PROGRESS',
      name: 'In Progress',
      order: 1,
      count: 1,
      tasks: [taskFixture],
      nextCursor: null,
      wipLimit: null,
    },
    {
      status: 'IN_REVIEW',
      name: 'In Review',
      order: 2,
      count: 0,
      tasks: [],
      nextCursor: null,
      wipLimit: null,
    },
    { status: 'DONE', name: 'Done', order: 3, count: 0, tasks: [], nextCursor: null, wipLimit: null },
  ],
};

export const commentsFixture: CommentDto[] = [
  {
    id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    body: 'Reproduced on staging.',
    author: { id: OTHER_USER_ID, displayName: 'Linh Tran', avatarColor: 'teal' },
    createdAt: '2025-01-06T10:00:00.000Z',
    editedAt: null,
    deletedAt: null,
    mentions: [],
  },
];

export const activityFixture: ActivityDto[] = [
  {
    id: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
    verb: 'comment.created',
    entityType: 'comment',
    actor: { id: USER_ID, displayName: 'Ada Lovelace', avatarColor: 'violet' },
    taskId: TASK_ID,
    taskKey: 'GEN-12',
    changes: null,
    summary: null,
    createdAt: '2025-01-06T11:00:00.000Z',
  },
  {
    id: 'dddddddd-dddd-4ddd-8ddd-dddddddddddd',
    verb: 'task.moved',
    entityType: 'task',
    actor: { id: OTHER_USER_ID, displayName: 'Linh Tran', avatarColor: 'teal' },
    taskId: TASK_ID,
    taskKey: 'GEN-12',
    changes: { status: { from: 'TODO', to: 'IN_PROGRESS' } },
    summary: null,
    createdAt: '2025-01-06T10:30:00.000Z',
  },
];

/** FR-24 — one row per notification type, newest first (the API's `createdAt DESC` order). */
export const notificationsFixture: NotificationDto[] = [
  {
    id: 'e1111111-1111-4111-8111-111111111111',
    type: 'MENTIONED',
    actor: { id: OTHER_USER_ID, displayName: 'Linh Tran', avatarColor: 'teal' },
    taskId: TASK_ID,
    taskKey: 'GEN-12',
    taskTitle: 'Fix login redirect',
    projectId: PROJECT_ID,
    projectName: 'General',
    commentId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    readAt: null,
    createdAt: '2025-01-06T12:00:00.000Z',
  },
  {
    id: 'e2222222-2222-4222-8222-222222222222',
    type: 'ASSIGNED',
    actor: { id: OTHER_USER_ID, displayName: 'Linh Tran', avatarColor: 'teal' },
    taskId: SECOND_TASK_ID,
    taskKey: 'GEN-13',
    taskTitle: 'Write the release notes',
    projectId: PROJECT_ID,
    projectName: 'General',
    commentId: null,
    readAt: '2025-01-05T12:00:00.000Z',
    createdAt: '2025-01-05T11:00:00.000Z',
  },
];

/** FR-27 — attachments of `TASK_ID`, newest first. */
export const attachmentsFixture: AttachmentDto[] = [
  {
    id: 'f1111111-1111-4111-8111-111111111111',
    taskId: TASK_ID,
    fileName: 'screenshot.png',
    mimeType: 'image/png',
    sizeBytes: 20_480,
    uploadedBy: { id: OTHER_USER_ID, displayName: 'Linh Tran', avatarColor: 'teal' },
    createdAt: '2025-01-06T12:30:00.000Z',
  },
];
