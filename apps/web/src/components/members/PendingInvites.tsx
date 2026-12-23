import { Button, Table, TableBody, TableCell, TableHead, TableRow, Tooltip } from '@mui/material';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { InviteDto } from '@ttb/shared';
import { formatDateOnly } from '@ttb/shared';
import { RoleChip } from '@/components/common/Chips';
import { ConfirmDialog } from '@/components/common/ConfirmDialog';
import { getInviteLink } from '@/hooks/useMembers';

/**
 * T-37 — pending invites: email, role, expiry, Copy link and Revoke.
 * The link can only be copied for invites created in this page session: the server keeps a
 * hash of the token, so the URL cannot be reconstructed later (by design, §7.2).
 */
export interface PendingInvitesProps {
  invites: InviteDto[];
  pending: boolean;
  onRevoke: (inviteId: string) => void;
}

export function PendingInvites({ invites, pending, onRevoke }: PendingInvitesProps): JSX.Element {
  const { t } = useTranslation();
  const [pendingRevoke, setPendingRevoke] = useState<InviteDto | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const copy = async (inviteId: string, url: string): Promise<void> => {
    try {
      await navigator.clipboard.writeText(url);
      setCopiedId(inviteId);
      window.setTimeout(() => setCopiedId(null), 1500);
    } catch {
      // Clipboard permission denied: the link is still visible in the invite dialog.
    }
  };

  if (invites.length === 0) {
    return <p className="m-0 text-sm text-ink-subtle">{t('component.pendingInvites.empty')}</p>;
  }

  return (
    <>
      <Table size="small" aria-label={t('screen.members.invitesHeading')}>
        <TableHead>
          <TableRow>
            <TableCell>{t('component.pendingInvites.email')}</TableCell>
            <TableCell>{t('component.pendingInvites.role')}</TableCell>
            <TableCell>{t('component.pendingInvites.expires')}</TableCell>
            <TableCell align="right">{t('component.pendingInvites.actions')}</TableCell>
          </TableRow>
        </TableHead>
        <TableBody>
          {invites.map((invite) => {
            const link = getInviteLink(invite.id);
            const expired = invite.state === 'EXPIRED';
            return (
              <TableRow key={invite.id} data-testid={`invite-row-${invite.id}`}>
                <TableCell>{invite.email}</TableCell>
                <TableCell>
                  <RoleChip role={invite.role} />
                </TableCell>
                <TableCell>
                  {expired
                    ? t('component.pendingInvites.expired')
                    : t('component.pendingInvites.expiresOn', {
                        date: formatDateOnly(invite.expiresAt.slice(0, 10)),
                      })}
                </TableCell>
                <TableCell align="right">
                  <span className="flex justify-end gap-2">
                    <Tooltip title={link ? '' : t('component.pendingInvites.linkUnavailable')}>
                      <span>
                        <Button
                          size="small"
                          disabled={!link}
                          onClick={() => {
                            if (link) void copy(invite.id, link);
                          }}
                        >
                          {copiedId === invite.id ? t('common.copied') : t('component.pendingInvites.copyLink')}
                        </Button>
                      </span>
                    </Tooltip>
                    <Button
                      size="small"
                      color="error"
                      disabled={pending}
                      onClick={() => setPendingRevoke(invite)}
                    >
                      {t('component.pendingInvites.revoke')}
                    </Button>
                  </span>
                </TableCell>
              </TableRow>
            );
          })}
        </TableBody>
      </Table>

      <ConfirmDialog
        open={pendingRevoke !== null}
        title={t('component.pendingInvites.revokeConfirmTitle')}
        description={t('component.pendingInvites.revokeConfirmBody', {
          email: pendingRevoke?.email ?? '',
        })}
        confirmLabel={t('component.pendingInvites.revoke')}
        destructive
        pending={pending}
        onConfirm={() => {
          if (!pendingRevoke) return;
          onRevoke(pendingRevoke.id);
          setPendingRevoke(null);
        }}
        onClose={() => setPendingRevoke(null)}
      />
    </>
  );
}
