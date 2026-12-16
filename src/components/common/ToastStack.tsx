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
            className={`fb-toast-enter relative overflow-hidden pointer-events-auto flex items-center gap-2.5 px-4 py-2.5 rounded-xl shadow-lg text-xs font-medium border ${
              isError
                ? 'bg-rose-600 text-white border-rose-500'
                : t.type === 'success'
                ? 'bg-slate-900 dark:bg-white text-white dark:text-slate-900 border-slate-800 dark:border-slate-200'
                : 'bg-indigo-600 text-white border-indigo-500'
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
