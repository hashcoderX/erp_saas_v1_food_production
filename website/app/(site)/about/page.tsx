import type { Metadata } from 'next';
import Button from '@/components/ui/Button';
import Card from '@/components/ui/Card';
import Container from '@/components/ui/Container';
import Section, { Eyebrow, SectionHeading } from '@/components/ui/Section';
import { about } from '@/lib/content';
import { primaryAction, site } from '@/lib/site';

export const metadata: Metadata = {
  title: `About ${site.name}: what it is and how it helps`,
  description: about.intro,
};

const tick = (
  <span aria-hidden="true" className="mt-0.5 grid size-5 shrink-0 place-items-center rounded-full bg-green-soft text-[11px] font-bold text-green">
    ✓
  </span>
);

/** /about — what Ceylon ERP is and how it helps, in plain words for anyone (owners, staff, accountants). */
export default function AboutPage() {
  return (
    <>
      {/* Intro */}
      <section className="bg-surface py-14 sm:py-20">
        <Container>
          <div className="mx-auto max-w-[860px] text-center">
            <Eyebrow>{about.eyebrow}</Eyebrow>
            <h1 className="mt-4 mb-6 text-[clamp(40px,6vw,76px)] leading-[1.04] font-bold tracking-[-0.06em] text-ink">
              {about.title[0]}
              <br />
              <span className="text-green">{about.title[1]}</span>
            </h1>
            <p className="mx-auto max-w-[680px] text-lg text-muted sm:text-xl">{about.intro}</p>
            <div className="mt-8 flex flex-wrap justify-center gap-3">
              <Button href={primaryAction.href}>{primaryAction.label}</Button>
              <Button href={site.phoneHref} variant="outline">
                Call {site.phone}
              </Button>
            </div>
          </div>
          <dl className="mx-auto mt-12 grid max-w-[1100px] gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {about.quickFacts.map((f) => (
              <div key={f.value} className="rounded-2xl border border-line bg-white p-5 text-center">
                <dt className="text-xl font-bold tracking-[-0.03em] text-ink">{f.value}</dt>
                <dd className="mt-1 text-sm text-muted">{f.label}</dd>
              </div>
            ))}
          </dl>
        </Container>
      </section>

      {/* The problem, and the idea */}
      <Section>
        <div className="grid gap-5 lg:grid-cols-2">
          <Card>
            <Eyebrow>{about.problem.eyebrow}</Eyebrow>
            <h2 className="mt-3 mb-3 text-3xl font-bold tracking-[-0.04em] text-ink">{about.problem.title}</h2>
            <p className="text-muted">{about.problem.text}</p>
            <ol className="mt-4 grid gap-2">
              {about.problem.steps.map((s, i) => (
                <li key={s} className="flex gap-3 text-ink">
                  <span className="grid size-6 shrink-0 place-items-center rounded-full bg-surface text-xs font-bold text-muted">{i + 1}</span>
                  {s}
                </li>
              ))}
            </ol>
            <p className="mt-5 rounded-xl bg-[#fdf1ee] p-4 text-[#9a3412]">{about.problem.outcome}</p>
          </Card>

          <Card dark className="flex flex-col">
            <p className="text-[11px] font-extrabold tracking-[0.18em] text-gold">{about.idea.eyebrow}</p>
            <h2 className="mt-3 mb-3 text-3xl font-bold tracking-[-0.04em]">{about.idea.title}</h2>
            <p className="text-white/75">{about.idea.text}</p>
            <ol className="mt-auto flex flex-wrap items-center gap-2 pt-8" aria-label="How work flows through Ceylon ERP">
              {about.idea.flow.map((step, i) => (
                <li key={step} className="flex items-center gap-2">
                  <span className="rounded-full border border-white/20 bg-white/10 px-3.5 py-1.5 text-sm font-semibold">{step}</span>
                  {i < about.idea.flow.length - 1 && (
                    <span aria-hidden="true" className="text-gold">
                      →
                    </span>
                  )}
                </li>
              ))}
            </ol>
          </Card>
        </div>
      </Section>

      {/* Features */}
      <Section tint>
        <SectionHeading eyebrow={about.features.eyebrow} title={about.features.title} intro={about.features.intro} />
        <div className="mt-12 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {about.features.items.map((f) => (
            <Card key={f.title} className="p-5 sm:p-6">
              <h3 className="text-xl font-bold tracking-[-0.03em] text-ink">{f.title}</h3>
              <ul className="mt-4 grid gap-2.5 text-[15px] text-muted">
                {f.points.map((p) => (
                  <li key={p} className="flex gap-2.5">
                    {tick}
                    <span>{p}</span>
                  </li>
                ))}
              </ul>
            </Card>
          ))}
        </div>
      </Section>

      {/* Built-in checks */}
      <Section>
        <SectionHeading eyebrow={about.checks.eyebrow} title={about.checks.title} intro={about.checks.intro} />
        <ul className="mt-12 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {about.checks.items.map((c, i) => (
            <li key={c.title} className="rounded-3xl border border-line bg-white p-6">
              <span className="grid size-9 place-items-center rounded-full bg-gold-soft text-sm font-extrabold text-gold-ink">{i + 1}</span>
              <h3 className="mt-4 text-lg font-bold text-ink">{c.title}</h3>
              <p className="mt-1 text-muted">{c.text}</p>
            </li>
          ))}
        </ul>
      </Section>

      {/* Before and after */}
      <Section tint>
        <SectionHeading eyebrow={about.beforeAfter.eyebrow} title={about.beforeAfter.title} />
        <div className="mx-auto mt-12 max-w-[1100px] overflow-hidden rounded-3xl border border-line bg-white">
          <div className="hidden grid-cols-[180px_1fr_1fr] gap-6 border-b border-line bg-surface px-6 py-3 text-xs font-extrabold tracking-[0.12em] text-muted md:grid">
            <span>AREA</span>
            <span>BEFORE</span>
            <span>WITH CEYLON ERP</span>
          </div>
          <ul className="divide-y divide-line">
            {about.beforeAfter.rows.map((r) => (
              <li key={r.area} className="grid gap-2 px-6 py-4 md:grid-cols-[180px_1fr_1fr] md:gap-6">
                <strong className="text-ink">{r.area}</strong>
                <p className="text-muted">
                  <span className="font-semibold text-ink md:hidden">Before: </span>
                  {r.before}
                </p>
                <p className="text-ink">
                  <span className="font-semibold text-green md:hidden">With Ceylon ERP: </span>
                  {r.after}
                </p>
              </li>
            ))}
          </ul>
        </div>
      </Section>

      {/* Local fit and roles */}
      <Section>
        <div className="grid gap-5 lg:grid-cols-[1fr_1.3fr]">
          <Card>
            <Eyebrow>{about.local.eyebrow}</Eyebrow>
            <h2 className="mt-3 mb-5 text-3xl font-bold tracking-[-0.04em] text-ink">{about.local.title}</h2>
            <ul className="flex flex-wrap gap-2.5">
              {about.local.items.map((item) => (
                <li key={item} className="rounded-full border border-line bg-surface px-3.5 py-2 text-sm font-semibold text-ink">
                  {item}
                </li>
              ))}
            </ul>
          </Card>
          <Card>
            <Eyebrow>{about.people.eyebrow}</Eyebrow>
            <h2 className="mt-3 mb-2 text-3xl font-bold tracking-[-0.04em] text-ink">{about.people.title}</h2>
            <p className="text-muted">{about.people.intro}</p>
            <dl className="mt-5 divide-y divide-line">
              {about.people.roles.map((r) => (
                <div key={r.role} className="grid gap-0.5 py-2.5 sm:grid-cols-[190px_1fr] sm:gap-4">
                  <dt className="font-semibold text-ink">{r.role}</dt>
                  <dd className="text-muted">{r.does}</dd>
                </div>
              ))}
            </dl>
          </Card>
        </div>
      </Section>

      {/* Tips */}
      <Section tint>
        <SectionHeading eyebrow={about.tips.eyebrow} title={about.tips.title} />
        <ol className="mt-12 grid gap-4 md:grid-cols-2 lg:grid-cols-5">
          {about.tips.items.map((t, i) => (
            <li key={t.title} className="rounded-3xl border border-line bg-white p-6">
              <span className="text-4xl font-bold tracking-[-0.05em] text-gold">{i + 1}</span>
              <h3 className="mt-2 text-lg font-bold text-ink">{t.title}</h3>
              <p className="mt-1 text-sm text-muted">{t.text}</p>
            </li>
          ))}
        </ol>
      </Section>

      {/* Questions and word list */}
      <Section>
        <div className="grid gap-5 lg:grid-cols-[1.3fr_1fr]">
          <div>
            <Eyebrow>{about.goodToKnow.eyebrow}</Eyebrow>
            <h2 className="mt-3 mb-5 text-3xl font-bold tracking-[-0.04em] text-ink">{about.goodToKnow.title}</h2>
            <div className="grid gap-3">
              {about.goodToKnow.items.map((item) => (
                <details key={item.q} className="group rounded-2xl border border-line bg-white px-5 py-4 open:bg-surface">
                  <summary className="flex cursor-pointer list-none items-center justify-between gap-4 font-semibold text-ink [&::-webkit-details-marker]:hidden">
                    {item.q}
                    <span aria-hidden="true" className="text-xl text-muted transition group-open:rotate-45">
                      +
                    </span>
                  </summary>
                  <p className="mt-2 text-muted">{item.a}</p>
                </details>
              ))}
            </div>
          </div>
          <Card className="self-start">
            <Eyebrow>{about.glossary.eyebrow}</Eyebrow>
            <h2 className="mt-3 mb-4 text-2xl font-bold tracking-[-0.03em] text-ink">{about.glossary.title}</h2>
            <dl className="divide-y divide-line">
              {about.glossary.items.map((g) => (
                <div key={g.word} className="grid grid-cols-[110px_1fr] gap-3 py-2.5 text-sm">
                  <dt className="font-bold text-ink">{g.word}</dt>
                  <dd className="text-muted">{g.meaning}</dd>
                </div>
              ))}
            </dl>
          </Card>
        </div>
      </Section>

      {/* Who builds it */}
      <Section tint className="sm:py-[100px]">
        <SectionHeading eyebrow={about.maker.eyebrow} title={about.maker.title} intro={about.maker.text} />
        <div className="mt-4 flex flex-wrap justify-center gap-3">
          <Button href={site.phoneHref}>Call {site.phone} ↗</Button>
          <Button href={primaryAction.href} variant="outline">
            Or start a free trial
          </Button>
        </div>
      </Section>
    </>
  );
}
