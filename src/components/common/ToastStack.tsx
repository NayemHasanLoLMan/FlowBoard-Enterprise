import { AlertCircle, CheckCircle2 } from 'lucide-react';
import type { ToastItem } from '../../types';

export function ToastStack({ toasts }: { toasts: ToastItem[] }) {
  return (
    <div className="fixed bottom-4 right-4 z-[80] flex flex-col gap-2 pointer-events-none" aria-live="polite">
      {toasts.map((t) => (
        <div
          key={t.id}
          className={`pointer-events-auto px-4 py-2.5 rounded-xl shadow-lg text-xs font-semibold flex items-center gap-2 ${
            t.type === 'error'
              ? 'bg-rose-600 text-white'
              : t.type === 'success'
              ? 'bg-emerald-600 text-white'
              : 'bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900'
          }`}
        >
          {t.type === 'error' ? <AlertCircle className="w-3.5 h-3.5" /> : <CheckCircle2 className="w-3.5 h-3.5" />}
          <span>{t.message}</span>
        </div>
      ))}
    </div>
  );
}
