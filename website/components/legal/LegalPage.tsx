import Link from 'next/link';
import type { ReactNode } from 'react';
import Container from '@/components/ui/Container';
import { Eyebrow } from '@/components/ui/Section';
import { business, isPlaceholder, legalPages, legalUpdated } from '@/lib/site';

export type LegalSection = { id: string; title: string; body: ReactNode };

/** A policy page (terms, refunds, privacy): title, contents list, numbered sections and the business's contact details. */
export default function LegalPage({ eyebrow, title, intro, sections }: { eyebrow: string; title: string; intro: ReactNode; sections: LegalSection[] }) {
  return (
    <>
      <section className="bg-surface py-12 sm:py-16">
        <Container>
          <div className="mx-auto max-w-[860px]">
            <Eyebrow>{eyebrow}</Eyebrow>
            <h1 className="mt-4 mb-4 text-[clamp(36px,5vw,60px)] leading-[1.05] font-bold tracking-[-0.05em] text-ink">{title}</h1>
            <p className="text-sm text-muted">Last updated: {legalUpdated}</p>
            <div className="mt-5 max-w-[720px] text-lg text-muted">{intro}</div>
            <nav aria-label="Other policies" className="mt-6 flex flex-wrap gap-2">
              {Object.values(legalPages).map((p) => (
                <Link
                  key={p.href}
                  href={p.href}
                  className={`rounded-full border px-3.5 py-1.5 text-sm font-semibold transition ${
                    p.label === title ? 'border-gold bg-gold-soft text-ink' : 'border-line bg-white text-muted hover:border-faint hover:text-ink'
                  }`}
                  aria-current={p.label === title ? 'page' : undefined}
                >
                  {p.label}
                </Link>
              ))}
            </nav>
          </div>
        </Container>
      </section>

      <section className="py-12 sm:py-16">
        <Container>
          <div className="mx-auto grid max-w-[1100px] gap-10 lg:grid-cols-[240px_1fr]">
            <nav aria-label="On this page" className="hidden lg:block">
              <div className="sticky top-[110px]">
                <p className="text-xs font-bold tracking-[0.16em] text-faint uppercase">On this page</p>
                <ol className="mt-4 grid gap-2 text-sm">
                  {sections.map((s, i) => (
                    <li key={s.id}>
                      <a href={`#${s.id}`} className="text-muted transition hover:text-ink">
                        {i + 1}. {s.title}
                      </a>
                    </li>
                  ))}
                </ol>
              </div>
            </nav>

            <article className="legal-text max-w-[760px]">
              {sections.map((s, i) => (
                <section key={s.id} id={s.id} className="scroll-mt-[110px]">
                  <h2>
                    {i + 1}. {s.title}
                  </h2>
                  {s.body}
                </section>
              ))}

              <section id="contact" className="scroll-mt-[110px]">
                <h2>Contact us</h2>
                <BusinessDetails />
              </section>
            </article>
          </div>
        </Container>
      </section>
    </>
  );
}

/** Registered name, phone, email and postal address, as PayHere requires them to be shown. */
export function BusinessDetails({ dark = false }: { dark?: boolean }) {
  const label = dark ? 'text-white/50' : 'text-muted';
  const value = dark ? 'text-white' : 'text-ink';
  const rows: [string, ReactNode][] = [
    ['Business', `${business.registeredName} (trading as ${business.tradingName})`],
    ['Phone', <a key="p" href={business.phoneHref} className="underline-offset-4 hover:underline">{business.phone}</a>],
    ['Email', isPlaceholder(business.email) ? <Missing key="e" text={business.email} /> : <a key="e" href={`mailto:${business.email}`} className="underline-offset-4 hover:underline">{business.email}</a>],
    ['Address', isPlaceholder(business.address) ? <Missing key="a" text={business.address} /> : business.address],
  ];

  return (
    <dl className="grid gap-2 text-[15px]">
      {rows.map(([k, v]) => (
        <div key={k} className="grid grid-cols-[80px_1fr] gap-3">
          <dt className={label}>{k}</dt>
          <dd className={`font-semibold ${value}`}>{v}</dd>
        </div>
      ))}
    </dl>
  );
}

function Missing({ text }: { text: string }) {
  return (
    <mark className="rounded bg-gold/30 px-1.5 text-inherit" title="Fill this in, in website/lib/site.ts">
      {text}
    </mark>
  );
}
