import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useLocation } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import { FilterBar } from '@/components/board/FilterBar';
import { LABEL_ID, OTHER_USER_ID, PROJECT_ID } from './fixtures';
import { renderWithProviders } from './utils/renderWithProviders';

const BOARD_URL = `/w/acme/projects/${PROJECT_ID}/board`;

/** Exposes the current URL search string so the test can assert FilterBar's URL writes. */
function UrlProbe(): JSX.Element {
  const location = useLocation();
  return <span data-testid="url-probe">{location.search}</span>;
}

/** T-40 — result count, URL-backed filter state, removable chips and Clear all. */
describe('FilterBar', () => {
  function setup(resultCount = 7, initialEntry = BOARD_URL) {
    return renderWithProviders(
      <>
        <FilterBar resultCount={resultCount} />
        <UrlProbe />
      </>,
      { router: { initialEntries: [initialEntry] } },
    );
  }

  it('shows the polite result count', () => {
    setup(7);
    expect(screen.getByTestId('filter-result-count')).toHaveTextContent(
      '7 tasks match the filters',
    );
    expect(screen.queryByTestId('filter-clear-all')).not.toBeInTheDocument();
  });

  it('writes priority and assignee to the URL and offers removable chips', async () => {
    const user = userEvent.setup();
    setup();

    await user.click(screen.getByLabelText('Priority'));
    await user.click(await screen.findByRole('option', { name: 'High' }));
    expect(screen.getByTestId('url-probe')).toHaveTextContent('priority=HIGH');
    expect(screen.getByText('Priority: High')).toBeInTheDocument();

    await user.click(screen.getByLabelText('Assignee'));
    await user.click(await screen.findByRole('option', { name: 'Linh Tran' }));
    expect(screen.getByTestId('url-probe')).toHaveTextContent(`assignee=${OTHER_USER_ID}`);
    expect(screen.getByText('Assignee: Linh Tran')).toBeInTheDocument();
    expect(screen.getByTestId('filter-clear-all')).toBeInTheDocument();
  });

  it('clears every filter with Clear all while preserving unrelated params', async () => {
    const user = userEvent.setup();
    setup(3, `${BOARD_URL}?priority=HIGH&due=overdue&task=${'1'.repeat(36)}`);

    expect(screen.getByTestId('filter-result-count')).toHaveTextContent(
      '3 tasks match the filters',
    );
    expect(screen.getByText('Priority: High')).toBeInTheDocument();
    expect(screen.getByText('Due: Overdue')).toBeInTheDocument();

    await user.click(screen.getByTestId('filter-clear-all'));
    expect(screen.getByTestId('url-probe').textContent).not.toContain('priority');
    expect(screen.getByTestId('url-probe').textContent).not.toContain('due');
    expect(screen.getByTestId('url-probe').textContent).toContain('task=');
    expect(screen.queryByTestId('filter-clear-all')).not.toBeInTheDocument();
  });

  it('reads initial filter state from the URL', async () => {
    setup(1, `${BOARD_URL}?priority=URGENT&labels=${LABEL_ID}`);
    expect(screen.getByText('Priority: Urgent')).toBeInTheDocument();
    expect(await screen.findByText('Label: bug')).toBeInTheDocument();
    expect(screen.getByTestId('filter-result-count')).toHaveTextContent(
      '1 task matches the filters',
    );
  });
});
