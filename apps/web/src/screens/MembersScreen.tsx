import { Button } from '@mui/material';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { CreateInviteInput } from '@ttb/shared';
import { ErrorPanel } from '@/components/common/ErrorPanel';
import { TableSkeleton } from '@/components/common/Skeletons';
import { InviteDialog } from '@/components/members/InviteDialog';
import { MemberTable } from '@/components/members/MemberTable';
import { PendingInvites } from '@/components/members/PendingInvites';
import { errorMessageKey } from '@/api/client';
import { useAuth } from '@/contexts/AuthContext';
import { useWorkspace } from '@/contexts/WorkspaceContext';
import { useInvites, useMemberMutations, useMembers } from '@/hooks/useMembers';
import { usePermissions } from '@/hooks/usePermissions';

/**
 * S12 — FR-07. Members (role + removal with the last-Owner and Admin/Owner rules) and the
 * pending invites (copy link, revoke). Admin+ only; a Member or Viewer is stopped by the route
 * guard and, if they force the request, by the API's 403.
 */
export function MembersScreen(): JSX.Element {
  const { t } = useTranslation();
  const { workspaceId, role } = useWorkspace();
  const { user } = useAuth();
  const permissions = usePermissions();

  const {
    data: members = [],
    isLoading: membersLoading,
    isError: membersError,
    refetch: refetchMembers,
  } = useMembers(workspaceId);
  const { data: invites = [] } = useInvites(workspaceId);
  const { changeRole, removeMember, createInvite, revokeInvite } = useMemberMutations(workspaceId);

  const [inviteOpen, setInviteOpen] = useState(false);
  const [inviteUrl, setInviteUrl] = useState<string | null>(null);
  const [inviteEmail, setInviteEmail] = useState<string | null>(null);
  const [inviteError, setInviteError] = useState<string | null>(null);

  const ownerCount = members.filter((member) => member.role === 'OWNER').length;
  const pending = changeRole.isPending || removeMember.isPending || revokeInvite.isPending;

  const closeInvite = (): void => {
    setInviteOpen(false);
    setInviteUrl(null);
    setInviteEmail(null);
    setInviteError(null);
  };

  const handleInvite = (values: CreateInviteInput): void => {
    setInviteError(null);
    createInvite.mutate(values, {
      onSuccess: (result) => {
        setInviteUrl(result.inviteUrl);
        setInviteEmail(result.invite.email);
      },
      onError: (error) => setInviteError(t(errorMessageKey(error))),
    });
  };

  return (
    <div className="flex flex-col gap-6 p-6">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="m-0 text-xxl font-bold text-ink">{t('screen.members.title')}</h1>
          <p className="m-0 mt-1 text-md text-ink-muted">{t('screen.members.subtitle')}</p>
        </div>
        {permissions.can('member:invite') ? (
          <Button variant="contained" onClick={() => setInviteOpen(true)} data-testid="open-invite-dialog">
            {t('screen.members.invite')}
          </Button>
        ) : null}
      </header>

      <section className="flex flex-col gap-2">
        <h2 className="m-0 text-lg font-semibold text-ink">{t('screen.members.membersHeading')}</h2>
        {membersLoading ? <TableSkeleton rows={4} /> : null}
        {membersError ? (
          <ErrorPanel message={t('screen.members.loadError')} onRetry={() => void refetchMembers()} />
        ) : null}
        {!membersLoading && !membersError ? (
          <MemberTable
            members={members}
            currentUserId={user?.id ?? null}
            actorRole={role}
            ownerCount={ownerCount}
            pending={pending}
            onChangeRole={(userId, nextRole) => changeRole.mutate({ userId, role: nextRole })}
            onRemove={(userId) => removeMember.mutate({ userId })}
          />
        ) : null}
      </section>

      <section className="flex flex-col gap-2">
        <h2 className="m-0 text-lg font-semibold text-ink">{t('screen.members.invitesHeading')}</h2>
        <PendingInvites
          invites={invites}
          pending={pending}
          onRevoke={(inviteId) => revokeInvite.mutate({ inviteId })}
        />
      </section>

      <InviteDialog
        open={inviteOpen}
        pending={createInvite.isPending}
        inviteUrl={inviteUrl}
        inviteEmail={inviteEmail}
        errorMessage={inviteError}
        onSubmit={handleInvite}
        onClose={closeInvite}
        onReset={() => {
          setInviteUrl(null);
          setInviteEmail(null);
          setInviteError(null);
        }}
      />
    </div>
  );
}
