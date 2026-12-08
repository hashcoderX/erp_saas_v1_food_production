import Link from 'next/link';
import IndustryArt from '@/components/home/IndustryArt';
import Section, { SectionHeading } from '@/components/ui/Section';
import { customErp, industries } from '@/lib/content';

export default function Industries() {
  const t = customErp.teaser;
  return (
    <Section id="industries">
      <SectionHeading eyebrow={industries.eyebrow} title={industries.title} />
      {/* Wrapping rows, centred, so a short last row sits in the middle: 2, 3, 4, then 7 a row (two full rows). */}
      <ul className="flex flex-wrap justify-center gap-4 text-left">
        {industries.items.map((item, i) => (
          <li
            key={item.name}
            className="group flex w-[calc(50%-8px)] flex-col overflow-hidden rounded-[20px] border border-line bg-white transition hover:-translate-y-1 hover:border-faint hover:shadow-[0_24px_40px_-30px_rgba(22,62,44,0.5)] md:w-[calc(33.333%-10.667px)] lg:w-[calc(25%-12px)] 2xl:w-[calc(14.2857%-13.715px)]"
          >
            <IndustryArt art={item.art} index={i} className="h-[130px] w-full bg-[#fafaf7] sm:h-[150px]" />
            <div className="flex flex-1 flex-col gap-1 p-4">
              <h3 className="text-[17px] leading-snug font-bold tracking-[-0.03em] text-ink">{item.name}</h3>
              <p className="text-sm text-muted">{item.examples}</p>
            </div>
          </li>
        ))}
      </ul>

      {/* Other industries: we customise Ceylon ERP for them (/custom-erp). */}
      <div className="relative mt-6 overflow-hidden rounded-[24px] bg-ink p-6 text-left text-white sm:p-8">
        <div aria-hidden="true" className="pointer-events-none absolute -top-24 -right-16 size-[320px] rounded-full bg-[radial-gradient(closest-side,rgba(245,181,37,0.3),transparent)]" />
        <div className="relative grid items-center gap-6 lg:grid-cols-[1fr_auto]">
          <div>
            <h3 className="text-[clamp(24px,2.6vw,32px)] font-bold tracking-[-0.04em]">{t.title}</h3>
            <p className="mt-1.5 max-w-[640px] text-white/70">{t.text}</p>
            <ul className="mt-4 flex flex-wrap gap-2" aria-label="For example">
              {t.examples.map((name) => (
                <li key={name}>
                  <Link
                    href={`/custom-erp?industry=${encodeURIComponent(name)}#request`}
                    className="inline-flex rounded-full border border-white/15 bg-white/[0.06] px-3.5 py-1.5 text-sm text-white/85 transition hover:-translate-y-0.5 hover:border-gold/60 hover:text-white"
                  >
                    {name}
                  </Link>
                </li>
              ))}
              <li>
                <Link href="/custom-erp" className="inline-flex rounded-full px-2 py-1.5 text-sm font-semibold text-gold hover:underline">
                  and more →
                </Link>
              </li>
            </ul>
          </div>
          <Link
            href="/custom-erp#request"
            className="group inline-flex items-center justify-center gap-2 justify-self-start rounded-full bg-gold px-6 py-3.5 font-bold text-ink shadow-[0_14px_30px_-14px_rgba(245,181,37,0.9)] transition hover:-translate-y-0.5 hover:bg-gold-hover lg:justify-self-end"
          >
            {customErp.button}
            <span aria-hidden="true" className="transition-transform group-hover:translate-x-1">
              →
            </span>
          </Link>
        </div>
      </div>
    </Section>
  );
}
