import { useEffect, useId, useRef } from 'react';
import type { ConfirmDialogState } from '../../types';

interface ConfirmDialogProps {
  dialog: ConfirmDialogState | null;
  onClose: () => void;
}

export function ConfirmDialog({ dialog, onClose }: ConfirmDialogProps) {
  const titleId = useId();
  const descId = useId();
  const cancelBtnRef = useRef<HTMLButtonElement>(null);
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    if (!dialog) return;
    const prevFocus = document.activeElement as HTMLElement | null;
    cancelBtnRef.current?.focus();

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopImmediatePropagation();
        e.stopPropagation();
        onCloseRef.current();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => {
      window.removeEventListener('keydown', onKeyDown, true);
      prevFocus?.focus?.();
    };
  }, [dialog]);

  if (!dialog) return null;

  const isPrimary = dialog.variant === 'primary';

  return (
    <div className="fixed inset-0 z-[70] flex items-end sm:items-center justify-center p-0 sm:p-4">
      <div
        className="fb-modal-backdrop absolute inset-0 bg-slate-950/65 backdrop-blur-md"
        onClick={onClose}
        aria-hidden="true"
      />
      <div
        role="alertdialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={descId}
        className="fb-modal-enter fb-glass relative w-full max-w-md border border-slate-200/80 dark:border-white/12 rounded-t-2xl sm:rounded-2xl shadow-[0_28px_80px_rgba(0,0,0,0.55)] p-6"
      >
        <h3 id={titleId} className="font-display text-2xl font-normal tracking-[-0.015em] text-slate-900 dark:text-slate-50">
          {dialog.title}
        </h3>
        <p id={descId} className="text-sm text-slate-600 dark:text-slate-400 mt-2 leading-relaxed">
          {dialog.message}
        </p>
        <div className="flex justify-end gap-2.5 mt-6">
          <button ref={cancelBtnRef} type="button" onClick={onClose} className="fb-btn-glass">
            Cancel
          </button>
          <button
            type="button"
            onClick={() => {
              dialog.onConfirm();
              onClose();
            }}
            className={
              isPrimary
                ? 'fb-btn-primary'
                : 'fb-btn-primary !bg-rose-600 hover:!bg-rose-500 !shadow-[0_6px_20px_-6px_rgba(180,46,46,0.6)]'
            }
          >
            {dialog.confirmLabel || 'Confirm'}
          </button>
        </div>
      </div>
    </div>
  );
}
