import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient } from '@tanstack/react-query';
import { delay, http, HttpResponse } from 'msw';
import { describe, expect, it, vi } from 'vitest';
import type { BoardDto, CommentDto, Role } from '@ttb/shared';
import { TaskDrawer } from '@/components/task/TaskDrawer';
import { CommentThread } from '@/components/task/CommentThread';
import { ME_QUERY_KEY } from '@/contexts/AuthContext';
import { commentsQueryKey, mapCommentsInPages, patchTaskCommentCount } from '@/hooks/useComments';
import { taskQueryKey } from '@/hooks/useTask';
import { boardQueryKey } from '@/hooks/useBoard';
import { API } from './msw/handlers';
import { server } from './msw/server';
import {
  OTHER_USER_ID,
  PROJECT_ID,
  TASK_ID,
  USER_ID,
  boardFixture,
  sessionFixture,
  taskFixture,
  userFixture,
} from './fixtures';
import { renderWithProviders } from './utils/renderWithProviders';

const OWN_ID = '10000000-0000-4000-8000-000000000001';
const OTHER_ID = '20000000-0000-4000-8000-000000000002';
const EDITED_ID = '30000000-0000-4000-8000-000000000003';
const DELETED_ID = '40000000-0000-4000-8000-000000000004';

function makeComments(): CommentDto[] {
  return [
    {
      id: OWN_ID,
      body: 'My own comment',
      author: { id: USER_ID, displayName: userFixture.displayName, avatarColor: userFixture.avatarColor },
      createdAt: '2025-01-06T10:00:00.000Z',
      editedAt: null,
      deletedAt: null,
      mentions: [],
    },
    {
      id: OTHER_ID,
      body: 'Someone else comment',
      author: { id: OTHER_USER_ID, displayName: 'Linh Tran', avatarColor: 'teal' },
      createdAt: '2025-01-06T10:05:00.000Z',
      editedAt: null,
      deletedAt: null,
      mentions: [],
    },
    {
      id: EDITED_ID,
      body: 'Edited body',
      author: { id: OTHER_USER_ID, displayName: 'Linh Tran', avatarColor: 'teal' },
      createdAt: '2025-01-06T10:10:00.000Z',
      editedAt: '2025-01-06T10:20:00.000Z',
      deletedAt: null,
      mentions: [],
    },
    {
      id: DELETED_ID,
      body: 'Secret deleted text',
      author: { id: USER_ID, displayName: userFixture.displayName, avatarColor: userFixture.avatarColor },
      createdAt: '2025-01-06T10:15:00.000Z',
      editedAt: null,
      deletedAt: '2025-01-06T11:00:00.000Z',
      mentions: [],
    },
  ];
}

/** Installs stateful comment GET/PATCH/DELETE handlers so refetches mirror server state. */
function mockCommentServer(initial: CommentDto[]): {
  state: () => CommentDto[];
  setComment: (id: string, patch: Partial<CommentDto>) => void;
} {
  let current = initial.map((item) => ({ ...item }));
  server.use(
    http.get(`${API}/tasks/:taskId/comments`, () =>
      HttpResponse.json({ data: current, page: { nextCursor: null, limit: 50 } }),
    ),
    http.patch(`${API}/tasks/:taskId/comments/:commentId`, async ({ params, request }) => {
      const { body } = (await request.json()) as { body: string };
      const updated = current.map((item) =>
        item.id === params.commentId
          ? { ...item, body, editedAt: new Date().toISOString() }
          : item,
      );
      current = updated;
      return HttpResponse.json({ data: { comment: current.find((item) => item.id === params.commentId) } });
    }),
    http.delete(`${API}/tasks/:taskId/comments/:commentId`, ({ params }) => {
      const deletedAt = new Date().toISOString();
      current = current.map((item) =>
        item.id === params.commentId ? { ...item, body: '', deletedAt } : item,
      );
      const found = current.find((item) => item.id === params.commentId)!;
      return HttpResponse.json({ data: { comment: found, commentCount: 5 } });
    }),
  );
  return {
    state: () => current,
    setComment: (id, patch) => {
      current = current.map((item) => (item.id === id ? { ...item, ...patch } : item));
    },
  };
}

function findBoardTask(board: BoardDto | undefined, taskId: string): { commentCount: number } | undefined {
  for (const column of board?.columns ?? []) {
    const found = column.tasks.find((task) => task.id === taskId);
    if (found) return found;
  }
  return undefined;
}

describe('CommentThread (FR-33)', () => {
  it('1. shows a Viewer no "Comment actions" buttons and a muted placeholder without the body', async () => {
    mockCommentServer(makeComments());
    renderWithProviders(<CommentThread taskId={TASK_ID} canComment={false} />, { role: 'VIEWER' });

    expect(await screen.findByText('My own comment')).toBeInTheDocument();
    expect(screen.getByText('Someone else comment')).toBeInTheDocument();
    expect(screen.queryAllByRole('button', { name: 'Comment actions' })).toHaveLength(0);

    const deletedRow = screen.getByTestId('comment-deleted');
    const text = within(deletedRow).getByText('Comment deleted');
    expect(text).toHaveClass('italic');
    expect(text).toHaveClass('text-ink-subtle');
    expect(screen.queryByText('Secret deleted text')).not.toBeInTheDocument();
  });

  it('2. shows a Member actions on own non-deleted comment only', async () => {
    const user = userEvent.setup();
    mockCommentServer(makeComments());
    renderWithProviders(<CommentThread taskId={TASK_ID} canComment />, { role: 'MEMBER' });

    await screen.findByTestId(`comment-actions-${OWN_ID}`);
    expect(screen.queryByTestId(`comment-actions-${OTHER_ID}`)).not.toBeInTheDocument();
    expect(screen.queryByTestId(`comment-actions-${EDITED_ID}`)).not.toBeInTheDocument();
    expect(screen.queryByTestId(`comment-actions-${DELETED_ID}`)).not.toBeInTheDocument();

    await user.click(screen.getByTestId(`comment-actions-${OWN_ID}`));
    expect(await screen.findByRole('menuitem', { name: 'Edit' })).toBeInTheDocument();
    expect(screen.getByRole('menuitem', { name: 'Delete' })).toBeInTheDocument();
  });

  it.each(['OWNER', 'ADMIN'] as const)(
    '3. shows %s Delete (not Edit) on another author\'s comment and both on their own',
    async (role: Role) => {
      const user = userEvent.setup();
      mockCommentServer(makeComments());
      renderWithProviders(<CommentThread taskId={TASK_ID} canComment />, { role });

      await user.click(await screen.findByTestId(`comment-actions-${OTHER_ID}`));
      expect(await screen.findByRole('menuitem', { name: 'Delete' })).toBeInTheDocument();
      expect(screen.queryByRole('menuitem', { name: 'Edit' })).not.toBeInTheDocument();

      await user.keyboard('{Escape}');
      await waitFor(() => expect(screen.queryByRole('menu')).not.toBeInTheDocument());

      await user.click(screen.getByTestId(`comment-actions-${OWN_ID}`));
      expect(await screen.findByRole('menuitem', { name: 'Edit' })).toBeInTheDocument();
      expect(screen.getByRole('menuitem', { name: 'Delete' })).toBeInTheDocument();
    },
  );

  it('4. renders "(edited)" only when editedAt is non-null', async () => {
    mockCommentServer(makeComments());
    renderWithProviders(<CommentThread taskId={TASK_ID} canComment />, { role: 'MEMBER' });

    await screen.findByText('Edited body');
    expect(screen.getAllByTestId('comment-edited')).toHaveLength(1);
    expect(
      within(screen.getByText('Edited body').closest('li')!).getByTestId('comment-edited'),
    ).toHaveTextContent('(edited)');
    expect(
      within(screen.getByText('My own comment').closest('li')!).queryByTestId('comment-edited'),
    ).not.toBeInTheDocument();
    expect(
      within(screen.getByText('Someone else comment').closest('li')!).queryByTestId('comment-edited'),
    ).not.toBeInTheDocument();
  });

  it('5. Escape in inline edit closes editor, restores trigger focus and keeps the task drawer open', async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    mockCommentServer(makeComments());

    renderWithProviders(
      <TaskDrawer taskId={TASK_ID} projectId={PROJECT_ID} onClose={onClose} />,
      { role: 'MEMBER' },
    );

    const trigger = await screen.findByTestId(`comment-actions-${OWN_ID}`);
    trigger.focus();
    await user.keyboard('{Enter}');
    const editItem = await screen.findByRole('menuitem', { name: 'Edit' });
    editItem.focus();
    await user.keyboard('{Enter}');

    const input = await screen.findByTestId(`comment-edit-input-${OWN_ID}`);
    await user.clear(input);
    await user.type(input, 'Unsaved keyboard draft');
    await user.keyboard('{Escape}');

    await waitFor(() =>
      expect(screen.queryByTestId(`comment-edit-input-${OWN_ID}`)).not.toBeInTheDocument(),
    );
    expect(screen.getByText('My own comment')).toBeInTheDocument();
    expect(screen.queryByText('Unsaved keyboard draft')).not.toBeInTheDocument();
    await waitFor(() => expect(trigger).toHaveFocus());
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByTestId('task-drawer-close')).toBeInTheDocument();
  });

  it('5b. focuses the inline editor after Menu close so Esc cancels only the editor', async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    mockCommentServer(makeComments());

    renderWithProviders(
      <TaskDrawer taskId={TASK_ID} projectId={PROJECT_ID} onClose={onClose} />,
      { role: 'MEMBER' },
    );

    const trigger = await screen.findByTestId(`comment-actions-${OWN_ID}`);
    await user.click(trigger);
    await user.click(await screen.findByRole('menuitem', { name: 'Edit' }));

    const input = await screen.findByTestId(`comment-edit-input-${OWN_ID}`);
    // The Menu must not restore focus to its anchor; the editor textarea owns focus.
    await waitFor(() => expect(input).toHaveFocus());
    expect(document.activeElement).toBe(input);

    await user.keyboard('{Escape}');
    await waitFor(() =>
      expect(screen.queryByTestId(`comment-edit-input-${OWN_ID}`)).not.toBeInTheDocument(),
    );
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByTestId('task-drawer-close')).toBeInTheDocument();
    await waitFor(() => expect(trigger).toHaveFocus());
  });

  it('5c. restores trigger focus when the actions menu closes via Escape', async () => {
    const user = userEvent.setup();
    mockCommentServer(makeComments());
    renderWithProviders(<CommentThread taskId={TASK_ID} canComment />, { role: 'MEMBER' });

    const trigger = await screen.findByTestId(`comment-actions-${OWN_ID}`);
    await user.click(trigger);
    expect(await screen.findByRole('menuitem', { name: 'Edit' })).toBeInTheDocument();

    await user.keyboard('{Escape}');
    await waitFor(() =>
      expect(screen.queryByRole('menuitem', { name: 'Edit' })).not.toBeInTheDocument(),
    );
    await waitFor(() => expect(trigger).toHaveFocus());
  });

  it('6. blocks Save with inline error for whitespace-only and 5,001-character drafts', async () => {
    const user = userEvent.setup();
    mockCommentServer(makeComments());
    renderWithProviders(<CommentThread taskId={TASK_ID} canComment />, { role: 'MEMBER' });

    await user.click(await screen.findByTestId(`comment-actions-${OWN_ID}`));
    await user.click(await screen.findByRole('menuitem', { name: 'Edit' }));

    const input = await screen.findByTestId(`comment-edit-input-${OWN_ID}`);
    const saveButton = screen.getByTestId(`comment-save-${OWN_ID}`);
    expect(input).not.toHaveAttribute('maxlength');

    fireEvent.change(input, { target: { value: '   ' } });
    expect(saveButton).toBeDisabled();
    expect(screen.getByText(/between 1 and 5,000 characters/)).toBeInTheDocument();

    fireEvent.change(input, { target: { value: 'x'.repeat(5001) } });
    expect(saveButton).toBeDisabled();
    expect(screen.getByText(/between 1 and 5,000 characters/)).toBeInTheDocument();

    fireEvent.change(input, { target: { value: 'Valid length' } });
    expect(saveButton).toBeEnabled();
  });

  it('7. saves an edit optimistically and shows server body with "(edited)"', async () => {
    const user = userEvent.setup();
    const serverBody = 'Saved body from server';
    const patchSpy = vi.fn();
    const mock = mockCommentServer(makeComments());

    server.use(
      http.patch(`${API}/tasks/:taskId/comments/:commentId`, async ({ params, request }) => {
        const { body } = (await request.json()) as { body: string };
        patchSpy({ params, body });
        await delay(80);
        const editedAt = '2025-01-07T09:00:00.000Z';
        mock.setComment(String(params.commentId), { body, editedAt });
        const updated: CommentDto = {
          ...makeComments()[0]!,
          id: String(params.commentId),
          body,
          editedAt,
        };
        return HttpResponse.json({ data: { comment: updated } });
      }),
    );

    renderWithProviders(<CommentThread taskId={TASK_ID} canComment />, { role: 'MEMBER' });

    await user.click(await screen.findByTestId(`comment-actions-${OWN_ID}`));
    await user.click(await screen.findByRole('menuitem', { name: 'Edit' }));
    const input = await screen.findByTestId(`comment-edit-input-${OWN_ID}`);
    await user.clear(input);
    await user.type(input, `  ${serverBody}  `);

    await user.click(screen.getByTestId(`comment-save-${OWN_ID}`));

    await waitFor(() =>
      expect(screen.queryByTestId(`comment-edit-input-${OWN_ID}`)).not.toBeInTheDocument(),
    );
    expect(screen.getByText(serverBody)).toBeInTheDocument();
    expect(screen.queryByText('My own comment')).not.toBeInTheDocument();
    expect(patchSpy).toHaveBeenCalledTimes(1);
    expect(patchSpy).toHaveBeenCalledWith({
      params: { commentId: OWN_ID, taskId: TASK_ID },
      body: serverBody,
    });
    await waitFor(() =>
      expect(
        within(screen.getByText(serverBody).closest('li')!).getByTestId('comment-edited'),
      ).toBeInTheDocument(),
    );
  });

  it('8. rolls back cache on PATCH 500, keeps editor open with typed draft and shows toast', async () => {
    const user = userEvent.setup();
    mockCommentServer(makeComments());

    server.use(
      http.patch(`${API}/tasks/:taskId/comments/:commentId`, async () => {
        await delay(80);
        return HttpResponse.json(
          { error: { code: 'INTERNAL_ERROR', message: 'boom' } },
          { status: 500 },
        );
      }),
    );

    const { queryClient } = renderWithProviders(
      <CommentThread taskId={TASK_ID} canComment />,
      { role: 'MEMBER' },
    );

    await user.click(await screen.findByTestId(`comment-actions-${OWN_ID}`));
    await user.click(await screen.findByRole('menuitem', { name: 'Edit' }));
    const input = await screen.findByTestId(`comment-edit-input-${OWN_ID}`);
    await user.clear(input);
    await user.type(input, 'My typed replacement draft');
    await user.click(screen.getByTestId(`comment-save-${OWN_ID}`));

    expect(await screen.findByText('Something went wrong on our side.')).toBeInTheDocument();
    expect(await screen.findByText(/Couldn't save your edit/)).toBeInTheDocument();

    await waitFor(() => expect(input).toHaveValue('My typed replacement draft'));
    expect(input).toBeInTheDocument();

    const cached = queryClient.getQueryData<{
      pages: Array<{ data: CommentDto[] }>;
    }>(commentsQueryKey(TASK_ID));
    const cachedComment = cached?.pages.flatMap((p) => p.data).find((c) => c.id === OWN_ID);
    expect(cachedComment?.body).toBe('My own comment');

    // Cancelling after failure shows the original body, never the unsaved draft.
    await user.click(screen.getByTestId(`comment-cancel-${OWN_ID}`));
    expect(await screen.findByText('My own comment')).toBeInTheDocument();
    expect(screen.queryByText('My typed replacement draft')).not.toBeInTheDocument();
  });

  it('9. closes the editor on PATCH 404 and refetches the thread into a placeholder', async () => {
    const user = userEvent.setup();
    const mock = mockCommentServer(makeComments());

    server.use(
      http.patch(`${API}/tasks/:taskId/comments/:commentId`, ({ params }) => {
        mock.setComment(String(params.commentId), {
          body: '',
          deletedAt: '2025-01-07T12:00:00.000Z',
        });
        return HttpResponse.json(
          { error: { code: 'NOT_FOUND', message: 'Not found' } },
          { status: 404 },
        );
      }),
    );

    renderWithProviders(<CommentThread taskId={TASK_ID} canComment />, { role: 'MEMBER' });

    await user.click(await screen.findByTestId(`comment-actions-${OWN_ID}`));
    await user.click(await screen.findByRole('menuitem', { name: 'Edit' }));
    const input = await screen.findByTestId(`comment-edit-input-${OWN_ID}`);
    await user.type(input, 'concurrent edit');
    await user.click(screen.getByTestId(`comment-save-${OWN_ID}`));

    await waitFor(() =>
      expect(screen.queryByTestId(`comment-edit-input-${OWN_ID}`)).not.toBeInTheDocument(),
    );
    expect(await screen.findByText('Not found.')).toBeInTheDocument();
    await waitFor(() =>
      expect(screen.queryByTestId(`comment-actions-${OWN_ID}`)).not.toBeInTheDocument(),
    );
    expect(screen.getAllByTestId('comment-deleted')).toHaveLength(2);
    expect(screen.queryByText('concurrent edit')).not.toBeInTheDocument();
  });

  it('10. ConfirmDialog delete calls DELETE, replaces row with placeholder and syncs commentCount', async () => {
    const user = userEvent.setup();
    const deleteSpy = vi.fn();
    const mock = mockCommentServer(makeComments());

    server.use(
      http.delete(`${API}/tasks/:taskId/comments/:commentId`, ({ params }) => {
        deleteSpy(String(params.commentId));
        const deletedAt = '2025-01-08T12:00:00.000Z';
        mock.setComment(String(params.commentId), { body: '', deletedAt });
        const comment: CommentDto = {
          ...makeComments()[0]!,
          id: String(params.commentId),
          body: '',
          deletedAt,
        };
        return HttpResponse.json({ data: { comment, commentCount: 5 } });
      }),
    );

    const { queryClient } = renderWithProviders(
      <CommentThread taskId={TASK_ID} canComment />,
      { role: 'MEMBER' },
    );

    queryClient.setQueryData(boardQueryKey(PROJECT_ID, {}), boardFixture);
    queryClient.setQueryData(['board', PROJECT_ID, 'priority|HIGH'], boardFixture);
    queryClient.setQueryData(taskQueryKey(TASK_ID), { ...taskFixture, commentCount: 2 });

    await user.click(await screen.findByTestId(`comment-actions-${OWN_ID}`));
    await user.click(await screen.findByRole('menuitem', { name: 'Delete' }));

    expect(await screen.findByText('Delete this comment?')).toBeInTheDocument();
    expect(
      screen.getByText("A 'Comment deleted' placeholder will remain."),
    ).toBeInTheDocument();

    const dialog = screen.getByRole('dialog');
    await user.click(within(dialog).getByRole('button', { name: 'Delete' }));

    await waitFor(() => expect(deleteSpy).toHaveBeenCalledWith(OWN_ID));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());

    await waitFor(() => {
      const rows = screen.getAllByTestId('comment-deleted');
      expect(rows.length).toBe(2);
    });
    expect(screen.queryByTestId(`comment-actions-${OWN_ID}`)).not.toBeInTheDocument();
    expect(screen.queryByText('My own comment')).not.toBeInTheDocument();

    const boardA = queryClient.getQueryData<BoardDto>(boardQueryKey(PROJECT_ID, {}));
    const boardB = queryClient.getQueryData<BoardDto>(['board', PROJECT_ID, 'priority|HIGH']);
    expect(findBoardTask(boardA, TASK_ID)?.commentCount).toBe(5);
    expect(findBoardTask(boardB, TASK_ID)?.commentCount).toBe(5);
    expect(queryClient.getQueryData<{ commentCount: number }>(taskQueryKey(TASK_ID))?.commentCount).toBe(
      5,
    );
  });

  it('11. renders <time> with dateTime and absolute tooltip formatted in user.timezone', async () => {
    mockCommentServer(makeComments());
    const { queryClient } = renderWithProviders(
      <CommentThread taskId={TASK_ID} canComment={false} />,
      { role: 'VIEWER' },
    );

    await screen.findByTestId(`comment-time-${OWN_ID}`);

    act(() => {
      queryClient.setQueryData(ME_QUERY_KEY, {
        ...sessionFixture,
        user: { ...userFixture, timezone: 'Asia/Ho_Chi_Minh' },
      });
    });

    const timeEl = await screen.findByTestId(`comment-time-${OWN_ID}`);
    const iso = '2025-01-06T10:00:00.000Z';
    const expected = new Intl.DateTimeFormat('en-US', {
      timeZone: 'Asia/Ho_Chi_Minh',
      dateStyle: 'medium',
      timeStyle: 'short',
    }).format(new Date(iso));
    const utcFormatted = new Intl.DateTimeFormat('en-US', {
      timeZone: 'UTC',
      dateStyle: 'medium',
      timeStyle: 'short',
    }).format(new Date(iso));

    expect(timeEl.tagName).toBe('TIME');
    expect(timeEl).toHaveAttribute('dateTime', iso);
    expect(timeEl.getAttribute('title')).toBe(expected);
    expect(timeEl.getAttribute('title')).not.toBe(utcFormatted);
  });
});

describe('comment cache helpers', () => {
  it('mapCommentsInPages maps across all pages preserving pageParams and nextCursor', () => {
    const c1 = makeComments()[0]!;
    const c2 = makeComments()[1]!;
    const data = {
      pages: [
        { data: [c1], page: { nextCursor: 'cursor-2', limit: 1 } },
        { data: [c2], page: { nextCursor: null, limit: 1 } },
      ],
      pageParams: [undefined, 'cursor-2'],
    };
    const mapped = mapCommentsInPages(data, c2.id, (comment) => ({
      ...comment,
      body: 'changed on page 2',
    }));
    expect(mapped?.pages).toHaveLength(2);
    expect(mapped?.pageParams).toEqual([undefined, 'cursor-2']);
    expect(mapped?.pages[0]?.page.nextCursor).toBe('cursor-2');
    expect(mapped?.pages[1]?.data[0]?.body).toBe('changed on page 2');
    expect(mapped?.pages[0]?.data[0]).toBe(c1);
    expect(mapCommentsInPages(undefined, c2.id, (c) => c)).toBeUndefined();
  });

  it('patchTaskCommentCount updates task detail and all board variants via a QueryClient', () => {
    const qc = new QueryClient();
    qc.setQueryData(taskQueryKey(TASK_ID), { ...taskFixture, commentCount: 10 });
    qc.setQueryData(boardQueryKey(PROJECT_ID, {}), boardFixture);
    qc.setQueryData(['board', PROJECT_ID, 'IN_PROGRESS|'], boardFixture);

    patchTaskCommentCount(qc, TASK_ID, 3);

    expect(qc.getQueryData<{ commentCount: number }>(taskQueryKey(TASK_ID))?.commentCount).toBe(3);
    expect(findBoardTask(qc.getQueryData<BoardDto>(boardQueryKey(PROJECT_ID, {})), TASK_ID)?.commentCount).toBe(3);
    expect(findBoardTask(qc.getQueryData<BoardDto>(['board', PROJECT_ID, 'IN_PROGRESS|']), TASK_ID)?.commentCount).toBe(3);
  });
});
