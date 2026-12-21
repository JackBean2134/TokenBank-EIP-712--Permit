import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { AlertCircle, CheckCircle2, Info, LoaderCircle, X } from 'lucide-react';
import { shortHash } from '../lib/format';

type ToastKind = 'pending' | 'success' | 'error' | 'info';

export interface ToastInput {
  kind: ToastKind;
  title: string;
  message?: string;
  txHash?: string;
}

interface ToastItem extends ToastInput {
  id: number;
}

interface ToastContextValue {
  push: (toast: ToastInput) => number;
  update: (id: number, patch: Partial<ToastInput>) => void;
}

const ToastContext = createContext<ToastContextValue | null>(null);

export function useToast(): ToastContextValue {
  const value = useContext(ToastContext);
  if (!value) throw new Error('useToast must be used inside ToastProvider');
  return value;
}

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const nextId = useRef(1);
  const timers = useRef(new Map<number, number>());

  const dismiss = useCallback((id: number) => {
    const timer = timers.current.get(id);
    if (timer) {
      window.clearTimeout(timer);
      timers.current.delete(id);
    }
    setToasts((items) => items.filter((item) => item.id !== id));
  }, []);

  const schedule = useCallback(
    (id: number, kind: ToastKind) => {
      const existing = timers.current.get(id);
      if (existing) window.clearTimeout(existing);
      if (kind === 'pending') {
        timers.current.delete(id);
        return;
      }
      const ttl = kind === 'error' ? 9_000 : 6_000;
      timers.current.set(
        id,
        window.setTimeout(() => dismiss(id), ttl),
      );
    },
    [dismiss],
  );

  const push = useCallback(
    (toast: ToastInput) => {
      const id = nextId.current++;
      setToasts((items) => [...items.slice(-3), { ...toast, id }]);
      schedule(id, toast.kind);
      return id;
    },
    [schedule],
  );

  const update = useCallback(
    (id: number, patch: Partial<ToastInput>) => {
      setToasts((items) => items.map((item) => (item.id === id ? { ...item, ...patch } : item)));
      if (patch.kind) schedule(id, patch.kind);
    },
    [schedule],
  );

  const value = useMemo(() => ({ push, update }), [push, update]);

  return (
    <ToastContext.Provider value={value}>
      {children}
      <div className="toast-stack" aria-live="polite" aria-atomic="false">
        {toasts.map((toast) => (
          <div className={`toast toast-${toast.kind}`} key={toast.id} role="status">
            <span className="toast-icon">
              {toast.kind === 'pending' ? (
                <LoaderCircle size={18} className="spin" />
              ) : toast.kind === 'success' ? (
                <CheckCircle2 size={18} />
              ) : toast.kind === 'error' ? (
                <AlertCircle size={18} />
              ) : (
                <Info size={18} />
              )}
            </span>
            <div className="toast-body">
              <strong>{toast.title}</strong>
              {toast.message && <p>{toast.message}</p>}
              {toast.txHash && (
                <code className="toast-hash" title={toast.txHash}>
                  tx {shortHash(toast.txHash)}
                </code>
              )}
            </div>
            <button type="button" className="toast-close" onClick={() => dismiss(toast.id)} aria-label="关闭通知">
              <X size={15} />
            </button>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}