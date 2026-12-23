import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { delay, http, HttpResponse } from 'msw';
import { Route, Routes, useLocation } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import type { ActivityDto, ProjectDetailDto } from '@ttb/shared';
import { ActivityFeed } from '@/components/activity/ActivityFeed';
import { TaskDrawer } from '@/components/task/TaskDrawer';
import { BoardScreen } from '@/screens/BoardScreen';
import {
  PROJECT_ID,
  TASK_ID,
  USER_ID,
  boardFixture,
} from './fixtures';
import { API } from './msw/handlers';
import { server } from './msw/server';
import { renderWithProviders } from './utils/renderWithProviders';
import { formatInstantInTimezone } from '@/lib/datetime';

const MARCO_ID = '12121212-1212-4121-8121-121212121212';
const KNOWN_LABEL_ID = 'abababab-abab-4bab-8bab-abababababab';
const UNKNOWN_LABEL_UUID = 'ffffffff-ffff-4fff-8fff-ffffffffffff';

function actEntry(partial: Partial<ActivityDto> & { id: string }): ActivityDto {
  return {
    verb: 'task.moved',
    entityType: 'task',
    actor: { id: USER_ID, displayName: 'Ada Lovelace', avatarColor: 'violet' },
    taskId: TASK_ID,
    taskKey: 'GEN-12',
    changes: { status: { from: 'TODO', to: 'IN_PROGRESS' } },
    summary: null,
    createdAt: '2025-01-06T10:00:00.000Z',
    ...partial,
  };
}

function mockMembersAndLabels(): void {
  server.use(
    http.get(`${API}/workspaces/:workspaceId/members`, () =>
      HttpResponse.json({
        data: [
          {
            userId: MARCO_ID,
            displayName: 'Marco Rossi',
            email: 'marco@example.com',
            avatarColor: 'blue',
            role: 'MEMBER',
            joinedAt: '2025-01-01T00:00:00.000Z',
          },
        ],
      }),
    ),
    http.get(`${API}/workspaces/:workspaceId/labels`, () =>
      HttpResponse.json({
        data: [{ id: KNOWN_LABEL_ID, name: 'Backend', color: 'teal', usageCount: 1 }],
      }),
    ),
  );
}

const ROUTER_OPTIONS = {
  initialEntries: [`/w/acme/projects/${PROJECT_ID}/board`],
  future: { v7_startTransition: true, v7_relativeSplatPath: true },
};

describe('ActivityFeed (FR-26)', () => {
  it('renders aria-busy skeleton rows while loading and never the empty message', async () => {
    server.use(
      http.get(`${API}/tasks/:taskId/activity`, async () => {
        await delay('infinite');
        return HttpResponse.json({});
      }),
    );
    const { container } = renderWithProviders(<ActivityFeed scope="task" id={TASK_ID} />);

    const busy = container.querySelector('[aria-busy="true"]');
    expect(busy).not.toBeNull();
    expect(screen.getByTestId('activity-loading')).toBeInTheDocument();
    expect(screen.queryByTestId('activity-empty')).not.toBeInTheDocument();
    expect(screen.queryByText('No activity yet')).not.toBeInTheDocument();
  });

  it('renders "No activity yet" on an empty 200 page', async () => {
    server.use(
      http.get(`${API}/tasks/:taskId/activity`, () =>
        HttpResponse.json({ data: [], page: { nextCursor: null, limit: 30 } }),
      ),
    );
    renderWithProviders(<ActivityFeed scope="task" id={TASK_ID} />);

    expect(await screen.findByTestId('activity-empty')).toHaveTextContent('No activity yet');
    expect(screen.queryByTestId('activity-loading')).not.toBeInTheDocument();
  });

  it('shows ErrorPanel on initial 500 and loads items after clicking Retry once 200 is restored', async () => {
    let fail = true;
    const row = actEntry({ id: 'a1000000-0000-4000-8000-000000000001', verb: 'task.created' });
    server.use(
      http.get(`${API}/tasks/:taskId/activity`, () => {
        if (fail) {
          return HttpResponse.json(
            { error: { code: 'INTERNAL_ERROR', message: 'boom' } },
            { status: 500 },
          );
        }
        return HttpResponse.json({ data: [row], page: { nextCursor: null, limit: 30 } });
      }),
    );
    renderWithProviders(<ActivityFeed scope="task" id={TASK_ID} />);

    const retry = await screen.findByRole(
      'button',
      { name: 'Try again' },
      { timeout: 4000 },
    );
    expect(screen.queryByTestId('activity-list')).not.toBeInTheDocument();

    fail = false;
    await userEvent.setup().click(retry);

    expect(await screen.findByText(/created GEN-12/, undefined, { timeout: 4000 })).toBeInTheDocument();
  });

  it('Load more appends page 2, toasts on page-2 500 keeping page-1 items, and retries cleanly', async () => {
    const user = userEvent.setup();
    let failPage2 = true;
    const page1 = [
      actEntry({ id: 'b1000000-0000-4000-8000-000000000001', taskKey: 'GEN-12' }),
      actEntry({ id: 'b1000000-0000-4000-8000-000000000002', taskKey: 'GEN-13' }),
    ];
    const page2 = [
      actEntry({ id: 'b2000000-0000-4000-8000-000000000001', taskKey: 'GEN-14' }),
      actEntry({ id: 'b2000000-0000-4000-8000-000000000002', taskKey: 'GEN-15' }),
    ];

    server.use(
      http.get(`${API}/projects/:projectId/activity`, ({ request }) => {
        const cursor = new URL(request.url).searchParams.get('cursor');
        if (!cursor) {
          return HttpResponse.json({ data: page1, page: { nextCursor: 'cursor-2', limit: 2 } });
        }
        if (failPage2) {
          return HttpResponse.json(
            { error: { code: 'INTERNAL_ERROR', message: 'page2 boom' } },
            { status: 500 },
          );
        }
        return HttpResponse.json({ data: page2, page: { nextCursor: null, limit: 2 } });
      }),
    );

    renderWithProviders(<ActivityFeed scope="project" id={PROJECT_ID} />);
    expect(await screen.findByText(/moved GEN-13 from Todo to In Progress/)).toBeInTheDocument();
    expect(screen.getAllByTestId('activity-item')).toHaveLength(2);

    await user.click(screen.getByTestId('activity-load-more'));

    expect(await screen.findByText('Something went wrong on our side.')).toBeInTheDocument();
    expect(screen.getAllByTestId('activity-item')).toHaveLength(2);
    expect(screen.getByText(/moved GEN-12 from Todo to In Progress/)).toBeInTheDocument();
    expect(screen.getByText(/moved GEN-13 from Todo to In Progress/)).toBeInTheDocument();
    await waitFor(() => expect(screen.getByTestId('activity-load-more')).not.toBeDisabled());

    failPage2 = false;
    await user.click(screen.getByTestId('activity-load-more'));
    await waitFor(() => expect(screen.getAllByTestId('activity-item')).toHaveLength(4));
    expect(screen.getByText(/moved GEN-14 from Todo to In Progress/)).toBeInTheDocument();
    expect(screen.getByText(/moved GEN-15 from Todo to In Progress/)).toBeInTheDocument();
  });

  it('resolves member/label names via lookups, never leaks unresolved UUIDs, and shows Former member', async () => {
    mockMembersAndLabels();
    const entries: ActivityDto[] = [
      actEntry({
        id: 'c1000000-0000-4000-8000-000000000001',
        verb: 'task.updated',
        actor: { id: MARCO_ID, displayName: 'Marco Rossi', avatarColor: 'blue' },
        changes: {
          assigneeId: { from: null, to: MARCO_ID },
          labelIds: { from: [], to: [KNOWN_LABEL_ID, UNKNOWN_LABEL_UUID] },
          body: { from: null, to: 'LEAKED_COMMENT_BODY_XYZ' },
        },
      }),
      actEntry({
        id: 'c1000000-0000-4000-8000-000000000002',
        verb: 'comment.created',
        actor: null,
        changes: { body: { from: null, to: 'LEAKED_COMMENT_BODY_XYZ' } },
      }),
    ];
    server.use(
      http.get(`${API}/tasks/:taskId/activity`, () =>
        HttpResponse.json({ data: entries, page: { nextCursor: null, limit: 30 } }),
      ),
    );

    renderWithProviders(<ActivityFeed scope="task" id={TASK_ID} />);

    expect(
      await screen.findByText(/assigned to Marco Rossi and updated the labels/),
    ).toBeInTheDocument();
    expect(screen.getByText('Former member commented on GEN-12')).toBeInTheDocument();
    expect(document.body.textContent).not.toContain(UNKNOWN_LABEL_UUID);
    expect(document.body.textContent).not.toContain('LEAKED_COMMENT_BODY_XYZ');
    expect(screen.getByText('FM')).toBeInTheDocument(); // Former member avatar initials

    const times = document.querySelectorAll('time');
    expect(times.length).toBe(2);
    expect(times[0]).toHaveAttribute('datetime', entries[0]!.createdAt);
    expect(times[0]!.getAttribute('title')).toBe(
      formatInstantInTimezone(entries[0]!.createdAt, 'UTC'),
    );
  });

  it('project scope with onOpenTask: live task row is clickable button, deleted/project rows are plain text', async () => {
    const user = userEvent.setup();
    const onOpenTask = vi.fn();
    const entries: ActivityDto[] = [
      actEntry({
        id: 'd1000000-0000-4000-8000-000000000001',
        verb: 'task.moved',
        taskId: TASK_ID,
        taskKey: 'GEN-12',
      }),
      actEntry({
        id: 'd1000000-0000-4000-8000-000000000002',
        verb: 'task.deleted',
        taskId: null,
        taskKey: 'GEN-44',
        changes: { deletedAt: { from: null, to: '2025-01-06T10:00:00.000Z' } },
      }),
      actEntry({
        id: 'd1000000-0000-4000-8000-000000000003',
        verb: 'comment.created',
        taskId: null,
        taskKey: null,
        changes: null,
      }),
      actEntry({
        id: 'd1000000-0000-4000-8000-000000000004',
        verb: 'project.updated',
        entityType: 'project',
        taskId: null,
        taskKey: null,
        changes: { name: { from: 'General', to: 'General 2' } },
      }),
    ];
    server.use(
      http.get(`${API}/projects/:projectId/activity`, () =>
        HttpResponse.json({ data: entries, page: { nextCursor: null, limit: 30 } }),
      ),
    );

    renderWithProviders(
      <ActivityFeed scope="project" id={PROJECT_ID} onOpenTask={onOpenTask} />,
    );

    const liveButton = await screen.findByRole('button', {
      name: /moved GEN-12 from Todo to In Progress/,
    });
    await user.click(liveButton);
    expect(onOpenTask).toHaveBeenCalledWith(TASK_ID);
    onOpenTask.mockClear();

    liveButton.focus();
    await user.keyboard('{Enter}');
    expect(onOpenTask).toHaveBeenCalledWith(TASK_ID);
    expect(onOpenTask).toHaveBeenCalledTimes(1);

    expect(screen.queryByRole('button', { name: /deleted GEN-44/ })).not.toBeInTheDocument();
    expect(screen.getByText(/deleted GEN-44/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /a deleted task/ })).not.toBeInTheDocument();
    expect(screen.getByText(/commented on a deleted task/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /updated the project details/ })).not.toBeInTheDocument();
  });

  it('lets a Viewer read both task and project scopes with 200 data and unique section headings', async () => {
    server.use(
      http.get(`${API}/tasks/:taskId/activity`, () =>
        HttpResponse.json(
          { data: [actEntry({ id: 'e1000000-0000-4000-8000-000000000001', taskKey: 'GEN-71' })], page: { nextCursor: null, limit: 30 } },
        ),
      ),
      http.get(`${API}/projects/:projectId/activity`, () =>
        HttpResponse.json(
          {
            data: [
              actEntry({
                id: 'e1000000-0000-4000-8000-000000000002',
                verb: 'project.archived',
                entityType: 'project',
                taskId: null,
                taskKey: null,
                changes: null,
              }),
            ],
            page: { nextCursor: null, limit: 30 },
          },
        ),
      ),
    );

    renderWithProviders(
      <div>
        <ActivityFeed scope="task" id={TASK_ID} />
        <ActivityFeed scope="project" id={PROJECT_ID} />
      </div>,
      { role: 'VIEWER' },
    );

    expect(await screen.findByText(/moved GEN-71 from Todo to In Progress/)).toBeInTheDocument();
    expect(screen.getByText(/archived the project/)).toBeInTheDocument();
    const headings = screen.getAllByRole('heading', { name: 'Activity' });
    expect(headings).toHaveLength(2);
    const sections = screen.getAllByRole('region', { name: 'Activity' });
    expect(sections).toHaveLength(2);
    expect(sections[0]!.getAttribute('aria-labelledby')).not.toBe(
      sections[1]!.getAttribute('aria-labelledby'),
    );
  });

  it('integrates into TaskDrawer below the comment thread with bounded task feed height (Viewer too)', async () => {
    server.use(
      http.get(`${API}/tasks/:taskId/activity`, () =>
        HttpResponse.json(
          {
            data: [
              actEntry({
                id: 'f1000000-0000-4000-8000-000000000001',
                verb: 'task.created',
                changes: null,
              }),
            ],
            page: { nextCursor: null, limit: 30 },
          },
        ),
      ),
    );

    renderWithProviders(
      <TaskDrawer taskId={TASK_ID} projectId={PROJECT_ID} onClose={() => {}} />,
      { role: 'VIEWER' },
    );

    expect(await screen.findByText('Reproduced on staging.')).toBeInTheDocument();
    expect(await screen.findByText(/created GEN-12/)).toBeInTheDocument();

    const commentsHeading = screen.getByRole('heading', { name: 'Comments' });
    const activityHeading = screen.getByRole('heading', { name: 'Activity' });
    expect(
      commentsHeading.compareDocumentPosition(activityHeading) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();

    const list = screen.getByTestId('activity-list');
    expect(list.parentElement?.className).toContain('max-h-72');
    expect(list).not.toHaveAttribute('aria-live');
  });

  it('BoardScreen Activity button opens panel Drawer (Viewer too) and row click closes panel before opening task', async () => {
    const user = userEvent.setup();
    const projectDetail: ProjectDetailDto = {
      project: {
        id: PROJECT_ID,
        name: 'General',
        description: null,
        color: 'blue',
        keyPrefix: 'GEN',
        taskCount: 12,
        doneCount: 3,
        archivedAt: null,
      },
      columns: boardFixture.columns.map((c) => ({ status: c.status, name: c.name, order: c.order })),
    };
    server.use(
      http.get(`${API}/projects/:projectId`, () => HttpResponse.json({ data: projectDetail })),
      http.get(`${API}/projects/:projectId/activity`, () =>
        HttpResponse.json(
          {
            data: [
              actEntry({ id: 'f2000000-0000-4000-8000-000000000001', taskId: TASK_ID, taskKey: 'GEN-12' }),
              actEntry({
                id: 'f2000000-0000-4000-8000-000000000002',
                verb: 'task.deleted',
                taskId: null,
                taskKey: 'GEN-44',
              }),
            ],
            page: { nextCursor: null, limit: 30 },
          },
        ),
      ),
    );

    function LocationProbe(): JSX.Element {
      const location = useLocation();
      return <div data-testid="location-search">{location.search}</div>;
    }

    renderWithProviders(
      <>
        <LocationProbe />
        <Routes>
          <Route path="/w/acme/projects/:projectId/board" element={<BoardScreen />} />
        </Routes>
      </>,
      { role: 'VIEWER', router: ROUTER_OPTIONS },
    );

    const activityButton = await screen.findByTestId('board-activity-button');
    expect(screen.queryByTestId('board-new-task')).not.toBeInTheDocument();
    await user.click(activityButton);

    const liveRow = await screen.findByRole('button', {
      name: /moved GEN-12 from Todo to In Progress/,
    });
    expect(screen.getByText(/deleted GEN-44/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /deleted GEN-44/ })).not.toBeInTheDocument();

    await user.click(liveRow);

    await waitFor(
      () => {
        expect(screen.getByTestId('location-search').textContent).toContain(`task=${TASK_ID}`);
      },
      { timeout: 3000 },
    );
    expect(await screen.findByTestId('task-drawer-close')).toBeInTheDocument();
    await waitFor(() =>
      expect(screen.queryByTestId('board-activity-close')).not.toBeInTheDocument(),
    );
  });
});
