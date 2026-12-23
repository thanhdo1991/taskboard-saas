import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useLocation } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import type { MembershipDto } from '@ttb/shared';
import { WorkspaceSwitcher } from '@/components/layout/WorkspaceSwitcher';
import { acmeMembership, betaMembership, sessionFixture } from './fixtures';
import { renderWithProviders } from './utils/renderWithProviders';

function PathProbe(): JSX.Element {
  const location = useLocation();
  return <span data-testid="path-probe">{`${location.pathname}${location.search}`}</span>;
}

/** T-40 — lists memberships with roles, highlights the last used, and switches workspace. */
describe('WorkspaceSwitcher', () => {
  it('lists memberships with role chips, marks the last used, and navigates on selection', async () => {
    const user = userEvent.setup();
    renderWithProviders(
      <>
        <WorkspaceSwitcher />
        <PathProbe />
      </>,
    );

    const trigger = screen.getByRole('button', { name: 'Switch workspace' });
    expect(trigger).toHaveAttribute('aria-expanded', 'false');
    await user.click(trigger);
    expect(trigger).toHaveAttribute('aria-expanded', 'true');

    const items = screen.getAllByRole('menuitem');
    // Most recently visited first: Acme (2025-01-02) before Beta (2025-01-01).
    expect(items[0]).toHaveTextContent('Acme');
    expect(items[0]).toHaveTextContent('Owner');
    expect(items[0]).toHaveTextContent('Last used');
    expect(items[1]).toHaveTextContent('Beta');
    expect(items[1]).toHaveTextContent('Viewer');
    expect(items[1]).not.toHaveTextContent('Last used');
    expect(screen.getByRole('menuitem', { name: 'Create workspace' })).toBeInTheDocument();

    await user.click(items[1]!);
    expect(screen.getByTestId('path-probe')).toHaveTextContent('/w/beta/projects');
  });

  it('sorts by lastVisitedAt independently of the lastWorkspaceId marker', async () => {
    const user = userEvent.setup();
    const memberships: MembershipDto[] = [
      acmeMembership,
      { ...betaMembership, lastVisitedAt: '2025-03-01T09:00:00.000Z' },
    ];
    renderWithProviders(
      <>
        <WorkspaceSwitcher />
        <PathProbe />
      </>,
      { memberships, role: 'OWNER' },
    );

    await user.click(screen.getByRole('button', { name: 'Switch workspace' }));
    const items = screen.getAllByRole('menuitem');
    expect(items[0]).toHaveTextContent('Beta');
    expect(items[0]).not.toHaveTextContent('Last used');
    expect(items[1]).toHaveTextContent('Acme');
    expect(items[1]).toHaveTextContent('Last used');
    expect(sessionFixture.lastWorkspaceId).toBe(acmeMembership.workspaceId);
  });

  it('offers the create-workspace action', async () => {
    const user = userEvent.setup();
    renderWithProviders(
      <>
        <WorkspaceSwitcher />
        <PathProbe />
      </>,
    );
    await user.click(screen.getByRole('button', { name: 'Switch workspace' }));
    await user.click(screen.getByRole('menuitem', { name: 'Create workspace' }));
    expect(screen.getByTestId('path-probe')).toHaveTextContent('/onboarding/workspace?new=1');
  });
});
