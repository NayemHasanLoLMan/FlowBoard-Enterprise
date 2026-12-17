import { AlertTriangle, CheckCircle2, Info, X } from 'lucide-react';
import type { ToastItem } from '../../types';

interface ToastStackProps {
  toasts: ToastItem[];
  onDismiss?: (id: string) => void;
}

export function ToastStack({ toasts, onDismiss }: ToastStackProps) {
  return (
    <div className="fixed bottom-20 lg:bottom-4 right-4 z-[80] space-y-2 pointer-events-none max-w-sm">
      {toasts.map((t) => {
        const isError = t.type === 'error';
        return (
          <div
            key={t.id}
            role={isError ? 'alert' : 'status'}
            aria-live={isError ? 'assertive' : 'polite'}
            className={`fb-toast-enter relative overflow-hidden pointer-events-auto flex items-center gap-3 px-4 py-3 rounded-2xl backdrop-blur-xl shadow-[0_14px_40px_rgba(0,0,0,0.35)] text-xs font-medium border ${
              isError
                ? 'bg-rose-600/92 text-white border-rose-400/40'
                : t.type === 'success'
                ? 'bg-slate-900/90 dark:bg-[#1f1e1c]/90 text-white border-white/12'
                : 'bg-indigo-600/92 text-white border-indigo-400/40'
            }`}
          >
            {isError ? (
              <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />
            ) : t.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-400 dark:text-emerald-600" aria-hidden="true" />
            ) : (
              <Info className="w-4 h-4 shrink-0" aria-hidden="true" />
            )}
            <span className="flex-1">{t.message}</span>
            {t.actionLabel && t.onAction && (
              <button
                type="button"
                onClick={() => {
                  t.onAction?.();
                  onDismiss?.(t.id);
                }}
                className="px-2.5 py-1 rounded-lg bg-white/15 hover:bg-white/25 text-white font-semibold text-xs shrink-0 transition-colors"
              >
                {t.actionLabel}
              </button>
            )}
            {onDismiss && (
              <button
                type="button"
                onClick={() => onDismiss(t.id)}
                aria-label="Dismiss notification"
                className="p-0.5 rounded opacity-80 hover:opacity-100 transition-opacity"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
            <div
              className="fb-toast-progress absolute bottom-0 left-0 right-0 h-[2px] bg-current opacity-30"
              aria-hidden="true"
            />
          </div>
        );
      })}
    </div>
  );
}
