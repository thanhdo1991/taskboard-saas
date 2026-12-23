import { InputBase } from '@mui/material';
import SearchIcon from '@mui/icons-material/Search';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { SEARCH_MIN } from '@ttb/shared';
import { useWorkspace } from '@/contexts/WorkspaceContext';

/** Debounce before navigating to the search screen (FR-18, T-34). */
export const SEARCH_DEBOUNCE_MS = 300;

/**
 * The global search field in the top bar: 300 ms debounce, then `/w/:slug/search?q=`.
 * The query itself is run by `SearchScreen` from the URL, so the results survive a refresh.
 */
export function BoardSearchField(): JSX.Element {
  const { t } = useTranslation();
  const { slug } = useWorkspace();
  const navigate = useNavigate();
  const [value, setValue] = useState('');

  useEffect(() => {
    const trimmed = value.trim();
    if (trimmed.length < SEARCH_MIN) return undefined;
    const timer = window.setTimeout(() => {
      navigate(`/w/${slug}/search?q=${encodeURIComponent(trimmed)}`);
    }, SEARCH_DEBOUNCE_MS);
    return () => window.clearTimeout(timer);
  }, [value, slug, navigate]);

  const submitNow = (): void => {
    const trimmed = value.trim();
    if (trimmed.length < SEARCH_MIN) return;
    navigate(`/w/${slug}/search?q=${encodeURIComponent(trimmed)}`);
  };

  return (
    <div className="flex w-full max-w-sm items-center gap-2 rounded-md border border-surface-border bg-surface-page px-2 py-1">
      <SearchIcon fontSize="small" className="text-ink-subtle" aria-hidden="true" />
      <InputBase
        id="board-search"
        value={value}
        onChange={(event) => setValue(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Enter') {
            event.preventDefault();
            submitNow();
          }
        }}
        placeholder={t('component.topBar.searchPlaceholder')}
        inputProps={{ 'aria-label': t('component.topBar.searchPlaceholder'), maxLength: 120 }}
        className="w-full text-md"
      />
    </div>
  );
}
