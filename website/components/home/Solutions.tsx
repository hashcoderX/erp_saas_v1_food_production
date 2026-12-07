import LoadingImage from '@/components/ui/LoadingImage';
import Card, { Chip, Inset } from '@/components/ui/Card';
import Section, { SectionHeading } from '@/components/ui/Section';
import { solutions } from '@/lib/content';

/** "Everything you need" bento grid: one tall tile, two regular tiles, one wide tile. */
export default function Solutions() {
  return (
    <Section id="solutions">
      <SectionHeading eyebrow={solutions.eyebrow} title={<>{solutions.title[0]}<br />{solutions.title[1]}</>} />
      <div className="grid gap-4 text-left md:grid-cols-2">
        {solutions.tiles.map((t) => (
          <Card key={t.key} className={t.layout === 'tall' ? 'md:row-span-2' : t.layout === 'wide' ? 'md:col-span-2' : ''}>
            <h3 className="text-2xl leading-tight font-bold tracking-[-0.03em]">{t.title}</h3>
            <p className="my-2.5 text-muted">{t.text}</p>
            {'image' in t && t.image && (
              <LoadingImage
                src={t.image.src}
                alt={t.image.alt}
                width={480}
                height={t.layout === 'tall' ? 340 : 155}
                className={`w-full ${t.layout === 'tall' ? 'h-[220px] md:h-[340px]' : 'h-[155px]'}`}
              />
            )}
            {'fact' in t && t.fact && (
              <Inset>
                <span className="text-muted">{t.fact.label}</span>
                <strong>{t.fact.value}</strong>
              </Inset>
            )}
            {'chips' in t && t.chips && (
              <div className="mt-5 flex flex-wrap gap-2.5">
                {t.chips.map((c) => (
                  <Chip key={c}>{c}</Chip>
                ))}
              </div>
            )}
          </Card>
        ))}
      </div>
    </Section>
  );
}
