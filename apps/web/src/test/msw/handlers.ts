import { http, HttpResponse } from 'msw';
import type { CommentDto, CreateInviteInput, TaskDto, UpdateProfileInput } from '@ttb/shared';
import {
  OTHER_USER_ID,
  PROJECT_ID,
  TASK_ID,
  WORKSPACE_ID,
  boardFixture,
  commentsFixture,
  labelsFixture,
  membersFixture,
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
];

export const taskLookup = { TASK_ID };
