import { TASK_KEY_REGEX } from '../constants/limits';

/** `formatTaskKey('GEN', 12)` → `'GEN-12'` (§10.4). */
export function formatTaskKey(prefix: string, keyNumber: number): string {
  return `${prefix.toUpperCase()}-${keyNumber}`;
}

export interface ParsedTaskKey {
  prefix: string;
  number: number;
}

/** `parseTaskKey('GEN-12')` → `{prefix:'GEN', number:12}`; invalid input → `null`. */
export function parseTaskKey(key: string): ParsedTaskKey | null {
  if (!TASK_KEY_REGEX.test(key)) return null;
  const dash = key.lastIndexOf('-');
  const prefix = key.slice(0, dash);
  const number = Number.parseInt(key.slice(dash + 1), 10);
  if (!Number.isFinite(number) || number <= 0) return null;
  return { prefix, number };
}

export function isValidTaskKey(key: string): boolean {
  return parseTaskKey(key) !== null;
}
