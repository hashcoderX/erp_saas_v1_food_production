import Link from 'next/link';
import Brand from './Brand';
import Container from '@/components/ui/Container';
import AskButton from '@/components/learn/AskButton';
import { footer, industries } from '@/lib/content';
import { supplierDirectoryEnabled } from '@/lib/flags';
import Brochure from '@/components/brochure/Brochure';
import { business, isPlaceholder, legalPages, primaryAction, site } from '@/lib/site';

type FooterLink = { label: string; href: string };

/**
 * Footer on every public page: a closing call to action, the brand with contact details, link columns, the
 * industries we serve, a large wordmark and the legal line. "Customer stories" shows only while there are stories
 * (the site layout passes showCustomers, as for the header).
 */
export default function SiteFooter({ showCustomers = false }: { showCustomers?: boolean }) {
  const year = new Date().getFullYear();
  const columns = footer.columns.map((col) => ({
    ...col,
    links: [
      ...col.links.filter((l) => showCustomers || l.href !== '/#customers'),
      ...(col.title === 'Company' && supplierDirectoryEnabled ? [{ label: 'For suppliers', href: '/suppliers' }] : []),
    ],
  }));

  return (
    <footer className="relative isolate overflow-hidden bg-ink text-white/70">
      {/* Background: soft moving glows and a faint grid */}
      <div aria-hidden="true" className="footer-glow pointer-events-none absolute -top-40 -right-32 -z-10 size-[560px] rounded-full bg-[radial-gradient(closest-side,rgba(245,181,37,0.22),transparent)]" />
      <div
        aria-hidden="true"
        className="footer-glow footer-glow-alt pointer-events-none absolute -bottom-48 -left-40 -z-10 size-[620px] rounded-full bg-[radial-gradient(closest-side,rgba(0,139,105,0.28),transparent)]"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 -z-10 bg-[linear-gradient(rgba(255,255,255,0.035)_1px,transparent_1px),linear-gradient(90deg,rgba(255,255,255,0.035)_1px,transparent_1px)] [mask-image:linear-gradient(to_bottom,black,transparent_70%)] bg-[size:56px_56px]"
      />

      <Container className="pt-16 sm:pt-20">
        {/* Call to action */}
        <section aria-labelledby="footer-cta" className="relative overflow-hidden rounded-[2rem] border border-white/10 bg-white/[0.04] p-7 backdrop-blur-sm sm:p-10 lg:p-12">
          <div aria-hidden="true" className="absolute inset-x-10 top-0 h-px bg-gradient-to-r from-transparent via-gold/70 to-transparent" />
          <div className="grid items-end gap-8 lg:grid-cols-[1.4fr_auto]">
            <div>
              <p className="text-xs font-bold tracking-[0.18em] text-gold">{footer.cta.eyebrow}</p>
              <h2 id="footer-cta" className="mt-3 text-[clamp(30px,4.4vw,54px)] leading-[1.05] font-bold tracking-[-0.05em] text-white">
                {footer.cta.title[0]}
                <br />
                <span className="bg-gradient-to-r from-gold via-[#ffd76a] to-[#34d399] bg-clip-text text-transparent">{footer.cta.title[1]}</span>
              </h2>
              <p className="mt-4 max-w-[560px] text-[17px] leading-relaxed text-white/65">{footer.cta.text}</p>
            </div>
            <div className="flex flex-wrap gap-3 lg:flex-col lg:items-stretch">
              <Link
                href={primaryAction.href}
                className="group inline-flex items-center justify-center gap-2 rounded-full bg-gold px-7 py-3.5 font-bold text-ink shadow-[0_14px_30px_-14px_rgba(245,181,37,0.9)] transition hover:-translate-y-0.5 hover:bg-gold-hover"
              >
                {primaryAction.label}
                <span aria-hidden="true" className="transition-transform group-hover:translate-x-1">
                  →
                </span>
              </Link>
              <AskButton message={footer.cta.chatMessage} variant="dark">
                {footer.cta.chat}
              </AskButton>
            </div>
          </div>
          <ul className="mt-8 flex flex-wrap gap-x-6 gap-y-2 border-t border-white/10 pt-6 text-sm text-white/75">
            {footer.cta.points.map((p) => (
              <li key={p} className="flex items-center gap-2">
                <span aria-hidden="true" className="grid size-5 place-items-center rounded-full bg-green/25 text-[11px] font-bold text-[#34d399]">
                  ✓
                </span>
                {p}
              </li>
            ))}
          </ul>
        </section>

        {/* Brand, links and industries */}
        <div className="grid gap-12 py-16 sm:grid-cols-2 lg:grid-cols-[1.5fr_1fr_1fr_1.2fr] lg:gap-10">
          <div className="sm:col-span-2 lg:col-span-1">
            <Brand light />
            <p className="mt-2 text-sm font-semibold text-gold">{site.tagline}</p>
            <p className="mt-4 max-w-[380px] text-[15px] leading-relaxed">{footer.about}</p>
            <ul className="mt-6 grid gap-2.5 text-[15px]">
              <li>
                <a href={site.phoneHref} className="group inline-flex items-center gap-3 font-semibold text-white transition hover:text-gold">
                  <span aria-hidden="true" className="grid size-9 place-items-center rounded-full border border-white/15 bg-white/5 transition group-hover:border-gold/60">
                    <svg viewBox="0 0 24 24" className="size-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1.9.4 1.8.7 2.7a2 2 0 0 1-.5 2.1L8 9.8a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.4c.9.3 1.8.6 2.7.7a2 2 0 0 1 1.7 2Z" />
                    </svg>
                  </span>
                  <span className="grid leading-tight">
                    <span className="text-xs font-medium text-white/50">Call us</span>
                    {site.phone}
                  </span>
                </a>
              </li>
              <Brochure variant="footer" />
              {/* Business email and postal address: PayHere requires them on the website. */}
              <li className="inline-flex items-center gap-3">
                <span aria-hidden="true" className="grid size-9 place-items-center rounded-full border border-white/15 bg-white/5">
                  <svg viewBox="0 0 24 24" className="size-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <rect x="3" y="5" width="18" height="14" rx="2" />
                    <path d="m3 7 9 6 9-6" />
                  </svg>
                </span>
                <span className="grid leading-tight">
                  <span className="text-xs font-medium text-white/50">Email us</span>
                  {isPlaceholder(business.email) ? (
                    <mark className="rounded bg-gold/30 px-1 text-white">{business.email}</mark>
                  ) : (
                    <a href={`mailto:${business.email}`} className="font-semibold text-white transition hover:text-gold">
                      {business.email}
                    </a>
                  )}
                </span>
              </li>
              <li className="inline-flex items-center gap-3">
                <span aria-hidden="true" className="grid size-9 shrink-0 place-items-center rounded-full border border-white/15 bg-white/5">
                  <svg viewBox="0 0 24 24" className="size-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0Z" />
                    <circle cx="12" cy="10" r="3" />
                  </svg>
                </span>
                <span className="grid leading-tight">
                  <span className="text-xs font-medium text-white/50">{business.registeredName}</span>
                  {isPlaceholder(business.address) ? <mark className="rounded bg-gold/30 px-1 text-white">{business.address}</mark> : <span className="text-white">{business.address}</span>}
                  <span className="text-xs text-white/50">{footer.origin}</span>
                </span>
              </li>
            </ul>
          </div>

          {columns.map((col) => (
            <LinkColumn key={col.title} title={col.title} links={col.links} />
          ))}

          <nav aria-label={footer.industriesTitle}>
            <h2 className="text-xs font-bold tracking-[0.16em] text-white/45 uppercase">{footer.industriesTitle}</h2>
            <ul className="mt-5 flex flex-wrap gap-2">
              {industries.items.map((item) => (
                <li key={item.name}>
                  <Link
                    href="/#industries"
                    className="inline-flex rounded-full border border-white/12 bg-white/[0.04] px-3.5 py-1.5 text-sm text-white/80 transition hover:-translate-y-0.5 hover:border-gold/60 hover:text-white"
                  >
                    {item.short}
                  </Link>
                </li>
              ))}
            </ul>
          </nav>
        </div>
      </Container>

      {/* Large wordmark */}
      <div aria-hidden="true" className="pointer-events-none overflow-hidden select-none">
        <Container>
          <p className="footer-wordmark -mb-[0.2em] text-center text-[clamp(64px,17vw,260px)] leading-none font-extrabold tracking-[-0.07em] whitespace-nowrap">{site.name}</p>
        </Container>
      </div>

      {/* Payment methods (PayHere's own banner) */}
      <div className="border-t border-white/10">
        <Container className="flex flex-col items-center gap-3 py-6 sm:flex-row sm:justify-between">
          <p className="text-sm text-white/60">Secure payments by PayHere. Subscriptions are charged to a saved card.</p>
          {/* eslint-disable-next-line @next/next/no-img-element -- PayHere's banner, shown as supplied */}
          <img src="/assets/payhere_long_banner_dark.png" alt="Payments by PayHere: Visa, Mastercard, American Express, Discover, Diners Club and more" width={561} height={50} loading="lazy" className="h-auto w-full max-w-[561px]" />
        </Container>
      </div>

      {/* Legal line */}
      <div className="relative border-t border-white/10 bg-ink/80 backdrop-blur">
        {/* Right padding keeps "Back to top" clear of the chat button in the corner. */}
        <Container className="flex flex-wrap items-center justify-between gap-4 py-6 pr-20 text-sm sm:pr-24">
          <div className="grid gap-2">
            <p>
              © {year} {business.registeredName}. {footer.rights}
            </p>
            <nav aria-label="Policies">
              <ul className="flex flex-wrap gap-x-5 gap-y-1">
                {Object.values(legalPages).map((p) => (
                  <li key={p.href}>
                    <Link href={p.href} className="font-semibold text-white/80 underline-offset-4 transition hover:text-gold hover:underline">
                      {p.label}
                    </Link>
                  </li>
                ))}
              </ul>
            </nav>
          </div>
          <a
            href="#content"
            className="group inline-flex items-center gap-2 rounded-full border border-white/15 px-4 py-2 font-semibold text-white transition hover:border-gold/60 hover:text-gold"
          >
            {footer.top}
            <span aria-hidden="true" className="transition-transform group-hover:-translate-y-0.5">
              ↑
            </span>
          </a>
        </Container>
      </div>
    </footer>
  );
}

function LinkColumn({ title, links }: { title: string; links: FooterLink[] }) {
  return (
    <nav aria-label={title}>
      <h2 className="text-xs font-bold tracking-[0.16em] text-white/45 uppercase">{title}</h2>
      <ul className="mt-5 grid gap-3">
        {links.map((l) => (
          <li key={l.href}>
            <Link href={l.href} className="group inline-flex items-center gap-1.5 text-[15px] text-white/75 transition hover:text-white">
              <span className="relative">
                {l.label}
                <span aria-hidden="true" className="absolute -bottom-0.5 left-0 h-px w-full origin-left scale-x-0 bg-gold transition-transform duration-300 group-hover:scale-x-100" />
              </span>
              <span aria-hidden="true" className="-translate-x-1 text-gold opacity-0 transition group-hover:translate-x-0 group-hover:opacity-100">
                →
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}
