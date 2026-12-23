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
