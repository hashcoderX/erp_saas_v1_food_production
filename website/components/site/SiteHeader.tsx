'use client';

import Link from 'next/link';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { usePathname } from 'next/navigation';
import Brand from './Brand';
import Container from '@/components/ui/Container';
import { demoAction, mainNav, primaryAction, type NavItem } from '@/lib/site';

/** Scrolled further than this (px): the bar gets its frosted look and shadow. */
const FLOAT_AFTER = 16;

/**
 * Sticky, full-width header that keeps the same size at all times; once the page scrolls it turns frosted with a
 * soft shadow. A soft pill slides under the link the mouse is on,
 * or under the section being read on the home page; a thin line along the bar shows how far down the page you are.
 * Below 1280px the links move into a menu card opened by the menu button ("Book a demo" shows from 1536px).
 */
export default function SiteHeader({ showCustomers = false }: { showCustomers?: boolean }) {
  const nav = useMemo(() => mainNav.filter((i) => showCustomers || i.href !== '/#customers'), [showCustomers]);
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const [floating, setFloating] = useState(false);
  const [section, setSection] = useState('');
  const [hovered, setHovered] = useState<string | null>(null);
  const pill = useRef<HTMLLIElement>(null);
  const progress = useRef<HTMLSpanElement>(null);
  const list = useRef<HTMLUListElement>(null);

  // Floating bar and reading progress, measured once per frame while scrolling.
  useEffect(() => {
    let frame = 0;
    const update = () => {
      const y = window.scrollY;
      setFloating(y > FLOAT_AFTER);
      const max = document.documentElement.scrollHeight - window.innerHeight;
      if (progress.current) progress.current.style.transform = `scaleX(${max > 0 ? Math.min(1, y / max) : 0})`;
    };
    const onScroll = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(update);
    };
    update();
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onScroll);
    };
  }, [pathname]);

  // On the home page, light up the link of the section in the middle of the screen.
  useEffect(() => {
    if (pathname !== '/') return;
    const ids = nav.filter((i) => i.href.startsWith('/#')).map((i) => i.href.slice(2));
    const sections = ids.map((id) => document.getElementById(id)).filter((el): el is HTMLElement => !!el);
    const seen = new Map<string, boolean>();
    const observer = new IntersectionObserver(
      (entries) => {
        for (const e of entries) seen.set(e.target.id, e.isIntersecting);
        setSection(ids.find((id) => seen.get(id)) ?? '');
      },
      { rootMargin: '-45% 0px -50% 0px' } // a thin band across the middle of the screen
    );
    sections.forEach((s) => observer.observe(s));
    return () => observer.disconnect();
  }, [pathname, nav]);

  // Escape closes the phone menu.
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  const isActive = useCallback(
    (item: NavItem) => (item.href.startsWith('/#') ? pathname === '/' && section === item.href.slice(2) : pathname === item.href || pathname.startsWith(`${item.href}/`)),
    [pathname, section]
  );

  // Move the sliding pill under the hovered link, else under the active one.
  const target = hovered ?? nav.find(isActive)?.href ?? null;
  useLayoutEffect(() => {
    const p = pill.current;
    if (!p) return;
    const el = target ? list.current?.querySelector<HTMLElement>(`[data-href="${CSS.escape(target)}"]`) : null;
    if (el) {
      p.style.left = `${el.offsetLeft}px`;
      p.style.width = `${el.offsetWidth}px`;
    }
    p.style.opacity = el ? '1' : '0';
  }, [target, floating]);

  const close = () => setOpen(false);

  return (
    <header className="sticky top-0 z-40 h-[76px]">
      {/* Always full width and the same height; scrolling only adds the frosted look and a soft shadow. */}
      <div
        className={`h-full w-full border-b transition-[background-color,box-shadow,border-color] duration-300 ${
          floating
            ? 'border-line/70 bg-white/80 shadow-[0_10px_30px_-20px_rgba(32,35,34,0.35)] backdrop-blur-xl backdrop-saturate-150'
            : 'border-line bg-white/95 backdrop-blur'
        }`}
      >
        <Container as="nav" aria-label="Main" className="relative flex h-full items-center justify-between gap-4">
          <Brand />

          {/* Links (1280px and wider) */}
          <ul ref={list} className="relative hidden items-center xl:flex" onMouseLeave={() => setHovered(null)}>
            <li
              ref={pill}
              aria-hidden="true"
              role="presentation"
              className="absolute top-1/2 h-9 -translate-y-1/2 rounded-full bg-ink/[0.06] opacity-0 transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]"
            />
            {nav.map((item) => {
              const active = isActive(item);
              return (
                <li key={item.href}>
                  <Link
                    href={item.href}
                    data-href={item.href}
                    onMouseEnter={() => setHovered(item.href)}
                    onFocus={() => setHovered(item.href)}
                    onBlur={() => setHovered(null)}
                    aria-current={active ? (item.href.startsWith('/#') ? 'location' : 'page') : undefined}
                    className={`relative z-10 flex items-center gap-1.5 rounded-full px-3.5 py-2 text-[14px] font-medium transition-colors 2xl:px-4 ${
                      active ? 'text-ink' : 'text-ink/65 hover:text-ink'
                    }`}
                  >
                    <NavLabel item={item} />
                    {active && <span aria-hidden="true" className="absolute bottom-0.5 left-1/2 size-1 -translate-x-1/2 rounded-full bg-green" />}
                  </Link>
                </li>
              );
            })}
          </ul>

          <div className="flex items-center gap-2">
            <Link
              href={demoAction.href}
              className="hidden items-center gap-1.5 rounded-full px-4 py-2 text-[14px] font-semibold text-ink transition hover:bg-ink/[0.06] 2xl:inline-flex"
            >
              <svg viewBox="0 0 24 24" className="size-4 text-green" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <rect x="3" y="5" width="18" height="16" rx="3" />
                <path d="M3 10h18M8 3v4M16 3v4" />
              </svg>
              {demoAction.label}
            </Link>
            <Link
              href={primaryAction.href}
              className="group hidden items-center gap-1.5 rounded-full bg-gold px-5 py-2.5 text-[14px] font-bold text-ink shadow-[0_8px_20px_-10px_rgba(245,181,37,0.9)] transition hover:-translate-y-0.5 hover:bg-gold-hover sm:inline-flex"
            >
              {primaryAction.label}
              <span aria-hidden="true" className="transition-transform group-hover:translate-x-0.5">
                →
              </span>
            </Link>

            {/* Menu button (below 1280px) */}
            <button
              type="button"
              onClick={() => setOpen((o) => !o)}
              aria-expanded={open}
              aria-controls="site-menu"
              aria-label={open ? 'Close menu' : 'Open menu'}
              className="relative grid size-10 place-items-center rounded-full border border-line bg-white transition hover:border-faint xl:hidden"
            >
              <span aria-hidden="true" className="relative block h-3 w-4">
                <span className={`absolute left-0 h-0.5 w-4 rounded bg-ink transition-all duration-300 ${open ? 'top-1.5 rotate-45' : 'top-0'}`} />
                <span className={`absolute top-1.5 left-0 h-0.5 w-4 rounded bg-ink transition-opacity duration-200 ${open ? 'opacity-0' : 'opacity-100'}`} />
                <span className={`absolute left-0 h-0.5 w-4 rounded bg-ink transition-all duration-300 ${open ? 'top-1.5 -rotate-45' : 'top-3'}`} />
              </span>
            </button>
          </div>

          {/* Progress along the bottom of the bar */}
          <span aria-hidden="true" className={`pointer-events-none absolute right-0 -bottom-px left-0 h-[2px] overflow-hidden transition-opacity ${floating ? 'opacity-100' : 'opacity-0'}`}>
            <span ref={progress} className="block h-full origin-left scale-x-0 bg-gradient-to-r from-green via-[#34d399] to-gold" />
          </span>
        </Container>
      </div>

      {/* Menu card (below 1280px) */}
      {open && (
        <div id="site-menu" className="menu-pop absolute inset-x-3 top-[72px] rounded-3xl border border-line bg-white/95 p-3 shadow-[0_30px_60px_-30px_rgba(32,35,34,0.45)] backdrop-blur-xl xl:hidden">
          <ul className="grid">
            {nav.map((item) => {
              const active = isActive(item);
              return (
                <li key={item.href}>
                  <Link
                    href={item.href}
                    onClick={close}
                    aria-current={active ? (item.href.startsWith('/#') ? 'location' : 'page') : undefined}
                    className={`flex items-center justify-between rounded-2xl px-4 py-3 text-[15px] font-semibold transition ${active ? 'bg-ink/[0.05] text-ink' : 'text-ink/80 hover:bg-ink/[0.04]'}`}
                  >
                    <NavLabel item={item} />
                    <span aria-hidden="true" className="text-faint">
                      →
                    </span>
                  </Link>
                </li>
              );
            })}
          </ul>
          <div className="mt-2 grid gap-2 border-t border-line p-2 pt-3 sm:grid-cols-2">
            <Link href={demoAction.href} onClick={close} className="rounded-full border border-line px-5 py-3 text-center text-sm font-bold text-ink hover:border-faint">
              {demoAction.label}
            </Link>
            <Link href={primaryAction.href} onClick={close} className="rounded-full bg-gold px-5 py-3 text-center text-sm font-bold text-ink hover:bg-gold-hover">
              {primaryAction.label} →
            </Link>
          </div>
        </div>
      )}
    </header>
  );
}

/** A link's text; the highlighted one (SaaraAI) gets the AI shimmer and a sparkle. */
function NavLabel({ item }: { item: NavItem }) {
  if (!item.highlight) return <>{item.label}</>;
  return (
    <>
      <span aria-hidden="true" className="nav-sparkle text-[11px] text-gold">
        ✦
      </span>
      <span className="nav-ai font-semibold">{item.label}</span>
    </>
  );
}
