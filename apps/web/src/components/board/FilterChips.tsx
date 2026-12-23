import { Chip } from '@mui/material';
import { useTranslation } from 'react-i18next';

/**
 * Active filters as removable chips. Each chip's accessible name is
 * "Remove filter: assignee Linh" (§5.9), so a screen-reader user knows what the button does
 * before activating it.
 */

export interface FilterChipItem {
  key: string;
  /** Already translated, e.g. "Assignee: Linh" — also used inside the aria-label. */
  label: string;
  onRemove: () => void;
}

export function FilterChips({ items }: { items: FilterChipItem[] }): JSX.Element | null {
  const { t } = useTranslation();
  if (items.length === 0) return null;

  return (
    <ul className="m-0 flex list-none flex-wrap items-center gap-1 p-0" data-testid="filter-chips">
      {items.map((item) => (
        <li key={item.key}>
          <Chip
            size="small"
            label={item.label}
            onDelete={item.onRemove}
            aria-label={t('a11y.removeFilter', { filter: item.label })}
          />
        </li>
      ))}
    </ul>
  );
}
