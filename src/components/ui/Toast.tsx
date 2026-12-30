import React, { useEffect, useState } from 'react';
import { AlertCircle, CheckCircle2, Info, X } from 'lucide-react';

export type ToastTone = 'success' | 'info' | 'error';

export interface ToastItem {
  id: string;
  message: string;
  tone: ToastTone;
}

type ToastListener = (toast: ToastItem) => void;
const listeners = new Set<ToastListener>();

export function showToast(message: string, tone: ToastTone = 'success'): void {
  const item: ToastItem = {
    id: `toast-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    message,
    tone,
  };
  for (const listener of listeners) {
    listener(item);
  }
}

export const ToastViewport: React.FC = () => {
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  useEffect(() => {
    const onToast: ToastListener = (item) => {
      setToasts((prev) => [...prev.slice(-3), item]);
      window.setTimeout(() => {
        setToasts((prev) => prev.filter((t) => t.id !== item.id));
      }, 3600);
    };
    listeners.add(onToast);
    return () => {
      listeners.delete(onToast);
    };
  }, []);

  if (toasts.length === 0) return null;

  return (
    <div
      aria-live="polite"
      className="fixed bottom-20 lg:bottom-5 right-4 z-[60] flex flex-col gap-2 max-w-sm w-[calc(100vw-2rem)] pointer-events-none kcn-print-hidden"
    >
      {toasts.map((item) => (
        <div
          key={item.id}
          role="status"
          className={`pointer-events-auto flex items-center gap-2.5 rounded-lg border px-3.5 py-2.5 text-sm shadow-xl backdrop-blur-sm ${
            item.tone === 'error'
              ? 'border-[var(--kcn-danger)]/50 bg-[var(--kcn-surface)] text-[var(--kcn-danger)]'
              : item.tone === 'info'
                ? 'border-[var(--kcn-accent)]/50 bg-[var(--kcn-surface)] text-[var(--kcn-text)]'
                : 'border-[var(--kcn-ok)]/50 bg-[var(--kcn-surface)] text-[var(--kcn-text)]'
          }`}
        >
          {item.tone === 'error' ? (
            <AlertCircle className="w-4 h-4 shrink-0 text-[var(--kcn-danger)]" aria-hidden="true" />
          ) : item.tone === 'info' ? (
            <Info className="w-4 h-4 shrink-0 text-[var(--kcn-accent)]" aria-hidden="true" />
          ) : (
            <CheckCircle2 className="w-4 h-4 shrink-0 text-[var(--kcn-ok)]" aria-hidden="true" />
          )}
          <span className="flex-1 text-xs sm:text-sm font-medium leading-snug">
            {item.message}
          </span>
          <button
            type="button"
            aria-label="Dismiss"
            onClick={() => setToasts((prev) => prev.filter((t) => t.id !== item.id))}
            className="p-0.5 text-[var(--kcn-text-muted)] hover:text-[var(--kcn-text)] cursor-pointer"
          >
            <X className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        </div>
      ))}
    </div>
  );
};
