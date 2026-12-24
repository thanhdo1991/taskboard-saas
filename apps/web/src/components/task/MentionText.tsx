import { useMemo } from 'react';
import { splitMentionSegments, type UserSummary } from '@ttb/shared';

/**
 * FR-25 (AC6) — renders a comment body as plain text with line breaks preserved and every
 * resolved `@Display Name` highlighted in a styled `<span>` (not a link). Unresolved `@text`
 * stays ordinary text. The segmentation is the same shared scanner the API uses at write time,
 * so the highlight can never disagree with what was stored.
 */
export interface MentionTextProps {
  body: string;
  mentions: UserSummary[];
  className?: string;
}

export function MentionText({
  body,
  mentions,
  className = 'm-0 whitespace-pre-wrap break-words text-md text-ink',
}: MentionTextProps): JSX.Element {
  const segments = useMemo(
    () =>
      splitMentionSegments(
        body,
        mentions.map((mention) => ({ userId: mention.id, displayName: mention.displayName })),
      ),
    [body, mentions],
  );

  return (
    <p className={className} data-testid="comment-body">
      {segments.map((segment, index) =>
        segment.userId ? (
          <span
            key={index}
            className="rounded bg-brand-tint px-0.5 font-medium text-brand-dark"
            data-testid="mention-highlight"
            data-mention-user-id={segment.userId}
          >
            {segment.text}
          </span>
        ) : (
          <span key={index}>{segment.text}</span>
        ),
      )}
    </p>
  );
}
