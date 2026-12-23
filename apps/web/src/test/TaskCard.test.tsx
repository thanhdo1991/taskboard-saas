import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { TaskStatus } from '@ttb/shared';
import { TaskCard } from '@/components/board/TaskCard';
import { LIVE_REGION_IDS } from '@/components/common/LiveRegion';
import { TASK_ID, taskFixture } from './fixtures';
import { renderWithProviders } from './utils/renderWithProviders';

/** T-39 — accessible name, chips, menu items and keyboard move on the sortable card. */
describe('TaskCard', () => {
  function setup(overrides: Partial<Parameters<typeof TaskCard>[0]> = {}) {
    const onOpen = vi.fn();
    const onMoveTo = vi.fn();
    const onMoveRelative = vi.fn();
    const onDelete = vi.fn();
    const props = {
      task: taskFixture,
      status: 'IN_PROGRESS' as TaskStatus,
      canMove: true,
      canDelete: true,
      onOpen,
      onMoveTo,
      onMoveRelative,
      onDelete,
      ...overrides,
    };
    const view = renderWithProviders(<TaskCard {...props} />);
    return { ...view, onOpen, onMoveTo, onMoveRelative, onDelete, props };
  }

  it('exposes an accessible name, draggable roledescription and the live-region description', () => {
    setup();
    // dnd-kit's useSortable sets role="button" on the <article> so it is keyboard-focusable.
    const card = screen.getByRole('button', {
      name: /GEN-12 — Fix login redirect, In Progress, due Feb 1, 2025/,
    });
    expect(card.tagName).toBe('ARTICLE');
    expect(card).toHaveAttribute('aria-roledescription', 'draggable card');
    expect(card.getAttribute('aria-describedby')).toContain(LIVE_REGION_IDS.polite);
    expect(card).toHaveAttribute('data-task-id', TASK_ID);
    expect(screen.getByTestId(`task-card-${TASK_ID}`)).toBe(card);
  });

  it('renders priority, label, due date and comment chips with text', () => {
    setup();
    expect(screen.getByText('High')).toBeInTheDocument();
    expect(screen.getByText('bug')).toBeInTheDocument();
    expect(screen.getByText('2 comments')).toBeInTheDocument();
    expect(screen.getByRole('img', { name: 'Assigned to Linh Tran' })).toBeInTheDocument();
    expect(screen.getByLabelText('Due Feb 1, 2025')).toHaveTextContent('Feb 1');
  });

  it('offers Open, Move to … (excluding the current column) and Delete in the menu', async () => {
    const user = userEvent.setup();
    const { onMoveTo, onOpen, onDelete } = setup();

    await user.click(screen.getByTestId('task-menu-button-GEN-12'));
    expect(screen.getByRole('menuitem', { name: 'Open' })).toBeInTheDocument();
    expect(screen.getByRole('menuitem', { name: 'Move to Todo' })).not.toHaveAttribute(
      'aria-disabled',
      'true',
    );
    expect(screen.getByRole('menuitem', { name: 'Move to In Progress' })).toHaveAttribute(
      'aria-disabled',
      'true',
    );
    expect(screen.getByRole('menuitem', { name: 'Move to In Review' })).not.toHaveAttribute(
      'aria-disabled',
      'true',
    );
    expect(screen.getByRole('menuitem', { name: 'Move to Done' })).not.toHaveAttribute(
      'aria-disabled',
      'true',
    );
    expect(screen.getByRole('menuitem', { name: 'Delete' })).not.toHaveAttribute(
      'aria-disabled',
      'true',
    );

    await user.click(screen.getByRole('menuitem', { name: 'Move to Done' }));
    expect(onMoveTo).toHaveBeenCalledTimes(1);
    expect(onMoveTo).toHaveBeenCalledWith(TASK_ID, 'DONE');
    expect(onOpen).not.toHaveBeenCalled();
    expect(onDelete).not.toHaveBeenCalled();
  });

  it('disables move and delete entries for a read-only viewer', async () => {
    const user = userEvent.setup();
    setup({ canMove: false, canDelete: false });

    await user.click(screen.getByTestId('task-menu-button-GEN-12'));
    expect(screen.getByRole('menuitem', { name: 'Move to Todo' })).toHaveAttribute(
      'aria-disabled',
      'true',
    );
    expect(screen.getByRole('menuitem', { name: 'Delete' })).toHaveAttribute(
      'aria-disabled',
      'true',
    );
    expect(screen.getByRole('menuitem', { name: 'Open' })).not.toHaveAttribute(
      'aria-disabled',
      'true',
    );
  });

  it('opens the drawer when the card body is clicked', async () => {
    const user = userEvent.setup();
    const { onOpen } = setup();
    await user.click(screen.getByText('Fix login redirect'));
    expect(onOpen).toHaveBeenCalledWith(TASK_ID);
  });

  it('moves relative columns with Alt+ArrowRight and Alt+ArrowLeft', async () => {
    const user = userEvent.setup();
    const { onMoveRelative } = setup();
    const card = screen.getByTestId(`task-card-${TASK_ID}`);

    card.focus();
    await user.keyboard('{Alt>}{ArrowRight}{/Alt}');
    await user.keyboard('{Alt>}{ArrowLeft}{/Alt}');
    expect(onMoveRelative).toHaveBeenNthCalledWith(1, TASK_ID, 1);
    expect(onMoveRelative).toHaveBeenNthCalledWith(2, TASK_ID, -1);
  });
});
