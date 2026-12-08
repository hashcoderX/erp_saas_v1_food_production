'use client';

import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import DownloadIcon from '@/components/ui/DownloadIcon';
import { brochures, type BrochureFile } from '@/lib/site';

type Variant = 'hero' | 'cta' | 'footer';

/**
 * Links to every brochure, highlighted so clients notice them. Clicking one previews it in a large window,
 * with tabs to switch to the other brochures and buttons to download or open it in a new tab. Each link
 * stays a real download link, so it still works before the page's scripts load or in a new tab.
 */
export default function Brochures({ variant }: { variant: Variant }) {
  const [openId, setOpenId] = useState<string | null>(null);

  const preview = (id: string) => (e: React.MouseEvent<HTMLAnchorElement>) => {
    // Let ctrl/cmd/shift/middle clicks do what the browser normally does with a link.
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
    e.preventDefault();
    setOpenId(id);
  };

  const links = brochures.map((b) => (
    <a key={b.id} href={b.href} download={b.fileName} onClick={preview(b.id)} aria-haspopup="dialog" className={triggerClass[variant]}>
      {variant === 'footer' ? (
        <>
          <span aria-hidden="true" className="brochure-glow grid size-9 place-items-center rounded-full border border-gold/60 bg-gold/15 text-gold transition group-hover:bg-gold group-hover:text-ink">
            <FileIcon />
          </span>
          <span className="grid leading-tight">
            <span className="text-xs font-medium text-white/50">{b.size}</span>
            <span className="text-gold group-hover:text-gold-hover">{b.labels.footer}</span>
          </span>
        </>
      ) : (
        <>
          <span aria-hidden="true" className="grid size-7 place-items-center rounded-full bg-gold text-ink">
            <FileIcon className="size-3.5" />
          </span>
          <span>{b.labels[variant]}</span>
          <span className="rounded-full bg-gold-soft px-2 py-0.5 text-xs font-bold text-gold-ink">{b.size}</span>
        </>
      )}
    </a>
  ));

  return (
    <>
      {variant === 'footer' ? (
        links.map((link, i) => <li key={brochures[i].id}>{link}</li>)
      ) : variant === 'hero' ? (
        <div className="-mt-1 mb-2 flex flex-wrap justify-center gap-2.5">{links}</div>
      ) : (
        links
      )}
      {openId && <BrochureModal initialId={openId} onClose={() => setOpenId(null)} />}
    </>
  );
}

const triggerClass: Record<Variant, string> = {
  hero:
    'brochure-glow group inline-flex items-center gap-2 rounded-full border border-gold bg-white py-1.5 pr-2 pl-1.5 text-sm font-bold text-ink transition hover:-translate-y-0.5 hover:bg-gold-soft',
  cta:
    'brochure-glow group inline-flex items-center justify-center gap-2 rounded-full border border-gold bg-gold-soft py-2.5 pr-3 pl-2 font-bold text-ink transition hover:-translate-y-0.5 hover:bg-gold-ring',
  footer: 'group inline-flex items-center gap-3 font-semibold text-white transition',
};

function BrochureModal({ initialId, onClose }: { initialId: string; onClose: () => void }) {
  const closeRef = useRef<HTMLButtonElement>(null);
  const [current, setCurrent] = useState<BrochureFile>(() => brochures.find((b) => b.id === initialId) ?? brochures[0]);
  const [loaded, setLoaded] = useState(false);

  const show = (b: BrochureFile) => {
    if (b.id === current.id) return;
    setLoaded(false);
    setCurrent(b);
  };

  // Escape closes; the page behind doesn't scroll; focus goes into the window and back to the link afterwards.
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    closeRef.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      document.body.style.overflow = overflow;
      previous?.focus();
    };
  }, [onClose]);

  return createPortal(
    <div className="fixed inset-0 z-[100] flex items-center justify-center p-2 sm:p-5" role="presentation">
      <button type="button" aria-label="Close brochure" tabIndex={-1} onClick={onClose} className="brochure-backdrop absolute inset-0 bg-ink/70 backdrop-blur-sm" />
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="brochure-title"
        className="brochure-panel relative flex h-[94dvh] w-full max-w-[1400px] flex-col overflow-hidden rounded-[22px] bg-white shadow-[0_40px_120px_-30px_rgba(0,0,0,0.6)] ring-1 ring-line"
      >
        <header className="flex flex-wrap items-center gap-3 border-b border-line bg-surface px-4 py-3 sm:px-5">
          <span aria-hidden="true" className="grid size-10 shrink-0 place-items-center rounded-xl bg-gold text-ink">
            <FileIcon className="size-5" />
          </span>
          <div className="mr-auto min-w-0">
            <h2 id="brochure-title" className="truncate text-base font-bold text-ink sm:text-lg">
              {current.title}
            </h2>
            <p className="truncate text-xs text-muted">
              {current.fileName} · {current.size}
            </p>
          </div>
          <a
            href={current.href}
            target="_blank"
            rel="noopener"
            className="hidden items-center gap-1.5 rounded-full border border-line bg-white px-4 py-2 text-sm font-bold text-ink transition hover:border-faint sm:inline-flex"
          >
            Open in new tab ↗
          </a>
          <a
            href={current.href}
            download={current.fileName}
            className="inline-flex items-center gap-1.5 rounded-full border border-gold bg-gold px-4 py-2 text-sm font-bold text-ink transition hover:bg-gold-hover"
          >
            <DownloadIcon />
            Download
          </a>
          <button
            ref={closeRef}
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="grid size-9 place-items-center rounded-full text-muted transition hover:bg-line/60 hover:text-ink focus-visible:outline-2 focus-visible:outline-gold"
          >
            <svg viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
              <path d="M6 6l12 12M18 6 6 18" />
            </svg>
          </button>
        </header>

        {brochures.length > 1 && (
          <nav aria-label="Brochures" className="flex gap-1.5 overflow-x-auto border-b border-line bg-white px-3 py-2 sm:px-5">
            {brochures.map((b) => {
              const active = b.id === current.id;
              return (
                <button
                  key={b.id}
                  type="button"
                  onClick={() => show(b)}
                  aria-current={active ? 'true' : undefined}
                  className={`inline-flex shrink-0 items-center gap-2 rounded-full border px-3.5 py-1.5 text-sm font-bold transition ${
                    active ? 'border-gold bg-gold-soft text-ink' : 'border-line bg-white text-muted hover:border-faint hover:text-ink'
                  }`}
                >
                  <FileIcon className="size-3.5" />
                  {b.title}
                  <span className="text-xs font-medium text-muted">{b.size.replace('PDF, ', '')}</span>
                </button>
              );
            })}
          </nav>
        )}

        <div className="relative flex-1 bg-[#525659]">
          {!loaded && (
            <div className="absolute inset-0 grid place-items-center text-sm font-medium text-white/80">
              <span className="inline-flex items-center gap-2">
                <span className="size-4 animate-spin rounded-full border-2 border-white/30 border-t-white" aria-hidden="true" />
                Loading the brochure…
              </span>
            </div>
          )}
          <iframe
            key={current.id}
            src={`${current.href}#view=FitH&toolbar=1`}
            title={current.title}
            onLoad={() => setLoaded(true)}
            className="relative size-full border-0"
          />
        </div>

        {/* Some phones can't show a PDF inside a page: they get the file directly. */}
        <p className="border-t border-line px-4 py-2 text-center text-xs text-muted sm:hidden">
          Can&apos;t see it?{' '}
          <a href={current.href} target="_blank" rel="noopener" className="font-bold text-ink underline underline-offset-2">
            Open the brochure
          </a>{' '}
          or tap Download.
        </p>
      </div>
    </div>,
    document.body,
  );
}

function FileIcon({ className = 'size-4' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8Z" />
      <path d="M14 3v5h5" />
      <path d="M9 13h6M9 17h4" />
    </svg>
  );
}
