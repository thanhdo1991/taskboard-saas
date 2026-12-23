import { Alert, Button, Snackbar } from '@mui/material';
import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';

/**
 * §5.3 — the single snackbar queue. One toast is visible at a time; the rest wait their turn.
 * Copy always arrives already translated (`t('error.' + err.code)`), never a raw server string.
 */

export type ToastSeverity = 'success' | 'error' | 'info' | 'warning';

export interface ToastAction {
  label: string;
  onClick: () => void;
}

export interface ToastOptions {
  message: string;
  severity?: ToastSeverity;
  action?: ToastAction;
  autoHideMs?: number;
}

export interface ToastContextValue {
  enqueue: (options: ToastOptions) => void;
  dismiss: () => void;
}

interface QueuedToast extends ToastOptions {
  id: number;
  severity: ToastSeverity;
}

const ToastContext = createContext<ToastContextValue | null>(null);

const DEFAULT_AUTO_HIDE_MS = 6000;

export function ToastProvider({ children }: { children: ReactNode }): JSX.Element {
  const [queue, setQueue] = useState<QueuedToast[]>([]);
  const counter = useRef(0);

  const enqueue = useCallback((options: ToastOptions) => {
    counter.current += 1;
    const next: QueuedToast = {
      ...options,
      id: counter.current,
      severity: options.severity ?? 'info',
    };
    setQueue((previous) => [...previous, next]);
  }, []);

  const dismiss = useCallback(() => {
    setQueue((previous) => previous.slice(1));
  }, []);

  const value = useMemo<ToastContextValue>(() => ({ enqueue, dismiss }), [enqueue, dismiss]);

  const current = queue[0] ?? null;

  const handleClose = useCallback((_event?: unknown, reason?: string) => {
    if (reason === 'clickaway') return;
    setQueue((previous) => previous.slice(1));
  }, []);

  return (
    <ToastContext.Provider value={value}>
      {children}
      <Snackbar
        key={current?.id ?? 'idle'}
        open={current !== null}
        autoHideDuration={current?.autoHideMs ?? DEFAULT_AUTO_HIDE_MS}
        onClose={handleClose}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'center' }}
      >
        {current ? (
          <Alert
            severity={current.severity}
            variant="filled"
            onClose={handleClose}
            action={
              current.action ? (
                <Button
                  color="inherit"
                  size="small"
                  onClick={() => {
                    current.action?.onClick();
                    handleClose();
                  }}
                >
                  {current.action.label}
                </Button>
              ) : undefined
            }
          >
            {current.message}
          </Alert>
        ) : (
          <span aria-hidden="true" />
        )}
      </Snackbar>
    </ToastContext.Provider>
  );
}

export function useToast(): ToastContextValue {
  const context = useContext(ToastContext);
  if (!context) {
    throw new Error('useToast must be used inside <ToastProvider>.');
  }
  return context;
}
