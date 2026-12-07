import type { Metadata } from 'next';
import Link from 'next/link';
import Container from '@/components/ui/Container';
import Section, { Eyebrow, SectionHeading } from '@/components/ui/Section';
import AskButton from '@/components/learn/AskButton';
import CustomErpForm from '@/components/custom/CustomErpForm';
import { customErp } from '@/lib/content';
import { site } from '@/lib/site';

export const metadata: Metadata = {
  title: `Custom ERP for your industry · ${site.name}`,
  description: customErp.intro,
};

/**
 * /custom-erp: for businesses outside food manufacturing (garments, pharmacy, hardware…). Explains what we can fit,
 * how it works, and takes the request (saved for Admin › Custom ERP). ?industry=… picks the industry in the form.
 */
export default async function CustomErpPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const c = customErp;
  const asked = (await searchParams).industry;
  const industry = typeof asked === 'string' ? asked.slice(0, 80) : '';

  return (
    <>
      {/* Intro */}
      <section className="relative overflow-hidden bg-surface py-14 sm:py-20">
        <div aria-hidden="true" className="pointer-events-none absolute -top-40 -right-40 size-[520px] rounded-full bg-[radial-gradient(closest-side,rgba(245,181,37,0.22),transparent)]" />
        <div aria-hidden="true" className="pointer-events-none absolute -bottom-48 -left-40 size-[520px] rounded-full bg-[radial-gradient(closest-side,rgba(0,139,105,0.14),transparent)]" />
        <Container className="relative grid items-center gap-12 lg:grid-cols-[1.1fr_1fr]">
          <div>
            <Eyebrow>{c.eyebrow}</Eyebrow>
            <h1 className="mt-4 mb-6 text-[clamp(40px,5.6vw,72px)] leading-[1.04] font-bold tracking-[-0.06em] text-ink">
              {c.title[0]}
              <br />
              <span className="text-green">{c.title[1]}</span>
            </h1>
            <p className="max-w-[600px] text-lg text-muted">{c.intro}</p>
            <div className="mt-8 flex flex-wrap gap-3">
              <a
                href="#request"
                className="group inline-flex items-center justify-center gap-2 rounded-full border border-gold bg-gold px-6 py-3 font-bold text-ink transition hover:-translate-y-0.5 hover:bg-gold-hover"
              >
                {c.button}
                <span aria-hidden="true" className="transition-transform group-hover:translate-y-0.5">
                  ↓
                </span>
              </a>
              <AskButton message="Hello! I would like to know if Ceylon ERP can be customised for my business." variant="outline">
                Chat with us
              </AskButton>
            </div>
          </div>

          {/* Industries we can shape it for: each one opens the form with it picked */}
          <ul className="flex flex-wrap justify-center gap-2.5 lg:justify-start" aria-label="Industries we can customise for">
            {c.examples.map((name, i) => (
              <li key={name} className="custom-chip" style={{ animationDelay: `${(i % 6) * 0.45}s` }}>
                <Link
                  href={`/custom-erp?industry=${encodeURIComponent(name)}#request`}
                  className={`inline-flex items-center rounded-full border px-4 py-2.5 text-[15px] font-semibold shadow-[0_10px_24px_-18px_rgba(32,35,34,0.5)] transition hover:-translate-y-0.5 ${
                    i % 4 === 0 ? 'border-gold-ring bg-gold-soft text-gold-ink hover:border-gold' : i % 4 === 2 ? 'border-green/20 bg-green-soft text-green hover:border-green/50' : 'border-line bg-white text-ink hover:border-faint'
                  }`}
                >
                  {name}
                </Link>
              </li>
            ))}
            <li className="custom-chip" style={{ animationDelay: '1.2s' }}>
              <a href="#request" className="inline-flex items-center rounded-full border border-dashed border-faint bg-white px-4 py-2.5 text-[15px] font-semibold text-muted transition hover:border-ink hover:text-ink">
                + Yours
              </a>
            </li>
          </ul>
        </Container>
      </section>

      {/* What we can fit */}
      <Section>
        <SectionHeading eyebrow={c.fit.eyebrow} title={c.fit.title} />
        <ul className="mt-12 grid gap-4 text-left sm:grid-cols-2 lg:grid-cols-3">
          {c.fit.items.map((item) => (
            <li key={item.title} className="rounded-3xl border border-line bg-white p-6 transition hover:-translate-y-0.5 hover:border-faint">
              <span aria-hidden="true" className="grid size-12 place-items-center rounded-2xl bg-gold-soft text-2xl">
                {item.icon}
              </span>
              <h3 className="mt-4 text-lg font-bold text-ink">{item.title}</h3>
              <p className="mt-1 text-muted">{item.text}</p>
            </li>
          ))}
        </ul>
      </Section>

      {/* How it works */}
      <Section tint>
        <SectionHeading eyebrow={c.steps.eyebrow} title={c.steps.title} />
        <ol className="relative mt-12 grid gap-6 md:grid-cols-4">
          <li aria-hidden="true" className="absolute top-[22px] right-[12%] left-[12%] hidden h-0.5 bg-gradient-to-r from-gold via-[#34d399] to-green md:block" />
          {c.steps.items.map((s, i) => (
            <li key={s.title} className="relative text-center">
              <b className="mx-auto mb-3 grid size-11 place-items-center rounded-full border border-gold bg-white text-sm text-ink">{String(i + 1).padStart(2, '0')}</b>
              <strong className="block text-ink">{s.title}</strong>
              <p className="mx-auto mt-1 max-w-[240px] text-sm text-muted">{s.text}</p>
            </li>
          ))}
        </ol>
      </Section>

      {/* Request */}
      <section id="request" className="relative scroll-mt-20 py-16 sm:py-[90px]">
        <Container className="grid gap-10 lg:grid-cols-[0.8fr_1.2fr] lg:gap-14">
          <div className="lg:sticky lg:top-28 lg:self-start">
            <Eyebrow>{c.form.eyebrow}</Eyebrow>
            <h2 className="mt-3.5 text-[clamp(32px,4.4vw,52px)] leading-[1.1] font-bold tracking-[-0.05em] text-ink">{c.form.title}</h2>
            <p className="mt-4 max-w-[460px] text-lg text-muted">{c.form.intro}</p>
            <dl className="mt-8 grid gap-3">
              {c.form.side.map((s) => (
                <div key={s.value} className="flex items-baseline gap-3 rounded-2xl border border-line bg-surface px-5 py-4">
                  <dt className="text-xl font-bold tracking-[-0.03em] text-green">{s.value}</dt>
                  <dd className="text-[15px] text-muted">{s.label}</dd>
                </div>
              ))}
            </dl>
            <p className="mt-8 text-[15px] text-muted">
              Prefer to talk?{' '}
              <a href={site.phoneHref} className="font-semibold text-ink underline decoration-gold decoration-2 underline-offset-4 hover:text-green">
                Call {site.phone}
              </a>
            </p>
          </div>
          {/* key: a new ?industry= starts the form with that industry */}
          <CustomErpForm key={industry} initialIndustry={industry} />
        </Container>
      </section>
    </>
  );
}
