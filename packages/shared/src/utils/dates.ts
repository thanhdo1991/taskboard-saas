/**
 * Date helpers (§10.8). Instants are ISO-8601 UTC; `dueDate` is a date-only string and
 * "today"/"overdue" are always computed in the **viewer's** timezone.
 */

/** Normalises any instant to the ISO-8601 UTC form the API returns. */
export function toIsoUtc(input: Date | string | number): string {
  const date = input instanceof Date ? input : new Date(input);
  if (Number.isNaN(date.getTime())) return new Date(0).toISOString();
  return date.toISOString();
}

/** `Date` (or ISO string) → `YYYY-MM-DD` in UTC. */
export function toDateOnly(input: Date | string): string {
  const date = input instanceof Date ? input : new Date(input);
  if (Number.isNaN(date.getTime())) return '';
  return date.toISOString().slice(0, 10);
}

/** Today's date in `timezone` as `YYYY-MM-DD`. Falls back to UTC on an unknown zone. */
export function todayInTimezone(timezone: string, now: Date = new Date()): string {
  try {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone: timezone || 'UTC',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(now);
    const year = parts.find((part) => part.type === 'year')?.value ?? '1970';
    const month = parts.find((part) => part.type === 'month')?.value ?? '01';
    const day = parts.find((part) => part.type === 'day')?.value ?? '01';
    return `${year}-${month}-${day}`;
  } catch {
    return now.toISOString().slice(0, 10);
  }
}

/** Shifts a `YYYY-MM-DD` string by whole days without timezone drift. */
export function addDaysToDateOnly(dateOnly: string, days: number): string {
  const [year, month, day] = dateOnly.split('-').map((part) => Number.parseInt(part, 10));
  if (!year || !month || !day) return dateOnly;
  const date = new Date(Date.UTC(year, month - 1, day));
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

export function isOverdue(
  dateOnly: string | null | undefined,
  timezone: string,
  now: Date = new Date(),
): boolean {
  if (!dateOnly) return false;
  return dateOnly < todayInTimezone(timezone, now);
}

export function isDueToday(
  dateOnly: string | null | undefined,
  timezone: string,
  now: Date = new Date(),
): boolean {
  if (!dateOnly) return false;
  return dateOnly === todayInTimezone(timezone, now);
}

/** True when the due date is today or within the next 7 days (the `due=week` filter). */
export function isDueWithinWeek(
  dateOnly: string | null | undefined,
  timezone: string,
  now: Date = new Date(),
): boolean {
  if (!dateOnly) return false;
  const today = todayInTimezone(timezone, now);
  return dateOnly >= today && dateOnly <= addDaysToDateOnly(today, 7);
}

/** "just now" / "5 min ago" / "3 h ago" / "2 d ago" — used for comment timestamps. */
export function relativeTime(iso: string, now: Date = new Date()): string {
  const then = new Date(iso);
  if (Number.isNaN(then.getTime())) return '';
  const seconds = Math.floor((now.getTime() - then.getTime()) / 1000);
  if (seconds < 45) return 'just now';
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${Math.max(minutes, 1)} min ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} h ago`;
  const days = Math.floor(hours / 24);
  if (days < 7) return `${days} d ago`;
  return formatDateOnly(iso.slice(0, 10));
}

/** `2025-01-15` → `Jan 15, 2025` (locale-stable, timezone-safe). */
export function formatDateOnly(dateOnly: string): string {
  const [year, month, day] = dateOnly.split('-').map((part) => Number.parseInt(part, 10));
  if (!year || !month || !day) return dateOnly;
  const months = [
    'Jan',
    'Feb',
    'Mar',
    'Apr',
    'May',
    'Jun',
    'Jul',
    'Aug',
    'Sep',
    'Oct',
    'Nov',
    'Dec',
  ];
  return `${months[month - 1] ?? ''} ${day}, ${year}`;
}

/** `2025-01-15` → `Jan 15` — the compact form used on task cards. */
export function formatDateOnlyShort(dateOnly: string): string {
  const [, month, day] = dateOnly.split('-').map((part) => Number.parseInt(part, 10));
  const months = [
    'Jan',
    'Feb',
    'Mar',
    'Apr',
    'May',
    'Jun',
    'Jul',
    'Aug',
    'Sep',
    'Oct',
    'Nov',
    'Dec',
  ];
  if (!month || !day) return dateOnly;
  return `${months[month - 1] ?? ''} ${day}`;
}
