import Link from 'next/link';
import LoadingImage from '@/components/ui/LoadingImage';
import Section, { SectionHeading } from '@/components/ui/Section';
import { customErp, industries } from '@/lib/content';

export default function Industries() {
  const t = customErp.teaser;
  return (
    <Section id="industries">
      <SectionHeading eyebrow={industries.eyebrow} title={industries.title} />
      <div className="grid grid-cols-2 gap-4 text-left md:grid-cols-3 2xl:grid-cols-6">
        {industries.items.map((name, i) => (
          <article key={name} className="overflow-hidden rounded-[20px] border border-line bg-white">
            <LoadingImage src={`/assets/industry-${i}-animated.svg`} alt={`Illustration of ${name}`} width={360} height={170} className="h-[170px] w-full bg-[#fafaf7]" />
            <h3 className="p-4 text-[19px] font-bold tracking-[-0.03em]">{name}</h3>
          </article>
        ))}
      </div>

      {/* Other industries: we customise Ceylon ERP for them (/custom-erp). */}
      <div className="relative mt-6 overflow-hidden rounded-[24px] bg-ink p-6 text-left text-white sm:p-8">
        <div aria-hidden="true" className="pointer-events-none absolute -top-24 -right-16 size-[320px] rounded-full bg-[radial-gradient(closest-side,rgba(245,181,37,0.3),transparent)]" />
        <div className="relative grid items-center gap-6 lg:grid-cols-[1fr_auto]">
          <div>
            <h3 className="text-[clamp(24px,2.6vw,32px)] font-bold tracking-[-0.04em]">{t.title}</h3>
            <p className="mt-1.5 max-w-[640px] text-white/70">{t.text}</p>
            <ul className="mt-4 flex flex-wrap gap-2" aria-label="For example">
              {customErp.examples.slice(0, 6).map((name) => (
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
