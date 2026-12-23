import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { delay, http, HttpResponse } from 'msw';
import { describe, expect, it, vi } from 'vitest';
import type { TaskDto } from '@ttb/shared';
import { TaskDrawer } from '@/components/task/TaskDrawer';
import { API } from './msw/handlers';
import { server } from './msw/server';
import { PROJECT_ID, TASK_ID, taskFixture } from './fixtures';
import { renderWithProviders } from './utils/renderWithProviders';

/**
 * T-40 — inline edit issues exactly one PATCH, an optimistic edit whose PATCH returns 500
 * reverts and toasts, and a Viewer gets a read-only drawer.
 */
describe('TaskDrawer', () => {
  it('saves an inline title edit with exactly one PATCH and shows Saved', async () => {
    const user = userEvent.setup();
    let current: TaskDto = { ...taskFixture };
    const patchSpy = vi.fn();

    server.use(
      http.get(`${API}/tasks/:taskId`, () => HttpResponse.json({ data: { task: current } })),
      http.patch(`${API}/tasks/:taskId`, async ({ request }) => {
        patchSpy();
        const body = (await request.json()) as Partial<TaskDto>;
        current = { ...current, ...body };
        return HttpResponse.json({ data: { task: current } });
      }),
    );

    renderWithProviders(<TaskDrawer taskId={TASK_ID} projectId={PROJECT_ID} onClose={vi.fn()} />);
    const title = await screen.findByTestId('task-title-field');
    expect(title).toHaveValue('Fix login redirect');

    await user.clear(title);
    await user.type(title, 'Fix login redirect v2{Enter}');

    await waitFor(() => expect(patchSpy).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(title).toHaveValue('Fix login redirect v2'));
    expect(await screen.findByText('Saved')).toBeInTheDocument();
  });

  it('optimistically applies an inline edit, then reverts the field and toasts on a 500', async () => {
    const user = userEvent.setup();
    const patchSpy = vi.fn();

    server.use(
      http.patch(`${API}/tasks/:taskId`, async () => {
        patchSpy();
        await delay(120);
        return HttpResponse.json(
          { error: { code: 'INTERNAL_ERROR', message: 'boom' } },
          { status: 500 },
        );
      }),
    );

    renderWithProviders(<TaskDrawer taskId={TASK_ID} projectId={PROJECT_ID} onClose={vi.fn()} />);
    const title = await screen.findByTestId('task-title-field');

    await user.clear(title);
    await user.type(title, 'Optimistic title{Enter}');

    // While the PATCH is in flight, the optimistic cache value is visible.
    await waitFor(() => expect(title).toHaveValue('Optimistic title'));

    // When the server rejects, InlineTextField reverts the draft and shows "Not saved",
    // while useTaskMutations toasts the translated error message.
    expect(await screen.findByText('Not saved')).toBeInTheDocument();
    expect(await screen.findByText('Something went wrong on our side.')).toBeInTheDocument();
    await waitFor(() => expect(title).toHaveValue('Fix login redirect'));
    expect(patchSpy).toHaveBeenCalledTimes(1);
  });

  it('renders a read-only drawer for a Viewer with all edit controls disabled', async () => {
    renderWithProviders(
      <TaskDrawer taskId={TASK_ID} projectId={PROJECT_ID} onClose={vi.fn()} />,
      { role: 'VIEWER' },
    );

    expect(await screen.findByText('You have read-only access to tasks.')).toBeInTheDocument();
    expect(await screen.findByTestId('task-title-field')).toBeDisabled();
    expect(screen.getByTestId('task-description-field')).toBeDisabled();
    // MUI puts `data-testid` on the FormControl wrapper and `aria-disabled` on the combobox.
    expect(screen.getByTestId('task-status-field').querySelector('[role="combobox"]')).toHaveAttribute(
      'aria-disabled',
      'true',
    );
    expect(
      screen.getByTestId('task-priority-field').querySelector('[role="combobox"]'),
    ).toHaveAttribute('aria-disabled', 'true');
    expect(screen.queryByTestId('task-delete-button')).not.toBeInTheDocument();
  });

  it('closes the drawer through the close button', async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    renderWithProviders(<TaskDrawer taskId={TASK_ID} projectId={PROJECT_ID} onClose={onClose} />);

    await user.click(await screen.findByTestId('task-drawer-close'));
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
