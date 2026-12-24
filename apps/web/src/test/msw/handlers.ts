import { http, HttpResponse } from 'msw';
import type { CommentDto, CreateInviteInput, TaskDto, UpdateProfileInput } from '@ttb/shared';
import {
  OTHER_USER_ID,
  PROJECT_ID,
  TASK_ID,
  WORKSPACE_ID,
  attachmentsFixture,
  boardFixture,
  commentsFixture,
  labelsFixture,
  membersFixture,
  secondTaskFixture,
  sessionFixture,
  taskFixture,
  userFixture,
} from '../fixtures';

/**
 * Default MSW handlers. Every test starts from these and overrides what it needs with
 * `server.use(...)`; `setup.ts` resets them after each test.
 */

export const API = '/api/v1';

export const handlers = [
  http.get(`${API}/auth/me`, () => HttpResponse.json({ data: sessionFixture })),

  http.patch(`${API}/auth/me`, async ({ request }) => {
    const patch = (await request.json()) as Partial<UpdateProfileInput>;
    return HttpResponse.json({ data: { user: { ...userFixture, ...patch } } });
  }),

  http.get(`${API}/workspaces/:workspaceId/members`, () =>
    HttpResponse.json({ data: membersFixture }),
  ),

  http.get(`${API}/workspaces/:workspaceId/labels`, () => HttpResponse.json({ data: labelsFixture })),

  http.get(`${API}/workspaces/${WORKSPACE_ID}/projects`, () =>
    HttpResponse.json({
      data: [
        {
          id: PROJECT_ID,
          name: 'General',
          description: null,
          color: 'blue',
          keyPrefix: 'GEN',
          taskCount: 12,
          doneCount: 3,
          archivedAt: null,
        },
      ],
    }),
  ),

  http.get(`${API}/projects/:projectId/board`, () => HttpResponse.json({ data: boardFixture })),

  http.get(`${API}/tasks/:taskId`, () => HttpResponse.json({ data: { task: taskFixture } })),

  http.patch(`${API}/tasks/:taskId`, async ({ request }) => {
    const patch = (await request.json()) as Partial<TaskDto>;
    return HttpResponse.json({ data: { task: { ...taskFixture, ...patch } } });
  }),

  http.post(`${API}/tasks/:taskId/move`, async ({ request }) => {
    const body = (await request.json()) as { status: TaskDto['status'] };
    return HttpResponse.json({ data: { task: { ...taskFixture, status: body.status } } });
  }),

  http.get(`${API}/tasks/:taskId/comments`, () =>
    HttpResponse.json({
      data: commentsFixture,
      page: { nextCursor: null, limit: 50 },
    }),
  ),

  http.post(`${API}/tasks/:taskId/comments`, async ({ request }) => {
    const { body } = (await request.json()) as { body: string };
    const comment: CommentDto = {
      id: 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',
      body,
      author: {
        id: userFixture.id,
        displayName: userFixture.displayName,
        avatarColor: userFixture.avatarColor,
      },
      createdAt: new Date().toISOString(),
      editedAt: null,
      deletedAt: null,
      mentions: [],
    };
    return HttpResponse.json(
      { data: { comment, commentCount: taskFixture.commentCount + 1 } },
      { status: 201 },
    );
  }),

  http.patch(`${API}/tasks/:taskId/comments/:commentId`, async ({ request, params }) => {
    const { body } = (await request.json()) as { body: string };
    const base =
      commentsFixture.find((item) => item.id === params.commentId) ?? commentsFixture[0]!;
    return HttpResponse.json({
      data: {
        comment: { ...base, body, editedAt: new Date().toISOString(), deletedAt: null },
      },
    });
  }),

  http.delete(`${API}/tasks/:taskId/comments/:commentId`, ({ params }) => {
    const base: CommentDto = commentsFixture.find((item) => item.id === params.commentId) ?? {
      id: String(params.commentId),
      body: '',
      author: { id: OTHER_USER_ID, displayName: 'Linh Tran', avatarColor: 'teal' },
      createdAt: '2025-01-06T10:00:00.000Z',
      editedAt: null,
      deletedAt: null,
      mentions: [],
    };
    return HttpResponse.json({
      data: {
        comment: { ...base, body: '', deletedAt: new Date().toISOString() },
        commentCount: Math.max(0, taskFixture.commentCount - 1),
      },
    });
  }),

  http.get(`${API}/tasks/:taskId/activity`, () =>
    HttpResponse.json({ data: [], page: { nextCursor: null, limit: 30 } }),
  ),

  http.get(`${API}/projects/:projectId/activity`, () =>
    HttpResponse.json({ data: [], page: { nextCursor: null, limit: 30 } }),
  ),

  http.post(`${API}/workspaces/:workspaceId/invites`, async ({ request }) => {
    const body = (await request.json()) as CreateInviteInput;
    return HttpResponse.json(
      {
        data: {
          invite: {
            id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
            email: body.email,
            role: body.role,
            expiresAt: '2025-01-13T09:00:00.000Z',
            state: 'PENDING',
            createdAt: '2025-01-06T09:00:00.000Z',
            invitedBy: {
              id: userFixture.id,
              displayName: userFixture.displayName,
              avatarColor: userFixture.avatarColor,
            },
          },
          inviteUrl: `http://localhost/invites/${'a'.repeat(64)}`,
        },
      },
      { status: 201 },
    );
  }),

  // --- FR-22 / FR-23 (account) ---

  http.post(`${API}/auth/password/forgot`, () =>
    HttpResponse.json({ data: { ok: true } }, { status: 202 }),
  ),

  http.post(`${API}/auth/password/reset`, () => HttpResponse.json({ data: { ok: true } })),

  http.post(`${API}/auth/email/verify`, () =>
    HttpResponse.json({
      data: {
        verified: true,
        user: { ...userFixture, emailVerifiedAt: '2025-01-07T09:00:00.000Z' },
      },
    }),
  ),

  http.post(`${API}/auth/email/resend`, () =>
    HttpResponse.json({ data: { ok: true } }, { status: 202 }),
  ),

  // --- FR-24 (notifications) ---

  http.get(`${API}/workspaces/:workspaceId/notifications/unread-count`, () =>
    HttpResponse.json({ data: { unreadCount: 0 } }),
  ),

  http.get(`${API}/workspaces/:workspaceId/notifications`, () =>
    HttpResponse.json({ data: [], page: { nextCursor: null, limit: 20 } }),
  ),

  http.patch(`${API}/workspaces/:workspaceId/notifications/:notificationId/read`, () =>
    HttpResponse.json(null, { status: 204 }),
  ),

  http.post(`${API}/workspaces/:workspaceId/notifications/read-all`, () =>
    HttpResponse.json(null, { status: 204 }),
  ),

  // --- FR-28 (WIP limits) ---

  http.get(`${API}/projects/:projectId/wip-limits`, () =>
    HttpResponse.json({ data: { TODO: null, IN_PROGRESS: null, IN_REVIEW: null, DONE: null } }),
  ),

  http.put(`${API}/projects/:projectId/wip-limits`, async ({ request }) => {
    const body = (await request.json()) as Partial<Record<string, number | null>>;
    return HttpResponse.json({
      data: { TODO: null, IN_PROGRESS: null, IN_REVIEW: null, DONE: null, ...body },
    });
  }),

  // --- FR-27 (attachments) ---

  http.get(`${API}/tasks/:taskId/attachments`, () =>
    HttpResponse.json({ data: attachmentsFixture }),
  ),

  http.post(`${API}/tasks/:taskId/attachments`, () =>
    HttpResponse.json(
      { data: { attachment: attachmentsFixture[0], attachmentCount: attachmentsFixture.length } },
      { status: 201 },
    ),
  ),

  http.delete(`${API}/attachments/:attachmentId`, () =>
    HttpResponse.json({ data: { attachmentCount: 0 } }),
  ),

  http.get(
    `${API}/attachments/:attachmentId/download`,
    () =>
      new HttpResponse(new Uint8Array([0x89, 0x50, 0x4e, 0x47]), {
        headers: {
          'Content-Type': 'image/png',
          'Content-Disposition': 'inline',
        },
      }),
  ),

  // --- FR-31 (cross-column task list page) ---

  http.get(`${API}/projects/:projectId/tasks`, () =>
    HttpResponse.json({
      data: [taskFixture, secondTaskFixture],
      page: { nextCursor: null, limit: 50, total: 2 },
    }),
  ),
];

export const taskLookup = { TASK_ID };
