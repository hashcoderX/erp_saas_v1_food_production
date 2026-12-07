import type { Metadata } from 'next';
import Card from '@/components/ui/Card';
import Container from '@/components/ui/Container';
import Section, { Eyebrow, SectionHeading } from '@/components/ui/Section';
import AskButton from '@/components/learn/AskButton';
import Certificate from '@/components/learn/Certificate';
import VideoCard from '@/components/learn/VideoCard';
import RegisterForm from '@/components/learn/RegisterForm';
import { academy } from '@/lib/content';
import { site } from '@/lib/site';

export const metadata: Metadata = {
  title: `Learn ERP: training, certificate and job support · ${site.name}`,
  description: academy.intro,
};

const tick = (
  <span aria-hidden="true" className="mt-0.5 grid size-5 shrink-0 place-items-center rounded-full bg-green-soft text-[11px] font-bold text-green">
    ✓
  </span>
);

/** /learn — Ceylon ERP Academy: the training program, the certificate, job support and (coming soon) video tutorials. */
export default function LearnPage() {
  const a = academy;
  const ready = a.videos.items.filter((v) => v.youtubeId).length;

  return (
    <>
      {/* Intro */}
      <section className="relative overflow-hidden bg-surface py-14 sm:py-20">
        <div aria-hidden="true" className="pointer-events-none absolute -top-40 -right-40 size-[520px] rounded-full bg-[radial-gradient(closest-side,rgba(245,181,37,0.22),transparent)]" />
        <Container className="relative grid items-center gap-12 lg:grid-cols-[1.1fr_1fr]">
          <div>
            <Eyebrow>{a.eyebrow}</Eyebrow>
            <h1 className="mt-4 mb-6 text-[clamp(40px,5.6vw,72px)] leading-[1.04] font-bold tracking-[-0.06em] text-ink">
              {a.title[0]}
              <br />
              {a.title[1]}
              <br />
              <span className="text-green">{a.title[2]}</span>
            </h1>
            <p className="max-w-[600px] text-lg text-muted">{a.intro}</p>
            <div className="mt-8 flex flex-wrap gap-3">
              <RegisterLink />
              <AskButton message={a.cta.chatMessage} variant="outline">
                {a.cta.button}
              </AskButton>
            </div>
            <a href="#videos" className="mt-4 inline-block text-sm font-semibold text-muted underline decoration-line underline-offset-4 hover:text-ink">
              Video tutorials ↓
            </a>
          </div>
          <ul className="grid gap-3">
            {a.highlights.map((h, i) => (
              <li key={h.title} className="flex gap-4 rounded-3xl border border-line bg-white p-5">
                <span className="grid size-11 shrink-0 place-items-center rounded-2xl bg-gold-soft text-lg font-extrabold text-gold-ink">{i + 1}</span>
                <span>
                  <strong className="block text-lg text-ink">{h.title}</strong>
                  <span className="text-muted">{h.text}</span>
                </span>
              </li>
            ))}
          </ul>
        </Container>
      </section>

      {/* Who it is for */}
      <Section>
        <SectionHeading eyebrow={a.audience.eyebrow} title={a.audience.title} />
        <ul className="mt-12 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {a.audience.items.map((p) => (
            <li key={p.who} className="rounded-3xl border border-line bg-white p-6">
              <h3 className="text-lg font-bold text-ink">{p.who}</h3>
              <p className="mt-1 text-muted">{p.why}</p>
            </li>
          ))}
        </ul>
      </Section>

      {/* What you will learn */}
      <Section tint>
        <SectionHeading eyebrow={a.modules.eyebrow} title={a.modules.title} />
        <ol className="mt-12 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {a.modules.items.map((m, i) => (
            <li key={m.title} className="flex gap-4 rounded-3xl border border-line bg-white p-6">
              <span className="text-3xl font-bold tracking-[-0.05em] text-gold">{String(i + 1).padStart(2, '0')}</span>
              <span>
                <strong className="block text-lg text-ink">{m.title}</strong>
                <span className="text-[15px] text-muted">{m.text}</span>
              </span>
            </li>
          ))}
        </ol>
      </Section>

      {/* How it works */}
      <Section>
        <SectionHeading eyebrow={a.steps.eyebrow} title={a.steps.title} />
        <ol className="relative mt-12 grid gap-4 md:grid-cols-5">
          <li aria-hidden="true" className="absolute top-[22px] right-[10%] left-[10%] hidden h-0.5 bg-gradient-to-r from-gold via-[#34d399] to-green md:block" />
          {a.steps.items.map((s, i) => (
            <li key={s.title} className="relative text-center">
              <b className="mx-auto mb-3 grid size-11 place-items-center rounded-full border border-gold bg-white text-sm text-ink">{String(i + 1).padStart(2, '0')}</b>
              <strong className="block text-ink">{s.title}</strong>
              <p className="mx-auto mt-1 max-w-[220px] text-sm text-muted">{s.text}</p>
            </li>
          ))}
        </ol>
      </Section>

      {/* Certificate */}
      <Section tint>
        <div className="grid items-center gap-12 lg:grid-cols-2">
          <div>
            <Eyebrow>{a.certificate.eyebrow}</Eyebrow>
            <h2 className="mt-3.5 text-[clamp(32px,4.4vw,52px)] leading-[1.1] font-bold tracking-[-0.05em] text-ink">{a.certificate.title}</h2>
            <p className="mt-4 max-w-[560px] text-lg text-muted">{a.certificate.text}</p>
            <ul className="mt-6 grid gap-2.5">
              {a.certificate.points.map((p) => (
                <li key={p} className="flex gap-2.5 text-ink">
                  {tick}
                  {p}
                </li>
              ))}
            </ul>
          </div>
          <Certificate />
        </div>
      </Section>

      {/* Job support */}
      <Section>
        <SectionHeading eyebrow={a.jobs.eyebrow} title={a.jobs.title} intro={a.jobs.text} />
        <div className="mt-12 grid gap-4 md:grid-cols-3">
          {a.jobs.points.map((p) => (
            <Card key={p.title}>
              <h3 className="text-xl font-bold tracking-[-0.02em] text-ink">{p.title}</h3>
              <p className="mt-2 text-muted">{p.text}</p>
            </Card>
          ))}
        </div>
        <p className="mx-auto mt-6 max-w-[640px] text-center text-sm text-muted">{a.jobs.note}</p>
      </Section>

      {/* Registration */}
      <section id="register" className="relative scroll-mt-20 overflow-hidden bg-surface py-16 sm:py-[90px]">
        <div aria-hidden="true" className="pointer-events-none absolute -bottom-40 -left-40 size-[520px] rounded-full bg-[radial-gradient(closest-side,rgba(0,139,105,0.14),transparent)]" />
        <Container className="relative grid gap-10 lg:grid-cols-[0.8fr_1.2fr] lg:gap-14">
          <div className="lg:sticky lg:top-28 lg:self-start">
            <Eyebrow>{a.register.eyebrow}</Eyebrow>
            <h2 className="mt-3.5 text-[clamp(32px,4.4vw,52px)] leading-[1.1] font-bold tracking-[-0.05em] text-ink">{a.register.title}</h2>
            <p className="mt-4 max-w-[460px] text-lg text-muted">{a.register.intro}</p>

            <h3 className="mt-10 text-sm font-bold tracking-[0.14em] text-muted uppercase">{a.register.next.title}</h3>
            <ol className="relative mt-5 grid gap-5">
              <li aria-hidden="true" className="absolute top-4 bottom-4 left-[15px] w-0.5 bg-gradient-to-b from-gold via-[#34d399] to-green" />
              {a.register.next.items.map((s, i) => (
                <li key={s.title} className="relative flex gap-4">
                  <span className="z-10 grid size-8 shrink-0 place-items-center rounded-full border-2 border-gold bg-white text-sm font-bold text-ink">{i + 1}</span>
                  <span>
                    <strong className="block text-ink">{s.title}</strong>
                    <span className="text-[15px] text-muted">{s.text}</span>
                  </span>
                </li>
              ))}
            </ol>

            <p className="mt-8 text-[15px] text-muted">
              Prefer to talk?{' '}
              <a href={site.phoneHref} className="font-semibold text-ink underline decoration-gold decoration-2 underline-offset-4 hover:text-green">
                Call {site.phone}
              </a>
            </p>
          </div>
          <RegisterForm />
        </Container>
      </section>

      {/* Video tutorials */}
      <section id="videos" className="bg-ink py-16 text-white sm:py-[90px]">
        <Container>
          <div className="flex flex-wrap items-end justify-between gap-6">
            <div className="max-w-[640px]">
              <p className="text-[11px] font-extrabold tracking-[0.18em] text-gold">{a.videos.eyebrow}</p>
              <h2 className="mt-3.5 text-[clamp(32px,4.4vw,52px)] leading-[1.1] font-bold tracking-[-0.05em]">{a.videos.title}</h2>
              <p className="mt-4 text-lg text-white/70">{a.videos.text}</p>
            </div>
            <p className="rounded-full border border-white/15 px-4 py-2 text-sm text-white/70">
              {ready > 0 ? `${ready} of ${a.videos.items.length} ready` : `${a.videos.items.length} tutorials planned`}
            </p>
          </div>
          <div className="mt-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {a.videos.items.map((v, i) => (
              <VideoCard key={v.title} video={v} index={i} soon={a.videos.soon} />
            ))}
          </div>
        </Container>
      </section>

      {/* Questions */}
      <Section>
        <div className="mx-auto max-w-[860px]">
          <SectionHeading eyebrow={a.faq.eyebrow} title={a.faq.title} />
          <div className="mt-10 grid gap-3">
            {a.faq.items.map((item) => (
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
      </Section>

      {/* Start */}
      <Section tint className="sm:py-[100px]">
        <SectionHeading eyebrow={a.eyebrow} title={a.cta.title} intro={a.cta.text} />
        <div className="mt-4 flex flex-wrap justify-center gap-3">
          <RegisterLink />
          <AskButton message={a.cta.chatMessage} variant="outline">
            {a.cta.button}
          </AskButton>
        </div>
      </Section>
    </>
  );
}

/** Jumps to the registration form. */
function RegisterLink() {
  return (
    <a
      href="#register"
      className="group inline-flex items-center justify-center gap-2 rounded-full border border-gold bg-gold px-6 py-3 font-bold text-ink transition hover:-translate-y-0.5 hover:bg-gold-hover"
    >
      Register now
      <span aria-hidden="true" className="transition-transform group-hover:translate-y-0.5">
        ↓
      </span>
    </a>
  );
}
