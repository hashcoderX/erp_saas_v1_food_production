'use client';

import { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';

type Options = {
  title: string;
  message?: string;
  confirmLabel?: string;
  placeholder?: string;
};

function ReasonDialog({ title, message, confirmLabel = 'Delete', placeholder, onDone }: Options & { onDone: (reason: string | null) => void }) {
  const [reason, setReason] = useState('');
  const ref = useRef<HTMLTextAreaElement>(null);
  const ok = reason.trim().length >= 5;

  useEffect(() => {
    ref.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onDone(null);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onDone]);

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-stone-950/50 p-4" role="dialog" aria-modal="true" aria-labelledby="reason-title">
      <div className="w-full max-w-md overflow-hidden rounded-lg bg-white shadow-xl">
        <div className="px-5 pt-5">
          <h3 id="reason-title" className="text-base font-semibold text-stone-900">
            {title}
          </h3>
          {message && <p className="mt-2 text-sm text-stone-600">{message}</p>}
          <label className="mt-4 block">
            <span className="mb-1 block text-sm font-medium text-stone-700">
              Reason <span className="text-rose-600">*</span>
            </span>
            <textarea
              ref={ref}
              rows={3}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder={placeholder || 'e.g. Entered twice by mistake'}
              className="w-full rounded-md border border-stone-300 px-3 py-2 text-sm text-stone-900 focus:border-stone-500 focus:outline-none focus:ring-1 focus:ring-stone-500"
            />
            <span className="mt-1 block text-xs text-stone-500">Kept in the audit log with your name and the time.</span>
          </label>
        </div>
        <div className="mt-5 flex justify-end gap-2 border-t border-stone-200 bg-stone-50 px-5 py-3">
          <button type="button" onClick={() => onDone(null)} className="rounded-md border border-stone-300 bg-white px-4 py-2 text-sm font-medium text-stone-700 hover:bg-stone-50">
            Cancel
          </button>
          <button
            type="button"
            disabled={!ok}
            onClick={() => onDone(reason.trim())}
            className="rounded-md bg-rose-600 px-4 py-2 text-sm font-medium text-white hover:bg-rose-700 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}

/**
 * Ask for a reason before deleting a money record (the server requires one and keeps it in the audit log).
 * Resolves to the reason, or null when cancelled.
 */
export function askReason(options: Options): Promise<string | null> {
  return new Promise((resolve) => {
    if (typeof document === 'undefined') {
      resolve(null);
      return;
    }
    const host = document.createElement('div');
    document.body.appendChild(host);
    const root = createRoot(host);
    const done = (reason: string | null) => {
      root.unmount();
      host.remove();
      resolve(reason);
    };
    root.render(<ReasonDialog {...options} onDone={done} />);
  });
}
