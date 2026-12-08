import Brochure from '@/components/brochure/Brochure';
import Button from '@/components/ui/Button';
import Section, { SectionHeading } from '@/components/ui/Section';
import { finalCta } from '@/lib/content';
import { primaryAction, site } from '@/lib/site';

export default function FinalCta() {
  return (
    <Section id="demo" className="sm:py-[100px]">
      <SectionHeading eyebrow={finalCta.eyebrow} title={finalCta.title} intro={finalCta.text} />
      <div className="mt-4 flex flex-wrap justify-center gap-3">
        <Button href={site.phoneHref}>Call {site.phone} ↗</Button>
        <Button href={primaryAction.href} variant="outline">
          Or start a free trial
        </Button>
        <Brochure variant="cta" />
      </div>
    </Section>
  );
}
