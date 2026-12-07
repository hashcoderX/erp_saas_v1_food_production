import Link from 'next/link';
import Container from '@/components/ui/Container';
import { Eyebrow } from '@/components/ui/Section';
import IotHub from '@/components/smart/IotHub';
import ServiceIcon from '@/components/smart/ServiceIcon';
import { smartFactory } from '@/lib/content';

/** Home: the smart factory services (hardware connected to Ceylon ERP), pointing to /smart-factory. */
export default function SmartFactory() {
  const t = smartFactory.teaser;
  return (
    <section id="smart-factory" className="py-12 sm:py-16">
      <Container>
        <div className="relative overflow-hidden rounded-[2rem] border border-line bg-gradient-to-br from-[#f6faf5] to-[#e8f2e9] p-7 sm:p-10 lg:p-12">
          <div className="relative grid items-center gap-10 lg:grid-cols-[1.15fr_1fr]">
            <div>
              <Eyebrow>{t.eyebrow}</Eyebrow>
              <h2 className="mt-3 text-[clamp(32px,4.2vw,50px)] leading-[1.1] font-bold tracking-[-0.05em] text-ink">{t.title}</h2>
              <p className="mt-3 max-w-[580px] text-lg text-muted">{t.text}</p>
              <ul className="mt-6 grid gap-2.5 sm:grid-cols-2">
                {smartFactory.services.items.map((s) => (
                  <li key={s.key}>
                    <Link
                      href={`/smart-factory#${s.key}`}
                      className="group flex items-center gap-3 rounded-2xl border border-line bg-white px-4 py-3 text-[15px] font-semibold text-ink transition hover:-translate-y-0.5 hover:border-green"
                    >
                      <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-green-soft text-green">
                        <ServiceIcon name={s.key} className="size-5" />
                      </span>
                      {s.title}
                    </Link>
                  </li>
                ))}
              </ul>
              <Link
                href="/smart-factory"
                className="group mt-7 inline-flex items-center gap-1.5 rounded-full bg-ink px-6 py-3 font-bold text-white transition hover:-translate-y-0.5 hover:bg-[#2f3331]"
              >
                {t.link}
                <span aria-hidden="true" className="transition-transform group-hover:translate-x-0.5">
                  →
                </span>
              </Link>
            </div>
            <IotHub className="mx-auto max-w-[460px]" />
          </div>
        </div>
      </Container>
    </section>
  );
}
