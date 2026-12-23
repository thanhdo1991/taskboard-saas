import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { relativeTime, type ActivityDto } from '@ttb/shared';
import { Avatar } from '@/components/common/Avatar';
import { useAuth } from '@/contexts/AuthContext';
import { formatActivitySentence, type ActivityLookups } from '@/lib/activitySentence';
import { formatInstantInTimezone } from '@/lib/datetime';

export interface ActivityItemProps {
  entry: ActivityDto;
  lookups: ActivityLookups;
  onOpenTask?: (taskId: string) => void;
}

/**
 * FR-26 — one feed entry: actor avatar, sentence (clickable button only when the task is
 * live and `onOpenTask` is supplied), and relative timestamp with absolute timezone tooltip.
 */
export function ActivityItem({ entry, lookups, onOpenTask }: ActivityItemProps): JSX.Element {
  const { t } = useTranslation();
  const { user } = useAuth();
  const sentence = useMemo(() => formatActivitySentence(entry, t, lookups), [entry, t, lookups]);
  const taskId = entry.taskId;
  const clickable = Boolean(onOpenTask && taskId);

  return (
    <li data-testid="activity-item" data-verb={entry.verb} className="flex items-start gap-2">
      <Avatar
        name={entry.actor?.displayName ?? t('component.activity.formerMember')}
        color={entry.actor?.avatarColor ?? 'slate'}
        id={entry.actor?.id}
        size="sm"
      />
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        {clickable ? (
          <button
            type="button"
            onClick={() => {
              if (taskId) onOpenTask?.(taskId);
            }}
            className="m-0 border-0 bg-transparent p-0 text-left text-sm text-ink hover:underline"
          >
            {sentence}
          </button>
        ) : (
          <span className="text-sm text-ink">{sentence}</span>
        )}
        <time
          dateTime={entry.createdAt}
          title={formatInstantInTimezone(entry.createdAt, user?.timezone)}
          className="text-xs text-ink-subtle"
        >
          {relativeTime(entry.createdAt)}
        </time>
      </div>
    </li>
  );
}
