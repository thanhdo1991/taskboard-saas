import { useTranslation } from 'react-i18next';
import type { MemberDto } from '@ttb/shared';
import { Avatar } from '@/components/common/Avatar';

/**
 * FR-25 (AC2, AC12) — the mention listbox. It is a plain ARIA listbox: the combobox role,
 * `aria-expanded` and `aria-activedescendant` live on the textarea that owns it.
 *
 * Options are picked on `mousedown` (preventDefault) so the textarea keeps focus and the caret
 * position never jumps before the insertion runs.
 */
export interface MentionPickerProps {
  id: string;
  members: MemberDto[];
  query: string;
  activeIndex: number;
  onPick: (member: MemberDto) => void;
  onActiveIndexChange: (index: number) => void;
}

export function MentionPicker({
  id,
  members,
  query,
  activeIndex,
  onPick,
  onActiveIndexChange,
}: MentionPickerProps): JSX.Element {
  const { t } = useTranslation();

  if (members.length === 0) {
    return (
      <div
        className="absolute left-0 top-full z-20 mt-1 w-full max-w-sm rounded-lg border border-surface-border bg-surface-paper p-2 text-sm text-ink-subtle shadow-lg"
        data-testid="mention-picker"
        data-query={query}
      >
        <p role="status" className="m-0">
          {t('component.comments.mentionNoResults')}
        </p>
      </div>
    );
  }

  return (
    <div
      id={id}
      role="listbox"
      aria-label={t('component.comments.mentionListLabel')}
      data-testid="mention-picker"
      className="absolute left-0 top-full z-20 mt-1 max-h-60 w-full max-w-sm overflow-y-auto rounded-lg border border-surface-border bg-surface-paper p-1 shadow-lg"
    >
      {members.map((member, index) => {
        const selected = index === activeIndex;
        return (
          <div
            key={member.userId}
            id={`${id}-option-${index}`}
            role="option"
            aria-selected={selected}
            aria-label={t('component.comments.mentionOption', {
              name: member.displayName,
              role: t(`common.role.${member.role}`),
            })}
            data-testid={`mention-option-${member.userId}`}
            onMouseDown={(event) => {
              event.preventDefault();
              onPick(member);
            }}
            onMouseEnter={() => onActiveIndexChange(index)}
            className={`flex cursor-pointer items-center gap-2 rounded px-2 py-1.5 text-sm ${
              selected ? 'bg-brand-tint text-brand-dark' : 'text-ink'
            }`}
          >
            <Avatar
              name={member.displayName}
              color={member.avatarColor}
              id={member.userId}
              size="sm"
            />
            <span className="min-w-0 flex-1 truncate">{member.displayName}</span>
            <span className="text-xs text-ink-subtle">{t(`common.role.${member.role}`)}</span>
          </div>
        );
      })}
    </div>
  );
}
