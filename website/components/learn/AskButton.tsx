'use client';

import type { ReactNode } from 'react';
import { openChat } from '@/lib/chat';

/** Opens the website chat with a question already typed in (e.g. about the next training class). */
export default function AskButton({ message, children, variant = 'primary' }: { message: string; children: ReactNode; variant?: 'primary' | 'outline' | 'dark' }) {
  return (
    <button
      type="button"
      onClick={() => openChat(message)}
      className={`group inline-flex items-center justify-center gap-2 rounded-full border px-6 py-3 font-bold transition hover:-translate-y-0.5 ${
        variant === 'primary'
          ? 'border-gold bg-gold text-ink hover:bg-gold-hover'
          : variant === 'dark'
            ? 'border-white/20 bg-white/[0.06] text-white hover:border-white/40 hover:bg-white/10'
            : 'border-line bg-white text-ink hover:border-faint'
      }`}
    >
      <svg viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12Z" />
      </svg>
      {children}
    </button>
  );
}
