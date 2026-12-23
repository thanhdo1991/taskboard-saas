import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import type { CreateInviteInput } from '@ttb/shared';
import { InviteDialog } from '@/components/members/InviteDialog';
import { useMemberMutations } from '@/hooks/useMembers';
import { API } from './msw/handlers';
import { server } from './msw/server';
import { WORKSPACE_ID } from './fixtures';
import { renderWithProviders } from './utils/renderWithProviders';

/** Stateful harness mirroring MembersScreen's wiring of InviteDialog. */
function InviteHarness({ errorMessage = null }: { errorMessage?: string | null }): JSX.Element {
  const { createInvite } = useMemberMutations(WORKSPACE_ID);
  const [inviteUrl, setInviteUrl] = useState<string | null>(null);
  const [inviteEmail, setInviteEmail] = useState<string | null>(null);

  return (
    <InviteDialog
      open
      pending={createInvite.isPending}
      inviteUrl={inviteUrl}
      inviteEmail={inviteEmail}
      errorMessage={errorMessage}
      onSubmit={(values: CreateInviteInput) =>
        createInvite.mutate(values, {
          onSuccess: (result) => {
            setInviteUrl(result.inviteUrl);
            setInviteEmail(result.invite.email);
          },
        })
      }
      onClose={vi.fn()}
      onReset={() => {
        setInviteUrl(null);
        setInviteEmail(null);
      }}
    />
  );
}

/** T-40 — creates an invite through the API and exposes the copyable link. */
describe('InviteDialog', () => {
  it('posts email and role, then shows the one-time copyable invite link', async () => {
    const user = userEvent.setup();
    const postSpy = vi.fn();

    server.use(
      http.post(`${API}/workspaces/:workspaceId/invites`, async ({ request }) => {
        postSpy(await request.json());
        return HttpResponse.json(
          {
            data: {
              invite: {
                id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
                email: 'new@example.com',
                role: 'VIEWER',
                expiresAt: '2025-01-13T09:00:00.000Z',
                state: 'PENDING',
                createdAt: '2025-01-06T09:00:00.000Z',
                invitedBy: { id: 'x', displayName: 'Ada', avatarColor: 'violet' },
              },
              inviteUrl: 'http://localhost/invites/once-only-token',
            },
          },
          { status: 201 },
        );
      }),
    );

    renderWithProviders(<InviteHarness />);

    await user.type(screen.getByLabelText('Email'), 'new@example.com');
    await user.click(screen.getByLabelText('Role'));
    await user.click(await screen.findByRole('option', { name: 'Viewer' }));
    await user.click(screen.getByTestId('invite-submit'));

    await waitFor(() => expect(postSpy).toHaveBeenCalledWith({
      email: 'new@example.com',
      role: 'VIEWER',
    }));

    const link = await screen.findByTestId('invite-link');
    expect(link).toHaveValue('http://localhost/invites/once-only-token');
    expect(screen.getByText(/Share this link with new@example.com/)).toBeInTheDocument();

    await user.click(screen.getByTestId('invite-copy'));
    expect(await screen.findByText('Copied')).toBeInTheDocument();
    // userEvent.setup() installs a readable clipboard stub on navigator.clipboard.
    expect(await navigator.clipboard.readText()).toBe('http://localhost/invites/once-only-token');
  });

  it('shows a server error message inline without producing a link', () => {
    renderWithProviders(<InviteHarness errorMessage="A pending invite already exists for that email." />);
    expect(screen.getByRole('alert')).toHaveTextContent(
      'A pending invite already exists for that email.',
    );
    expect(screen.queryByTestId('invite-link')).not.toBeInTheDocument();
  });
});
