'use client';

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
} from 'react';

/**
 * In-app feedback: toasts (`notify`) and promise-based confirm dialogs (`askConfirm`).
 * Replaces native window.alert / window.confirm so messages match the BetRollover UI
 * on every device and respect light/dark theme.
 */

export type ToastTone = 'success' | 'error' | 'info';

export type ConfirmOptions = {
  message: string;
  title?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  tone?: 'default' | 'danger';
};

type ToastItem = { id: number; tone: ToastTone; message: string };

type Notify = ((message: string, tone?: ToastTone) => void) & {
  success: (message: string) => void;
  error: (message: string) => void;
  info: (message: string) => void;
};

type PendingConfirm = ConfirmOptions & { resolve: (value: boolean) => void };

export type AppFeedbackApi = {
  notify: Notify;
  askConfirm: (input: string | ConfirmOptions) => Promise<boolean>;
};

const FALLBACK_API: AppFeedbackApi = (() => {
  const notify = ((message: string) => {
    if (typeof window !== 'undefined') window.console.info(message);
  }) as Notify;
  notify.success = notify.error = notify.info = (message: string) => notify(message);
  return {
    notify,
    askConfirm: async (input) => {
      const message = typeof input === 'string' ? input : input.message;
      return typeof window !== 'undefined' ? window.confirm(message) : false;
    },
  };
})();

const AppFeedbackContext = createContext<AppFeedbackApi | null>(null);

/** Access toast + confirm helpers. Safe to call anywhere under the root layout. */
export function useAppFeedback(): AppFeedbackApi {
  return useContext(AppFeedbackContext) ?? FALLBACK_API;
}

const TOAST_MS: Record<ToastTone, number> = { success: 4000, info: 4500, error: 6500 };
const MAX_TOASTS = 3;

export function AppFeedbackProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [dialog, setDialog] = useState<PendingConfirm | null>(null);
  const idRef = useRef(0);
  const dialogRef = useRef<PendingConfirm | null>(null);

  const dismissToast = useCallback((id: number) => {
    setToasts((items) => items.filter((item) => item.id !== id));
  }, []);

  const pushToast = useCallback(
    (message: string, tone: ToastTone = 'info') => {
      const id = ++idRef.current;
      setToasts((items) => [...items.slice(-(MAX_TOASTS - 1)), { id, tone, message }]);
      window.setTimeout(() => dismissToast(id), TOAST_MS[tone]);
    },
    [dismissToast],
  );

  const notify = useMemo(() => {
    const fn = ((message: string, tone?: ToastTone) => pushToast(message, tone)) as Notify;
    fn.success = (message) => pushToast(message, 'success');
    fn.error = (message) => pushToast(message, 'error');
    fn.info = (message) => pushToast(message, 'info');
    return fn;
  }, [pushToast]);

  const askConfirm = useCallback((input: string | ConfirmOptions) => {
    const options: ConfirmOptions = typeof input === 'string' ? { message: input } : input;
    return new Promise<boolean>((resolve) => {
      // A new request replaces any dialog still open: treat the old one as cancelled.
      dialogRef.current?.resolve(false);
      const pending: PendingConfirm = { ...options, resolve };
      dialogRef.current = pending;
      setDialog(pending);
    });
  }, []);

  const closeDialog = useCallback((value: boolean) => {
    const current = dialogRef.current;
    dialogRef.current = null;
    setDialog(null);
    current?.resolve(value);
  }, []);

  const api = useMemo<AppFeedbackApi>(() => ({ notify, askConfirm }), [notify, askConfirm]);

  return (
    <AppFeedbackContext.Provider value={api}>
      {children}
      <ToastStack toasts={toasts} onDismiss={dismissToast} />
      {dialog && <ConfirmDialog key="confirm" pending={dialog} onClose={closeDialog} />}
    </AppFeedbackContext.Provider>
  );
}

function ToastStack({ toasts, onDismiss }: { toasts: ToastItem[]; onDismiss: (id: number) => void }) {
  const dismissLabel =
    typeof document !== 'undefined' && document.documentElement.lang === 'fr'
      ? 'Fermer la notification'
      : 'Dismiss notification';
  return (
    <div
      className="pointer-events-none fixed inset-x-0 z-[120] flex flex-col items-center gap-2 px-4"
      style={{ top: 'var(--br-toast-top)' }}
    >
      {toasts.map((toast) => (
        <div
          key={toast.id}
          role={toast.tone === 'error' ? 'alert' : 'status'}
          aria-live={toast.tone === 'error' ? 'assertive' : 'polite'}
          className="pointer-events-auto flex w-full max-w-md items-start gap-3 rounded-[var(--radius)] border border-[var(--separator)] bg-[var(--card-elevated)] px-4 py-3 shadow-card-hover animate-fade-in"
        >
          <span
            aria-hidden
            className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[11px] font-bold text-white ${
              toast.tone === 'success'
                ? 'bg-[var(--primary)]'
                : toast.tone === 'error'
                  ? 'bg-[var(--destructive)]'
                  : 'bg-[var(--text-muted)]'
            }`}
          >
            {toast.tone === 'success' ? '✓' : toast.tone === 'error' ? '!' : 'i'}
          </span>
          <p className="min-w-0 flex-1 whitespace-pre-line break-words text-sm font-medium text-[var(--text)]">
            {toast.message}
          </p>
          <button
            type="button"
            onClick={() => onDismiss(toast.id)}
            aria-label={dismissLabel}
            className="-my-1 -mr-1 flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[var(--text-muted)] hover:bg-[var(--fill-secondary)]"
          >
            <span aria-hidden className="text-lg leading-none">×</span>
          </button>
        </div>
      ))}
    </div>
  );
}

function ConfirmDialog({
  pending,
  onClose,
}: {
  pending: PendingConfirm;
  onClose: (value: boolean) => void;
}) {
  const titleId = useId();
  const descId = useId();
  const cancelRef = useRef<HTMLButtonElement>(null);
  const confirmRef = useRef<HTMLButtonElement>(null);
  const isDanger = pending.tone === 'danger';

  useEffect(() => {
    // Destructive actions start focus on Cancel so Enter never deletes by accident.
    (isDanger ? cancelRef.current : confirmRef.current)?.focus();
  }, [isDanger]);

  const onKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      onClose(false);
      return;
    }
    if (event.key === 'Tab') {
      // Only two actions: keep focus cycling inside the dialog.
      const active = document.activeElement;
      if (event.shiftKey && active === cancelRef.current) {
        event.preventDefault();
        confirmRef.current?.focus();
      } else if (!event.shiftKey && active === confirmRef.current) {
        event.preventDefault();
        cancelRef.current?.focus();
      }
    }
  };

  return (
    <div
      className="fixed inset-0 z-[130] flex items-end justify-center bg-black/50 p-4 sm:items-center"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose(false);
      }}
    >
      <div
        role="alertdialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={descId}
        onKeyDown={onKeyDown}
        className="w-full max-w-md rounded-[var(--radius-lg)] border border-[var(--separator)] bg-[var(--card)] p-5 shadow-card-hover sm:p-6"
      >
        <h2 id={titleId} className="text-base font-semibold text-[var(--text)]">
          {pending.title ?? (isDanger ? 'Are you sure?' : 'Please confirm')}
        </h2>
        <p id={descId} className="mt-2 whitespace-pre-line text-sm leading-relaxed text-[var(--text-muted)]">
          {pending.message}
        </p>
        <div className="mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <button
            ref={cancelRef}
            type="button"
            onClick={() => onClose(false)}
            className="min-h-[44px] rounded-[var(--radius)] border border-[var(--separator)] px-4 text-sm font-semibold text-[var(--text)] hover:bg-[var(--fill-secondary)]"
          >
            {pending.cancelLabel ?? 'Cancel'}
          </button>
          <button
            ref={confirmRef}
            type="button"
            onClick={() => onClose(true)}
            className={`min-h-[44px] rounded-[var(--radius)] px-4 text-sm font-semibold text-white ${
              isDanger ? 'bg-[var(--destructive)] hover:opacity-90' : 'bg-[var(--primary)] hover:bg-[var(--primary-hover)]'
            }`}
          >
            {pending.confirmLabel ?? (isDanger ? 'Yes, continue' : 'OK')}
          </button>
        </div>
      </div>
    </div>
  );
}
