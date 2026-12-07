import Link from 'next/link';
import Container from '@/components/ui/Container';
import { Eyebrow } from '@/components/ui/Section';
import { academy } from '@/lib/content';

/** Home: a short pointer to the Ceylon ERP Academy (/learn). */
export default function Academy() {
  const t = academy.teaser;
  return (
    <section id="learn" className="py-12 sm:py-16">
      <Container>
        <div className="relative overflow-hidden rounded-[2rem] border border-line bg-surface p-7 sm:p-10 lg:p-12">
          <div aria-hidden="true" className="pointer-events-none absolute -right-24 -bottom-24 size-[380px] rounded-full bg-[radial-gradient(closest-side,rgba(245,181,37,0.28),transparent)]" />
          <div className="relative grid items-center gap-8 lg:grid-cols-[1.2fr_1fr]">
            <div>
              <Eyebrow>{t.eyebrow}</Eyebrow>
              <h2 className="mt-3 text-[clamp(32px,4.2vw,50px)] leading-[1.1] font-bold tracking-[-0.05em] text-ink">{t.title}</h2>
              <p className="mt-3 max-w-[560px] text-lg text-muted">{t.text}</p>
              <div className="mt-6 flex flex-wrap gap-3">
                <Link
                  href="/learn"
                  className="group inline-flex items-center gap-1.5 rounded-full bg-ink px-6 py-3 font-bold text-white transition hover:-translate-y-0.5 hover:bg-[#2f3331]"
                >
                  {t.link}
                  <span aria-hidden="true" className="transition-transform group-hover:translate-x-0.5">
                    →
                  </span>
                </Link>
                <Link
                  href="/learn#register"
                  className="inline-flex items-center gap-1.5 rounded-full border border-line bg-white px-6 py-3 font-bold text-ink transition hover:-translate-y-0.5 hover:border-faint"
                >
                  {t.register}
                </Link>
              </div>
            </div>
            <ul className="grid gap-2.5 sm:grid-cols-2">
              {t.points.map((p, i) => (
                <li key={p} className="flex items-center gap-3 rounded-2xl border border-line bg-white px-4 py-3.5 text-[15px] font-semibold text-ink">
                  <span aria-hidden="true" className={`grid size-8 shrink-0 place-items-center rounded-full text-sm ${i === 3 ? 'bg-ink text-gold' : 'bg-gold-soft text-gold-ink'}`}>
                    {['🎓', '📜', '💼', '▶'][i] ?? '✓'}
                  </span>
                  {p}
                </li>
              ))}
            </ul>
          </div>
        </div>
      </Container>
    </section>
  );
}
