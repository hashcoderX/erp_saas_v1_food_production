import type { Metadata } from 'next';
import Container from '@/components/ui/Container';
import Section, { Eyebrow, SectionHeading } from '@/components/ui/Section';
import AskButton from '@/components/learn/AskButton';
import IotHub from '@/components/smart/IotHub';
import ServiceIcon from '@/components/smart/ServiceIcon';
import { smartFactory } from '@/lib/content';
import { site } from '@/lib/site';

export const metadata: Metadata = {
  title: `Smart factory: GPS, sensors, fingerprint, solar, CCTV and smart locks · ${site.name}`,
  description: smartFactory.intro,
};

const tick = (
  <span aria-hidden="true" className="mt-0.5 grid size-5 shrink-0 place-items-center rounded-full bg-green-soft text-[11px] font-bold text-green">
    ✓
  </span>
);

/**
 * /smart-factory: hardware we install and connect to Ceylon ERP (built on ESP32 and Arduino): GPS tracking,
 * temperature and humidity, fingerprint attendance, solar, CCTV and smart door locks.
 */
export default function SmartFactoryPage() {
  const s = smartFactory;

  return (
    <>
      {/* Intro */}
      <section className="relative overflow-hidden bg-surface py-14 sm:py-20">
        <div aria-hidden="true" className="pointer-events-none absolute -top-40 -right-40 size-[560px] rounded-full bg-[radial-gradient(closest-side,rgba(0,139,105,0.16),transparent)]" />
        <div aria-hidden="true" className="pointer-events-none absolute -bottom-48 -left-40 size-[520px] rounded-full bg-[radial-gradient(closest-side,rgba(245,181,37,0.2),transparent)]" />
        <Container className="relative grid items-center gap-12 lg:grid-cols-[1.05fr_1fr]">
          <div>
            <Eyebrow>{s.eyebrow}</Eyebrow>
            <h1 className="mt-4 mb-6 text-[clamp(40px,5.6vw,72px)] leading-[1.04] font-bold tracking-[-0.06em] text-ink">
              {s.title[0]}
              <br />
              <span className="text-green">{s.title[1]}</span>
            </h1>
            <p className="max-w-[600px] text-lg text-muted">{s.intro}</p>
            <div className="mt-8 flex flex-wrap gap-3">
              <AskButton message={s.chatMessage}>{s.primary}</AskButton>
              <a href="#services" className="inline-flex items-center justify-center gap-1.5 rounded-full border border-line bg-white px-6 py-3 font-bold text-ink transition hover:-translate-y-0.5 hover:border-faint">
                See the services ↓
              </a>
            </div>
            <ul className="mt-8 flex flex-wrap gap-2" aria-label="Services">
              {s.services.items.map((item) => (
                <li key={item.key}>
                  <a href={`#${item.key}`} className="inline-flex items-center gap-1.5 rounded-full border border-line bg-white px-3 py-1.5 text-sm font-semibold text-ink transition hover:border-green hover:text-green">
                    <ServiceIcon name={item.key} className="size-4 text-green" />
                    {item.short}
                  </a>
                </li>
              ))}
            </ul>
          </div>
          <IotHub className="mx-auto max-w-[520px]" />
        </Container>
      </section>

      {/* Hardware: how the data gets to the ERP */}
      <Section>
        <SectionHeading eyebrow={s.hardware.eyebrow} title={s.hardware.title} intro={s.hardware.text} />
        <ol className="mt-12 grid gap-4 text-left md:grid-cols-4">
          {s.hardware.flow.map((step, i) => (
            <li key={step.title} className="relative rounded-3xl border border-line bg-white p-6">
              <span className="text-3xl font-bold tracking-[-0.05em] text-gold">{String(i + 1).padStart(2, '0')}</span>
              <strong className="mt-2 block text-lg text-ink">{step.title}</strong>
              <span className="text-[15px] text-muted">{step.text}</span>
              {i < s.hardware.flow.length - 1 && (
                <span aria-hidden="true" className="absolute top-1/2 -right-3.5 z-10 hidden size-7 -translate-y-1/2 place-items-center rounded-full border border-line bg-white text-sm text-green md:grid">
                  →
                </span>
              )}
            </li>
          ))}
        </ol>
        <ul className="mx-auto mt-8 flex max-w-[920px] flex-wrap justify-center gap-2" aria-label="Hardware we work with">
          {s.hardware.parts.map((p, i) => (
            <li key={p} className={`rounded-full px-3.5 py-1.5 text-sm font-semibold ${i < 2 ? 'bg-ink text-gold' : 'border border-line bg-surface text-ink'}`}>
              {p}
            </li>
          ))}
        </ul>
      </Section>

      {/* Services */}
      <Section tint id="services">
        <SectionHeading eyebrow={s.services.eyebrow} title={s.services.title} intro={s.services.intro} />
        <div className="mt-12 grid gap-5 text-left lg:grid-cols-2">
          {s.services.items.map((item, i) => (
            <article key={item.key} id={item.key} className="flex scroll-mt-28 flex-col rounded-[28px] border border-line bg-white p-6 transition hover:-translate-y-0.5 hover:shadow-[0_30px_60px_-40px_rgba(32,35,34,0.45)] sm:p-8">
              <div className="flex items-start gap-4">
                <span className={`grid size-14 shrink-0 place-items-center rounded-2xl ${i % 2 ? 'bg-gold-soft text-gold-ink' : 'bg-green-soft text-green'}`}>
                  <ServiceIcon name={item.key} className="size-7" />
                </span>
                <div>
                  <h3 className="text-2xl font-bold tracking-[-0.03em] text-ink">{item.title}</h3>
                  <p className="mt-1 text-muted">{item.text}</p>
                </div>
              </div>
              <div className="mt-5 rounded-2xl bg-surface p-5">
                <p className="text-xs font-bold tracking-[0.14em] text-muted uppercase">{s.services.seeLabel}</p>
                <ul className="mt-3 grid gap-2">
                  {item.see.map((line) => (
                    <li key={line} className="flex gap-2.5 text-[15px] text-ink">
                      {tick}
                      {line}
                    </li>
                  ))}
                </ul>
              </div>
              <div className="mt-auto flex flex-wrap items-center justify-between gap-3 pt-5">
                <p className="text-sm text-muted">
                  <strong className="text-ink">{s.services.goodLabel}:</strong> {item.good}
                </p>
                <AskButton message={`Hello! I would like to know about ${item.title.toLowerCase()} for my business.`} variant="outline">
                  {s.services.askLabel}
                </AskButton>
              </div>
            </article>
          ))}
        </div>
      </Section>

      {/* From visit to go-live */}
      <Section>
        <SectionHeading eyebrow={s.steps.eyebrow} title={s.steps.title} />
        <ol className="relative mt-12 grid gap-6 md:grid-cols-4">
          <li aria-hidden="true" className="absolute top-[22px] right-[12%] left-[12%] hidden h-0.5 bg-gradient-to-r from-gold via-[#34d399] to-green md:block" />
          {s.steps.items.map((step, i) => (
            <li key={step.title} className="relative text-center">
              <b className="mx-auto mb-3 grid size-11 place-items-center rounded-full border border-gold bg-white text-sm text-ink">{String(i + 1).padStart(2, '0')}</b>
              <strong className="block text-ink">{step.title}</strong>
              <p className="mx-auto mt-1 max-w-[240px] text-sm text-muted">{step.text}</p>
            </li>
          ))}
        </ol>
      </Section>

      {/* Why us */}
      <section className="bg-ink py-16 text-white sm:py-[90px]">
        <Container>
          <div className="max-w-[640px]">
            <p className="text-[11px] font-extrabold tracking-[0.18em] text-gold">{s.why.eyebrow}</p>
            <h2 className="mt-3.5 text-[clamp(32px,4.4vw,52px)] leading-[1.1] font-bold tracking-[-0.05em]">{s.why.title}</h2>
          </div>
          <ul className="mt-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {s.why.items.map((w) => (
              <li key={w.title} className="rounded-3xl border border-white/10 bg-white/[0.04] p-6">
                <strong className="text-lg text-white">{w.title}</strong>
                <p className="mt-1.5 text-white/70">{w.text}</p>
              </li>
            ))}
          </ul>
        </Container>
      </section>

      {/* Start */}
      <Section className="sm:py-[100px]">
        <SectionHeading eyebrow={s.eyebrow} title={s.cta.title} intro={s.cta.text} />
        <div className="mt-4 flex flex-wrap justify-center gap-3">
          <AskButton message={s.chatMessage}>{s.primary}</AskButton>
          <a href={site.phoneHref} className="inline-flex items-center justify-center rounded-full border border-line bg-white px-6 py-3 font-bold text-ink transition hover:-translate-y-0.5 hover:border-faint">
            Call {site.phone}
          </a>
        </div>
      </Section>
    </>
  );
}
