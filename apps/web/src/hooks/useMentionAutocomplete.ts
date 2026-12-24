import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type RefObject,
} from 'react';
import { useTranslation } from 'react-i18next';
import type { MemberDto } from '@ttb/shared';
import { useAuth } from '@/contexts/AuthContext';
import { useWorkspace } from '@/contexts/WorkspaceContext';
import { useAnnouncer } from '@/hooks/useAnnouncer';
import { useMembers } from '@/hooks/useMembers';
import {
  applyMention,
  filterMentionMembers,
  findMentionQuery,
  type MentionQuery,
} from '@/lib/mentions';

/**
 * FR-25 — the shared mention-autocomplete state machine used by both the comment composer and
 * the inline comment editor. Typing `@` opens the picker; `↑`/`↓` move, `Enter`/`Tab` inserts
 * `@Display Name ` at the caret, `Esc` closes and leaves the typed text untouched.
 */
export interface UseMentionAutocompleteOptions {
  value: string;
  onChange: (next: string) => void;
  inputRef: RefObject<HTMLTextAreaElement | null>;
}

export interface MentionAutocomplete {
  open: boolean;
  candidates: MemberDto[];
  activeIndex: number;
  baseId: string;
  listboxId: string;
  activeOptionId: string | undefined;
  onValueChange: (next: string, caret: number) => void;
  onCaretMove: (text: string, caret: number) => void;
  onKeyDown: (event: ReactKeyboardEvent<HTMLElement>) => boolean;
  pick: (member: MemberDto) => void;
  setActiveIndex: (index: number) => void;
  close: () => void;
}

interface MentionState {
  query: MentionQuery;
  activeIndex: number;
}

export function useMentionAutocomplete({
  value,
  onChange,
  inputRef,
}: UseMentionAutocompleteOptions): MentionAutocomplete {
  const { t } = useTranslation();
  const { user } = useAuth();
  const { workspaceId } = useWorkspace();
  const { data: members } = useMembers(workspaceId);
  const { announce } = useAnnouncer();
  const baseId = useId();

  const [state, setState] = useState<MentionState | null>(null);
  const dismissedAtRef = useRef<number | null>(null);
  const pendingCaretRef = useRef<number | null>(null);

  const candidates = useMemo(
    () => (state ? filterMentionMembers(members ?? [], state.query.query, user?.id) : []),
    [state, members, user?.id],
  );

  const open = state !== null;
  const activeIndex = state ? Math.min(state.activeIndex, Math.max(0, candidates.length - 1)) : 0;

  // Restore the caret right after the inserted `@Display Name ` once the controlled value lands.
  useEffect(() => {
    const caret = pendingCaretRef.current;
    if (caret === null) return;
    pendingCaretRef.current = null;
    const element = inputRef.current;
    if (element) {
      element.focus();
      element.setSelectionRange(caret, caret);
    }
  }, [value, inputRef]);

  // Polite announcement of the match count while the picker is open.
  const queryText = state?.query.query ?? '';
  useEffect(() => {
    if (!open) return;
    announce(t('component.comments.mentionAnnounced', { count: candidates.length }));
  }, [open, queryText, candidates.length, announce, t]);

  const sync = (text: string, caret: number, allowReopen: boolean): void => {
    const query = findMentionQuery(text, caret);
    if (!query) {
      dismissedAtRef.current = null;
      setState(null);
      return;
    }
    if (!allowReopen && dismissedAtRef.current === query.start) {
      setState(null);
      return;
    }
    setState((previous) => {
      if (
        previous &&
        previous.query.start === query.start &&
        previous.query.query === query.query
      ) {
        return previous;
      }
      return { query, activeIndex: 0 };
    });
  };

  const onValueChange = (next: string, caret: number): void => {
    dismissedAtRef.current = null;
    onChange(next);
    sync(next, caret, true);
  };

  const onCaretMove = (text: string, caret: number): void => {
    sync(text, caret, false);
  };

  const pick = (member: MemberDto): void => {
    if (!state) return;
    const result = applyMention(value, state.query, member.displayName);
    pendingCaretRef.current = result.caret;
    dismissedAtRef.current = null;
    setState(null);
    onChange(result.text);
  };

  const close = (): void => {
    dismissedAtRef.current = state?.query.start ?? null;
    setState(null);
  };

  const setActiveIndex = (index: number): void => {
    setState((previous) => (previous ? { ...previous, activeIndex: index } : previous));
  };

  const onKeyDown = (event: ReactKeyboardEvent<HTMLElement>): boolean => {
    if (!state) return false;
    const count = candidates.length;

    if (event.key === 'ArrowDown') {
      if (count === 0) return false;
      event.preventDefault();
      setState((previous) =>
        previous ? { ...previous, activeIndex: (activeIndex + 1) % count } : previous,
      );
      return true;
    }
    if (event.key === 'ArrowUp') {
      if (count === 0) return false;
      event.preventDefault();
      setState((previous) =>
        previous ? { ...previous, activeIndex: (activeIndex - 1 + count) % count } : previous,
      );
      return true;
    }
    if (event.key === 'Enter' || event.key === 'Tab') {
      const target = candidates[activeIndex];
      if (count === 0 || !target) return false;
      event.preventDefault();
      pick(target);
      return true;
    }
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      close();
      return true;
    }
    return false;
  };

  return {
    open,
    candidates,
    activeIndex,
    baseId,
    listboxId: `${baseId}-listbox`,
    activeOptionId: open && candidates.length > 0 ? `${baseId}-option-${activeIndex}` : undefined,
    onValueChange,
    onCaretMove,
    onKeyDown,
    pick,
    setActiveIndex,
    close,
  };
}
