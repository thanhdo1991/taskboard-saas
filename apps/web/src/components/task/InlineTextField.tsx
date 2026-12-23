import { TextField } from '@mui/material';
import { useEffect, useId, useRef, useState, type Ref } from 'react';
import { useTranslation } from 'react-i18next';

/**
 * T-31 / §5.7 — a single-value blur-to-save control. It does **not** use react-hook-form
 * (the value is one field, not a form); validation comes from the shared schema fragment the
 * caller passes in, so the rule is the same one the API enforces.
 *
 * `aria-busy` while saving, `aria-describedby` → the "Saved" text, `role="alert"` on errors,
 * and the draft reverts when the save is rejected.
 */

export interface InlineTextFieldProps {
  label: string;
  value: string;
  /** Rejects when the server refused: the draft then reverts to `value`. */
  onSave: (next: string) => Promise<void>;
  multiline?: boolean;
  maxLength?: number;
  placeholder?: string;
  disabled?: boolean;
  inputRef?: Ref<HTMLInputElement | HTMLTextAreaElement>;
  /** Returns an error message, or `null` when the draft is valid. */
  validate?: (value: string) => string | null;
  testId?: string;
}

const SAVED_INDICATOR_MS = 1500;

export function InlineTextField({
  label,
  value,
  onSave,
  multiline = false,
  maxLength,
  placeholder,
  disabled = false,
  inputRef,
  validate,
  testId,
}: InlineTextFieldProps): JSX.Element {
  const { t } = useTranslation();
  const hintId = useId();
  const [draft, setDraft] = useState(value);
  const [focused, setFocused] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const savedTimer = useRef<number | null>(null);

  useEffect(() => {
    if (!focused) setDraft(value);
  }, [value, focused]);

  useEffect(
    () => () => {
      if (savedTimer.current !== null) window.clearTimeout(savedTimer.current);
    },
    [],
  );

  const commit = async (): Promise<void> => {
    const next = multiline ? draft : draft.trim();
    if (next === value) {
      setDraft(value);
      return;
    }

    const validationError = validate?.(next) ?? null;
    if (validationError) {
      setError(validationError);
      setDraft(value);
      return;
    }

    setError(null);
    setSaving(true);
    try {
      await onSave(next);
      setSaved(true);
      if (savedTimer.current !== null) window.clearTimeout(savedTimer.current);
      savedTimer.current = window.setTimeout(() => {
        setSaved(false);
        savedTimer.current = null;
      }, SAVED_INDICATOR_MS);
    } catch {
      setDraft(value);
      setError(t('component.inlineField.error'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="flex flex-col gap-1">
      <TextField
        label={label}
        value={draft}
        onChange={(event) => setDraft(event.target.value)}
        onFocus={() => setFocused(true)}
        onBlur={() => {
          setFocused(false);
          void commit();
        }}
        onKeyDown={(event) => {
          if (event.key === 'Escape') {
            // Revert this field; do not let the drawer treat Esc as "close".
            event.preventDefault();
            event.stopPropagation();
            setDraft(value);
            setError(null);
            (event.target as HTMLElement).blur();
            return;
          }
          if (event.key === 'Enter' && !multiline) {
            event.preventDefault();
            (event.target as HTMLElement).blur();
          }
        }}
        multiline={multiline}
        minRows={multiline ? 3 : undefined}
        maxRows={multiline ? 12 : undefined}
        fullWidth
        disabled={disabled}
        placeholder={placeholder}
        inputRef={inputRef}
        error={Boolean(error)}
        helperText={error ?? undefined}
        inputProps={{
          maxLength,
          'aria-busy': saving,
          'aria-describedby': saved ? hintId : undefined,
          'data-testid': testId,
        }}
      />
      <span
        id={hintId}
        role="status"
        className="min-h-4 text-xs text-state-success"
        data-testid={testId ? `${testId}-saved` : undefined}
      >
        {saved ? t('component.inlineField.saved') : ''}
      </span>
    </div>
  );
}
