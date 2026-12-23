import { Avatar as MuiAvatar } from '@mui/material';
import type { PaletteColor } from '@ttb/shared';
import { PALETTE, THEME_TOKENS } from '@ttb/shared';

/**
 * Initials avatar with a deterministic colour.
 * When the user has chosen a colour it wins; otherwise the colour is derived from the id so a
 * person looks the same everywhere without the server storing anything extra.
 */

export interface AvatarProps {
  name: string;
  color?: PaletteColor | null;
  /** Fallback hash input when `color` is absent (the user id). */
  id?: string;
  size?: 'sm' | 'md' | 'lg';
  /** When provided the avatar becomes an image with an accessible name. */
  label?: string;
  className?: string;
}

const SIZES: Record<'sm' | 'md' | 'lg', number> = { sm: 24, md: 32, lg: 40 };

export function initialsOf(name: string): string {
  const parts = name.trim().split(/\s+/).filter((part) => part.length > 0);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  const first = parts[0]?.[0] ?? '';
  const last = parts[parts.length - 1]?.[0] ?? '';
  return `${first}${last}`.toUpperCase();
}

export function colorFromId(seed: string): PaletteColor {
  let hash = 0;
  for (let index = 0; index < seed.length; index += 1) {
    hash = (hash * 31 + seed.charCodeAt(index)) >>> 0;
  }
  return PALETTE[hash % PALETTE.length] ?? 'slate';
}

export function Avatar({
  name,
  color,
  id,
  size = 'md',
  label,
  className,
}: AvatarProps): JSX.Element {
  const token = THEME_TOKENS.palette[color ?? colorFromId(id ?? name)];
  const pixels = SIZES[size];
  const a11yProps = label
    ? { role: 'img' as const, 'aria-label': label }
    : { 'aria-hidden': true as const };

  return (
    <MuiAvatar
      className={className}
      {...a11yProps}
      style={{
        width: pixels,
        height: pixels,
        backgroundColor: token.main,
        color: token.contrastText,
        fontSize: Math.round(pixels * 0.42),
        fontWeight: 600,
      }}
    >
      {initialsOf(name)}
    </MuiAvatar>
  );
}
