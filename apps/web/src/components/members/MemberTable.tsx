import DeleteIcon from '@mui/icons-material/Delete';
import {
  IconButton,
  MenuItem,
  Select,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableRow,
  Tooltip,
} from '@mui/material';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { MemberDto, Role } from '@ttb/shared';
import { ROLES, canManageMember } from '@ttb/shared';
import { Avatar } from '@/components/common/Avatar';
import { ConfirmDialog } from '@/components/common/ConfirmDialog';

/**
 * T-37 — the member table. The role select is disabled for the last Owner (a workspace needs
 * one) and for an Admin acting on an Owner, with a tooltip explaining why — the same rules the
 * API enforces with `LAST_OWNER` / `ROLE_NOT_ALLOWED`.
 */
export interface MemberTableProps {
  members: MemberDto[];
  currentUserId: string | null;
  actorRole: Role;
  ownerCount: number;
  pending: boolean;
  onChangeRole: (userId: string, role: Role) => void;
  onRemove: (userId: string) => void;
}

export function MemberTable({
  members,
  currentUserId,
  actorRole,
  ownerCount,
  pending,
  onChangeRole,
  onRemove,
}: MemberTableProps): JSX.Element {
  const { t } = useTranslation();
  const [pendingRemoval, setPendingRemoval] = useState<MemberDto | null>(null);

  const reasonFor = (member: MemberDto): string | null => {
    if (member.role === 'OWNER' && ownerCount <= 1) return t('screen.members.lastOwnerHint');
    if (!canManageMember(actorRole, member.role).allowed) return t('screen.members.adminOwnerHint');
    return null;
  };

  return (
    <>
      <Table size="small" aria-label={t('screen.members.membersHeading')}>
        <TableHead>
          <TableRow>
            <TableCell>{t('component.memberTable.name')}</TableCell>
            <TableCell>{t('component.memberTable.email')}</TableCell>
            <TableCell>{t('component.memberTable.role')}</TableCell>
            <TableCell>{t('component.memberTable.joined')}</TableCell>
            <TableCell align="right">{t('component.memberTable.actions')}</TableCell>
          </TableRow>
        </TableHead>
        <TableBody>
          {members.map((member) => {
            const reason = reasonFor(member);
            const isSelf = member.userId === currentUserId;
            return (
              <TableRow key={member.userId} data-testid={`member-row-${member.userId}`}>
                <TableCell>
                  <span className="flex items-center gap-2">
                    <Avatar
                      name={member.displayName}
                      color={member.avatarColor}
                      id={member.userId}
                      size="sm"
                    />
                    <span>{member.displayName}</span>
                    {isSelf ? (
                      <span className="text-xs text-ink-subtle">
                        ({t('component.memberTable.you')})
                      </span>
                    ) : null}
                  </span>
                </TableCell>
                <TableCell>{member.email}</TableCell>
                <TableCell>
                  <Tooltip title={reason ?? ''} disableHoverListener={reason === null}>
                    <span>
                      <Select
                        value={member.role}
                        onChange={(event) => onChangeRole(member.userId, event.target.value as Role)}
                        disabled={pending || reason !== null}
                        inputProps={{
                          'aria-label': t('component.memberTable.roleLabel', {
                            name: member.displayName,
                          }),
                        }}
                        data-testid={`member-role-${member.userId}`}
                      >
                        {ROLES.map((role) => (
                          <MenuItem
                            key={role}
                            value={role}
                            disabled={role === 'OWNER' && actorRole !== 'OWNER'}
                          >
                            {t(`common.role.${role}`)}
                          </MenuItem>
                        ))}
                      </Select>
                    </span>
                  </Tooltip>
                </TableCell>
                <TableCell>{member.joinedAt.slice(0, 10)}</TableCell>
                <TableCell align="right">
                  <Tooltip title={reason ?? ''} disableHoverListener={reason === null}>
                    <span>
                      <IconButton
                        size="small"
                        aria-label={t('component.memberTable.remove')}
                        disabled={pending || reason !== null}
                        onClick={() => setPendingRemoval(member)}
                        data-testid={`member-remove-${member.userId}`}
                      >
                        <DeleteIcon fontSize="small" />
                      </IconButton>
                    </span>
                  </Tooltip>
                </TableCell>
              </TableRow>
            );
          })}
        </TableBody>
      </Table>

      <ConfirmDialog
        open={pendingRemoval !== null}
        title={t('component.memberTable.removeConfirmTitle')}
        description={t('component.memberTable.removeConfirmBody', {
          name: pendingRemoval?.displayName ?? '',
        })}
        confirmLabel={t('component.memberTable.remove')}
        destructive
        pending={pending}
        onConfirm={() => {
          if (!pendingRemoval) return;
          onRemove(pendingRemoval.userId);
          setPendingRemoval(null);
        }}
        onClose={() => setPendingRemoval(null)}
      />
    </>
  );
}
