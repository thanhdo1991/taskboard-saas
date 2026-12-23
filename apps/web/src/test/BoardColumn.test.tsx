import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { BOARD_PAGE, type BoardColumnDto, type TaskStatus } from '@ttb/shared';
import { BoardColumn } from '@/components/board/BoardColumn';
import { TASK_ID, boardFixture, taskFixture } from './fixtures';
import { renderWithProviders } from './utils/renderWithProviders';

/** T-39 — header count, empty CTA, load-more pagination and the 50-card column cap. */
describe('BoardColumn', () => {
  function setup(
    column: BoardColumnDto = boardFixture.columns[1]!,
    overrides: Partial<Parameters<typeof BoardColumn>[0]> = {},
  ) {
    const onOpenTask = vi.fn();
    const onMoveTo = vi.fn();
    const onMoveRelative = vi.fn();
    const onDeleteTask = vi.fn();
    const onLoadMore = vi.fn();
    const onCreateTask = vi.fn();
    const props = {
      column,
      canMove: true,
      canCreate: true,
      canDelete: true,
      loadingMore: false,
      creating: false,
      onOpenTask,
      onMoveTo,
      onMoveRelative,
      onDeleteTask,
      onLoadMore,
      onCreateTask,
      ...overrides,
    };
    const view = renderWithProviders(<BoardColumn {...props} />);
    return {
      ...view,
      onOpenTask,
      onMoveTo,
      onMoveRelative,
      onDeleteTask,
      onLoadMore,
      onCreateTask,
    };
  }

  it('renders a labelled region with the column count and its task cards', () => {
    setup();
    const region = screen.getByRole('region', { name: /In Progress/ });
    expect(region).toHaveAttribute('data-testid', 'board-column-IN_PROGRESS');
    expect(screen.getByTestId('column-count')).toHaveTextContent('1');
    expect(screen.getByTestId(`task-card-${TASK_ID}`)).toBeInTheDocument();
    expect(screen.getAllByTestId(/^task-card-/)).toHaveLength(1);
  });

  it('shows the empty CTA and quick-add when the column has no tasks', async () => {
    const user = userEvent.setup();
    const { onCreateTask } = setup(boardFixture.columns[2]!); // IN_REVIEW, empty
    expect(screen.getByTestId('column-count')).toHaveTextContent('0');
    expect(screen.getByText('No tasks')).toBeInTheDocument();
    expect(screen.getByText('Drop a task here or add one.')).toBeInTheDocument();

    await user.click(screen.getByTestId('quick-add-open-IN_REVIEW'));
    const input = screen.getByRole('textbox', { name: 'Task title, then Enter' });
    await user.type(input, 'Ship the release{Enter}');
    expect(onCreateTask).toHaveBeenCalledWith('IN_REVIEW', 'Ship the release');
  });

  it('renders Load more while nextCursor is set and calls onLoadMore', async () => {
    const user = userEvent.setup();
    const column: BoardColumnDto = {
      ...boardFixture.columns[1]!,
      nextCursor: 'a0',
    };
    const { onLoadMore } = setup(column);
    const loadMore = screen.getByTestId('board-column-load-more-IN_PROGRESS');
    expect(loadMore).toBeEnabled();
    expect(loadMore).toHaveTextContent('Load more');
    await user.click(loadMore);
    expect(onLoadMore).toHaveBeenCalledWith('IN_PROGRESS' as TaskStatus);
  });

  it('disables Load more while loading and hides it once the cursor is exhausted', () => {
    const column: BoardColumnDto = { ...boardFixture.columns[1]!, nextCursor: 'a0' };
    const { rerender } = setup(column, { loadingMore: true });
    const loadMore = screen.getByTestId('board-column-load-more-IN_PROGRESS');
    expect(loadMore).toBeDisabled();
    expect(loadMore).toHaveTextContent('Loading more…');

    rerender(
      <BoardColumn
        column={{ ...column, nextCursor: null }}
        canMove
        canCreate
        canDelete
        loadingMore={false}
        creating={false}
        onOpenTask={vi.fn()}
        onMoveTo={vi.fn()}
        onMoveRelative={vi.fn()}
        onDeleteTask={vi.fn()}
        onLoadMore={vi.fn()}
        onCreateTask={vi.fn()}
      />,
    );
    expect(screen.queryByTestId('board-column-load-more-IN_PROGRESS')).not.toBeInTheDocument();
  });

  it('caps a page at 50 cards (BOARD_PAGE) and renders every card in the page', () => {
    expect(BOARD_PAGE).toBe(50);
    const tasks = Array.from({ length: BOARD_PAGE }, (_unused, index) => ({
      ...taskFixture,
      id: `00000000-0000-4000-8000-${String(index).padStart(12, '0')}`,
      key: `GEN-${index + 1}`,
      title: `Task ${index + 1}`,
    }));
    const column: BoardColumnDto = {
      ...boardFixture.columns[1]!,
      count: BOARD_PAGE,
      tasks,
      nextCursor: null,
    };
    setup(column);
    expect(screen.getAllByTestId(/^task-card-/)).toHaveLength(BOARD_PAGE);
    expect(screen.getByTestId('column-count')).toHaveTextContent('50');
    expect(screen.getByText('Task 50')).toBeInTheDocument();
    expect(screen.queryByTestId('board-column-load-more-IN_PROGRESS')).not.toBeInTheDocument();
  });

  it('hides quick-add for viewers', () => {
    setup(boardFixture.columns[2]!, { canCreate: false });
    expect(screen.queryByTestId('quick-add-open-IN_REVIEW')).not.toBeInTheDocument();
  });
});
