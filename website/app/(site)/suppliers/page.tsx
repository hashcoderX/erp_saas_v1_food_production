import type { Metadata } from 'next';
import Container from '@/components/ui/Container';
import { Eyebrow } from '@/components/ui/Section';
import SupplierRegistration from '@/components/suppliers/SupplierRegistration';
import { suppliers } from '@/lib/content';
import { notFound } from 'next/navigation';
import { supplierDirectoryEnabled } from '@/lib/flags';
import { site } from '@/lib/site';
import { fetchSupplierOptions } from '@/lib/suppliers';

export const metadata: Metadata = {
  title: `List your business as a supplier · ${site.name}`,
  description: suppliers.intro,
};

/** /suppliers — suppliers register for the Ceylon ERP supplier directory (approved by the team before it is shown). */
export default async function SuppliersPage() {
  if (!supplierDirectoryEnabled) notFound();
  const options = await fetchSupplierOptions();

  return (
    <section className="bg-surface py-12 sm:py-16">
      <Container className="grid items-start gap-10 lg:grid-cols-[1fr_1.15fr] lg:gap-16">
        <div className="lg:sticky lg:top-[110px]">
          <Eyebrow>{suppliers.eyebrow}</Eyebrow>
          <h1 className="mt-4 mb-5 text-[clamp(40px,5.5vw,68px)] leading-[1.05] font-bold tracking-[-0.06em] text-ink">
            {suppliers.title[0]}
            <br />
            <span className="text-green">{suppliers.title[1]}</span>
          </h1>
          <p className="max-w-[520px] text-lg text-muted">{suppliers.intro}</p>

          <ul className="mt-8 grid gap-4">
            {suppliers.benefits.map((b) => (
              <li key={b.title} className="flex gap-3.5">
                <span aria-hidden="true" className="mt-0.5 grid size-7 shrink-0 place-items-center rounded-full bg-green-soft text-sm font-bold text-green">
                  ✓
                </span>
                <span>
                  <strong className="block text-ink">{b.title}</strong>
                  <span className="text-sm text-muted">{b.text}</span>
                </span>
              </li>
            ))}
          </ul>

          <p className="mt-8 text-sm text-muted">
            {suppliers.help}{' '}
            <a href={site.phoneHref} className="font-semibold text-ink underline decoration-gold decoration-2 underline-offset-4">
              {site.phone}
            </a>
          </p>
        </div>

        <SupplierRegistration options={options} />
      </Container>
    </section>
  );
}
