import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';

export interface ConfirmOptions {
  title: string;
  message?: string;
  confirmLabel: string;
  cancelLabel?: string;
  /** Red confirm button, for deleting. */
  destructive?: boolean;
  /**
   * sheet: iOS action sheet sliding up from the bottom (for destructive actions).
   * alert: centred iOS alert (for questions).
   */
  variant?: 'sheet' | 'alert';
}

export interface ToastOptions {
  text: string;
  actionLabel?: string;
  onAction?: () => void;
}

interface DialogApi {
  confirm: (options: ConfirmOptions) => Promise<boolean>;
  toast: (options: ToastOptions | string) => void;
}

const DialogContext = createContext<DialogApi | null>(null);

export function useDialogs(): DialogApi {
  const api = useContext(DialogContext);
  if (!api) throw new Error('useDialogs must be used inside <DialogProvider>');
  return api;
}

const TOAST_MS = 4000;
const EXIT_MS = 180;

interface PendingConfirm extends ConfirmOptions {
  resolve: (value: boolean) => void;
}

function ConfirmView({ pending, onClose }: { pending: PendingConfirm; onClose: (ok: boolean) => void }) {
  const [leaving, setLeaving] = useState(false);
  const confirmRef = useRef<HTMLButtonElement>(null);
  const variant = pending.variant ?? (pending.destructive ? 'sheet' : 'alert');

  const finish = useCallback(
    (ok: boolean) => {
      setLeaving(true);
      window.setTimeout(() => onClose(ok), EXIT_MS);
    },
    [onClose],
  );

  useEffect(() => {
    confirmRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') finish(false);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [finish]);

  const cancelLabel = pending.cancelLabel ?? 'Huỷ';

  return (
    <div className={`dialog-backdrop ${leaving ? 'leaving' : ''}`} onPointerDown={() => finish(false)}>
      {variant === 'sheet' ? (
        <div
          className="action-sheet"
          role="alertdialog"
          aria-modal="true"
          aria-labelledby="dialog-title"
          onPointerDown={(e) => e.stopPropagation()}
        >
          <div className="sheet-group">
            <div className="sheet-header">
              <div id="dialog-title" className="sheet-title">
                {pending.title}
              </div>
              {pending.message && <div className="sheet-message">{pending.message}</div>}
            </div>
            <button
              ref={confirmRef}
              type="button"
              className={`sheet-button ${pending.destructive ? 'destructive' : ''}`}
              onClick={() => finish(true)}
            >
              {pending.confirmLabel}
            </button>
          </div>
          <div className="sheet-group">
            <button type="button" className="sheet-button cancel" onClick={() => finish(false)}>
              {cancelLabel}
            </button>
          </div>
        </div>
      ) : (
        <div
          className="ios-alert"
          role="alertdialog"
          aria-modal="true"
          aria-labelledby="dialog-title"
          onPointerDown={(e) => e.stopPropagation()}
        >
          <div className="alert-body">
            <div id="dialog-title" className="alert-title">
              {pending.title}
            </div>
            {pending.message && <div className="alert-message">{pending.message}</div>}
          </div>
          <div className="alert-actions">
            <button type="button" onClick={() => finish(false)}>
              {cancelLabel}
            </button>
            <button
              ref={confirmRef}
              type="button"
              className={pending.destructive ? 'destructive' : 'preferred'}
              onClick={() => finish(true)}
            >
              {pending.confirmLabel}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

export function DialogProvider({ children }: { children: ReactNode }) {
  const [pending, setPending] = useState<PendingConfirm | null>(null);
  const [toast, setToast] = useState<(ToastOptions & { id: number }) | null>(null);
  const toastTimer = useRef<number | undefined>(undefined);

  const confirm = useCallback(
    (options: ConfirmOptions) =>
      new Promise<boolean>((resolve) => setPending({ ...options, resolve })),
    [],
  );

  const showToast = useCallback((options: ToastOptions | string) => {
    const value = typeof options === 'string' ? { text: options } : options;
    window.clearTimeout(toastTimer.current);
    setToast({ ...value, id: Date.now() });
    toastTimer.current = window.setTimeout(() => setToast(null), TOAST_MS);
  }, []);

  const close = useCallback(
    (ok: boolean) => {
      pending?.resolve(ok);
      setPending(null);
    },
    [pending],
  );

  return (
    <DialogContext.Provider value={{ confirm, toast: showToast }}>
      {children}
      {pending && <ConfirmView key={pending.title} pending={pending} onClose={close} />}
      {toast && (
        <div key={toast.id} className="toast" role="status">
          <span>{toast.text}</span>
          {toast.actionLabel && (
            <button
              type="button"
              onClick={() => {
                toast.onAction?.();
                setToast(null);
              }}
            >
              {toast.actionLabel}
            </button>
          )}
        </div>
      )}
    </DialogContext.Provider>
  );
}
