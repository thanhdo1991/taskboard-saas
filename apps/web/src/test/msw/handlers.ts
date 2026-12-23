import { http, HttpResponse } from 'msw';
import type { CreateInviteInput, TaskDto } from '@ttb/shared';
import {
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
