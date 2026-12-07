import type { ReactNode } from 'react';

/** The design's rounded, bordered panel. */
export default function Card({ className = '', children, dark = false }: { className?: string; children: ReactNode; dark?: boolean }) {
  return (
    <article className={`overflow-hidden rounded-3xl border p-5 sm:p-7 ${dark ? 'border-ink bg-ink text-white' : 'border-line bg-white'} ${className}`}>
      {children}
    </article>
  );
}

/** Grey inset box used for short facts inside a card. */
export function Inset({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <div className={`grid gap-1 rounded-xl bg-surface p-4 text-sm ${className}`}>{children}</div>;
}

/** Small rounded label. */
export function Chip({ children }: { children: ReactNode }) {
  return <span className="rounded-full border border-line px-3 py-1.5 text-xs">{children}</span>;
}
