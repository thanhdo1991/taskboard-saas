/**
 * Absolute timestamp tooltip helper (FR-26 / FR-33 AC5 / FR-34).
 * Formats an ISO instant in the viewer's IANA timezone; falls back to `'UTC'` for an
 * unknown timezone string and returns `''` for an invalid date.
 */
export function formatInstantInTimezone(iso: string, timezone: string | undefined): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';

  const style: Intl.DateTimeFormatOptions = { dateStyle: 'medium', timeStyle: 'short' };
  try {
    return new Intl.DateTimeFormat('en-US', { timeZone: timezone || 'UTC', ...style }).format(date);
  } catch {
    return new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', ...style }).format(date);
  }
}

/** `YYYY-MM-DD` of an instant in an IANA timezone — used to group notifications by day. */
export function dayKeyInTimezone(iso: string | Date, timezone: string | undefined): string {
  const date = typeof iso === 'string' ? new Date(iso) : iso;
  if (Number.isNaN(date.getTime())) return '';
  const options: Intl.DateTimeFormatOptions = {
    timeZone: timezone || 'UTC',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  };
  try {
    return new Intl.DateTimeFormat('en-CA', options).format(date);
  } catch {
    return new Intl.DateTimeFormat('en-CA', { ...options, timeZone: 'UTC' }).format(date);
  }
}

/** Day heading for a notification group (e.g. `Jan 6, 2025`) in the viewer's timezone. */
export function formatDayHeading(iso: string, timezone: string | undefined): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  try {
    return new Intl.DateTimeFormat('en-US', {
      timeZone: timezone || 'UTC',
      dateStyle: 'medium',
    }).format(date);
  } catch {
    return new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', dateStyle: 'medium' }).format(date);
  }
}
